import { jobKey } from "./skills.js";
import { requireContract, wageMismatch } from "./inspection.js";
import { repeated, canRepeat, sameSlot } from "./repeat.js";
import { shiftFrom, span, termsOf } from "./presets.js";
import { paperImage, scanImage } from "./paper-image.js";
import { slots, boxSize } from "./stationery.js";
import { sheetData } from "./contract-sheet.js";
import {
  sampleShift,
  clauseLabels,
  fullLabels,
  contractFields,
  correctionDiff,
  hourlyOf,
  wageLabel,
  won,
} from "./domain.js";
import { contractZip } from "./archive.js";
import { mountSecurity, otpRequired } from "./management.js";
import { kinds, renderNote, invitation, redact } from "./messaging.js";
import { saveEligibility, saveProfile, setCriteria } from "./profiles.js";
import { eligible, restriction, minorWeek } from "./suitability.js";
import {
  rulesOf,
  recognized,
  beyond,
  needsReason,
  withOut,
  nudgeEligible,
  toNudge,
} from "./attendance.js";
import { columns, extras, residentInfo, workerColumns } from "./registry.js";

import {
  contractRate,
  issueInvoice,
  receive,
  invoicePdf,
} from "./invoicing.js";
import { price } from "./sales.js";
import { insurance } from "./finance.js";
import { transferBook, bankDetails } from "./transfer.js";
import {
  ranked,
  excluded,
  record,
  canRelease,
  rosterVersion,
} from "./roster.js";
import { canScan, punch, payError } from "./onsite.js";
import { purge, reminderEligible } from "./operations.js";
import { reserved, seats, willing } from "./staffing.js";
import { settle, weekInfo, breakdown, summary } from "./payroll.js";
import {
  authenticate,
  disconnect,
  issue,
  report,
  retryable,
  receiveText,
  inboxDays,
  quota,
  limitsOf,
  lineOf,
  lineAt,
  lineJobs,
  shared,
} from "./phone.js";
import { draft, signedDocument, renderPdf, sha256 } from "./contracts.js";
import { adminView, roleOf, permitted, fieldShift } from "./access.js";
import express from "express";
import { localVault, matches } from "./security.js";

