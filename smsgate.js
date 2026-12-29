import {
  createCipheriv,
  createDecipheriv,
  createHash,
  pbkdf2Sync,
  randomBytes,
} from "node:crypto";
import { mobile, inboxDays, lineOf } from "./phone.js";

// Sends and receives texts through a phone running the SMSGate app
// (sms-gate.app). We call its cloud API, it wakes the phone, and the phone
// calls our webhook with sending results and replies.
export const cloudUrl = "https://api.sms-gate.app/3rdparty/v1";
const minute = 60000,
  day = 1440 * minute;
export const defaultLimits = { minute: 20, day: 500 };
const events = {
  received: "sms:received",
  notice: "mms:received",
  long: "mms:downloaded",
  sent: "sms:sent",
  delivered: "sms:delivered",
  failed: "sms:failed",
  cancelled: "sms:cancelled",
};

// End-to-end encryption shared with the app: its relay sees neither the
// number nor the text. Format and parameters are the app's own.
const scheme = "aes-256-cbc/pbkdf2-sha1",
  rounds = 75000;
export function encrypt(text, passphrase) {
  const salt = randomBytes(16),
    key = pbkdf2Sync(passphrase, salt, rounds, 32, "sha1"),
    cipher = createCipheriv("aes-256-cbc", key, salt);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return `$${scheme}$i=${rounds}$${salt.toString("base64")}$${body.toString("base64")}`;
}
export function decrypt(value, passphrase) {
  if (!passphrase || !String(value).startsWith("$" + scheme + "$"))
    return value;
  const [, , params, salt64, body64] = value.split("$");
  const count = Number(params.replace("i=", ""));
  if (!(count > 0 && count <= 1000000)) return value;
  const salt = Buffer.from(salt64, "base64"),
    key = pbkdf2Sync(passphrase, salt, count, 32, "sha1"),
    plain = createDecipheriv("aes-256-cbc", key, salt);
  return Buffer.concat([
    plain.update(Buffer.from(body64, "base64")),
    plain.final(),
  ]).toString("utf8");
}

