import { reminderEligible } from "./operations.js";
import { nudgeEligible } from "./attendance.js";
import { createPublicKey, createHash, verify, randomBytes } from "node:crypto";
import { z } from "zod";

const minute = 60000;
const hash = (x) => createHash("sha256").update(x).digest("hex");
const stamp = { time: z.number().int(), nonce: z.string().uuid() };
const formats = {
  pair: z
    .object({
      ...stamp,
      code: z.string().regex(/^\d{10}$/),
      key: z.string().max(256),
    })
    .strict(),
  claim: z.object(stamp).strict(),
  // A text that arrived on the phone, forwarded as-is.
  inbound: z
    .object({
      ...stamp,
      sms: z.string().regex(/^[0-9]{1,20}$/),
      from: z.string().max(30),
      text: z.string().max(1000),
      at: z.number().int(),
    })
    .strict(),
  report: z
    .object({
      ...stamp,
      id: z.string().length(48),
      attempt: z.string().length(32),
      result: z.enum(["sent", "failed", "unknown"]),
    })
    .strict(),
};
function reject() {
  throw Error("기기 인증을 확인하세요.");
}
function validate(key, op, token, payload, signature) {
  try {
    const pub = createPublicKey({
      key: Buffer.from(key, "base64"),
      type: "spki",
      format: "der",
    });
    if (
      pub.asymmetricKeyType !== "ec" ||
      pub.asymmetricKeyDetails.namedCurve !== "prime256v1"
    )
      reject();
    const message = Buffer.from(
      ["daycenter-v1", op, token, payload].join("\n"),
    );
    if (!verify("sha256", message, pub, Buffer.from(signature, "base64")))
      reject();
    return hash(pub.export({ type: "spki", format: "der" }));
  } catch {
    reject();
  }
}

// "+82 10-1234-5678", "010 1234 5678" → "01012345678"; anything else → "".
export function mobile(from) {
  const digits = String(from).replace(/[^0-9]/g, "");
  const local = digits.startsWith("82") ? "0" + digits.slice(2) : digits;
  return /^010[0-9]{8}$/.test(local) ? local : "";
}
export const inboxDays = 90;
// Keep a reply only when it comes from someone on this center's list.
export function receiveText(c, b, now = Date.now()) {
  const phone = mobile(b.from),
    w = phone && c.workers.find((w) => w.phone === phone);
  if (!w) return false;
  c.inbox ??= [];
  const device = c.gateway.fingerprint;
  if (c.inbox.some((x) => x.sms === b.sms && x.device === device)) return true;
  c.inbox.unshift({
    id: randomBytes(12).toString("hex"),
    sms: b.sms,
    device,
    worker: w.id,
    phone,
    text: b.text,
    // The phone's clock, unless it is clearly off.
    at: Math.abs(b.at - now) < 7 * 1440 * minute ? b.at : now,
    received: now,
  });
  c.inbox = c.inbox
    .filter((x) => x.received > now - inboxDays * 1440 * minute)
    .slice(0, 2000);
  return true;
}

export function disconnect(c) {
  for (const prop of [
    "device",
    "deviceUntil",
    "seen",
    "pin",
    "expiry",
    "gateway",
    "sms",
  ])
    delete c[prop];
}

// Signed payload is transported as a string so the server verifies the exact UTF-8 bytes.
export function authenticate(d, op, headers, body, now = Date.now()) {
  const { payload, signature } = body;
  if (
    !Object.hasOwn(formats, op) ||
    typeof payload !== "string" ||
    payload.length > (op === "inbound" ? 4096 : 1024) ||
    typeof signature !== "string" ||
    signature.length > 120
  )
    reject();
  const b = formats[op].parse(JSON.parse(payload));
  if (Math.abs(b.time - now) > 2 * minute) reject();
  if (op === "pair") {
    const c = d.centers.find((x) => x.pin === hash(b.code) && x.expiry > now);
    if (!c) reject();
    const fingerprint = validate(b.key, op, "", payload, signature);
    if (d.blocked?.includes(fingerprint)) reject();
    if (
      d.centers.some(
        (x) =>
          x !== c &&
          x.gateway?.fingerprint === fingerprint &&
          x.deviceUntil > now,
      )
    )
      throw Error("다른 센터에 연결된 기기입니다.");
    disconnect(c);
    const token = randomBytes(24).toString("hex");
    c.gateway = { key: b.key, fingerprint, nonces: [] };
    c.device = hash(token);
    c.deviceUntil = now + 720 * minute;
    return { c, b, token };
  }
  const token = headers.authorization?.match(/^Bearer ([a-f0-9]{48})$/)?.[1];
  if (!token) reject();
  const c = d.centers.find((x) => x.device === hash(token));
  if (!c?.gateway || !(c.deviceUntil > now)) reject();
  validate(c.gateway.key, op, token, payload, signature);
  const seen = c.gateway.nonces.filter((x) => x.until >= now);
  if (seen.some((x) => x.nonce === b.nonce) || seen.length >= 500) reject();
  c.gateway.nonces = [...seen, { nonce: b.nonce, until: b.time + 2 * minute }];
  c.seen = now;
  return { c, b };
}

