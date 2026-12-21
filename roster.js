import { reserved, available, unavailableReason } from "./staffing.js";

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

export function ranked(c, s, busy, extra = () => "") {
  const current = new Set(
    s.people.filter((a) => a.status !== "만료").map((a) => a.id),
  );
  const experienced = new Set(
    c.shifts
      .filter((x) => x.site === s.site && x.date < s.date)
      .flatMap((x) => x.people.filter((a) => a.actual).map((a) => a.id)),
  );
  const order = new Map((s.standby || []).map((id, i) => [id, i]));
  return c.workers
    .filter(
      (w) =>
        !current.has(w.id) &&
        available(w, s) &&
        !busy.has(w.phone) &&
        !extra(w),
    )
    .map((w) => ({
      id: w.id,
      experienced: experienced.has(w.id),
      skill: w.profile?.skill || 0,
      willing: w.preference === "희망",
      rank: order.get(w.id),
    }))
    .sort(
      (a, b) =>
        (a.rank ?? Infinity) - (b.rank ?? Infinity) ||
        Number(b.experienced) - Number(a.experienced) ||
        b.skill - a.skill ||
        Number(b.willing) - Number(a.willing),
    );
}
