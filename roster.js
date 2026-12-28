import { experience, jobKey, levelFor } from "./skills.js";
import {
  reserved,
  askable,
  unanswered,
  unavailableReason,
} from "./staffing.js";

// Include the decision inputs, not the employee profile or the full contract.
export function rosterVersion(s) {
  return JSON.stringify([
    s.count,
    s.conditions,
    s.rosterLog?.length || 0,
    s.people
      .filter(reserved)
      .map((a) => [
        a.id,
        a.status,
        a.until,
        a.contract?.digest,
        a.change?.at,
        a.correction?.id,
        a.withdrawal?.at,
        a.checkin,
        a.closed,
      ]),
  ]);
}
export function canRelease(a) {
  return reserved(a) && !a.checkin && !a.actual && !a.pay && !a.closed;
}
export function record(s, actor, type, values) {
  s.rosterLog ??= [];
  s.rosterLog.push({ at: Date.now(), actor, type, ...values });
}
// Workers left out of ranked(), each with the reason, so a manager can see
// who could be asked after a fix (eligibility record, availability call).
export function excluded(c, s, busy, extra = () => "") {
  const current = new Set(
    s.people.filter((a) => a.status !== "만료").map((a) => a.id),
  );
  return c.workers
    .filter((w) => !current.has(w.id))
    .map((w) => ({
      id: w.id,
      reason:
        unavailableReason(w, s) ||
        (busy.has(w.phone) ? "같은 시간 다른 근무 확정·요청 중" : "") ||
        extra(w),
    }))
    .filter((x) => x.reason);
}

// Somebody nobody has rated yet counts as a beginner once they did the job.
const standing = (x) => x.level || (x.count ? 1 : 0);

export function ranked(c, s, busy, extra = () => "") {
  const current = new Set(
    s.people.filter((a) => a.status !== "만료").map((a) => a.id),
  );
  const done = experience(c.shifts, s.date),
    key = jobKey(s.site);
  const order = new Map((s.standby || []).map((id, i) => [id, i]));
  return c.workers
    .filter(
      (w) =>
        !current.has(w.id) && askable(w, s) && !busy.has(w.phone) && !extra(w),
    )
    .map((w) => ({
      id: w.id,
      unanswered: unanswered(w, s),
      level: levelFor(w, s.site),
      count: done.get(w.id)?.get(key)?.count || 0,
      minutes: done.get(w.id)?.get(key)?.minutes || 0,
      willing: w.preference === "희망",
      rank: order.get(w.id),
    }))
    .sort(
      (a, b) =>
        (a.rank ?? Infinity) - (b.rank ?? Infinity) ||
        Number(a.unanswered) - Number(b.unanswered) ||
        standing(b) - standing(a) ||
        b.count - a.count ||
        Number(b.willing) - Number(a.willing),
    );
}
