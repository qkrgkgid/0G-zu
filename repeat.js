import { day, fullLabels } from "./domain.js";

// Terms a repeated shift takes over; people, approvals, billing and reminders
// belong to the original day and are never copied.
const keys = [
  "site",
  "operator",
  "start",
  "end",
  "breaks",
  "employer",
  "signer",
  "conditions",
  "clauses",
  "wage",
  "hourly",
  "daily",
  "inclusive",
  "meal",
  "transport",
  "allowance",
  "fixed",
  "premium",
];
export function repeated(s, { date, count, holiday }, standard) {
  const t =
    standard?.employer === s.employer && standard?.signer === s.signer
      ? standard
      : null;
  return {
    ...Object.fromEntries(
      keys.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]),
    ),
    ...(s.layout ? { layout: s.layout } : {}),
    ...(s.criteria ? { criteria: s.criteria } : {}),
    ...(t ? { contractTemplate: { ...t } } : {}),
    date,
    count,
    holiday,
  };
}
export const canRepeat = (s) =>
  !!s.clauses && Object.keys(fullLabels).every((k) => s.clauses[k]);
export const sameSlot = (a, b) =>
  a.count !== 0 &&
  a.date === b.date &&
  a.site === b.site &&
  (a.operator || "") === (b.operator || "") &&
  a.start === b.start;

// One entry per kind of shift, most recent first.
export function recentKinds(shifts) {
  const seen = new Set();
  return [...shifts]
    .filter(canRepeat)
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((s) => {
      const key = [s.site, s.operator, s.start, s.end].join("|");
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, 20);
}

// Contract terms to start a new shift from when the center saved none.
export function lastTerms(shifts) {
  const s = shifts.find(canRepeat);
  return s ? { ...s.clauses, employer: s.employer, signer: s.signer } : null;
}

export const nextDays = (n = 14) => Array.from({ length: n }, (_, i) => day(i));

// Rows of the attendance page that can be handled together, by step.
export function bulkRows(rows, kind, now, ended) {
  return rows.filter(({ s, a }) => {
    if (a.absent || a.status !== "확정" || a.timeRequest) return false;
    if (kind === "checkin")
      return !a.checkin && !a.actual && !a.closed && started(s, now);
    if (kind === "attend") return !a.actual && !a.closed && ended(s) <= now;
    if (kind === "close") return !!a.pay && !a.closed && !a.needsReview;
    return !!a.pay && !!a.closed && !a.paid;
  });
}
const started = (s, now) =>
  Date.parse(s.date + "T" + s.start + ":00+09:00") <= now;