import {
  randomBytes,
  randomInt,
  createHash,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import * as gate from "./smsgate.js";
import { z } from "zod";
import Excel from "exceljs";
import { terms, day, pay, interval } from "./domain.js";

const id = () => randomBytes(24).toString("hex");
const hash = (x) => createHash("sha256").update(x).digest("hex");
const minute = 60000;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const str = z.string().trim().min(1).max(100);
const signature = z
  .array(
    z
      .array(
        z.tuple([
          z.number().int().min(0).max(400),
          z.number().int().min(0).max(112),
        ]),
      )
      .min(2)
      .max(1600),
  )
  .min(1)
  .max(40)
  .refine(
    (paths) =>
      paths.flat().length <= 1600 &&
      paths.some((path) =>
        path.some(([x, y]) => Math.hypot(x - path[0][0], y - path[0][1]) >= 5),
      ),
  );
const note = z.string().trim().max(1000);
const cash = z.number().int().min(0).max(10000000);
const statutory = z.object({
  mode: z.enum(["daily", "manual"]),
  exempt: cash,
  income: cash,
  local: cash,
  ...Object.fromEntries(
    Object.keys(insurance).map((k) => [
      k,
      z.object({ applies: z.boolean(), amount: cash }),
    ]),
  ),
});
function checkDaily(d, c, s, a, review) {
  if (review?.statutory?.mode !== "daily") return;
  const phone = get(c.workers, a.id).phone;
  for (const center of d.centers) {
    const worker = center.workers.find((w) => w.phone === phone);
    if (!worker) continue;
    const multiple = center.shifts.some(
      (x) =>
        x.id !== s.id &&
        x.employer === s.employer &&
        x.date === s.date &&
        x.people.some((p) => reserved(p) && p.id === worker.id),
    );
    check(!multiple, "같은 날 복수 근무는 합산 검토 후 직접 입력하세요.");
  }
}

const hours = z.object({ start: time, end: time, breaks: note });
const rates = z.object({
  // Hourly by default; a daily wage is converted per shift (domain.hourlyOf).
  wage: z.enum(["hourly", "daily"]).default("hourly"),
  hourly: cash.default(0),
  daily: cash.default(0),
  // A daily wage that already contains the planned overtime/night/holiday premiums.
  inclusive: z.boolean().default(false),
  meal: cash,
  transport: cash.default(0),
  allowance: cash.default(0),
  fixed: cash,
  premium: z.boolean(),
});
const clauseSchema = (labels) =>
  z.strictObject(
    Object.fromEntries(
      Object.keys(labels).map((key) => [key, note.min(1).max(240)]),
    ),
  );
const complete = clauseSchema(fullLabels);
const shift = hours.merge(rates).extend({
  site: str,
  operator: str.optional(),
  holiday: z.boolean().default(false),
  date: z.iso.date(),
  count: z.number().int().min(1).max(500),
  employer: str,
  signer: str,
  conditions: note.min(1),
  clauses: clauseSchema(clauseLabels).optional(),
});
const newShift = shift.extend({ clauses: complete });
const contractForm = newShift.omit({ date: true, count: true });
const worker = z.object({
  name: str,
  phone: z.string().regex(/^010\d{8}$/),
  memo: note,
  age: z.string().regex(/^(\d{1,3})?$/),
  gender: note,
});
const check = (ok, msg = "해당 항목을 찾을 수 없습니다.") => {
  if (!ok) throw Error(msg);
};
const get = (list, key) => {
  const found = list.find((i) => i.id === key);
  check(found);
  return found;
};

const needsIdentityCheck = (w) =>
  !!w.identityLog?.length && w.identityLog.at(-1).type !== "verified";
const windowOf = (s) =>
  interval(s.start, s.end).map((m) => Date.parse(s.date) / 60000 + m);
function overlap(a, b) {
  const [x, y] = windowOf(a),
    [u, v] = windowOf(b);
  return x < v && u < y;
}

export function service(
  store,
  origin = "http://localhost:3000",
  clock = Date.now,
  backupDir = null,
) {
  const codes = new Map();
  const { read, save, audit } = store;
  read();
  const secure = origin.startsWith("https:");
  check(
    new URL(origin).origin === origin &&
      (secure || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)),
    "HTTPS 원점을 확인하세요.",
  );
  const smsBase = process.env.DAY_SMSGATE_URL || gate.cloudUrl;
  const app = express(),
    sessions = new Map(),
    limits = new Map();
  if (process.env.DAY_PROXY === "loopback") app.set("trust proxy", "loopback");
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    if (secure) res.set("Strict-Transport-Security", "max-age=31536000");
    res.set({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
      "Content-Security-Policy":
        "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'",
    });
    if (
      req.method === "POST" &&
      (!req.is("application/json") ||
        ["cross-site", "same-site"].includes(req.headers["sec-fetch-site"]) ||
        (secure && req.headers.origin && req.headers.origin !== origin))
    )
      return res.sendStatus(403);
    next();
  });
  // Send at once after anything that may have queued a text.
  app.use((req, res, next) => {
    if (req.method === "POST")
      res.on("finish", () => linked && setImmediate(pump));
    next();
  });
  // The phone's calls. The token is checked before the body is read, because
  // photo messages are large; only wrong tokens are rate limited, so a phone
  // resending many texts is never shut out.
  app.use(
    "/sms/hook/:token",
    (req, res, next) => {
      const given = Buffer.from(hash(req.params.token));
      const d = read();
      const line = lineKeys(d).find((key) =>
        timingSafeEqual(Buffer.from(hash(lineAt(d, key).token)), given),
      );
      if (!line) {
        limit("hook" + req.ip, 30);
        return res.status(401).json({ error: "주소를 확인하세요." });
      }
      req.smsLine = line;
      next();
    },
    express.json({ limit: "12mb" }),
    (req, res) => {
      const d = clean(),
        key = req.smsLine,
        sms = lineAt(d, key),
        now = Date.now();
      check(sms, "연결이 해제되었습니다.");
      const m = gate.parseHook(req.body, sms);
      let result = "ignored",
        c;
      if (gate.isReply(m.event)) {
        c =
          key === shared
            ? gate.centerFor(d, m, key)
            : d.centers.find((c) => c.id === key);
        result = c ? gate.receive(c, m, now) : "unlisted";
        sms.last = now;
      } else if (gate.stateOf[m.event]) {
        const j = d.jobs.find(
          (j) =>
            (j.line || j.center) === key && j.attempt && j.attempt === m.id,
        );
        c = j && get(d.centers, j.center);
        if (j && gate.settle(c, j, gate.stateOf[m.event], m.reason, now))
          result = "accepted";
      }
      // What came in, without the text or the number, for finding faults.
      if (m.event !== "selftest")
        sms.log = [
          { at: now, event: m.event.slice(0, 30), result },
          ...(sms.log || []),
        ].slice(0, 30);
      if (gate.isReply(m.event)) audit("phone", "inbound-" + result, c?.id);
      save(d);
      res.json({ result });
    },
  );
  app.use(
    [
      "/admin/importWorkers",
      "/admin/importShifts",
      "/admin/revise",
      "/admin/invoice",
      "/admin/export/:center",
    ],
    express.json({ limit: "512kb" }),
  );
  app.use("/admin/saveForm", express.json({ limit: "2mb" }));
  app.use("/admin/paperContract", express.json({ limit: "13mb" }));
  app.use(express.json({ limit: "64kb" }));
  app.use(express.static("public"));
  app.get("/", (_, res) => res.sendFile("index.html", { root: process.cwd() }));
  let sweepAt = 0;
  function limit(key, n) {
    const t = Date.now();
    if (t >= sweepAt) {
      for (const [k, hits] of limits)
        if (hits.at(-1) <= t - minute) limits.delete(k);
      sweepAt = t + minute;
    }
    const hits = (limits.get(key) || []).filter((x) => x > t - minute);
    check(hits.length < n, "잠시 후 다시 시도하세요.");
    limits.set(key, [...hits, t]);
  }
  const cookie = { httpOnly: true, sameSite: "strict", secure, path: "/" };
  // Admins and workers alike: signed out only after 8 hours without activity.
  const idleLimit = 480 * minute;
  const cookieName = secure ? "__Host-session" : "session";

  app.get("/login/policy", (req, res) => res.json({ otp: otpRequired(store) }));
  app.post("/login", (req, res) => {
    limit("login" + req.ip, 10);
    const { name, password, code } = req.body;
    const user =
      typeof name === "string" && name.length <= 40 && store.user(name);
    const dummy = { salt: "00".repeat(16), password: "00".repeat(32) };
    const otp = otpRequired(store);
    if (
      !matches(user || dummy, password) ||
      !user ||
      user.disabled ||
      (otp && !store.login(user, code))
    ) {
      audit(user?.name || "unknown", "login-failed");
      return res.status(401).json({
        error: otp
          ? "계정, 비밀번호 및 사용하지 않은 인증번호를 확인하세요."
          : "계정과 비밀번호를 확인하세요.",
      });
    }
    const key = id(),
      now = Date.now();
    for (const [k, x] of sessions)
      if (x.idle <= now || x.name === name) sessions.delete(k);
    audit(name, "login", user.center);
    sessions.set(hash(key), {
      name,
      salt: user.salt,
      revision: user.revision,
      idle: now + idleLimit,
    });
    res.cookie(cookieName, key, { ...cookie, maxAge: idleLimit }).json({});
  });
  app.use("/admin", (req, res, next) => {
    const token = req.headers.cookie
      ?.split(/; */)
      .find((v) => v.startsWith(cookieName + "="))
      ?.slice(cookieName.length + 1);
    const key = hash(token || ""),
      x = sessions.get(key),
      user = x && store.user(x.name);
    if (
      !user ||
      user.disabled ||
      user.salt !== x.salt ||
      user.revision !== x.revision ||
      x.idle <= Date.now()
    ) {
      sessions.delete(key);
      return res.status(401).json({ error: "로그인이 필요합니다." });
    }
    if (req.path === "/state" && !x.viewed) {
      audit(user.name, "view", user.center);
      x.viewed = true;
    }
    req.user = user;
    // Saving, or a screen refresh right after the person clicked or typed,
    // counts as activity. The 15-second auto refresh on an idle screen does not.
    if (
      (req.method === "POST" && req.path !== "/qr") ||
      (req.path === "/state" && req.query.active === "1")
    ) {
      x.idle = Date.now() + idleLimit;
      res.cookie(cookieName, token, { ...cookie, maxAge: idleLimit });
    }
    if (req.path === "/logout") {
      sessions.delete(key);
      audit(user.name, "logout", user.center);
      return res.clearCookie(cookieName, cookie).json({});
    }
    const op = req.path.split("/")[1];
    const center = ["export", "formPage"].includes(op)
      ? req.path.split("/")[2]
      : req.body?.center;
    if (
      !(req.method === "GET" && req.path === "/state") &&
      !(req.method === "POST" && req.path === "/password") &&
      !permitted(user, op, center)
    ) {
      audit(user.name, "denied", user.center);
      return res.status(403).json({ error: "센터 권한이 없습니다." });
    }
    next();
  });
  const securitySummary = mountSecurity(app, {
    store,
    sessions,
    limit,
    backupDir,
    cookieName,
    cookie,
  });
  function shiftEnd(s) {
    return (windowOf(s)[1] - 540) * minute;
  }
  function clean() {
    const d = read(),
      now = Date.now();
    for (const c of d.centers)
      for (const s of c.shifts)
        for (const a of s.people) {
          if (a.status === "요청" && a.until <= now) a.status = "만료";
          if (a.withdrawal && (a.absent || shiftEnd(s) <= now)) {
            record(
              s,
              "시스템",
              a.absent
                ? "결근 처리로 취소 검토 종료"
                : "미처리 취소 요청 기한 종료",
              { worker: a.id },
            );
            delete a.withdrawal;
          }
        }
    for (const j of d.jobs) {
      if (
        j.kind === "출근 알림" &&
        j.status === "queued" &&
        !reminderEligible(get(d.centers, j.center), j)
      )
        j.status = "cancelled";
      if (
        j.kind === "출근 확인" &&
        j.status === "queued" &&
        !nudgeEligible(get(d.centers, j.center), j)
      )
        j.status = "cancelled";
      if (
        j.status === "queued" &&
        j.attempts &&
        !retryable(
          d.centers.find((c) => c.id === j.center),
          { ...j, status: "failed" },
          now,
        )
      )
        j.status = "expired";
      if (j.status === "queued" && j.until <= now) j.status = "expired";
      // A text the phone holds may still go out until its own deadline.
      if (
        j.status === "sending" &&
        (j.accepted ? Math.max(j.until, j.accepted) : j.at) + 5 * minute < now
      )
        j.status = "unknown";
      if (!["queued", "sending", "failed"].includes(j.status) || j.until <= now)
        j.body = "";
    }
    for (const j of d.jobs)
      if (j.preview && j.created < now - inboxDays * 1440 * minute)
        delete j.preview;
    for (const c of d.centers)
      if (c.inbox)
        c.inbox = c.inbox.filter(
          (x) => x.received > now - inboxDays * 1440 * minute,
        );
    return d;
  }
  // The last seat was taken: open requests end, and texts not sent yet stay
  // unsent. The people asked are free for other shifts again.
  // Request texts that have not gone out yet and are no longer needed.
  function withdrawRequests(d, c, s, workers) {
    const digests = new Set(
      workers.map((key) => get(c.workers, key).links?.[s.id]?.digest),
    );
    for (const j of d.jobs)
      if (
        j.center === c.id &&
        ["출근 요청", "근무조건 변경"].includes(j.kind) &&
        ["queued", "failed"].includes(j.status) &&
        j.body &&
        digests.has(hash(j.body.split("/#").at(-1)))
      ) {
        j.status = "cancelled";
        j.body = "";
      }
  }
  // Tells the worker they are on, with the link to the contract to sign.
  function confirmed(d, c, s, w, url) {
    enqueue(
      d,
      c,
      w,
      "출근 확정",
      "[" +
        c.name +
        "] " +
        s.date +
        " " +
        s.site +
        " " +
        s.start +
        " 출근 확정. 준비사항과 계약서 확인 " +
        url,
      undefined,
      s,
    );
    scheduleReminder(d, c, s, w);
  }
  function closeWhenFull(d, c, s) {
    if (seats(s) > 0) return;
    const left = s.people.filter((a) => a.status === "요청");
    if (!left.length) return;
    withdrawRequests(
      d,
      c,
      s,
      left.map((a) => a.id),
    );
    for (const a of left) Object.assign(a, { status: "만료", full: true });
    record(s, "시스템", "정원이 차서 남은 요청 마감", {
      workers: left.map((a) => a.id),
    });
  }
  function enqueue(
    d,
    c,
    w,
    kind,
    body,
    until = Date.now() + 1440 * minute,
    shift,
  ) {
    const template = c.templates?.[kind];
    body = renderNote(kind, template?.value, c.name, shift) + body;
    check(
      !/(https?:\/\/|www\.)/i.test(body.replace(origin + "/#", "")),
      "추가 URL은 문자에 포함할 수 없습니다.",
    );
    check(body.length <= 1600, "문자 내용이 너무 깁니다.");
    d.jobs.unshift({
      id: id(),
      center: c.id,
      phone: w.phone,
      kind,
      templateVersion: template?.version,
      body,
      // What staff see in the conversation: personal links and codes hidden.
      preview: kind === "인증" ? "" : redact(body),
      until,
      status: "queued",
      created: Date.now(),
    });
  }
  function scheduleReminder(d, c, s, w) {
    if (!s.notifyAt || s.notifyAt <= Date.now()) return;
    const meta = {
      sendAt: s.notifyAt,
      shift: s.id,
      worker: w.id,
      phone: w.phone,
    };
    if (!reminderEligible(c, meta)) return;
    const until = Date.parse(s.date + "T" + s.start + ":00+09:00");
    enqueue(
      d,
      c,
      w,
      "출근 알림",
      "[" +
        c.name +
        "] " +
        s.date +
        " " +
        s.start +
        " " +
        s.site +
        " 출근 예정입니다. 변경 사항은 센터로 연락해 주세요.",
      until,
      s,
    );
    Object.assign(d.jobs[0], meta);
  }
  // Ask someone who has not checked in. Replies arrive in the message box.
  function nudge(d, c, s, a, until) {
    const w = get(c.workers, a.id);
    enqueue(
      d,
      c,
      w,
      "출근 확인",
      "[" +
        c.name +
        "] " +
        w.name +
        "님, " +
        +s.date.slice(5, 7) +
        "월 " +
        +s.date.slice(8) +
        "일 " +
        s.start +
        " " +
        s.site +
        " 근무의 출근 기록이 없습니다. 출근하셨으면 출근 QR을 찍거나 담당자에게 알려 주세요. 못 오시면 이 문자에 답장해 주세요.",
      until,
    );
    Object.assign(d.jobs[0], { shift: s.id, worker: w.id });
    a.nudgedAt = Date.now();
  }
  // ---- SMSGate: hand queued texts over and keep track of them ----
  const health = new Map(),
    draining = new Set(),
    holdUntil = new Map();
  const lineKeys = (d) => [
    ...(d.sms ? [shared] : []),
    ...d.centers.filter((c) => c.sms).map((c) => c.id),
  ];
  let linked = lineKeys(read()).length > 0;
  const withHealth = (d) => {
    for (const key of lineKeys(d))
      lineAt(d, key).health = health.get(key) || {};
    return d;
  };
  function pump() {
    let keys;
    try {
      keys = lineKeys(read());
    } catch {
      return;
    }
    for (const id of keys) {
      if (draining.has(id)) continue;
      draining.add(id);
      drain(id)
        .catch((e) => console.error("문자 발송 처리 오류", e.message))
        .finally(() => draining.delete(id));
    }
  }
  async function drain(key) {
    if (!(Date.now() - health.get(key)?.checked < minute)) await inspect(key);
    const skip = new Set();
    while (!(holdUntil.get(key) > Date.now())) {
      const now = Date.now(),
        d = clean(),
        sms = lineAt(d, key);
      if (!sms) return;
      // A stopped center waits by itself; the others keep sending.
      const members = new Map(
        d.centers
          .filter((c) => !c.paused && lineOf(d, c)?.key === key)
          .map((c) => [c.id, c]),
      );
      let nudged = false;
      for (const c of members.values())
        for (const { s, a } of toNudge(c, now)) {
          nudge(d, c, s, a, now + 30 * minute);
          nudged = true;
        }
      if (nudged) {
        save(d);
        continue;
      }
      const jobs = lineJobs(d, key);
      const { daily, recent } = quota(jobs, now),
        most = limitsOf({ sms });
      if (recent >= most.minute) return;
      const queue = d.jobs
        .filter(
          (j) =>
            members.has(j.center) &&
            j.status === "queued" &&
            !(j.sendAt > now) &&
            j.body &&
            !skip.has(j.id),
        )
        .reverse();
      const j = queue.find((j) => j.kind === "인증") || queue[0];
      if (!j) return;
      const c = members.get(j.center);
      const warn = (message, centers) => {
        const fresh = centers.filter((c) => c.warning?.message !== message);
        for (const c of fresh) c.warning = { message, at: now };
        if (fresh.length) save(d);
      };
      if (daily >= most.day)
        return warn(
          "24시간 발송 한도 " + most.day + "건에 도달했습니다.",
          [...members.values()].filter((c) =>
            queue.some((j) => j.center === c.id),
          ),
        );
      let out;
      try {
        out = issue(c, jobs, j, now, most);
      } catch (e) {
        skip.add(j.id);
        warn(e.message, [c]);
        continue;
      }
      delete c.warning;
      delete j.accepted;
      delete j.reason;
      j.via = "smsgate";
      j.line = key;
      save(d);
      const r = await gate.deliver(
        smsBase,
        sms,
        gate.message(sms, out, j.kind, j.until, now),
      );
      const next = clean(),
        nc = next.centers.find((x) => x.id === c.id),
        nj = next.jobs.find((x) => x.id === j.id && x.attempt === out.attempt);
      if (!nc || nj?.status !== "sending") continue;
      if (r.ok) gate.settle(nc, nj, "Pending");
      else if (r.failed) gate.settle(nc, nj, "Failed", r.error.message);
      else if (r.hold) {
        // Nothing went out, so this does not count as an attempt.
        nj.body = out.body;
        unsend(nj);
        holdUntil.set(key, Date.now() + minute);
        if (r.auth) fault(key, r.error);
      }
      audit("phone", r.ok ? "handover" : "handover-problem", c.id, j.id);
      save(next);
      if (r.unclear) {
        holdUntil.set(key, Date.now() + minute / 4);
        fault(key, r.error);
      }
    }
  }
  // Back in the queue as if this attempt had not been made.
  function unsend(j) {
    j.status = "queued";
    j.attempts = j.attempts.slice(0, -1);
    if (!j.attempts.length) delete j.attempts;
    delete j.attempt;
  }
  const fault = (key, e) =>
    health.set(key, {
      ...health.get(key),
      error: [401, 403].includes(e.status)
        ? "SMSGate 사용자명이나 비밀번호가 맞지 않습니다."
        : "SMSGate에 연결하지 못했습니다.",
    });
  // Once a minute: is the phone there, are the webhooks ours, and what became
  // of texts whose result has not arrived.
  async function inspect(key) {
    const sms = lineAt(read(), key);
    if (!sms) return;
    const checked = Date.now();
    health.set(key, { ...health.get(key), checked });
    try {
      health.set(key, { ...(await gate.devices(smsBase, sms)), checked });
      if (secure && sms.hooks !== origin) {
        await gate.register(smsBase, key, sms, origin);
        const d = read(),
          now = lineAt(d, key);
        if (now?.token === sms.token) {
          now.hooks = origin;
          save(d);
        }
      }
    } catch (e) {
      return fault(key, e);
    }
    const state = read(),
      stopped = new Set(state.centers.filter((c) => c.paused).map((c) => c.id));
    const open = state.jobs
      .filter(
        (j) =>
          (j.line || j.center) === key &&
          j.via === "smsgate" &&
          ["sending", "unknown"].includes(j.status) &&
          (stopped.has(j.center) || j.at < checked - minute / 2) &&
          j.at > checked - 1440 * minute,
      )
      .slice(0, 20);
    for (const { id, attempt, center } of open) {
      if (stopped.has(center))
        await gate
          .api(smsBase, sms, "DELETE", "/message/" + attempt)
          .catch(() => {});
      const r = await gate.lookup(smsBase, sms, attempt);
      const d = clean(),
        nc = d.centers.find((x) => x.id === center),
        j = d.jobs.find((x) => x.id === id && x.attempt === attempt);
      if (!nc || !j) continue;
      if (r.state) {
        if (gate.settle(nc, j, r.state, r.reason)) save(d);
      } else if (r.missing && !j.accepted && j.status === "sending" && j.body) {
        // The service never got it, so it is safe to send again.
        unsend(j);
        save(d);
      }
    }
  }
  setInterval(() => linked && pump(), 4000).unref();

  // Centers that registered the shared phone by themselves now just share it.
  function join(d, user) {
    for (const c of d.centers)
      if (c.sms?.user === user) {
        gate.unregister(smsBase, c.id, c.sms);
        for (const j of d.jobs)
          if (j.center === c.id && j.via === "smsgate") j.line ||= c.id;
        for (const j of d.jobs) if (j.line === c.id) j.line = shared;
        health.delete(c.id);
        holdUntil.delete(c.id);
        disconnect(c);
        delete c.warning;
      }
    // The old app no longer has a screen; do not let it keep a center away.
    for (const c of d.centers) if (!c.sms) disconnect(c);
  }
  app.post("/admin/smsConnect", async (req, res) => {
    const b = z
      .object({
        center: z.string(),
        user: z.string().trim().max(100),
        pass: z.string().trim().max(200),
        passphrase: z.string().max(200),
        plain: z.boolean(),
        shared: z.boolean().default(false),
      })
      .parse(req.body);
    limit("sms" + req.user.name, 10);
    const before = read(),
      key = b.shared ? shared : get(before.centers, b.center).id,
      old = { sms: lineAt(before, key) };
    const sms = {
      ...old.sms,
      user: b.user || old.sms?.user,
      pass: b.pass || old.sms?.pass,
      passphrase: b.plain ? "" : b.passphrase || old.sms?.passphrase || "",
      // Another account gets a new address, so the old phone goes silent.
      token:
        old.sms && (!b.user || b.user === old.sms.user) ? old.sms.token : id(),
      limits: old.sms?.limits || gate.defaultLimits,
      at: Date.now(),
    };
    check(sms.user && sms.pass, "사용자명과 비밀번호를 입력하세요.");
    check(
      b.plain || /^[!-~]{8,}$/.test(sms.passphrase),
      "암호화 문구는 영문·숫자·기호 8자 이상으로 입력하세요.",
    );
    if (!b.shared) {
      check(
        before.sms?.user !== sms.user,
        "전체 공통으로 등록된 휴대폰입니다. 따로 등록하지 않아도 이 센터에서 쓸 수 있습니다.",
      );
      const other = before.centers.find(
        (c) => c.id !== key && c.sms?.user === sms.user,
      );
      check(
        !other,
        other?.name +
          " 센터에 등록된 휴대폰입니다. 여러 센터가 함께 쓰려면 전체 공통으로 등록하세요.",
      );
    }
    let found;
    try {
      found = await gate.devices(smsBase, sms);
      check(
        found.count,
        "이 계정에 연결된 휴대폰이 없습니다. 앱에서 Cloud server를 켜고 Online을 누르세요.",
      );
      if (secure) await gate.register(smsBase, key, sms, origin);
    } catch (e) {
      if (e instanceof gate.GateError || e.name !== "Error")
        throw Error(
          [401, 403].includes(e.status)
            ? "사용자명이나 비밀번호가 맞지 않습니다. 앱 화면의 값을 그대로 입력하세요."
            : "SMSGate에 연결하지 못했습니다. 서버의 인터넷 연결과 방화벽을 확인하세요.",
        );
      throw e;
    }
    const d = read(),
      now = { ...lineAt(d, key), ...sms, hooks: secure ? origin : "" };
    if (b.shared) {
      join(d, sms.user);
      d.sms = now;
    } else {
      const c = get(d.centers, key);
      if (!c.sms) disconnect(c);
      c.sms = now;
    }
    for (const c of d.centers)
      if (lineOf(d, c)?.key === key) {
        delete c.warning;
        c.failures = 0;
      }
    health.set(key, { ...found, checked: Date.now() });
    holdUntil.delete(key);
    linked = true;
    audit(req.user.name, "smsConnect", key);
    save(d);
    res.json({});
  });
  app.post("/admin/smsCheck", async (req, res) => {
    limit("sms" + req.user.name, 10);
    const d = read(),
      key = req.body.shared ? shared : get(d.centers, req.body.center).id,
      sms = lineAt(d, key),
      now = Date.now(),
      rows = [];
    check(sms, "연결된 휴대폰이 없습니다.");
    const add = (ok, text) => rows.push({ ok, text });
    try {
      const x = await gate.devices(smsBase, sms);
      health.set(key, { ...x, checked: now });
      holdUntil.delete(key);
      add(true, "SMSGate 계정에 연결됩니다.");
      const quiet = Math.round((now - x.seen) / minute);
      add(
        x.count > 0 && quiet < 120,
        x.count
          ? "휴대폰 " + (x.name || "") + " · 마지막 접속 " + quiet + "분 전"
          : "연결된 휴대폰이 없습니다.",
      );
      if (x.count > 1)
        add(
          false,
          "휴대폰이 " +
            x.count +
            "대 등록되어 있어 어느 번호로 나갈지 알 수 없습니다. 쓰지 않는 기기를 앱 계정에서 지우세요.",
        );
      if (!secure)
        add(
          false,
          "외부 https 주소가 없어 답장을 받을 수 없습니다. 보내기만 됩니다.",
        );
      else {
        const fixed = await gate.register(smsBase, key, sms, origin);
        add(
          true,
          fixed
            ? "답장 받을 주소가 달라 다시 등록했습니다."
            : "답장 받을 주소가 등록되어 있습니다.",
        );
        const self = await fetch(gate.hookUrl(origin, sms), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event: "selftest" }),
          redirect: "error",
          signal: AbortSignal.timeout(10000),
        }).catch(() => null);
        add(
          !!self?.ok,
          self?.ok
            ? "외부 주소로 들어오는 요청이 서버에 닿습니다."
            : "외부 주소로 들어오는 요청이 막혔습니다" +
                (self ? " (응답 " + self.status + ")" : "") +
                ". 외부 접속 설정을 확인하세요.",
        );
      }
      add(
        !!sms.last,
        sms.last
          ? "답장을 받은 적이 있습니다."
          : "아직 받은 문자가 없습니다. 직원으로 등록된 휴대폰에서 업무폰으로 문자를 보내 보세요.",
      );
    } catch (e) {
      fault(key, e);
      add(false, health.get(key).error);
    }
    audit(req.user.name, "smsCheck", key);
    res.json({ rows });
  });
  app.post("/phone/:op", (req, res) => {
    const op = req.params.op;
    if (op === "pair") limit("pair" + req.ip, 8);
    else limit("phone" + req.ip, 240);
    const d = clean();
    const { c, b, token } = authenticate(d, op, req.headers, req.body);
    // The phone asks every few seconds, so no-shows are looked for here.
    if (op === "claim" && !c.paused)
      for (const { s, a } of toNudge(c, Date.now()))
        nudge(d, c, s, a, Date.now() + 30 * minute);
    const jobs = d.jobs.filter((j) => j.center === c.id);
    let result = {};
    if (op === "pair") {
      audit("phone", "paired", c.id, c.gateway.fingerprint);
      result = { token, fingerprint: c.gateway.fingerprint };
    } else if (op === "claim") {
      const queue = jobs
        .filter(
          (j) => j.status === "queued" && (!j.sendAt || j.sendAt <= Date.now()),
        )
        .reverse();
      const j = queue.find((j) => j.kind === "인증") || queue[0];
      if (c.paused) result = { stop: c.paused };
      else if (j) {
        try {
          result = issue(c, jobs, j);
          delete c.warning;
        } catch (e) {
          c.warning = { message: e.message, at: Date.now() };
          audit("phone", "throttled", c.id, j.id);
          result = { stop: e.message };
        }
        if (result.id) audit("phone", "claim", c.id, j.id);
      }
      result.pending = queue.length - (result.id ? 1 : 0);
      result.scheduled = jobs.filter(
        (x) => x.status === "queued" && x.sendAt > Date.now(),
      ).length;
    } else if (op === "inbound") {
      // Texts from numbers not on this center's list are dropped unread.
      const kept = receiveText(c, b);
      audit("phone", kept ? "inbound" : "inbound-ignored", c.id);
      result = { kept };
    } else {
      if (report(c, get(jobs, b.id), b)) {
        audit("phone", "report-" + b.result, c.id, b.id);
        if (c.paused) audit("phone", "paused", c.id);
      }
    }
    save(d);
    res.json(result);
  });
  app.get("/admin/formPage/:center/:id/:page", (req, res) => {
    const c = get(store.read().centers, req.params.center);
    const layout = [
      ...(c.contractForms || []),
      ...c.shifts,
      ...(c.presets || []).map((p) => p.terms),
    ].find((v) => v.layout?.id === req.params.id)?.layout;
    const page = Number(req.params.page);
    check(
      layout && Number.isInteger(page) && page >= 0 && page < layout.count,
      "양식 페이지를 확인하세요.",
    );
    res
      .type("image/png")
      .send(Buffer.from(store.paper(layout)[page], "base64"));
  });
  function printable(sheet) {
    if (!sheet.layout) return sheet;
    return {
      ...sheet,
      layout: { ...sheet.layout, pages: store.paper(sheet.layout) },
    };
  }
  app.get("/admin/state", (req, res) => {
    res.json({
      ...adminView(withHealth(clean()), req.user),
      ...(roleOf(req.user) === "owner" ? { security: securitySummary() } : {}),
      name: req.user.name,
      now: clock(),
    });
  });
  function logEvent(a, type, doc, job) {
    a.events ??= [];
    a.events.push({ type, at: Date.now(), version: doc?.version || 1, job });
  }
  function serveDocument(d, c, a, b, res, actor, worker = false) {
    check(typeof b.document === "string");
    const doc = get(
      [...(a.previous || []), a.contract].filter(Boolean),
      b.document,
    );
    const bytes = store.document(doc);
    if (worker) {
      doc.opened ??= Date.now();
      logEvent(a, "근로자 PDF 제공", doc);
      save(d);
    }
    audit(actor, "document", c.id, doc.id);
    return res
      .attachment("contract-" + doc.id + ".pdf")
      .type("application/pdf")
      .send(bytes);
  }
  async function payslip(d, res, actor, c, s, w, a) {
    check(a.closed && a.pay, "마감된 급여만 조회할 수 있습니다.");
    limit("pdf" + actor, 5);
    const text = [
      "임금명세서 (근로기준법 제48조 제2항)",
      "사업주 " + s.employer + " · 운영 " + c.name,
      s.date + " · " + s.site,
      w.name + " · 근로자 번호 " + w.id.slice(-8),
      "실제 근무 " +
        a.actual.start +
        " ~ " +
        a.actual.end +
        " · 무급 휴게 " +
        (a.actual.breaks || "없음"),
      breakdown(s, a),
      a.paid ? "지급일 " + a.paid.date : "미지급 · 지급일 미등록",
      "명세서 번호 " + s.id.slice(-12) + "-" + w.id.slice(-4),
    ].join("\n");
    const bytes = await renderPdf({ text, digest: sha256(text) }, "임금명세서");
    // Delivery record: when the worker received it through their own link,
    // and when staff printed or downloaded it to hand over.
    const now = Date.now();
    a.slip ??= {};
    if (actor === w.id) {
      a.slip.viewed ??= now;
      a.slip.last = now;
    } else a.slip.issued = { at: now, actor };
    save(d);
    audit(actor, "payslip", c.id, s.id + " / " + w.id);
    res
      .attachment("pay-" + s.date + ".pdf")
      .type("application/pdf")
      .send(bytes);
  }
  app.post("/admin/:op", async (req, res) => {
    const d = clean(),
      b = req.body,
      op = req.params.op;
    if (op === "center") {
      const name = str.parse(b.name);
      check(!d.centers.some((c) => c.name === name), "이미 등록된 센터입니다.");
      const key = id();
      d.centers.push({
        id: key,
        name,
        workers: [],
        shifts: [],
        rate: { hourly: 13000, meal: 10000, fixed: 0, premium: true },
      });
      audit(req.user.name, "center", key);
      save(d);
      return res.json({ key });
    }
    const c = get(d.centers, b.center);
    const person = () => get(c.workers, b.worker);
    const schedule = () => get(c.shifts, b.shift);
    if (roleOf(req.user) === "field" && !fieldShift(schedule())) {
      audit(req.user.name, "shift-denied", c.id, b.shift);
      return res.status(403).json({ error: "현장 근태 입력 기간이 아닙니다." });
    }
    const entry = () => get(schedule().people, b.worker);
    function link(w, scope = "survey") {
      const key = id();
      w.links ??= {};
      // A worker can belong to several centers: survey links are per center,
      // shift links are keyed by the (globally unique) shift id.
      w.links[scope === "survey" ? "survey:" + c.id : scope] = {
        digest: hash(key),
        expires: Date.now() + 14 * 1440 * minute,
      };
      return origin + "/#" + key;
    }
    function blockedPhones(s) {
      const busy = new Set();
      for (const center of d.centers) {
        const phones = new Map(center.workers.map((w) => [w.id, w.phone]));
        for (const other of center.shifts)
          if (overlap(s, other)) {
            for (const a of other.people)
              if (reserved(a)) busy.add(phones.get(a.id));
          }
      }
      return busy;
    }
    // One phone number is one person across the company. The same name and
    // number at another center is that person; a different name is refused.
    function sameperson(x) {
      const known = d.workers.find((w) => w.phone === x.phone);
      if (!known) return null;
      check(
        known.name === x.name,
        "다른 센터에 다른 이름으로 등록된 번호입니다. 이름을 확인하거나 총괄 관리자에게 문의하세요.",
      );
      return known;
    }
    // Weekly hours for the same employer add up over every center.
    const everywhere = () => ({ shifts: d.centers.flatMap((x) => x.shifts) });
    // Password again before anyone's stored account or number is touched.
    function reauth() {
      limit("reauth:" + req.user.name, 8);
      if (matches(req.user, b.password)) return true;
      audit(req.user.name, "reauth-failed", c.id);
      res.status(403).json({ error: "재인증에 실패했습니다." });
      return false;
    }
    function answerTime(a, result, reply) {
      const s = schedule(),
        w = person();
      a.timeRequests ??= [];
      a.timeRequests.push({
        ...a.timeRequest,
        result,
        reply,
        actor: req.user.name,
        answered: Date.now(),
      });
      delete a.timeRequest;
      enqueue(
        d,
        c,
        w,
        "근태 정정",
        "[" +
          c.name +
          "] " +
          s.date +
          " 근태 정정 요청을 " +
          (result === "반영"
            ? "확인했습니다. 인정 시각 " + a.actual.start + "~" + a.actual.end
            : "반영하지 않았습니다. 사유: " + reply),
      );
    }
    const mayReplace = (held) =>
      check(
        !held || permitted(req.user, "removeBank", c.id),
        "이미 등록된 급여 계좌나 주민등록번호는 총괄 관리자만 바꿀 수 있습니다.",
      );
    function setBank(w, value) {
      mayReplace(w.payAccount && !w.payAccount.disabled);
      check(
        !needsIdentityCheck(w),
        "성명·연락처 변경 후 인사카드에서 대면 재확인을 먼저 기록하세요.",
      );
      const parsed = bankDetails.safeParse(value);
      check(
        parsed.success,
        "은행 이름과 계좌번호(숫자 6~20자리)를 확인하세요.",
      );
      const details = parsed.data;
      check(details.holder === w.name, "예금주와 직원 성명이 다릅니다.");
      const key = id();
      w.payAccount = {
        id: key,
        bank: details.bank,
        last: details.account.slice(-4),
        center: c.id,
        cipher: store.lockBank(c.id, w.id, key, details),
      };
    }
    let numbers;
    function setResident(w, info) {
      mayReplace(w.resident);
      numbers ??= new Map(
        d.workers
          .filter((x) => x.resident)
          .map((x) => [store.openResident(x), x.id]),
      );
      const holder = numbers.get(info.number);
      check(
        !holder || holder === w.id,
        "다른 직원에게 등록된 주민등록번호입니다.",
      );
      numbers.set(info.number, w.id);
      const key = id();
      w.resident = {
        id: key,
        shown: info.shown,
        cipher: store.lockResident(w.id, key, info.number),
      };
      if (!w.age) w.age = String(info.age);
      if (!w.gender) w.gender = info.gender;
    }
    // Adds one shift made from terms that were already checked once.
    function register(copy, type, values) {
      requireContract(copy);
      const key = id();
      c.shifts.unshift({
        ...structuredClone(copy),
        ...newShift.parse(copy),
        approval: { by: req.user.name, at: Date.now() },
        id: key,
        people: [],
      });
      record(c.shifts[0], req.user.name, type, {
        ...values,
        ...(copy.contractTemplate
          ? { version: copy.contractTemplate.version }
          : {}),
      });
      return key;
    }
    // Applies one workbook row to the request's copy of the data. The preview
    // runs the same code and simply never saves.
    function importWorker(row) {
      const allowed = workerColumns(
        permitted(req.user, "saveBank", c.id),
        permitted(req.user, "eligibility", c.id),
      );
      for (const k of Object.keys(columns))
        check(
          Object.hasOwn(allowed, k) || !row[k]?.trim(),
          columns[k].label + "은(는) 이 계정으로 등록할 수 없습니다.",
        );
      const card = Object.hasOwn(allowed, "preference");
      const x = worker.parse({
        memo: "",
        age: "",
        gender: "",
        ...row,
        phone: row.phone?.replace(/[- ]/g, "").replace(/^10(\d{8})$/, "010$1"),
      });
      const here = c.workers.find((w) => w.phone === x.phone);
      check(
        !here || here.name === x.name,
        "다른 이름으로 등록된 연락처입니다.",
      );
      const known = here || sameperson(x);
      const extra = extras({ ...row, name: x.name }, known);
      const w = known || { ...x, id: id(), days: {} };
      const before = known && JSON.stringify(known);
      let secret = false;
      if (known) {
        const values = Object.fromEntries(
          ["memo", "age", "gender"]
            .filter((k) => x[k] && x[k] !== (w[k] || ""))
            .map((k) => [k, x[k]]),
        );
        check(
          here
            ? permitted(req.user, "editWorker", c.id)
            : card || !Object.keys(values).length,
          "이미 등록된 직원입니다. 정보 변경은 센터장에게 요청하세요.",
        );
        if (Object.keys(values).length) {
          Object.assign(w, values);
          w.revision = (w.revision || 0) + 1;
        }
      }
      if (!here) c.workers.push(w);
      if (
        extra.resident &&
        !(w.resident && store.openResident(w) === extra.resident.number)
      ) {
        secret = true;
        setResident(w, extra.resident);
        w.revision = (w.revision || 0) + 1;
      }
      if (extra.bank) {
        const saved =
          w.payAccount && !w.payAccount.disabled && store.openBank(c.id, w);
        if (
          !saved ||
          ["bank", "account", "holder"].some((k) => saved[k] !== extra.bank[k])
        ) {
          secret = true;
          setBank(w, extra.bank);
          w.revision = (w.revision || 0) + 1;
        }
      }
      if (extra.eligibility) {
        const e = w.eligibility;
        if (
          !e ||
          Object.entries(extra.eligibility).some(([k, v]) => e[k] !== v)
        )
          saveEligibility(
            d,
            c,
            w,
            { revision: w.revision || 0, eligibility: extra.eligibility },
            req.user.name,
          );
      }
      const { hold, skill = 0, skills = [] } = w.profile || {};
      const rated = new Map(skills.map((q) => [jobKey(q.job), q]));
      for (const q of extra.skills || []) rated.set(jobKey(q.job), q);
      const next = { skill: extra.skill ?? skill, skills: [...rated.values()] };
      const preference = extra.preference || w.preference || "미확인";
      if (
        preference !== (w.preference || "미확인") ||
        next.skill !== skill ||
        JSON.stringify(next.skills) !== JSON.stringify(skills)
      )
        saveProfile(
          d,
          c,
          w,
          {
            version: w.profileLog?.length || 0,
            preference,
            profile: { ...next, hold: hold?.until >= day() ? hold : null },
            reason: "직원 엑셀 등록",
          },
          req.user.name,
        );
      check(
        !here || before !== JSON.stringify(w),
        "이미 등록된 직원이고 바뀐 내용이 없습니다.",
      );
      return {
        item: { x, extra, id: known?.id, revision: before && sha256(before) },
        phone: x.phone,
        message: here
          ? "이미 등록된 직원 · 적은 칸만 바꿉니다."
          : known
            ? "다른 센터에 등록된 같은 직원 · 이 센터에 연결합니다."
            : "",
        // Someone already on file: the stored values need a password.
        secret: secret && !!known,
      };
    }
    function importRows(isWorker) {
      const rows = z
        .array(z.record(z.string(), z.string()))
        .min(1)
        .max(200)
        .parse(b.rows);
      const signature = (x) =>
        JSON.stringify([
          x.operator || x.employer,
          x.site,
          x.date,
          x.start,
          x.end,
        ]);
      const existing = new Set(isWorker ? [] : c.shifts.map(signature));
      const items = [],
        warnings = [],
        errors = [];
      let secret = false;
      for (const [index, row] of rows.entries()) {
        try {
          if (isWorker) {
            const phone = row.phone?.replace(/\D/g, "").slice(-8);
            check(!existing.has(phone), "연락처 중복");
            existing.add(phone);
            const done = importWorker(row);
            if (done.message)
              warnings.push({ row: index + 2, message: done.message });
            secret ||= done.secret;
            items.push(done.item);
            continue;
          }
          const x = newShift.parse({
            clauses: Object.fromEntries(
              Object.keys(fullLabels).map((k) => [k, row[k]]),
            ),
            ...c.rate,
            ...{
              operator: row.operator,
              site: row.site,
              date: row.date,
              start: row.start,
              end: row.end,
              breaks: row.breaks,
              count: Number(row.count),
              employer: row.employer,
              signer: row.signer,
              conditions: row.conditions,
              holiday: row.holiday === "예",
            },
          });
          check(
            ["", "예", "아니오"].includes(row.holiday),
            "휴일은 예 또는 아니오로 입력하세요.",
          );
          for (const message of requireContract(x).warnings)
            warnings.push({ row: index + 2, message });
          const key = signature(x);
          check(!existing.has(key), "운영사·현장·시간 중복");
          existing.add(key);
          items.push(x);
        } catch (e) {
          errors.push({
            row: index + 2,
            message:
              e instanceof z.ZodError
                ? "입력 확인 · " +
                  e.issues
                    .map(
                      (issue) =>
                        fullLabels[issue.path.at(-1)] ||
                        columns[issue.path.at(-1)]?.label ||
                        issue.path.at(-1),
                    )
                    .join(", ")
                : e.message,
          });
        }
      }
      const digest = hash(JSON.stringify([c.id, op, items]));
      if (!b.commit)
        return {
          errors,
          warnings,
          digest,
          count: items.length,
          secret,
          rate: isWorker ? undefined : c.rate,
        };
      check(
        !errors.length && digest === b.commit,
        "자료가 변경되었습니다. 다시 검토하세요.",
      );
      check(b.approved === true, "등록 승인이 필요합니다.");
      if (secret && !reauth()) return null;
      if (!isWorker)
        for (const x of items)
          c.shifts.unshift({
            ...x,
            id: id(),
            people: [],
            approval: { by: req.user.name, at: Date.now() },
          });
      audit(req.user.name, op, c.id, items.length);
      save(d);
      return { count: items.length };
    }
    if (
      [
        "billing",
        "criteria",
        "absence",
        "revise",
        "invite",
        "attend",
        "checkin",
        "standby",
      ].includes(op)
    )
      check(!c.billing?.[schedule().id]?.invoice, "청구가 끝난 근무조입니다.");
    let response = {};
    switch (op) {
      case "paperContract": {
        // A contract signed on paper (no phone, or signed before the link
        // arrived). Staff confirm the paper matches the current terms; the
        // terms and the scans become one PDF kept like an e-signed copy.
        limit("pdf" + req.user.name, 5);
        const signedOn = z.iso.date().parse(b.signedOn);
        check(signedOn <= day(), "서명일은 오늘 이전이어야 합니다.");
        const scans = z.array(z.string()).min(1).max(6).parse(b.pages);
        scans.forEach(scanImage);
        check(
          b.confirmed === true,
          "종이 계약서의 근로조건이 화면과 같은지 확인하세요.",
        );
        const ready = (d) => {
          const c = get(d.centers, b.center),
            s = get(c.shifts, b.shift),
            a = get(s.people, b.worker);
          check(
            a.status === "확정" &&
              !a.absent &&
              !a.correction &&
              !a.closed &&
              (!a.contract || a.change) &&
              (a.contract?.digest ?? null) === (b.current ?? null),
            "현재 계약을 다시 확인하세요.",
          );
          requireContract(s, a);
          check(
            !wageMismatch(s, a),
            "서명본의 시간·임금 기준이 달라 등록할 수 없습니다.",
          );
          return { c, s, a, w: get(c.workers, b.worker) };
        };
        const first = ready(d),
          proposal = draft(first.s, first.a),
          at = Date.now(),
          docId = randomUUID();
        const evidence = [
          "문서 번호 " + docId + "  ·  제" + proposal.version + "판",
          proposal.previous && "직전 서명본 SHA-256  " + proposal.previous,
          "종이 계약 · 근로자 서명일 " + signedOn,
          "등록 계정 " + req.user.name + " · " + new Date(at).toISOString(),
          "종이 계약서의 근로조건이 위 본문과 같음을 등록 계정이 확인",
          ...scans.map(
            (x, i) => "스캔 " + (i + 1) + "쪽 SHA-256  " + sha256(x),
          ),
        ]
          .filter(Boolean)
          .join("\n");
        const text = proposal.text + "\n" + evidence;
        const doc = {
          id: docId,
          version: proposal.version,
          conditions: proposal.conditions,
          clauses: contractFields(first.s, first.a).clauses,
          evidence,
          text,
          signed: Date.parse(signedOn + "T00:00:00+09:00"),
          digest: sha256(text),
          previous: proposal.previous,
          paper: { signedOn, by: req.user.name, at, pages: scans.length },
        };
        const bytes = await renderPdf(
          { text, digest: doc.digest, scans },
          "종이 근로계약서 등록본",
        );
        // Re-read: other requests may have changed the shift while rendering.
        const fresh = clean(),
          { c: center, s, a, w } = ready(fresh);
        check(
          draft(s, a).digest === proposal.digest,
          "근로조건이 바뀌었습니다. 다시 등록하세요.",
        );
        doc.pdfHash = sha256(bytes);
        if (a.contract) {
          a.previous ??= [];
          a.previous.push(a.contract);
        }
        a.contract = doc;
        delete a.change;
        logEvent(a, "종이 계약 등록", doc);
        a.events.at(-1).actor = req.user.name;
        if (b.copy === true) {
          doc.paperDelivered = at;
          logEvent(a, "종이 교부 기록", doc);
          a.events.at(-1).actor = req.user.name;
        }
        store.commitDocument(fresh, center, w, doc, bytes);
        audit(req.user.name, "paper-contract", center.id, doc.id);
        return res.json({ id: doc.id });
      }
      case "deliverPaper": {
        const a = entry();
        const doc = get(
          [a.contract, ...(a.previous || [])].filter((x) => x?.id),
          str.parse(b.document),
        );
        check(
          b.confirmed === true &&
            b.digest === doc.digest &&
            !doc.paperDelivered &&
            (doc === a.contract || doc.paperRequested),
          "교부 대상과 서명본 버전을 다시 확인하세요.",
        );
        store.document(doc);
        doc.paperDelivered = Date.now();
        logEvent(a, "종이 교부 기록", doc);
        a.events.at(-1).actor = req.user.name;
        response.id = doc.id;
        break;
      }
      case "document":
        return serveDocument(d, c, entry(), b, res, req.user.name);
      case "practice": {
        limit("practice" + req.user.name, 5);
        const mark = signature.optional().parse(b.mark);
        const practice = b.shift ? schedule() : sampleShift;
        const sheet = printable(sheetData(practice, "홍길동"));
        const evidence =
          "모의 계약 · 실제 계약 및 본인 인증 아님 · 가상 근로자 홍길동";
        const text = terms(practice) + "\n" + evidence;
        const key = Symbol();
        check(rendering.size < 2, "PDF 생성 중입니다.");
        rendering.add(key);
        try {
          const bytes = await renderPdf(
            { sheet, evidence, text, digest: sha256(text), workerMark: mark },
            "연습용 · 서명 시험",
          );
          return res.attachment("practice.pdf").send(bytes);
        } finally {
          rendering.delete(key);
        }
      }
      case "saveTemplate":
      case "applyTemplate":
      case "contractZip": {
        limit("contractAuth" + req.user.name, 5);
        if (!matches(req.user, b.password)) {
          audit(req.user.name, "contract-denied", c.id);
          return res.status(403).json({ error: "재인증에 실패했습니다." });
        }
        if (op === "contractZip") {
          const ids = z.array(str).min(1).max(20).parse(b.ids);
          const docs = new Map(
            c.shifts.flatMap((s) =>
              s.people
                .filter((a) => a.contract?.id)
                .map((a) => [a.contract.id, a.contract]),
            ),
          );
          check(
            new Set(ids).size === ids.length && ids.every((id) => docs.has(id)),
            "서명본을 다시 선택하세요.",
          );
          let total = 0;
          const files = ids.map((id) => {
            const bytes = store.document(docs.get(id));
            total += bytes.length;
            check(total <= 32 * 1024 * 1024, "32MB 이내로 선택하세요.");
            return bytes;
          });
          audit(req.user.name, op, c.id, ids);
          return res.attachment("contracts.zip").send(contractZip(files));
        }
        const t = c.contractTemplate;
        check(
          b.version === (t?.version || 0) && b.approved === true,
          "양식과 승인 권한을 다시 확인하세요.",
        );
        const approval = { by: req.user.name, at: Date.now() };
        if (op === "saveTemplate") {
          const mark = signature.optional().parse(b.mark);
          c.contractTemplate = {
            version: b.version + 1,
            employer: str.parse(b.employer),
            signer: str.parse(b.signer),
            body: note.min(1).parse(b.body),
            seal: z
              .string()
              .trim()
              .max(8)
              .regex(/^[가-힣a-zA-Z0-9 ]*$/)
              .parse(b.seal),
            mark,
            markHash: mark && sha256(JSON.stringify(mark)),
            auto: b.auto === true,
            ...approval,
          };
        } else {
          const s = schedule();
          check(
            t &&
              t.employer === s.employer &&
              t.signer === s.signer &&
              s.count > 0 &&
              !s.people.length &&
              !c.billing?.[s.id]?.invoice &&
              shiftEnd(s) > Date.now() &&
              b.current === rosterVersion(s),
            "사업주·서명자가 일치하는 출근 요청 전 근무조만 가능합니다.",
          );
          check(
            t.version !== s.contractTemplate?.version,
            "이미 적용된 버전입니다.",
          );
          s.contractTemplate = { ...t };
          s.approval = approval;
          record(s, req.user.name, "표준 특약 적용", { version: t.version });
        }
        break;
      }
      case "reviewCorrection":
      case "remindSign":
      case "reissue":
      case "amend": {
        const s = schedule(),
          w = person(),
          a = entry();
        if (a.contract)
          check(
            !needsIdentityCheck(w),
            "인사카드에서 대면 본인확인을 다시 기록한 후 계약 링크를 발급하세요.",
          );
        if (op === "reviewCorrection") {
          const request = a.correction;
          check(
            request &&
              request.id === b.request &&
              request.proposal === draft(s, a).digest &&
              a.status === "확정" &&
              !a.absent &&
              (!a.contract || a.change) &&
              b.approved === true,
            "검토 중인 정정 요청을 다시 확인하세요.",
          );
          check(
            !s.contractTemplate || roleOf(req.user) === "owner",
            "표준 특약이 적용된 계약은 총괄 관리자만 변경할 수 있습니다.",
          );
          const before = contractFields(s, a);
          check(
            before.clauses || b.clauses === undefined,
            "근로조건 형식을 다시 확인하세요.",
          );
          const after = {
            conditions: note.min(1).parse(b.conditions),
            clauses: before.clauses
              ? (before.clauses.address
                  ? complete
                  : shift.shape.clauses.unwrap()
                ).parse(b.clauses)
              : undefined,
          };
          const differences = correctionDiff(before, after);
          check(
            b.decision === (differences.length ? "edit" : "keep"),
            "변경 내용을 다시 확인하세요.",
          );
          const reply = str.parse(b.reply);
          const approval = {
            by: req.user.name,
            at: Date.now(),
            requestId: request.id,
          };
          a.corrections ??= [];
          a.corrections.push({
            ...request,
            requestedAt: request.at,
            ...approval,
            before,
            after,
            reply,
            differences,
          });
          a.change = { ...after, ...approval, reason: reply };
          delete a.correction;
          logEvent(
            a,
            differences.length ? "정정안 재승인" : "기존 조건 유지 승인",
            draft(s, a),
          );
          response.id = request.id;
        } else
          check(
            op === "remindSign"
              ? !a.correction &&
                  a.status === "확정" &&
                  !a.absent &&
                  !a.closed &&
                  (!a.contract || a.change) &&
                  (!a.contract || a.contract.digest === b.current)
              : (a.status === "확정" ||
                  (op === "reissue" && a.status === "취소")) &&
                  a.contract &&
                  a.contract.digest === b.current,
            "현재 계약을 다시 확인하세요.",
          );
        if (op === "amend") {
          check(
            !s.contractTemplate || roleOf(req.user) === "owner",
            "표준 특약이 적용된 계약은 총괄 관리자만 변경할 수 있습니다.",
          );
          check(
            !a.absent && !a.change && !a.closed && b.approved === true,
            "진행 중인 변경계약 또는 마감 여부를 확인하세요.",
          );
          const conditions = note.min(1).parse(b.conditions);
          check(
            conditions !== (a.contract.conditions ?? s.conditions),
            "변경할 내용을 입력하세요.",
          );
          a.change = {
            conditions,
            reason: str.parse(b.reason),
            by: req.user.name,
            at: Date.now(),
          };
        }
        if (op !== "reissue") {
          requireContract(s, a);
          check(
            !wageMismatch(s, a),
            "서명본의 시간·임금 기준이 달라 변경계약을 진행할 수 없습니다.",
          );
        }
        if (op === "reissue") {
          const attempts = new Set(
            (a.events || [])
              .filter(
                (e) =>
                  e.type === "계약서 재교부 문자 등록" &&
                  e.version === (a.contract.version || 1),
              )
              .map((e) => e.job),
          );
          const cutoff = Date.now() - 10 * minute;
          check(
            !d.jobs.some(
              (j) =>
                attempts.has(j.id) &&
                j.center === c.id &&
                j.phone === w.phone &&
                (["queued", "sending"].includes(j.status) ||
                  (["sent", "unknown"].includes(j.status) &&
                    (j.at || j.created) > cutoff)),
            ),
            "재교부 문자가 대기·발송 중이거나 최근 10분 이내에 인계되었습니다.",
          );
        }
        const oldDigest = w.links?.[s.id]?.digest;
        if (op === "remindSign") {
          const attempts = new Set(
            (a.events || [])
              .filter((e) => e.type.includes("서명 요청"))
              .map((e) => e.job),
          );
          check(
            !d.jobs.some(
              (j) =>
                j.center === c.id &&
                j.phone === w.phone &&
                (attempts.has(j.id) ||
                  (j.body && hash(j.body.split("/#").at(-1)) === oldDigest)) &&
                (["queued", "sending"].includes(j.status) ||
                  (["sent", "unknown"].includes(j.status) &&
                    (j.at || j.created) > Date.now() - 10 * minute)),
            ),
            "문자가 대기 중이거나 최근 10분 이내에 발송되었습니다.",
          );
        }
        for (const j of d.jobs) {
          if (j.center !== c.id || j.phone !== w.phone || j.status !== "queued")
            continue;
          const token = j.body.split("/#").at(-1);
          if (hash(token) === oldDigest) {
            j.status = "cancelled";
            j.body = "";
          }
        }
        const url = link(w, s.id);
        const label =
          op === "reviewCorrection"
            ? "계약 정정 검토 완료"
            : op === "remindSign"
              ? "미서명 요청"
              : op === "amend"
                ? "변경계약 서명 요청"
                : "계약서 재교부";
        enqueue(
          d,
          c,
          w,
          label,
          "[" + c.name + "] " + label + " · 본인 인증 후 확인하세요. " + url,
        );
        logEvent(
          a,
          label + " 문자 등록",
          op !== "reissue" ? draft(s, a) : a.contract,
          d.jobs[0].id,
        );
        break;
      }
      case "pair": {
        check(!lineOf(d, c), "SMSGate 연결을 먼저 해제하세요.");
        const code = String(randomInt(1000000000, 10000000000));
        c.pin = hash(code);
        c.expiry = Date.now() + 5 * minute;
        response = { code };
        break;
      }
      case "block":
        check(
          c.gateway && b.fingerprint === c.gateway.fingerprint,
          "현재 기기를 확인하세요.",
        );
        d.blocked ??= [];
        d.blocked.push(c.gateway.fingerprint);
        disconnect(c);
        break;
      case "smsTest": {
        const phone = worker.shape.phone.parse(b.phone);
        check(lineOf(d, c) && !c.paused, "연결된 휴대폰을 확인하세요.");
        limit("smsTest" + c.id, 3);
        enqueue(
          d,
          c,
          { phone },
          "시험",
          "[" + c.name + "] 문자 연결 시험입니다. 이 문자에 답장해 보세요.",
          Date.now() + 10 * minute,
        );
        break;
      }
      case "smsLimits": {
        const key = b.shared ? shared : c.id,
          sms = lineAt(d, key);
        check(sms, "연결된 휴대폰이 없습니다.");
        sms.limits = z
          .object({
            minute: z.number().int().min(1).max(60),
            day: z.number().int().min(1).max(2000),
          })
          .parse({ minute: b.minute, day: b.day });
        for (const x of d.centers)
          if (lineOf(d, x)?.key === key) delete x.warning;
        break;
      }
      // The phone this center registered becomes everyone's.
      case "smsShare": {
        check(c.sms, "연결된 휴대폰이 없습니다.");
        check(!d.sms, "이미 전체 공통 휴대폰이 있습니다.");
        const sms = { ...c.sms, hooks: "" };
        join(d, sms.user);
        d.sms = sms;
        break;
      }
      case "disconnect": {
        const key = b.shared ? shared : c.id,
          sms = lineAt(d, key);
        if (sms) gate.unregister(smsBase, key, sms);
        health.delete(key);
        holdUntil.delete(key);
        if (b.shared) delete d.sms;
        else disconnect(c);
        break;
      }
      case "pause":
        c.paused = "관리자 긴급 중지";
        // Look at the phone at once, to call back what it has not sent yet.
        {
          const key = lineOf(d, c)?.key;
          if (key) health.set(key, { ...health.get(key), checked: 0 });
        }
        break;
      case "resume":
        delete c.warning;
        delete c.paused;
        c.failures = 0;
        break;
      case "retry": {
        const j = get(
          d.jobs.filter((j) => j.center === c.id),
          b.job,
        );
        check(retryable(c, j) && !c.paused, "재시도할 수 없는 문자입니다.");
        if (j.kind === "희망일")
          check(
            !d.jobs.some(
              (q) =>
                q.center === c.id &&
                q.phone === j.phone &&
                q.kind === j.kind &&
                ["queued", "sending"].includes(q.status),
            ),
            "이미 대기하거나 발송 중인 조사입니다.",
          );
        j.status = "queued";
        break;
      }
      case "rate":
        c.rateHistory ??= [];
        c.rateHistory.unshift({
          rate: c.rate,
          at: Date.now(),
          actor: req.user.name,
        });
        c.rate = rates.parse(b);
        check(
          c.rate.wage === "daily" ? c.rate.daily > 0 : c.rate.hourly > 0,
          c.rate.wage === "daily"
            ? "일급을 입력하세요."
            : "기준 시급을 입력하세요.",
        );
        break;
      case "renameCenter": {
        const name = str.parse(b.name);
        check(
          !d.centers.some((x) => x !== c && x.name === name),
          "이미 등록된 센터 이름입니다.",
        );
        check(name !== c.name, "현재 이름과 같습니다.");
        c.nameLog ??= [];
        c.nameLog.unshift({
          name: c.name,
          at: Date.now(),
          actor: req.user.name,
        });
        c.name = name;
        break;
      }
      case "removeCenter": {
        limit("reauth:" + req.user.name, 8);
        if (!matches(req.user, b.password)) {
          audit(req.user.name, "reauth-failed", c.id);
          return res.status(403).json({ error: "재인증에 실패했습니다." });
        }
        check(b.confirm === c.name, "삭제할 센터 이름을 정확히 입력하세요.");
        // Labor records must be kept for 3 years, so only an emptied center goes.
        const left = [
          c.workers.length && "직원 " + c.workers.length + "명",
          // Shifts with nobody ever assigned hold no labor records.
          c.shifts.filter((x) => x.people.length).length &&
            "배정 기록이 있는 근무조 " +
              c.shifts.filter((x) => x.people.length).length +
              "건",
          (c.invoices?.length || 0) && "청구서 " + c.invoices.length + "건",
          store.accounts().filter((u) => u.center === c.id).length &&
            "관리자 계정 " +
              store.accounts().filter((u) => u.center === c.id).length +
              "개",
          d.jobs.some(
            (j) =>
              j.center === c.id && ["queued", "sending"].includes(j.status),
          ) && "대기 중인 문자",
        ].filter(Boolean);
        check(
          !left.length,
          "센터에 남은 자료가 있어 삭제할 수 없습니다 · " +
            left.join(", ") +
            ". 근로계약·임금 기록은 3년 보존 대상이므로 보관 기한이 지난 직원을 [보관·파기]로 정리하고, 관리자 계정은 다른 센터로 옮기거나 삭제한 뒤 다시 시도하세요.",
        );
        if (c.sms) gate.unregister(smsBase, c.id, c.sms);
        d.centers = d.centers.filter((x) => x !== c);
        d.jobs = d.jobs.filter((j) => j.center !== c.id);
        break;
      }
      case "importWorkers": {
        const result = importRows(true);
        return result && res.json(result);
      }
      case "importShifts":
        return res.json(importRows(false));
      case "retention":
      case "purge": {
        const w = person();
        check((w.revision || 0) === b.revision, "직원 정보를 다시 확인하세요.");
        if (op === "retention") {
          w.retainUntil = z.iso.date().parse(b.date);
          w.revision = b.revision + 1;
        } else {
          check(
            b.confirm === w.name && b.approved === true,
            "이름과 파기 승인을 확인하세요.",
          );
          purge(d, c, w);
        }
        break;
      }
      case "reminder": {
        const s = schedule();
        const start = Date.parse(s.date + "T" + s.start + ":00+09:00");
        const at =
          b.at === null
            ? null
            : Date.parse(
                z.iso.datetime({ local: true, precision: -1 }).parse(b.at) +
                  ":00+09:00",
              );
        check(
          at === null || (s.count > 0 && at > Date.now() && at < start),
          "현재 시각 이후, 출근 전으로 예약하세요.",
        );
        check(
          (s.notifyAt ?? null) === b.previous,
          "예약이 변경되었습니다. 다시 확인하세요.",
        );
        const old = d.jobs.filter(
          (j) =>
            j.center === c.id && j.shift === s.id && j.kind === "출근 알림",
        );
        check(
          !at || !old.some((j) => j.at || j.attempts?.length),
          "이미 발송을 시도한 근무조입니다.",
        );
        for (const j of old)
          if (j.status === "queued") {
            j.status = "cancelled";
            j.body = "";
          }
        s.notifyAt = at;
        if (at)
          for (const a of s.people)
            if (a.status === "확정")
              scheduleReminder(d, c, s, get(c.workers, a.id));
        break;
      }
      case "inspect": {
        const w = person();
        audit(
          req.user.name,
          b.card === true ? "card-view" : "profile-view",
          c.id,
          w.id,
        );
        return res.json({});
      }
      case "verifyIdentity": {
        const w = person();
        check(
          b.revision === (w.revision || 0) &&
            b.confirmed === true &&
            w.identityLog?.at(-1)?.type !== "verified",
          "이미 확인했거나 등록 정보가 바뀌었습니다. 인사카드를 다시 확인하세요.",
        );
        w.identityLog ??= [];
        w.identityLog.push({
          type: "verified",
          actor: req.user.name,
          at: Date.now(),
        });
        w.revision = b.revision + 1;
        break;
      }
      case "profile": {
        saveProfile(d, c, person(), b, req.user.name);
        break;
      }
      case "eligibility": {
        saveEligibility(d, c, person(), b, req.user.name);
        break;
      }
      case "criteria": {
        const s = schedule();
        check(shiftEnd(s) > Date.now(), "이미 종료된 근무입니다.");
        setCriteria(s, b, req.user.name);
        break;
      }
      case "saveBank":
      case "removeBank": {
        const w = person();
        if (!reauth()) return;
        check(
          b.confirmed === true && (w.revision || 0) === b.revision,
          "직원 정보와 본인 계좌 확인 여부를 다시 확인하세요.",
        );
        if (op === "removeBank") {
          check(w.payAccount, "등록한 계좌가 없습니다.");
          delete w.payAccount;
        } else {
          check(b.account === b.repeat, "계좌번호가 일치하지 않습니다.");
          setBank(w, b);
        }
        w.revision = b.revision + 1;
        break;
      }
      case "saveResident":
      case "removeResident":
      case "revealResident": {
        const w = person();
        if (!reauth()) return;
        if (op === "revealResident") {
          check(w.resident, "등록한 주민등록번호가 없습니다.");
          const number = store.openResident(w);
          audit(req.user.name, op, c.id, w.id);
          return res.json({
            resident: number.slice(0, 6) + "-" + number.slice(6),
          });
        }
        check(
          b.confirmed === true && (w.revision || 0) === b.revision,
          "수정된 정보입니다. 다시 확인하세요.",
        );
        if (op === "saveResident") setResident(w, residentInfo(b.resident));
        else {
          check(w.resident, "등록한 주민등록번호가 없습니다.");
          delete w.resident;
        }
        w.revision = b.revision + 1;
        break;
      }
      case "editWorker": {
        const w = person();
        check(
          (w.revision || 0) === b.revision,
          "수정된 정보입니다. 다시 확인하세요.",
        );
        const profile = worker
          .pick({
            name: true,
            age: true,
            gender: true,
            memo: true,
          })
          .parse(b);
        const phone = b.phone ? worker.shape.phone.parse(b.phone) : w.phone;
        if (phone !== w.phone) {
          check(
            req.user.center === null && b.verified === true,
            "총괄 관리자의 본인 확인이 필요합니다.",
          );
          check(
            !d.workers.some((x) => x.id !== w.id && x.phone === phone),
            "이미 다른 직원이 쓰는 번호입니다.",
          );
          check(
            !d.jobs.some(
              (j) =>
                j.center === c.id &&
                j.phone === w.phone &&
                j.status === "sending",
            ),
            "발송 처리 중입니다.",
          );
          check(
            !c.shifts.some((s) =>
              s.people.some((a) => a.id === w.id && a.status === "요청"),
            ),
            "출근 요청 응답 대기 중입니다.",
          );
          for (const s of c.shifts)
            if (s.people.some((a) => a.id === w.id && reserved(a)))
              check(
                !blockedPhones(s).has(phone),
                "변경할 번호의 다른 근무와 시간이 겹칩니다.",
              );
          for (const j of d.jobs)
            if (
              j.center === c.id &&
              j.phone === w.phone &&
              ["queued", "failed"].includes(j.status)
            ) {
              j.status = "cancelled";
              j.body = "";
            }
          delete w.links;
        }
        if (profile.name !== w.name)
          check(
            !c.shifts.some((s) =>
              s.people.some((a) => a.id === w.id && (a.contract || a.closed)),
            ),
            "계약 또는 마감 이력이 있는 이름은 변경할 수 없습니다.",
          );
        if (phone !== w.phone || profile.name !== w.name) {
          if (w.payAccount) w.payAccount.disabled = true;
          w.identityLog ??= [];
          w.identityLog.push({
            type:
              phone !== w.phone
                ? profile.name !== w.name
                  ? "both"
                  : "phone"
                : "name",
            actor: req.user.name,
            at: Date.now(),
          });
        }
        Object.assign(w, profile, { phone, revision: b.revision + 1 });
        break;
      }
      case "worker": {
        const x = worker.parse(b);
        check(
          !c.workers.some((w) => w.phone === x.phone),
          "이 센터에 이미 등록된 번호입니다.",
        );
        const known = sameperson(x);
        const extra = extras({
          name: x.name,
          resident: b.resident,
          bank: b.bank,
          account: b.account,
        });
        const secret = !!(extra.resident || extra.bank);
        check(
          !secret || permitted(req.user, "saveBank", c.id),
          "주민등록번호와 급여 계좌는 총괄 관리자와 센터장만 등록할 수 있습니다.",
        );
        if (known) {
          response.skipped = secret;
          // Same name and number at another center: one person, now also here.
          c.workers.push(known);
          response.linked = known.id;
        } else {
          const w = { ...x, id: id(), days: {} };
          if (extra.resident) setResident(w, extra.resident);
          if (extra.bank) setBank(w, extra.bank);
          c.workers.push(w);
        }
        break;
      }
      case "linkWorker": {
        const w = get(d.workers, b.worker);
        check(!c.workers.includes(w), "이미 이 센터에 등록된 직원입니다.");
        c.workers.push(w);
        break;
      }
      case "unlinkWorker": {
        const w = person();
        check(
          w.centers.length > 1,
          "이 센터에만 등록된 직원입니다. 정리하려면 [보관·파기]를 사용하세요.",
        );
        check(
          !c.shifts.some((x) => x.people.some((a) => a.id === w.id)) &&
            !d.jobs.some(
              (j) =>
                j.center === c.id &&
                j.phone === w.phone &&
                ["queued", "sending"].includes(j.status),
            ),
          "이 센터의 배정·문자 기록이 있어 제외할 수 없습니다. 기록은 3년 보존 대상입니다.",
        );
        c.workers = c.workers.filter((x) => x !== w);
        break;
      }
      case "mergeWorker": {
        // Two records of one person registered separately at two centers.
        const keep = person(),
          other = get(d.workers, b.other);
        check(keep !== other, "같은 직원입니다.");
        check(
          keep.phone === other.phone && keep.name === other.name,
          "이름과 연락처가 같은 기록만 합칠 수 있습니다.",
        );
        check(b.confirm === keep.name, "합칠 직원 이름을 입력하세요.");
        for (const center of d.centers) {
          for (const x of center.shifts) {
            for (const a of x.people) if (a.id === other.id) a.id = keep.id;
            if (x.standby)
              x.standby = [
                ...new Set(
                  x.standby.map((i) => (i === other.id ? keep.id : i)),
                ),
              ];
          }
          if (center.workers.includes(other)) {
            center.workers = center.workers.filter((x) => x !== other);
            if (!center.workers.includes(keep)) center.workers.push(keep);
          }
        }
        for (const j of d.jobs) if (j.worker === other.id) j.worker = keep.id;
        for (const x of d.centers)
          for (const m of x.inbox || [])
            if (m.worker === other.id) m.worker = keep.id;
        for (const k of ["identity", "eligibility", "profile"])
          if (!keep[k] && other[k]) keep[k] = other[k];
        // Both are sealed for one worker id, so seal them again for this one.
        if (!keep.payAccount && other.payAccount) {
          const p = other.payAccount;
          keep.payAccount = {
            ...p,
            cipher: store.lockBank(
              p.center ?? c.id,
              keep.id,
              p.id,
              store.openBank(c.id, other),
            ),
          };
        }
        if (!keep.resident && other.resident)
          keep.resident = {
            ...other.resident,
            cipher: store.lockResident(
              keep.id,
              other.resident.id,
              store.openResident(other),
            ),
          };
        keep.days = { ...other.days, ...keep.days };
        keep.revision = (keep.revision || 0) + 1;
        break;
      }
      case "availability":
        person().days = parseDays(b.days, person().days);
        break;
      case "template": {
        const kind = z.enum(kinds).parse(b.kind);
        const value = z.string().trim().max(120).parse(b.value);
        renderNote(kind, value, c.name, {
          date: day(),
          start: "09:00",
          site: "현장",
        });
        c.templates ??= {};
        check(
          (c.templates[kind]?.version || 0) === b.version,
          "문구가 변경되었습니다. 다시 확인하세요.",
        );
        c.templates[kind] = {
          value,
          version: b.version + 1,
          by: req.user.name,
          at: Date.now(),
        };
        response.id = kind;
        break;
      }
      case "cancelBatch": {
        const jobs = d.jobs.filter(
          (j) =>
            j.center === c.id &&
            j.batch &&
            j.batch === b.batch &&
            j.status === "queued",
        );
        check(jobs.length, "취소할 대기 문자가 없습니다.");
        for (const j of jobs) {
          j.status = "cancelled";
          j.body = "";
          delete j.surveyDigest;
        }
        response = { id: b.batch, count: jobs.length };
        break;
      }
      case "survey":
      case "surveyBatch": {
        const bulk = op === "surveyBatch";
        const ids = z
          .array(str)
          .min(1)
          .max(100)
          .parse(bulk ? b.workers : [b.worker]);
        check(ids.length === new Set(ids).size, "명단이 중복됩니다.");
        const now = Date.now();
        const at =
          bulk && b.at !== null
            ? Date.parse(
                z.iso.datetime({ local: true, precision: -1 }).parse(b.at) +
                  ":00+09:00",
              )
            : null;
        if (at !== null)
          check(
            at > now && at <= now + 7 * 86400000,
            "7일 이내 미래 시각으로 예약하세요.",
          );
        const batch = bulk ? id() : undefined;
        const revisions = bulk
          ? z
              .array(z.number().int().nonnegative())
              .length(ids.length)
              .parse(b.revisions)
          : [];
        if (bulk)
          check(
            (c.templates?.["희망일"]?.version || 0) === b.version,
            "희망일 문구가 변경되었습니다. 다시 확인하세요.",
          );
        const seen = new Set(
          d.jobs
            .filter(
              (j) =>
                j.center === c.id &&
                j.kind === "희망일" &&
                (["queued", "sending"].includes(j.status) ||
                  (["sent", "unknown"].includes(j.status) &&
                    (j.at || j.created) > now - 600000)),
            )
            .map((j) => j.phone),
        );
        for (const [index, key] of ids.entries()) {
          const w = get(c.workers, key);
          if (bulk)
            check(
              revisions[index] === (w.revision || 0),
              "대상자 정보가 변경되었습니다. 명단을 다시 확인하세요.",
            );
          check(
            !seen.has(w.phone),
            "대기·처리 중이거나 최근 10분 내 발송한 조사 대상이 있습니다.",
          );
          seen.add(w.phone);
          if (bulk)
            check(
              w.preference !== "비희망",
              "재근무 비희망 대상은 제외하세요.",
            );
          const token = bulk ? id() : null;
          const url = bulk ? origin + "/#" + token : link(w);
          enqueue(
            d,
            c,
            w,
            "희망일",
            "[" + c.name + "] 향후 14일 출근 가능일을 입력해 주세요. " + url,
            (at || now) + 86400000,
          );
          if (bulk)
            Object.assign(d.jobs[0], {
              worker: key,
              batch,
              sendAt: at,
              surveyDigest: hash(token),
            });
        }
        if (bulk) response = { id: batch, count: ids.length };
        break;
      }
      case "saveForm":
      case "removeForm": {
        const forms = (c.contractForms ??= []);
        const old = b.formId ? get(forms, str.parse(b.formId)) : null;
        check(
          b.version === (old?.version ?? 0) && b.approved === true,
          "양식이 변경되었습니다. 다시 불러오세요.",
        );
        if (op === "removeForm") {
          check(old, "삭제할 양식을 선택하세요.");
          forms.splice(forms.indexOf(old), 1);
          if (c.contractDefaults?.defaultForm === old.id)
            c.contractDefaults.defaultForm = "";
          response.formId = old.id;
        } else {
          const name = str.max(50).parse(b.name);
          check(
            !forms.some((f) => f !== old && f.name === name),
            "이미 등록한 양식 이름입니다.",
          );
          check(old || forms.length < 50, "센터별 양식은 최대 50개입니다.");
          const fields = contractForm.parse(b.fields);
          pay(fields, fields);
          let layout;
          if (b.layout) {
            const config = z
              .object({
                source: z.string().optional(),
                pages: z
                  .array(z.string().max(1800000))
                  .min(1)
                  .max(3)
                  .optional(),
                slots: z
                  .array(
                    z.strictObject({
                      kind: z.enum(Object.keys(slots)),
                      page: z.int().min(0).max(2),
                      x: z.int().min(0),
                      y: z.int().min(0),
                      size: z.int().min(12).max(44),
                      width: z.int().min(80).max(800),
                    }),
                  )
                  .min(2)
                  .max(40),
              })
              .parse(b.layout);
            const original = forms.find(
              (f) => f.layout && f.layout.id === config.source,
            )?.layout;
            check(
              config.pages || original,
              "원본 양식이 바뀌었습니다. 다시 불러오세요.",
            );
            const pages =
              config.pages?.map(paperImage) ?? store.paper(original);
            for (const kind of ["worker", "mark"])
              check(
                config.slots.some((x) => x.kind === kind),
                "근로자 성명과 손서명을 배치하세요.",
              );
            for (const slot of config.slots) {
              const { w, h } = boxSize(slot);
              check(
                slot.page < pages.length &&
                  slot.x + w <= 1000 &&
                  slot.y + h <= 1415,
                "양식 범위를 벗어난 항목입니다.",
              );
            }
            check(
              pages.join("").length <= 1800000,
              "변환 용량을 초과했습니다.",
            );
            layout = store.savePaper(c.id, pages, config.slots);
          }
          const item = {
            layout,
            id: old?.id ?? id(),
            name,
            version: b.version + 1,
            fields,
            by: req.user.name,
            at: Date.now(),
          };
          if (old) forms[forms.indexOf(old)] = item;
          else forms.unshift(item);
          response = { formId: item.id, layout };
        }
        break;
      }
      case "contractDefaults": {
        // Center contract defaults: filled into every new shift's contract,
        // unless a saved form is chosen. A default form overrides them.
        const old = c.contractDefaults;
        check(
          b.version === (old?.version || 0),
          "다른 사용자가 먼저 수정했습니다. 다시 불러오세요.",
        );
        const text = z.string().trim().max(240);
        const keys = ["employer", "signer", ...Object.keys(fullLabels)];
        const fields = Object.fromEntries(
          keys.map((k) => [k, text.parse(b.fields?.[k] ?? "")]),
        );
        const defaultForm = z.string().parse(b.defaultForm ?? "");
        check(
          !defaultForm ||
            (c.contractForms || []).some((f) => f.id === defaultForm),
          "기본 계약 양식을 다시 선택하세요.",
        );
        c.contractDefaults = {
          fields,
          defaultForm,
          version: (old?.version || 0) + 1,
          by: req.user.name,
          at: Date.now(),
        };
        break;
      }
      case "shift": {
        const s = newShift.parse(b);
        if (b.layout) {
          const form = get(c.contractForms || [], b.formId);
          check(
            form.layout &&
              form.layout.id === b.layout.id &&
              form.version === b.formVersion,
            "회사 양식이 변경되었습니다. 다시 불러오세요.",
          );
          s.layout = form.layout;
        }
        // The owner's standard clauses apply automatically when the owner
        // allowed it and the employer and signer match.
        const t = c.contractTemplate;
        if (t?.auto && t.employer === s.employer && t.signer === s.signer) {
          check(
            b.templateVersion === t.version,
            "표준 특약이 바뀌었습니다. 미리보기를 다시 확인하세요.",
          );
          s.contractTemplate = { ...t };
        }
        requireContract(s);
        const shiftId = id();
        c.shifts.unshift({
          ...s,
          approval: { by: req.user.name, at: Date.now() },
          id: shiftId,
          people: [],
        });
        if (s.contractTemplate)
          record(c.shifts[0], req.user.name, "표준 특약 적용", {
            version: t.version,
            auto: true,
          });
        response.id = shiftId;
        break;
      }
      // 고정 근무: terms of an existing shift, kept for making new ones.
      case "savePreset":
      case "removePreset": {
        const list = (c.presets ??= []);
        const old = b.preset ? get(list, str.parse(b.preset)) : null;
        check(
          b.version === (old?.version || 0),
          "고정 근무가 변경되었습니다. 창을 다시 열어 주세요.",
        );
        if (op === "removePreset") {
          check(old);
          list.splice(list.indexOf(old), 1);
          break;
        }
        const { days, count } = z
          .object({
            days: z.array(z.int().min(0).max(6)).max(7),
            count: z.int().min(1).max(500),
          })
          .parse(b);
        check(new Set(days).size === days.length, "요일이 중복됩니다.");
        let terms = old?.terms;
        if (b.shift) {
          const src = schedule();
          check(
            b.shiftVersion === rosterVersion(src) && canRepeat(src),
            "원래 근무조를 다시 확인하세요.",
          );
          terms = structuredClone(termsOf(src));
        }
        check(terms, "고정할 근무를 고르세요.");
        check(
          !list.some(
            (p) =>
              p !== old &&
              sameSlot(
                { ...p.terms, date: "", count: 1 },
                { ...terms, date: "" },
              ),
          ),
          "같은 현장과 시작 시각의 고정 근무가 이미 있습니다.",
        );
        check(old || list.length < 20, "고정 근무는 최대 20개입니다.");
        const sorted = [...days].sort();
        const item = {
          id: old?.id || id(),
          version: b.version + 1,
          days: sorted,
          count,
          terms,
          // New weekdays have to be looked at again.
          reviewed:
            old && String(old.days) === String(sorted) ? old.reviewed : "",
          by: req.user.name,
          at: Date.now(),
        };
        if (old) list[list.indexOf(old)] = item;
        else list.push(item);
        break;
      }
      // Every chosen day of every preset at once, or nothing.
      case "createShifts": {
        check(b.approved === true, "계약 내용을 확인하고 승인하세요.");
        const { presets, items } = z
          .object({
            presets: z
              .array(z.object({ id: str, version: z.int() }))
              .min(1)
              .max(20),
            items: z
              .array(
                z.object({
                  preset: str,
                  date: z.iso.date(),
                  count: z.int().min(1).max(500),
                  holiday: z.boolean(),
                }),
              )
              .max(20 * span),
          })
          .parse(b);
        const chosen = presets.map((x) => {
          const p = get(c.presets || [], x.id);
          check(
            p.version === x.version,
            "고정 근무가 변경되었습니다. 창을 다시 열어 주세요.",
          );
          return p;
        });
        const t = c.contractTemplate?.auto ? c.contractTemplate : null;
        check(
          (b.templateVersion || 0) === (t?.version || 0),
          "표준 특약이 바뀌었습니다. 창을 다시 열어 확인하세요.",
        );
        response.ids = [];
        for (const x of [...items].sort((p, q) =>
          p.date.localeCompare(q.date),
        )) {
          const copy = shiftFrom(get(chosen, x.preset), x, t);
          check(
            x.date < day(span) && shiftEnd(copy) > Date.now(),
            "앞으로 2주 안의 날짜를 고르세요.",
          );
          check(
            !c.shifts.some((y) => sameSlot(y, copy)),
            x.date + " " + copy.site + " 근무조가 이미 있습니다.",
          );
          response.ids.push(
            register(copy, "고정 근무로 등록", { preset: x.preset }),
          );
        }
        for (const p of chosen) p.reviewed = day(span - 1);
        break;
      }
      // The same shift on other days: terms are copied, checked and approved
      // again; nobody is assigned and nothing is sent.
      case "copyShift": {
        const src = schedule();
        check(b.approved === true, "계약 내용을 확인하고 승인하세요.");
        check(
          b.version === rosterVersion(src),
          "원래 근무조가 변경되었습니다. 창을 다시 열어 주세요.",
        );
        check(
          canRepeat(src),
          "계약 조건이 없는 이전 근무조는 복사할 수 없습니다.",
        );
        const dates = z.array(z.iso.date()).min(1).max(14).parse(b.dates);
        check(new Set(dates).size === dates.length, "날짜가 중복됩니다.");
        const { count, holiday } = z
          .object({
            count: z.number().int().min(1).max(500),
            holiday: z.boolean(),
          })
          .parse(b);
        const t = c.contractTemplate?.auto ? c.contractTemplate : null;
        response.ids = [];
        for (const date of [...dates].sort()) {
          const copy = repeated(src, { date, count, holiday }, t);
          check(
            date <= day(14) && shiftEnd(copy) > Date.now(),
            "앞으로 2주 안의 날짜를 고르세요.",
          );
          check(
            !c.shifts.some((x) => sameSlot(x, copy)),
            date + "에 같은 근무조가 이미 있습니다.",
          );
          check(
            (b.templateVersion || 0) === (copy.contractTemplate?.version || 0),
            "표준 특약이 바뀌었습니다. 창을 다시 열어 확인하세요.",
          );
          response.ids.push(register(copy, "근무조 복사", { from: src.date }));
        }
        // Clauses the owner applied by hand are not carried over silently.
        response.unattached =
          !!src.contractTemplate && !c.shifts[0].contractTemplate;
        break;
      }
      case "message": {
        const ids = z.array(str).min(1).max(100).parse(b.workers);
        check(ids.length === new Set(ids).size, "명단이 중복됩니다.");
        const text = z.string().trim().min(1).max(300).parse(b.text);
        check(
          !/[\u0000-\u0009\u000b-\u001f\u202a-\u202e\u2066-\u2069]|https?:\/\/|www\./i.test(
            text,
          ),
          "문자에는 링크를 넣을 수 없습니다.",
        );
        const people = ids.map((x) => get(c.workers, x));
        check(
          people.every((w) => w.phone),
          "연락처가 없는 직원이 있습니다.",
        );
        for (const w of people)
          enqueue(d, c, w, "문자", "[" + c.name + "] " + text);
        response.count = people.length;
        break;
      }
      case "readInbox": {
        const ids = z.array(z.string().max(64)).min(1).max(200).parse(b.ids);
        const by = { at: Date.now(), by: req.user.name };
        let n = 0;
        for (const x of c.inbox || [])
          if (ids.includes(x.id) && !x.read) {
            x.read = by;
            n++;
          }
        check(n > 0, "이미 확인했거나 없는 문자입니다.");
        break;
      }
      case "standby": {
        const s = schedule(),
          w = person();
        s.standby ??= [];
        const add = z.boolean().parse(b.add);
        check(add !== s.standby.includes(w.id), "예비 명단을 다시 확인하세요.");
        if (add) {
          check(
            shiftEnd(s) > Date.now() && s.count > 0,
            "종료되거나 취소된 근무입니다.",
          );
          check(
            ranked(c, s, blockedPhones(s)).some((x) => x.id === w.id),
            "배정 요건과 중복 근무를 확인하세요.",
          );
          s.standby.push(w.id);
        } else s.standby = s.standby.filter((id) => id !== w.id);
        record(s, req.user.name, add ? "예비 등록" : "예비 해제", {
          worker: w.id,
        });
        break;
      }
      case "revise": {
        const s = schedule();
        check(shiftEnd(s) > Date.now(), "이미 종료된 근무입니다.");
        check(
          b.version === rosterVersion(s),
          "배정이 변경되었습니다. 창을 다시 열어 주세요.",
        );
        const count = z.number().int().min(0).max(500).parse(b.count);
        const reason = str.parse(b.reason);
        const conditions = note.min(1).parse(b.conditions);
        const update = conditions !== s.conditions;
        const cancelled = new Set(z.array(str).max(500).parse(b.cancelled));
        const keep = new Set(z.array(str).max(500).parse(b.keep));
        const active = s.people.filter(reserved);
        check(b.approved === true, "변경 내용과 계약상 의무를 확인하세요.");
        check(
          count !== s.count || update || cancelled.size || keep.size,
          "변경할 항목을 선택하세요.",
        );
        for (const id of cancelled)
          check(
            canRelease(get(active, id)),
            "근태 또는 정산 이력이 있는 배정입니다.",
          );
        for (const id of keep)
          check(
            !cancelled.has(id) && get(active, id).withdrawal,
            "취소 요청을 확인하세요.",
          );
        check(
          // Open requests hold no seat; a full cancellation tells everybody.
          count >=
            active.filter(
              (a) => !cancelled.has(a.id) && (!count || a.status === "확정"),
            ).length,
          "감원할 인원만큼 취소 대상을 직접 선택하세요.",
        );
        if (update) {
          requireContract({ ...s, conditions });
          check(
            active.every((a) => cancelled.has(a.id) || !wageMismatch(s, a)),
            "계약서와 시간·임금 기준이 일치하지 않습니다.",
          );
          check(
            !s.contractTemplate || roleOf(req.user) === "owner",
            "표준 특약이 적용된 계약은 총괄 관리자만 변경할 수 있습니다.",
          );
          check(
            count > 0 &&
              Date.parse(s.date + "T" + s.start + ":00+09:00") > Date.now(),
            "근무 시작 전 유효한 근무조만 조건을 변경할 수 있습니다.",
          );
          check(
            !/(https?:\/\/|www\.)/i.test(conditions),
            "추가 URL은 사용할 수 없습니다.",
          );
          check(
            active.every(
              (a) =>
                cancelled.has(a.id) ||
                (canRelease(a) &&
                  !a.change &&
                  !a.correction &&
                  (!a.contract || a.contract.conditions === s.conditions)),
            ),
            "개별 변경계약 또는 근태가 있는 대상자는 별도 검토하세요.",
          );
        }
        const changes = {
          reason,
          before: s.count,
          after: count,
          cancelled: [...cancelled],
          keep: [...keep],
          messages: [],
        };
        if (update) {
          changes.oldConditions = s.conditions;
          changes.conditions = conditions;
          s.conditions = conditions;
          s.approval = { by: req.user.name, at: Date.now() };
        }
        s.count = count;
        if (!count) s.notifyAt = null;
        for (const a of active) {
          const cancel = cancelled.has(a.id);
          if (!cancel && !update && !keep.has(a.id)) continue;
          const w = get(c.workers, a.id);
          const previous = w.links?.[s.id]?.digest;
          for (const j of d.jobs) {
            if (
              j.center !== c.id ||
              j.phone !== w.phone ||
              !["queued", "failed"].includes(j.status)
            )
              continue;
            if (
              (cancel && j.shift === s.id && j.kind === "출근 알림") ||
              (previous &&
                j.body &&
                hash(j.body.split("/#").at(-1)) === previous)
            ) {
              j.status = "cancelled";
              j.body = "";
            }
          }
          let label, guide;
          if (cancel) {
            a.cancelled = { by: req.user.name, at: Date.now(), from: a.status };
            a.status = "취소";
            if (a.correction) {
              a.cancelled.correction = a.correction;
              logEvent(a, "배정 취소로 정정 검토 종료", draft(s, a));
              delete a.correction;
            }
            if (a.change) {
              a.cancelled.change = a.change;
              delete a.change;
            }
            label = "배정 취소";
            guide =
              "이번 배정은 취소되었습니다. 계약·정산 사항은 센터에 문의하세요.";
          } else if (update) {
            label = "근무조건 변경";
            if (a.contract)
              a.change = {
                conditions,
                reason: "근무조 조건 변경",
                ...s.approval,
              };
            guide =
              a.status === "요청"
                ? "변경 내용을 확인하고 기한 내 응답하세요."
                : "변경 내용을 확인하고 동의 시 서명하세요.";
          } else {
            label = "배정 유지";
            guide =
              "취소 요청 검토 후 기존 배정이 유지되었습니다. 센터에 문의하세요.";
          }
          if (keep.has(a.id) || cancel) delete a.withdrawal;
          const url = link(w, s.id);
          enqueue(
            d,
            c,
            w,
            label,
            "[" +
              c.name +
              "] " +
              s.date +
              " " +
              s.start +
              " " +
              s.site +
              " · " +
              label +
              "\n" +
              guide +
              (update && keep.has(a.id)
                ? " 취소 요청 검토 후 배정 유지."
                : "") +
              " " +
              url,
            a.status === "요청" ? a.until : undefined,
          );
          changes.messages.push({ worker: w.id, job: d.jobs[0].id, label });
          if (a.contract)
            logEvent(a, label + " 문자 등록", a.contract, d.jobs[0].id);
        }
        record(s, req.user.name, "배정 변경", changes);
        closeWhenFull(d, c, s);
        response = { count: changes.messages.length };
        break;
      }
      case "candidates": {
        const s = schedule(),
          live = shiftEnd(s) > Date.now() && s.count,
          busy = live ? blockedPhones(s) : null,
          all = d.centers.flatMap((x) => x.shifts),
          week = (w) => minorWeek(w, s, all);
        return res.json({
          candidates: live ? ranked(c, s, busy, week) : [],
          excluded: live ? excluded(c, s, busy, week) : [],
        });
      }
      case "invite": {
        const s = schedule(),
          busy = blockedPhones(s);
        requireContract(s);
        check(shiftEnd(s) > Date.now(), "이미 종료된 근무입니다.");
        const ids = z
          .array(str)
          .min(1)
          .max(100)
          .parse(b.workers ?? [b.worker]);
        check(ids.length === new Set(ids).size, "선택한 명단이 중복됩니다.");
        check(seats(s) > 0, "정원이 모두 찼습니다.");
        for (const key of ids) {
          const w = get(c.workers, key);
          check(
            !s.people.some(
              (a) => a.id === key && !["만료", "거절"].includes(a.status),
            ),
            "이미 요청한 직원입니다.",
          );
          const why =
            restriction(w, s) ||
            minorWeek(
              w,
              s,
              d.centers.flatMap((x) => x.shifts),
            );
          check(!why, w.name + " · " + why);
          check(eligible(w, s), w.name + " · 배정 요건을 다시 확인하세요.");
          check(!busy.has(w.phone), "다른 근무와 시간이 겹칩니다.");
          busy.add(w.phone);
          const until = Math.min(shiftEnd(s), Date.now() + 120 * minute);
          if (s.standby?.includes(w.id)) {
            s.standby = s.standby.filter((id) => id !== w.id);
            record(s, req.user.name, "예비 인력 출근 요청", { worker: w.id });
          }
          s.people = s.people.filter((a) => a.id !== w.id);
          s.people.push({ id: w.id, status: "요청", until });
          enqueue(
            d,
            c,
            w,
            "출근 요청",
            invitation(c.name, s, until) + " " + link(w, s.id),
            until,
            s,
          );
        }
        response = { count: ids.length };
        break;
      }
      // The worker answered by phone or in person; staff record it for them.
      case "answer": {
        const s = schedule(),
          coming = z.boolean().parse(b.coming),
          ids = z.array(str).min(1).max(100).parse(b.workers);
        check(shiftEnd(s) > Date.now(), "이미 종료된 근무입니다.");
        check(ids.length === new Set(ids).size, "선택한 명단이 중복됩니다.");
        const answered = { at: Date.now(), by: req.user.name };
        const find = (key) => s.people.find((a) => a.id === key);
        if (!coming) {
          check(
            ids.every((key) => ["요청", "만료"].includes(find(key)?.status)),
            "답변을 기다리는 직원만 기록할 수 있습니다.",
          );
          withdrawRequests(d, c, s, ids);
          for (const key of ids) {
            Object.assign(find(key), { status: "거절", answered });
            delete find(key).full;
          }
        } else {
          requireContract(s);
          check(
            seats(s) >= ids.length,
            "빈자리는 " + seats(s) + "명입니다. 인원을 확인하세요.",
          );
          check(
            ids.every((key) =>
              [undefined, "요청", "만료", "거절"].includes(find(key)?.status),
            ),
            "이미 확정되었거나 취소된 직원입니다.",
          );
          // Their own open request for this shift is not a clash.
          const people = s.people;
          s.people = people.filter((a) => !ids.includes(a.id));
          const busy = blockedPhones(s);
          s.people = people;
          const shifts = d.centers.flatMap((x) => x.shifts);
          for (const key of ids) {
            const w = get(c.workers, key);
            const why = restriction(w, s) || minorWeek(w, s, shifts);
            check(!why, w.name + " · " + why);
            check(eligible(w, s), w.name + " · 배정 요건을 다시 확인하세요.");
            check(
              !busy.has(w.phone),
              w.name + " · 다른 근무와 시간이 겹칩니다.",
            );
            busy.add(w.phone);
            withdrawRequests(d, c, s, [key]);
            if (!find(key)) s.people.push({ id: key });
            const a = find(key);
            Object.assign(a, { status: "확정", answered });
            delete a.until;
            delete a.full;
            s.standby = (s.standby || []).filter((id) => id !== key);
            confirmed(d, c, s, w, link(w, s.id));
          }
          closeWhenFull(d, c, s);
        }
        record(
          s,
          req.user.name,
          "전화·구두 답변 기록 · " + (coming ? "출근 확정" : "못 옴"),
          { workers: ids },
        );
        response = { count: ids.length };
        break;
      }
      case "absence": {
        const a = entry(),
          s = schedule();
        check(
          a.status === "확정" && !a.actual && !a.checkin && !a.closed,
          "출근 또는 정산 상태를 확인하세요.",
        );
        const absent = z.boolean().parse(b.absent);
        check(absent !== !!a.absent, "이미 처리된 상태입니다.");
        if (absent)
          check(
            Date.parse(s.date + "T" + s.start + ":00+09:00") <= Date.now(),
            "근무 시작 이후 결근을 기록하세요.",
          );
        else
          check(
            seats(s) > 0 && !blockedPhones(s).has(person().phone),
            "정원과 중복 근무를 확인하세요.",
          );
        if (absent) {
          const w = person(),
            digest = w.links?.[s.id]?.digest;
          for (const j of d.jobs)
            if (
              j.center === c.id &&
              j.phone === w.phone &&
              ["출근 요청", "출근 확정", "배정 유지", "근무조건 변경"].includes(
                j.kind,
              ) &&
              ["queued", "failed"].includes(j.status) &&
              hash(j.body.split("/#").at(-1)) === digest
            ) {
              j.status = "cancelled";
              j.body = "";
            }
        }
        a.absent = absent;
        a.absenceLog ??= [];
        a.absenceLog.push({
          absent,
          reason: str.parse(b.reason),
          at: Date.now(),
          by: req.user.name,
        });
        closeWhenFull(d, c, s);
        break;
      }
      case "qr": {
        limit("qr:" + req.user.name, 30);
        const s = schedule(),
          mode = z.enum(["in", "out"]).parse(b.mode),
          now = clock();
        check(
          canScan(s, mode, now),
          "출근은 시작 1시간 전부터 근무 종료 전까지, 퇴근은 종료 후 4시간 이내에 가능합니다.",
        );
        check(
          s.people.some(
            (a) => a.status === "확정" && !a.absent && !a.closed && !a.actual,
          ),
          "대상 근로자가 없습니다.",
        );
        for (const [key, x] of codes) if (x.until <= now) codes.delete(key);
        const token = id(),
          until = now + minute;
        codes.set(s.id + mode, { center: c.id, digest: hash(token), until });
        audit(req.user.name, "qr-" + mode, c.id, s.id);
        return res.json({ token, until });
      }
      case "checkin": {
        const a = entry();
        check(
          a.status === "확정" && !a.absent && !a.checkin && !a.actual,
          "이미 처리되었습니다.",
        );
        a.checkin = time.parse(b.start);
        a.recordedAt = Date.now();
        break;
      }
      case "attend": {
        const a = entry(),
          s = schedule();
        check(
          !a.closed && !a.absent && a.status === "확정",
          "확정 상태와 마감 여부를 확인하세요.",
        );
        const actual = withOut(hours.extend({ out: note.optional() }).parse(b));
        const previous = a.pay;
        check(
          (a.qrOut || a.qrIn || 0) === (b.punchRevision ?? 0),
          "출퇴근 기록이 바뀌었습니다. 다시 확인하세요.",
        );
        check(
          !a.timeRequest || b.request === a.timeRequest.id,
          "근로자의 근태 정정 요청이 있습니다. 근태 입력에서 확인하세요.",
        );
        // Hours outside the plan are paid only when someone vouches for them.
        const more = beyond(s, actual),
          extra = more.early + more.over;
        check(
          !extra || b.extra === true,
          "예정 시간보다 " +
            extra +
            "분 많습니다. 실제로 일한 시간이면 추가 인정을 확인하세요.",
        );
        const { grace } = rulesOf(c),
          plan = recognized(s, a, grace);
        const reason =
          previous || needsReason(s, a, actual, grace)
            ? str.parse(b.reason)
            : extra
              ? "추가 근무 " + extra + "분 인정"
              : plan.early + plan.over > 0
                ? "예정 시각 기준 인정"
                : "최초 근태 입력";
        if (a.review) a.needsReview = true;
        a.pay = settle(s, actual, a.review);
        a.actual = actual;
        // What was recorded on site stays; `actual` holds what is paid.
        a.checkin ??= actual.start;
        a.history ??= [];
        a.history.push({ actual, at: Date.now(), actor: req.user.name });
        a.changes ??= [];
        a.changes.push({
          reason,
          at: Date.now(),
          actor: req.user.name,
          before: previous,
          after: a.pay,
          actual,
          ...(extra ? { extra } : {}),
        });
        if (a.timeRequest) answerTime(a, "반영", "");
        break;
      }
      case "rejectTime": {
        const a = entry();
        check(
          a.timeRequest && a.timeRequest.id === b.request && !a.closed,
          "정정 요청 상태를 다시 확인하세요.",
        );
        answerTime(a, "반려", str.parse(b.reply));
        break;
      }
      case "nudge": {
        const s = schedule(),
          a = entry(),
          now = Date.now();
        check(
          nudgeEligible(c, {
            shift: s.id,
            worker: a.id,
            phone: person().phone,
          }) &&
            Date.parse(s.date + "T" + s.start + ":00+09:00") <= now &&
            now < shiftEnd(s),
          "근무 시간 중 출근 기록이 없는 사람에게만 보낼 수 있습니다.",
        );
        check(
          !(a.nudgedAt > now - 10 * minute),
          "10분 안에 이미 보냈습니다. 잠시 후 다시 보내세요.",
        );
        nudge(d, c, s, a, Math.min(shiftEnd(s), now + 60 * minute));
        break;
      }
      case "attendanceRules": {
        const old = rulesOf(c);
        check(
          old.version === b.version,
          "설정이 바뀌었습니다. 다시 확인하세요.",
        );
        c.attendanceRules = {
          grace: z.number().int().min(0).max(30).parse(b.grace),
          nudge: z.boolean().parse(b.nudge),
          after: z.number().int().min(5).max(50).parse(b.after),
          version: old.version + 1,
          by: req.user.name,
          at: Date.now(),
        };
        break;
      }
      case "client":
        response.id = contractRate(c, b, req.user.name);
        break;
      case "invoice":
        response.id = issueInvoice(c, b, req.user.name);
        break;
      case "receipt":
        response.id = receive(c, b, req.user.name);
        break;
      case "invoicePdf": {
        limit("invoicePdf" + req.user.name, 5);
        const inv = get(c.invoices || [], b.invoice);
        audit(req.user.name, "invoice-pdf", c.id, inv.id);
        const bytes = await invoicePdf(inv);
        return res
          .attachment("invoice-" + inv.id + ".pdf")
          .type("application/pdf")
          .send(bytes);
      }
      case "billing": {
        const s = schedule();
        c.billing ??= {};
        const old = c.billing[s.id];
        check(
          (old?.revision || 0) === b.revision,
          "매출 정보가 바뀌었습니다. 다시 확인하세요.",
        );
        const amount = z.number().int().min(0).max(1000000000);
        if (b.auto === true) check(price(c, s), "적용할 단가가 없습니다.");
        c.billing[s.id] = {
          ...(b.auto === true ? {} : { revenue: amount.parse(b.revenue) }),
          expenses: amount.parse(b.expenses),
          revision: b.revision + 1,
          by: req.user.name,
          at: Date.now(),
        };
        break;
      }
      case "adjust": {
        const a = entry(),
          s = schedule();
        check(
          a.pay && !a.closed && b.revision === (a.changes?.length || 0),
          "변경된 정산입니다. 다시 확인하세요.",
        );
        const review = z
          .object({
            average: z.number().int().min(0).max(10080),
            eligible: z.boolean(),
            adjustment: z.number().int().min(-10000000).max(10000000),
            deduction: cash,
            statutory: statutory.optional(),
            detail: note,
            reason: str,
          })
          .parse(b);
        check(
          !review.deduction || review.detail,
          "공제 항목과 금액을 입력하세요.",
        );
        if (review.eligible) {
          check(review.average >= 900, "주 평균 15시간 기준을 확인하세요.");
          const info = weekInfo(everywhere(), s, a.id);
          check(!info.assigned, "이번 주 주휴수당이 이미 반영되었습니다.");
          check(!info.missing, "이번 주의 확정된 근태를 먼저 입력하세요.");
        }
        checkDaily(d, c, s, a, review);
        const next = settle(s, a.actual, review);
        a.changes ??= [];
        a.changes.push({
          at: Date.now(),
          actor: req.user.name,
          reason: review.reason,
          before: a.pay,
          after: next,
          review,
        });
        delete a.needsReview;
        a.review = review;
        a.pay = next;
        break;
      }
      case "close": {
        const a = entry();
        check(
          a.pay &&
            !a.closed &&
            !a.needsReview &&
            b.revision === (a.changes?.length || 0),
          "정산 상태를 다시 확인하세요.",
        );
        check(
          !a.timeRequest,
          "근로자의 근태 정정 요청을 먼저 처리하세요. 정산 상태가 바뀝니다.",
        );
        check(
          !wageMismatch(schedule(), a),
          "서명본의 시간·임금 기준과 정산 설정이 다릅니다.",
        );
        check(!payError(schedule(), a), "급여 재계산 결과를 확인하세요.");
        checkDaily(d, c, schedule(), a, a.review);
        if (a.pay.weekly) {
          const info = weekInfo(everywhere(), schedule(), a.id);
          check(!info.missing && !info.assigned, "주휴수당을 다시 확인하세요.");
        }
        a.closed = Date.now();
        a.closedBy = req.user.name;
        break;
      }
      case "paid": {
        const a = entry();
        check(a.closed && !a.paid && a.pay, "마감 및 지급 상태를 확인하세요.");
        check(!payError(schedule(), a), "급여 재계산 결과를 확인하세요.");
        const date = z.iso.date().parse(b.date);
        check(date <= day(), "미래 날짜로 지급 완료 처리할 수 없습니다.");
        check(
          b.amount === (a.pay.net ?? a.pay.total),
          "실제 지급 금액을 확인하세요.",
        );
        a.paid = {
          date,
          amount: b.amount,
          actor: req.user.name,
          at: Date.now(),
        };
        // 임금명세서 교부: text the worker a fresh link to this shift, where
        // the closed payslip PDF is available after phone verification.
        if (b.notify === true) {
          const s = schedule(),
            w = person();
          enqueue(
            d,
            c,
            w,
            "임금명세서",
            "[" +
              c.name +
              "] " +
              s.date +
              " " +
              s.site +
              " 임금명세서 · 지급액 " +
              won(b.amount) +
              " · 본인 인증 후 확인하세요. " +
              link(w, s.id),
            Date.now() + 7 * 1440 * minute,
          );
          a.slip ??= {};
          a.slip.sent = { at: Date.now(), job: d.jobs[0].id };
        }
        break;
      }
      case "payslip":
        return payslip(d, res, req.user.name, c, schedule(), person(), entry());
      case "manual":
      case "cancel": {
        const j = get(
          d.jobs.filter((j) => j.center === c.id),
          b.job,
        );
        check(j.kind !== "인증", "인증 문자는 발송폰 전용입니다.");
        check(j.status === "queued", "대기 중인 문자만 처리할 수 있습니다.");
        if (op === "manual") {
          issue(
            c,
            d.jobs.filter((q) => q.center === c.id),
            j,
            Date.now(),
            limitsOf(lineOf(d, c)),
          );
          response = { phone: j.phone, body: j.body };
        }
        j.body = "";
        j.status = op === "manual" ? "unknown" : "cancelled";
        break;
      }
      default:
        throw Error("지원하지 않는 작업입니다.");
    }
    audit(
      req.user.name,
      op,
      c.id,
      op === "invite"
        ? { shift: b.shift, workers: b.workers ?? [b.worker] }
        : response.formId || response.id || b.worker || b.job || b.shift,
    );
    save(d);
    res.json(response);
  });
  function parseDays(days, old) {
    const dates = Array.from({ length: 14 }, (_, i) => day(i));
    return {
      ...old,
      ...Object.fromEntries(
        dates.map((d) => [
          d,
          z
            .string()
            .refine((v) => willing(v) || v === "미정" || v === "불가")
            .parse(days[d] ?? "미정"),
        ]),
      ),
    };
  }
  // At-a-glance card above the full contract.
  function briefOf(s) {
    let total = null;
    try {
      total = pay(s, s).total;
    } catch {}
    return {
      date: s.date,
      start: s.start,
      end: s.end,
      site: s.site,
      operator: s.operator || "",
      total,
    };
  }
  const rendering = new Set();
  app.post("/portal/:op", (req, res) => portal(req, res));
  async function portal(req, res, rendered) {
    const d = clean(),
      b = req.body,
      op = req.params.op;
    check(typeof b.link === "string" && b.link.length === 48, "링크 오류");
    const digest = hash(b.link);
    const scopeOf = (w) =>
      Object.entries(w.links || {}).find(
        ([, v]) => v.digest === digest && v.expires > Date.now(),
      )?.[0];
    const w = d.workers.find(scopeOf);
    check(w, "링크가 만료되었습니다.");
    const key = scopeOf(w),
      access = w.links[key],
      survey = key === "survey" || key.startsWith("survey:"),
      scope = survey ? "survey" : key;
    // Legacy "survey" keys predate shared workers and had a single center.
    const c = survey
      ? key === "survey"
        ? d.centers.find((x) => x.workers.includes(w))
        : d.centers.find((x) => x.id === key.slice(7))
      : d.centers.find((x) => x.shifts.some((s) => s.id === key));
    check(c && c.workers.includes(w), "링크가 만료되었습니다.");
    if (scope !== "survey") {
      const entry = get(get(c.shifts, scope).people, w.id);
      check(
        !(entry.status === "만료" && entry.full),
        "정원이 모두 차서 모집이 끝났습니다. 다음 근무 때 다시 연락드리겠습니다.",
      );
      if (entry.contract)
        check(
          !needsIdentityCheck(w),
          "정보 변경 후 대면 재확인이 필요합니다. 센터에 문의하세요.",
        );
      check(
        ["확정", "요청", "취소"].includes(entry.status),
        "종료된 근무 요청입니다.",
      );
    }
    // Whether somebody can come is asked and answered with the personal link
    // alone. It shows no more than the text itself plus the shift's general
    // terms; the contract, records and pay stay behind the phone check.
    const glance = () => {
      if (scope === "survey") return { center: c.name, survey: true };
      const s = get(c.shifts, scope),
        a = get(s.people, w.id),
        status = a.absent ? "결근" : a.status;
      return {
        center: c.name,
        name: w.name[0] + "○".repeat(Math.max(1, w.name.length - 1)),
        shift: s.id,
        status,
        brief: status === "취소" ? undefined : briefOf(s),
        text: status === "요청" ? terms(s) : undefined,
      };
    };
    if (op === "peek") {
      limit("peek" + digest, 30);
      return res.json(glance());
    }
    const direct = !b.session && ["accept", "decline"].includes(op);
    if (direct) limit("answer" + digest, 10);
    if (op === "otp") {
      check(
        !c.paused &&
          (lineOf(d, c)
            ? !health.get(lineOf(d, c).key)?.error
            : c.gateway &&
              c.deviceUntil > Date.now() &&
              Date.now() - c.seen < 30000),
        "센터 발송폰이 오프라인입니다. 담당자에게 문의하세요.",
      );
      limit(digest, 1);
      limit(w.id, 4);
      limit("otp" + req.ip, 30);
      const pin = String(randomInt(100000, 1000000));
      access.otp = {
        value: hash(pin),
        until: Date.now() + 5 * minute,
        attempts: 0,
      };
      for (const j of d.jobs)
        if (
          j.phone === w.phone &&
          j.center === c.id &&
          j.kind === "인증" &&
          j.status === "queued"
        )
          j.status = "cancelled";
      enqueue(
        d,
        c,
        w,
        "인증",
        "[일터] 인증번호 " + pin + " (5분 이내 입력)",
        access.otp.until,
      );
      save(d);
      return res.json({});
    }
    if (op === "verify") {
      const x = access.otp;
      check(
        x && x.until > Date.now() && x.attempts < 5,
        "인증번호를 다시 요청하세요.",
      );
      x.attempts++;
      save(d);
      check(hash(String(b.code)) === x.value, "인증번호가 맞지 않습니다.");
      delete access.otp;
      const session = id();
      delete access.viewed;
      access.verified = Date.now();
      access.session = hash(session);
      access.sessionEnd = Date.now() + idleLimit;
      save(d);
      return res.json({ session });
    }
    check(
      direct ||
        (access.session === hash(String(b.session)) &&
          access.sessionEnd > Date.now()),
      "다시 인증해 주세요.",
    );
    // Every use of the link by the worker keeps the session alive
    // (stored at most once a minute).
    if (!direct && access.sessionEnd < Date.now() + idleLimit - minute) {
      access.sessionEnd = Date.now() + idleLimit;
      save(d);
    }
    check(
      op === "state" ||
        (scope === "survey" ? op === "availability" : b.shift === scope),
      "링크의 권한을 확인하세요.",
    );
    if (op === "withdraw") {
      const s = get(c.shifts, scope),
        a = get(s.people, w.id);
      check(
        a.status === "확정" &&
          canRelease(a) &&
          !a.withdrawal &&
          Date.now() < Date.parse(s.date + "T" + s.start + ":00+09:00"),
        "취소 요청이 불가능합니다. 센터에 문의하세요.",
      );
      a.withdrawal = { at: Date.now(), reason: str.parse(b.reason) };
      record(s, "근로자", "취소 요청", {
        worker: w.id,
        reason: a.withdrawal.reason,
      });
      audit(w.id, "withdraw", c.id, s.id);
      save(d);
    }
    if (op === "punch") {
      limit("punch" + digest, 10);
      const mode = z.enum(["in", "out"]).parse(b.mode);
      const qr = codes.get(scope + mode),
        now = clock();
      check(
        qr &&
          qr.center === c.id &&
          qr.until > now &&
          qr.digest === hash(str.parse(b.token)),
        "근무조와 QR 종류, 만료 시각을 확인하세요.",
      );
      const s = get(c.shifts, scope);
      punch(s, get(s.people, w.id), mode, now);
      audit(w.id, "punch-" + mode, c.id, scope);
      save(d);
    }
    if (op === "requestTime") {
      const s = get(c.shifts, scope),
        a = get(s.people, w.id);
      check(
        access.verified &&
          a.status === "확정" &&
          !a.absent &&
          !a.closed &&
          !a.timeRequest &&
          Date.parse(s.date + "T" + s.start + ":00+09:00") <= clock(),
        "근무가 시작된 뒤 마감 전까지 한 건씩 요청할 수 있습니다.",
      );
      limit("time" + w.id, 5);
      const { start, end } = hours.pick({ start: true, end: true }).parse(b);
      check(start !== end, "출근과 퇴근 시각을 확인하세요.");
      a.timeRequest = {
        id: id(),
        at: Date.now(),
        start,
        end,
        reason: str.parse(b.reason),
      };
      audit(w.id, op, c.id, scope);
      save(d);
    }
    if (op === "payslip") {
      const s = get(c.shifts, scope);
      return payslip(d, res, w.id, c, s, w, get(s.people, w.id));
    }
    if (op === "requestCorrection") {
      const s = get(c.shifts, scope),
        a = get(s.people, w.id);
      const proposal = draft(s, a);
      check(
        access.verified &&
          a.status === "확정" &&
          !a.absent &&
          (!a.contract || a.change) &&
          !a.correction &&
          b.proposal === proposal.digest,
        "서명 대상과 정정 요청 상태를 다시 확인하세요.",
      );
      limit("correction" + w.id, 5);
      a.correction = {
        id: id(),
        at: Date.now(),
        proposal: proposal.digest,
        version: proposal.version,
        reason: str.parse(b.reason),
      };
      logEvent(a, "근로자 정정 요청", proposal);
      audit(w.id, op, c.id, a.correction.id);
      save(d);
    }
    if (op === "requestPaper") {
      const a = get(get(c.shifts, scope).people, w.id);
      const doc = a.contract;
      check(
        doc?.id &&
          doc.id === b.document &&
          !doc.paperDelivered &&
          !doc.paperRequested,
        "현재 서명본의 종이 교부 상태를 확인하세요.",
      );
      doc.paperRequested = Date.now();
      logEvent(a, "종이 교부 요청", doc);
      audit(w.id, op, c.id, doc.id);
      save(d);
    }
    if (op === "view") {
      const a = get(get(c.shifts, scope).people, w.id);
      check(a.contract?.id && b.document === a.contract.id);
      if (access.viewed !== b.document) {
        access.viewed = b.document;
        logEvent(a, "근로자 화면 열람", a.contract);
        audit(w.id, "view-contract", c.id, b.document);
        save(d);
      }
      return res.json({});
    }
    if (op === "availability") {
      check(scope === "survey", "조사 링크를 확인하세요.");
      w.days = parseDays(b.days, w.days);
      if (b.preference !== undefined)
        saveProfile(d, c, w, b, "근로자 본인", true);
    }
    if (["accept", "decline", "sign", "receive", "document"].includes(op)) {
      const s = get(c.shifts, b.shift),
        a = get(s.people, w.id);
      if (op === "document") return serveDocument(d, c, a, b, res, w.id, true);
      if (op === "sign" || op === "accept") requireContract(s, a);
      if (op === "sign") {
        check(
          !wageMismatch(s, a),
          "기존 계약과 임금 조건이 다릅니다. 센터에 문의하세요.",
        );
        check(
          !needsIdentityCheck(w),
          "정보 변경 후 대면 재확인이 필요합니다. 센터에 문의하세요.",
        );
        const expected = draft(s, a);
        check(
          a.status === "확정" &&
            !a.absent &&
            (!a.contract || a.change) &&
            access.verified &&
            !a.correction &&
            b.proposal === expected.digest &&
            b.name === w.name &&
            b.agree === true &&
            b.electronic === true,
          "서명 대상과 동의를 다시 확인하세요.",
        );
        if (!rendered) {
          check(
            rendering.size < 2 && !rendering.has(digest),
            "서명을 처리 중입니다. 잠시 후 확인하세요.",
          );
          const workerMark = signature.optional().parse(b.mark);
          check(!s.layout || workerMark, "회사 양식에 손서명해 주세요.");
          const doc = signedDocument(s, a, w, access, workerMark);
          rendering.add(digest);
          try {
            const bytes = await renderPdf({
              ...doc,
              sheet: printable(doc.sheet),
              workerMark,
              employerMark: s.contractTemplate?.mark,
              seal: s.contractTemplate?.seal,
            });
            // Re-read state and repeat authentication after the asynchronous render.
            return await portal(req, res, { doc, bytes });
          } finally {
            rendering.delete(digest);
          }
        }
        const { doc, bytes } = rendered;
        doc.pdfHash = sha256(bytes);
        if (a.contract) {
          a.previous ??= [];
          a.previous.push(a.contract);
        }
        a.contract = doc;
        delete a.change;
        logEvent(a, "전자서명 완료", doc);
        enqueue(
          d,
          c,
          w,
          "계약",
          "[" +
            c.name +
            "] 서명한 계약서를 열고 PDF를 저장한 후 수령을 확인해 주세요. " +
            origin +
            "/#" +
            b.link,
        );
        logEvent(a, "교부 문자 등록", doc, d.jobs[0].id);
        store.commitDocument(d, c, w, doc, bytes);
      } else if (op === "receive") {
        check(
          a.contract &&
            (!a.contract.id ||
              (b.document === a.contract.id && a.contract.opened)),
          "현재 계약서 PDF를 먼저 열어 주세요.",
        );
        if (!a.contract.received) {
          a.contract.received = Date.now();
          logEvent(a, "근로자 수령 확인", a.contract);
        }
      } else {
        check(a.status === "요청", "응답 기한이 지났거나 처리되었습니다.");
        if (op === "accept") {
          check(
            seats(s) > 0,
            "정원이 모두 차서 모집이 끝났습니다. 센터에 문의하세요.",
          );
          check(
            eligible(w, s),
            "배정 요건이 변경되었습니다. 센터에 문의하세요.",
          );
          const week = minorWeek(
            w,
            s,
            d.centers.flatMap((x) => x.shifts),
          );
          check(
            !week,
            (direct ? "배정 요건을 확인해야 합니다" : week) +
              " · 센터에 문의하세요.",
          );
        }
        for (const j of d.jobs) {
          if (
            j.center === c.id &&
            j.phone === w.phone &&
            ["출근 요청", "근무조건 변경"].includes(j.kind) &&
            ["queued", "failed"].includes(j.status) &&
            j.body &&
            hash(j.body.split("/#").at(-1)) === digest
          ) {
            j.status = "cancelled";
            j.body = "";
          }
        }
        a.status = op === "accept" ? "확정" : "거절";
        a.answered = { at: Date.now(), verified: !direct };
        if (op === "accept") {
          confirmed(d, c, s, w, origin + "/#" + b.link);
          closeWhenFull(d, c, s);
        }
      }
    }
    if (["receive", "accept", "decline", "availability"].includes(op)) {
      audit(w.id, op, c.id, scope);
      save(d);
    }
    if (direct) return res.json(glance());
    res.json({
      name: w.name,
      center: c.name,
      days: scope === "survey" ? w.days : undefined,
      ...(scope === "survey"
        ? {
            preference: w.preference || "미확인",
            version: w.profileLog?.length || 0,
          }
        : {}),
      shifts: c.shifts
        .filter((s) => s.id === scope && s.people.some((a) => a.id === w.id))
        .map((s) => {
          const a = get(s.people, w.id);
          const { status, contract, previous } = a;
          const proposal =
            status === "확정" && !a.absent && (!contract || a.change)
              ? draft(s, a)
              : undefined;
          return {
            id: s.id,
            brief: briefOf(s),
            text:
              proposal?.text ||
              contract?.text ||
              (status === "취소"
                ? s.date + " · " + s.site + " · 배정 취소"
                : terms(s)),
            proposal,
            correction:
              proposal && a.correction
                ? { reason: a.correction.reason, at: a.correction.at }
                : undefined,
            review:
              proposal && a.change?.requestId
                ? {
                    differences: a.corrections.at(-1).differences,
                    reply: a.corrections.at(-1).reply,
                  }
                : undefined,
            sheet:
              proposal || (!contract && status === "요청")
                ? printable(
                    sheetData({ ...s, ...contractFields(s, a) }, w.name),
                  )
                : undefined,
            entry: {
              status: a.absent ? "결근" : status,
              checkin: a.checkin,
              checkout: a.checkout,
              recheck: needsIdentityCheck(w),
              recorded: !!a.actual,
              actual: a.actual && {
                start: a.actual.start,
                end: a.actual.end,
                breaks: a.actual.breaks,
              },
              canRequestTime:
                a.status === "확정" &&
                !a.absent &&
                !a.closed &&
                !a.timeRequest &&
                Date.parse(s.date + "T" + s.start + ":00+09:00") <= clock(),
              timeRequest: a.timeRequest,
              timeAnswer: a.timeRequests?.length
                ? {
                    result: a.timeRequests.at(-1).result,
                    reply: a.timeRequests.at(-1).reply,
                  }
                : undefined,
              withdrawal: !!a.withdrawal,
              canWithdraw:
                a.status === "확정" &&
                canRelease(a) &&
                Date.now() < Date.parse(s.date + "T" + s.start + ":00+09:00"),
              contract,
              previous,
              closed: !!a.closed,
            },
          };
        }),
    });
  }
  app.post("/admin/export/:center", async (req, res) => {
    limit("export" + req.user.name, 5);
    if (!matches(req.user, req.body.password)) {
      audit(req.user.name, "export-denied", req.params.center);
      return res.status(403).json({ error: "재인증에 실패했습니다." });
    }
    audit(req.user.name, "export", req.params.center);
    const c = get(read().centers, req.params.center);
    const period = z
      .union([
        z.iso.date(),
        z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        z.literal(""),
      ])
      .parse(req.body.period ?? "");
    const selected = c.shifts.filter((s) => s.date.startsWith(period));
    if (req.body.transfer !== undefined) {
      check(
        period && req.body.confirmed === true,
        "기간과 이체 대상을 확인하세요.",
      );
      const book = transferBook(c, selected, req.body.transfer, store.openBank);
      const bytes = await book.xlsx.writeBuffer();
      const fresh = get(read().centers, c.id);
      transferBook(
        fresh,
        fresh.shifts.filter((s) => s.date.startsWith(period)),
        req.body.transfer,
        store.openBank,
      );
      audit(req.user.name, "transfer-export", c.id, {
        period,
        count: req.body.transfer.length,
      });
      return res.attachment("transfer.xlsx").send(Buffer.from(bytes));
    }
    const book = new Excel.Workbook(),
      sheet = book.addWorksheet("일급 정산");
    sheet.addRow([
      "근무일",
      "현장",
      "성명",
      "출근",
      "퇴근",
      "휴게",
      "실근무(분)",
      "연장(분)",
      "야간(분)",
      "기본급",
      "식대",
      "연장분",
      "야간수당",
      "공제 전 합계",
      "마감",
      "교통비",
      "기타수당",
      "휴일 추가",
      "주휴수당",
      "조정",
      "공제",
      "공제 내역",
      "지급액",
      "지급 상태",
      "지급일",
      "시급(일급은 시간급 환산)",
      "사업주",
      "근로자 번호",
      "소득세",
      "지방소득세",
      ...Object.values(insurance),
      "기타 공제",
      "일급",
    ]);
    for (const s of selected)
      for (const a of s.people) {
        if (!a.pay) continue;
        const p = a.pay;
        sheet.addRow([
          s.date,
          s.site,
          get(c.workers, a.id).name,
          a.actual.start,
          a.actual.end,
          a.actual.breaks,
          p.work,
          p.overtime,
          p.night,
          p.base,
          s.meal,
          p.extra,
          Math.max(p.dark, s.fixed),
          p.total,
          a.closed ? "마감" : "검토",
          s.transport || 0,
          s.allowance || 0,
          p.holiday || 0,
          p.weekly || 0,
          p.adjustment || 0,
          p.deduction || 0,
          a.review?.detail || "",
          p.net ?? p.total,
          a.paid ? "지급 완료" : a.closed ? "미지급" : "검토",
          a.paid?.date || "",
          Math.round(hourlyOf(s) * 100) / 100,
          s.employer,
          a.id.slice(-8),
          p.income ?? "",
          p.local ?? "",
          ...Object.keys(insurance).map((k) => p[k] ?? ""),
          a.review?.deduction ?? "",
          s.wage === "daily" ? s.daily : "",
        ]);
      }
    for (const [name, size] of [
      ["일별", 10],
      ["월별", 7],
    ]) {
      const totals = book.addWorksheet(name);
      totals.addRow([
        "기간",
        "근무 건수",
        "공제 전",
        "공제 후",
        "검토 중",
        "미지급",
        "지급 완료",
      ]);
      const grouped = Map.groupBy(selected, (s) => s.date.slice(0, size));
      for (const key of [...grouped.keys()].sort()) {
        const x = summary(grouped.get(key));
        totals.addRow([
          key,
          x.count,
          x.gross,
          x.net,
          x.draft,
          x.unpaid,
          x.paid,
        ]);
      }
      totals.columns.forEach((col) => (col.width = 18));
    }
    // 임금대장 (근로기준법 시행령 제27조): one row per employer, worker and
    // month, from closed entries only, with every wage and deduction item.
    const ledger = book.addWorksheet("임금대장");
    ledger.addRow([
      "귀속월",
      "사업주",
      "성명",
      "근로자 번호",
      "종사 업무(현장)",
      "임금 계산 기초",
      "근로일수",
      "근로시간(시간)",
      "연장근로(시간)",
      "야간근로(시간)",
      "휴일근로(시간)",
      "기본급",
      "연장수당",
      "야간수당",
      "휴일수당",
      "주휴수당",
      "식대",
      "교통비",
      "기타수당",
      "정산 조정",
      "임금 총액",
      "소득세",
      "지방소득세",
      ...Object.values(insurance),
      "기타 공제",
      "공제 합계",
      "실지급액",
      "지급일",
      "명세서 교부",
    ]);
    const rows = new Map();
    for (const s of selected)
      for (const a of s.people) {
        if (!a.pay || !a.closed) continue;
        const key = [s.date.slice(0, 7), s.employer, a.id].join("|");
        if (!rows.has(key)) rows.set(key, { s, a, items: [] });
        rows.get(key).items.push({ s, a });
      }
    const hours = (n) => Math.round((n / 60) * 100) / 100;
    const total = (items, f) => items.reduce((n, x) => n + (f(x) || 0), 0);
    for (const key of [...rows.keys()].sort()) {
      const { s, a, items } = rows.get(key);
      const p = (f) => total(items, ({ a }) => f(a.pay));
      const slips = items.map(
        ({ a }) => a.slip?.viewed || a.slip?.issued?.at || a.slip?.sent?.at,
      );
      ledger.addRow([
        s.date.slice(0, 7),
        s.employer,
        get(c.workers, a.id).name,
        a.id.slice(-8),
        [...new Set(items.map(({ s }) => s.site))].join(", "),
        [...new Set(items.map(({ s }) => wageLabel(s)))].join(" / "),
        new Set(items.map(({ s }) => s.date)).size,
        hours(p((x) => x.work)),
        hours(p((x) => x.overtime)),
        hours(p((x) => x.night)),
        hours(total(items, ({ s, a }) => (s.holiday ? a.pay.work : 0))),
        p((x) => x.base),
        p((x) => x.extra),
        total(items, ({ s, a }) => Math.max(a.pay.dark, s.fixed)),
        p((x) => x.holiday),
        p((x) => x.weekly),
        total(items, ({ s }) => s.meal),
        total(items, ({ s }) => s.transport),
        total(items, ({ s }) => s.allowance),
        p((x) => x.adjustment),
        p((x) => x.total),
        p((x) => x.income),
        p((x) => x.local),
        ...Object.keys(insurance).map((k) => p((x) => x[k])),
        total(items, ({ a }) => a.review?.deduction),
        p((x) => x.deduction),
        p((x) => x.net ?? x.total),
        [...new Set(items.map(({ a }) => a.paid?.date).filter(Boolean))]
          .sort()
          .join(", ") || "미지급",
        slips.every(Boolean)
          ? "교부 " + slips.length + "건"
          : "미교부 " + slips.filter((x) => !x).length + "건",
      ]);
    }
    ledger.columns.forEach((col) => (col.width = 14));
    sheet.columns.forEach((col) => (col.width = 18));
    res
      .attachment("payroll.xlsx")
      .send(Buffer.from(await book.xlsx.writeBuffer()));
  });
  app.use((e, req, res, next) => {
    if (
      e instanceof SyntaxError ||
      e instanceof TypeError ||
      e.code ||
      e.status ||
      e.message.includes("authenticate data")
    )
      return res.status(400).json({ error: "요청을 처리할 수 없습니다." });
    res.status(400).json({
      error:
        e instanceof z.ZodError
          ? "입력값을 확인하세요. " + e.issues[0].path.join(".")
          : e.code
            ? "처리할 수 없습니다."
            : e.message,
    });
  });
  return app;
}
if (import.meta.main) {
  process.umask(0o077);
  check(
    process.env.PUBLIC_URL?.startsWith("https:") ||
      ["127.0.0.1", "localhost"].includes(process.env.HOST || "127.0.0.1"),
    "외부 연결에는 HTTPS 주소가 필요합니다.",
  );
  const port = Number(process.env.PORT || 3000);
  service(
    localVault(),
    process.env.PUBLIC_URL || "http://localhost:" + port,
    Date.now,
    process.env.DAY_BACKUP_DIR || null,
  ).listen(port, process.env.HOST || "127.0.0.1", () =>
    console.log("일터 서버 실행 중", port),
  );
}