export class GateError extends Error {
  constructor(status, detail) {
    super("SMSGate 응답 " + status + (detail ? " · " + detail : ""));
    this.status = status;
  }
}
export async function api(base, sms, method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: {
      Authorization:
        "Basic " + Buffer.from(sms.user + ":" + sms.pass).toString("base64"),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  if (!res.ok) throw new GateError(res.status, text.slice(0, 200));
  return text ? JSON.parse(text) : null;
}

export function message(sms, out, kind, until, now = Date.now()) {
  const number = "+82" + out.phone.slice(1),
    seal = (v) => (sms.passphrase ? encrypt(v, sms.passphrase) : v);
  return {
    // Our own id: asking twice with it cannot send the text twice.
    id: out.attempt,
    textMessage: { text: seal(out.body) },
    phoneNumbers: [seal(number)],
    isEncrypted: !!sms.passphrase,
    withDeliveryReport: true,
    // A phone that was off must not send a request that is over.
    ttl: Math.max(30, Math.floor((until - now) / 1000)),
    // 100 and above goes ahead of the phone's queue and its send limits.
    priority: kind === "인증" ? 110 : 0,
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms).unref());
// ok: the service has it. hold: try again later, nothing was sent.
// failed: refused for good. unclear: no answer, so ask before sending again.
export async function deliver(base, sms, payload, pauses = [1000, 3000]) {
  for (let i = 0; ; i++) {
    try {
      await api(base, sms, "POST", "/message", payload);
      return { ok: true };
    } catch (e) {
      if (e.status === 409) return { ok: true };
      if ([401, 403, 429].includes(e.status))
        return { hold: true, error: e, auth: e.status !== 429 };
      if (e.status >= 400 && e.status < 500) return { failed: true, error: e };
      if (i === pauses.length) return { unclear: true, error: e };
      await wait(pauses[i]);
      const known = await lookup(base, sms, payload.id);
      if (known.state) return { ok: true };
      if (!known.missing) return { unclear: true, error: e };
    }
  }
}
export async function lookup(base, sms, id) {
  try {
    const r = await api(base, sms, "GET", "/message/" + id);
    return {
      state: r.state || "Pending",
      reason: r.recipients?.find((x) => x.error)?.error,
    };
  } catch (e) {
    return { missing: e.status === 404 };
  }
}

const reasons = [
  [/LIMIT_EXCEEDED/i, "휴대폰의 대량 발송 제한에 걸렸습니다"],
  [/NO_SERVICE|RADIO_OFF/i, "휴대폰에 통신 신호가 없습니다"],
  [/decrypt/i, "앱과 센터 설정의 암호화 문구가 다릅니다"],
  [/ttl|expired/i, "휴대폰이 꺼져 있는 동안 기한이 지났습니다"],
];
export const explain = (reason) =>
  reasons.find(([re]) => re.test(reason || ""))?.[1] ||
  String(reason || "휴대폰이 보내지 못했습니다").slice(0, 120);

// Record what happened to one text. Results can arrive twice or out of order.
export function settle(c, j, state, reason, now = Date.now()) {
  if (!["sending", "unknown"].includes(j.status)) {
    if (state === "Delivered" && j.status === "sent" && !j.delivered) {
      j.delivered = now;
      return true;
    }
    return false;
  }
  if (["Pending", "Processed", "Cancelling"].includes(state)) {
    if (j.accepted) return false;
    j.accepted = now;
    return true;
  }
  if (state === "Sent" || state === "Delivered") {
    j.status = "sent";
    if (state === "Delivered") j.delivered = now;
    j.body = "";
    delete j.reason;
    c.failures = 0;
    return true;
  }
  if (state === "Cancelled") {
    j.status = "cancelled";
    j.body = "";
    return true;
  }
  if (state !== "Failed") return false;
  j.status = "failed";
  j.reason = explain(reason);
  if (j.attempts?.length >= 3) j.body = "";
  c.failures = (c.failures || 0) + 1;
  if (c.failures >= 3) c.paused = "연속 실패 3건 · " + j.reason;
  return true;
}

const text = (v) => (typeof v === "string" ? v.trim() : "");
// App versions name the fields differently, so accept every known spelling.
export function parseHook(body, sms = {}) {
  const p =
    body?.payload && typeof body.payload === "object" ? body.payload : body;
  const event = text(body?.event || p?.event);
  const open = (v) => {
    try {
      return text(decrypt(text(v), sms.passphrase));
    } catch {
      return "";
    }
  };
  const from = [p?.sender, p?.phoneNumber, p?.from, p?.senderNumber].find(
    Boolean,
  );
  const files = Array.isArray(p?.attachments) ? p.attachments : [];
  let content = open(p?.message ?? p?.body ?? p?.text);
  if (!content)
    content = files
      .filter((f) => /^text\/plain/i.test(f?.contentType) && f.data)
      .map((f) => Buffer.from(String(f.data), "base64").toString("utf8").trim())
      .join("\n");
  const raw = p?.receivedAt ?? p?.received_at ?? p?.date ?? p?.timestamp;
  const n = Number(raw);
  return {
    event,
    id: text(String(p?.messageId ?? p?.id ?? "")).slice(0, 80),
    from: mobile(open(typeof from === "object" ? from?.phoneNumber : from)),
    text: content.slice(0, 1000),
    files: files.filter(
      (f) => !/^(text\/plain|application\/smil)/i.test(f?.contentType),
    ).length,
    at:
      Number.isFinite(n) && n > 0 ? (n < 1e11 ? n * 1000 : n) : Date.parse(raw),
    reason: text(p?.reason || p?.error),
  };
}

// Keep a reply only when it comes from someone on this center's list.
export function receive(c, m, now = Date.now()) {
  c.inbox ??= [];
  const long = m.event === events.long,
    notice = m.event === events.notice;
  const key = (notice || long ? "mms:" : "sms:") + m.id;
  const same = m.id && c.inbox.find((x) => x.sms === key);
  // The content of a long text may come without the number.
  const from = m.from || (long && same?.phone) || "";
  const w = from && c.workers.find((w) => w.phone === from);
  if (!w) return "unlisted";
  // The time it reached the phone. Apps resend old texts after a reinstall.
  const at = m.at > now - 3650 * day && m.at < now + 5 * minute ? m.at : now;
  if (at < now - inboxDays * day) return "old";
  const content = notice
    ? "장문·사진 문자를 받는 중입니다."
    : [m.text, m.files ? `[첨부 ${m.files}개 · 휴대폰에서 확인]` : ""]
        .filter(Boolean)
        .join("\n") || "[내용 없음 · 휴대폰에서 확인]";
  if (same) {
    if (!same.pending || notice) return "duplicate";
    same.text = content;
    delete same.pending;
    return "accepted";
  }
  if (
    !notice &&
    c.inbox.some(
      (x) =>
        x.phone === from &&
        x.text === content &&
        Math.abs(x.at - at) <= 2 * minute,
    )
  )
    return "duplicate";
  c.inbox.unshift({
    id: randomBytes(12).toString("hex"),
    sms: m.id ? key : "",
    worker: w.id,
    phone: from,
    text: content,
    at,
    received: now,
    ...(notice ? { pending: true } : {}),
    // Resent history should not look like a flood of new replies.
    ...(at < now - 360 * minute ? { read: true } : {}),
  });
  c.inbox = c.inbox.slice(0, 2000);
  return "accepted";
}
// Everyone texts back to the one shared number, so find the center: where this
// text already is, else the center that last wrote to them from this phone,
// else one that uses this phone, else any center that has them.
export function centerFor(d, m, key) {
  const id =
    m.id &&
    ([events.notice, events.long].includes(m.event) ? "mms:" : "sms:") + m.id;
  const kept = d.centers.find((c) =>
    c.inbox?.some(
      (x) =>
        (id && x.sms === id && (!m.from || x.phone === m.from)) ||
        (m.from &&
          m.text &&
          x.phone === m.from &&
          x.text === m.text &&
          Math.abs(x.at - m.at) <= 2 * minute),
    ),
  );
  if (kept) return kept;
  const known = d.centers.filter(
    (c) => m.from && c.workers.some((w) => w.phone === m.from),
  );
  let last;
  for (const j of d.jobs)
    if (
      j.line === key &&
      j.phone === m.from &&
      j.at > (last?.at || 0) &&
      known.some((c) => c.id === j.center)
    )
      last = j;
  return (
    known.find((c) => c.id === last?.center) ||
    known.find((c) => lineOf(d, c)?.key === key) ||
    known[0]
  );
}
export const isReply = (event) =>
  [events.received, events.notice, events.long].includes(event);
export const stateOf = {
  [events.sent]: "Sent",
  [events.delivered]: "Delivered",
  [events.failed]: "Failed",
  [events.cancelled]: "Cancelled",
};

const hookId = (key, name) =>
  "day-" +
  createHash("sha256").update(key).digest("hex").slice(0, 12) +
  "-" +
  name;
export const hookUrl = (origin, sms) => origin + "/sms/hook/" + sms.token;
// Make the app call us for every event; true when something had to change.
export async function register(base, key, sms, origin) {
  const url = hookUrl(origin, sms),
    list = (await api(base, sms, "GET", "/webhooks")) || [];
  let changed = false;
  for (const [name, event] of Object.entries(events)) {
    const id = hookId(key, name),
      old = list.find((x) => x.id === id);
    if (old?.url === url && old.event === event) continue;
    changed = true;
    if (old) await api(base, sms, "DELETE", "/webhooks/" + id);
    await api(base, sms, "POST", "/webhooks", { id, url, event });
  }
  return changed;
}
export async function unregister(base, key, sms) {
  for (const name of Object.keys(events))
    await api(base, sms, "DELETE", "/webhooks/" + hookId(key, name)).catch(
      () => {},
    );
}
export async function devices(base, sms) {
  const list = ((await api(base, sms, "GET", "/devices")) || [])
    .filter((x) => !x.deletedAt)
    .map((x) => ({ name: x.name, seen: Date.parse(x.lastSeen) || 0 }))
    .sort((a, b) => b.seen - a.seen);
  return { count: list.length, name: list[0]?.name, seen: list[0]?.seen || 0 };
}
