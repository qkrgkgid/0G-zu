import { wageMismatch } from "./inspection.js";
import {
  quota,
  limitsOf,
  lineOf,
  lineJobs,
  shared,
  retryable,
} from "./phone.js";
import { day } from "./domain.js";

const dispatch = [
  "worker",
  "survey",
  "availability",
  "invite",
  "answer",
  "candidates",
  "standby",
  "importWorkers",
  "readInbox",
  "message",
];
const field = ["qr", "checkin", "attend", "absence", "nudge", "rejectTime"];
const payroll = ["close", "adjust", "paid", "payslip"];
const manager = [
  ...dispatch,
  ...field,
  ...payroll,
  "reminder",
  "template",
  "surveyBatch",
  "cancelBatch",
  "revise",
  "importShifts",
  "editWorker",
  "profile",
  "inspect",
  "verifyIdentity",
  "eligibility",
  // Managers may fill these in; replacing or reading them stays with the owner.
  "saveBank",
  "saveResident",
  "criteria",
  "attendanceRules",
  "rate",
  "shift",
  "copyShift",
  "savePreset",
  "removePreset",
  "createShifts",
  "formPage",
  "cancel",
  "document",
  "deliverPaper",
  "paperContract",
  "contractDefaults",
  "amend",
  "reviewCorrection",
  "reissue",
  "remindSign",
  "practice",
  "unlinkWorker",
];
const permissions = {
  owner: [
    ...manager,
    "retention",
    "security",
    "control",
    "purge",
    "center",
    "renameCenter",
    "linkWorker",
    "mergeWorker",
    "removeCenter",
    "pair",
    "smsConnect",
    "smsCheck",
    "smsTest",
    "smsLimits",
    "smsShare",
    "disconnect",
    "manual",
    "export",
    "contractZip",
    "saveTemplate",
    "saveForm",
    "removeBank",
    "removeResident",
    "revealResident",
    "removeForm",
    "applyTemplate",
    "billing",
    "client",
    "invoice",
    "receipt",
    "invoicePdf",
    "retry",
    "pause",
    "resume",
    "block",
  ],
  manager,
  dispatch,
  field,
  payroll,
};

// Only accounts created before role support may omit the role.
export function roleOf(user) {
  const role =
    user.role === undefined
      ? user.center === null
        ? "owner"
        : "manager"
      : user.role;
  if (
    typeof role !== "string" ||
    !Object.hasOwn(permissions, role) ||
    (role === "owner" ? user.center !== null : !user.center)
  )
    throw Error("계정 권한을 확인하세요.");
  return role;
}

export function permitted(user, op, center) {
  const role = roleOf(user);
  return (
    permissions[role].includes(op) &&
    (role === "owner" || user.center === center)
  );
}

export function fieldShift(s) {
  return s.date === day() || (s.date === day(-1) && s.end < s.start);
}

// Older imports may not use the current 11-digit format. Never return raw fallback text.
const mask = (phone) =>
  typeof phone === "string" && /^010[0-9]{8}$/.test(phone)
    ? "010****" + phone.slice(-4)
    : "번호 비공개";
const pick = (source, fields) =>
  Object.fromEntries(
    fields.filter((k) => Object.hasOwn(source, k)).map((k) => [k, source[k]]),
  );
function operationalView(c, role, data) {
  const roster = role === "dispatch";
  const workerIds = new Set();
  const shifts = [];
  for (const s of c.shifts) {
    if (role === "field" && !fieldShift(s)) continue;
    const people = [];
    for (const a of s.people) {
      if (!roster && a.status !== "확정") continue;
      workerIds.add(a.id);
      const person = pick(a, ["id", "status", "absent", "until", "full"]);
      if (!roster)
        Object.assign(
          person,
          pick(a, [
            "actual",
            "closed",
            "checkin",
            "checkout",
            "qrIn",
            "qrOut",
            "nudgedAt",
            "timeRequest",
          ]),
        );
      if (role === "payroll")
        Object.assign(
          person,
          pick(a, ["pay", "paid", "slip", "review", "changes", "needsReview"]),
        );
      if (role === "payroll" && wageMismatch(s, a)) person.wageMismatch = true;
      people.push(person);
    }
    if (!roster && !people.length) continue;
    const shift = pick(s, [
      "id",
      "date",
      "site",
      "operator",
      "start",
      "end",
      "breaks",
      "count",
    ]);
    if (role === "payroll")
      Object.assign(
        shift,
        pick(s, [
          "meal",
          "fixed",
          "hourly",
          "wage",
          "daily",
          "inclusive",
          "premium",
          "transport",
          "allowance",
          "holiday",
          "employer",
        ]),
      );
    if (roster) {
      shift.standby = s.standby || [];
      shift.criteria = s.criteria;
    }
    shifts.push({ ...shift, people });
  }
  const workers = c.workers
    .filter((w) => roster || workerIds.has(w.id))
    .map((w) =>
      roster
        ? {
            ...pick(w, ["id", "name", "days"]),
            phone: mask(w.phone),
          }
        : pick(w, ["id", "name"]),
    );
  return {
    id: c.id,
    name: c.name,
    ...pick(c, ["attendanceRules"]),
    workers,
    shifts,
    ...(roster
      ? {
          ...linkView(data, c, false),
          paused: c.paused,
          inbox: inboxView(c, false),
        }
      : {}),
  };
}