function attempts(j) {
  return j.attempts ?? (j.at ? [j.at] : []);
}
// Which phone a center uses: its own when it has one, otherwise the one all
// centers share. A line is one phone, and limits count per phone.
export const shared = "shared";
export const lineOf = (d, c) =>
  c.sms
    ? { key: c.id, sms: c.sms }
    : d.sms
      ? { key: shared, sms: d.sms }
      : null;
export const lineAt = (d, key) =>
  key === shared ? d.sms : d.centers.find((c) => c.id === key)?.sms;
// Texts that went through this phone, whatever center they were for.
export const lineJobs = (d, key) =>
  d.jobs.filter((j) => (j.line || j.center) === key);
// The old app keeps its fixed pace.
export const limitsOf = (line) => line?.sms.limits || { minute: 15, day: 200 };
export function quota(jobs, now = Date.now()) {
  const times = jobs.flatMap(attempts).filter((t) => t > now - 1440 * minute);
  return {
    daily: times.length,
    recent: times.filter((t) => t > now - minute).length,
  };
}
// A scheduled survey must not invalidate an existing link before dispatch.
export function activateSurvey(c, j, now = Date.now()) {
  if (!j.surveyDigest) return;
  const w = c.workers.find((w) => w.phone === j.phone && w.id === j.worker);
  if (!w || w.preference === "비희망") throw Error("조사 대상을 확인하세요.");
  w.links ??= {};
  w.links["survey:" + c.id] = {
    digest: j.surveyDigest,
    expires: now + 14 * 86400000,
  };
  delete j.surveyDigest;
}
export function issue(c, jobs, j, now = Date.now(), most = limitsOf()) {
  if (j.status !== "queued" || !j.body || !(j.until > now))
    throw Error("유효한 대기 문자만 인계할 수 있습니다.");
  if (j.sendAt && now < j.sendAt) throw Error("예약 시각 전입니다.");
  if (c.paused) throw Error("센터 발송이 중지되었습니다.");
  const { daily, recent } = quota(jobs, now);
  if (daily >= most.day || recent >= most.minute)
    throw Error("센터 문자 발송 한도에 도달했습니다.");
  if (
    jobs
      .filter((q) => q.phone === j.phone)
      .flatMap(attempts)
      .filter((t) => t > now - 10 * minute).length >= 12
  )
    throw Error("동일 번호 발송이 집중되어 일시 중단했습니다.");
  activateSurvey(c, j, now);
  j.attempts = [...attempts(j), now];
  j.at = now;
  j.status = "sending";
  j.attempt = randomBytes(16).toString("hex");
  j.assigned = c.device;
  const result = { id: j.id, attempt: j.attempt, phone: j.phone, body: j.body };
  if (j.kind === "인증") j.body = "";
  return result;
}

export function report(c, j, b) {
  // A lost HTTP response can cause a fresh signed report for the same attempt.
  if (
    j &&
    j.assigned === c.device &&
    j.attempt === b.attempt &&
    j.status === b.result &&
    j.reported === b.attempt
  )
    return false;
  if (
    !j ||
    j.status !== "sending" ||
    j.assigned !== c.device ||
    j.attempt !== b.attempt
  )
    throw Error("발송 시도가 일치하지 않습니다.");
  j.reported = b.attempt;
  j.status = b.result;
  if (j.status !== "failed" || j.attempts.length >= 3) j.body = "";
  c.failures = j.status === "sent" ? 0 : (c.failures || 0) + 1;
  if (c.failures >= 3) c.paused = "연속 실패 또는 결과 불명 3건";
  return true;
}
export function retryable(c, j, now = Date.now()) {
  if (
    j.status !== "failed" ||
    !j.body ||
    j.kind === "인증" ||
    j.until <= now ||
    j.attempts?.length >= 3
  )
    return false;
  if (j.kind === "출근 알림") return reminderEligible(c, j);
  if (j.kind === "출근 확인") return nudgeEligible(c, j);
  const w = c.workers.find((x) => x.phone === j.phone);
  if (j.batch && w?.preference === "비희망") return false;
  const digest = hash(j.body.split("/#").at(-1));
  return Object.entries(w?.links || {}).some(([scope, link]) => {
    if (link.digest !== digest || link.expires <= now) return false;
    if (scope === "survey" || scope === "survey:" + c.id) return true;
    const a = c.shifts
      .find((s) => s.id === scope)
      ?.people.find((a) => a.id === w.id);
    if (j.kind === "근무조건 변경") return ["요청", "확정"].includes(a?.status);
    if (a?.status === "취소")
      return ["배정 취소", "계약서 재교부"].includes(j.kind);
    return a?.status === (j.kind === "출근 요청" ? "요청" : "확정");
  });
}