// State of the sending phone. Credentials never leave the server.
function linkView(data, c, owner) {
  const line = lineOf(data, c);
  if (!line)
    return { seen: c.gateway && c.deviceUntil > Date.now() ? c.seen : null };
  const { seen, checked, error } = line.sms.health || {};
  return {
    seen: seen || null,
    sms: {
      seen,
      checked,
      error,
      shared: line.key === shared,
      ...(owner && line.key !== shared
        ? phoneView(data, line.key, line.sms)
        : {}),
    },
  };
}
function phoneView(data, key, sms) {
  const { seen, checked, error, name, count } = sms.health || {};
  return {
    seen,
    checked,
    error,
    count,
    device: name,
    ...pick(sms, ["user", "hooks", "last", "log", "at"]),
    sealed: !!sms.passphrase,
    quota: { ...quota(lineJobs(data, key)), most: limitsOf({ sms }) },
  };
}

// Replies workers texted to the sending phone.
function inboxView(c, owner) {
  return (c.inbox || []).map((x) => ({
    ...pick(x, ["id", "worker", "text", "at", "received", "read"]),
    name: c.workers.find((w) => w.id === x.worker)?.name || "삭제된 직원",
    phone: owner ? x.phone : mask(x.phone),
  }));
}

export function adminView(data, user) {
  const role = roleOf(user),
    owner = role === "owner";
  const visible = (id) => owner || user.center === id;
  const full = owner || role === "manager";
  const centers = data.centers
    .filter((c) => visible(c.id))
    .map((c) => {
      if (!full) return operationalView(c, role, data);
      return {
        ...pick(c, [
          "id",
          "name",
          "rate",
          "rateHistory",
          "paused",
          "warning",
          "templates",
          "contractForms",
          "contractDefaults",
          "attendanceRules",
          "presets",
        ]),
        // Managers see the standard clauses only when the owner let them
        // apply automatically to new shifts.
        ...(c.contractTemplate?.auto
          ? {
              autoTemplate: pick(c.contractTemplate, [
                "version",
                "employer",
                "signer",
                "body",
                "seal",
              ]),
            }
          : {}),
        shifts: c.shifts.map(({ contractTemplate, ...s }) => {
          if (!contractTemplate) return s;
          const { mark, ...meta } = contractTemplate;
          return { ...s, contractTemplate: meta };
        }),
        ...(owner && c.contractTemplate
          ? {
              contractTemplate: pick(c.contractTemplate, [
                "version",
                "employer",
                "signer",
                "body",
                "seal",
                "markHash",
                "auto",
              ]),
            }
          : {}),
        ...(owner
          ? {
              billing: c.billing || {},
              clients: c.clients || [],
              invoices: c.invoices || [],
            }
          : {}),
        ...linkView(data, c, owner),
        fingerprint: c.gateway?.fingerprint,
        deviceUntil: c.gateway ? c.deviceUntil : null,
        quota: {
          ...quota(lineJobs(data, lineOf(data, c)?.key || c.id)),
          most: limitsOf(lineOf(data, c)),
        },
        inbox: inboxView(c, owner),
        workers: c.workers.map((w) => ({
          ...pick(w, [
            "id",
            "name",
            "days",
            "memo",
            "profile",
            "profileLog",
            "identityLog",
            "eligibility",
            "eligibilityLog",
            "preference",
            "age",
            "revision",
            "centers",
            ...(owner ? ["retainUntil"] : []),
            "gender",
          ]),
          ...(w.resident ? { resident: w.resident.shown } : {}),
          ...(w.payAccount
            ? {
                payAccount: pick(w.payAccount, [
                  ...(owner ? ["id"] : []),
                  "bank",
                  "last",
                  "disabled",
                ]),
              }
            : {}),
          phone: owner ? w.phone : mask(w.phone),
        })),
      };
    });
  const jobs = data.jobs
    .filter(
      (j) =>
        visible(j.center) &&
        (full ||
          (role === "dispatch" &&
            ["희망일", "출근 요청", "문자"].includes(j.kind))),
    )
    .map((j) => ({
      ...pick(j, [
        "id",
        "kind",
        "center",
        "created",
        "status",
        "sendAt",
        "batch",
        "templateVersion",
        "accepted",
        "delivered",
        "reason",
      ]),
      retryable:
        owner &&
        retryable(
          data.centers.find((c) => c.id === j.center),
          j,
        ),
      attempts: j.attempts?.length || 0,
      // Who it went to, so staff need not match masked numbers by hand.
      ...(() => {
        const w = data.centers
          .find((c) => c.id === j.center)
          ?.workers.find((w) => w.phone === j.phone);
        return { name: w?.name, worker: w?.id };
      })(),
      preview: j.preview || "",
      phone: mask(j.phone),
      body: "",
    }));
  return {
    centers,
    jobs,
    role,
    owner,
    ...(owner && data.sms ? { sms: phoneView(data, shared, data.sms) } : {}),
  };
}
