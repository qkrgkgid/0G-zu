import { summary } from "./payroll.js";
import { day } from "./domain.js";

export function ledger(shifts) {
  const people = new Map();
  for (const s of shifts)
    for (const a of s.people) {
      if (!a.pay) continue;
      const row = people.get(a.id) || {
        id: a.id,
        total: 0,
        paid: 0,
        items: [],
      };
      const amount = a.pay.net ?? a.pay.total;
      row.total += amount;
      row.paid += a.paid?.amount ?? 0;
      row.items.push({
        shift: s.id,
        site: s.site,
        date: s.date,
        amount,
        paid: a.paid?.date,
        closed: a.closed,
      });
      people.set(a.id, row);
    }
  for (const row of people.values())
    row.items.sort((a, b) => b.date.localeCompare(a.date));
  return [...people.values()];
}

export function months(shifts, date) {
  const anchor = new Date(date.slice(0, 7) + "-01T00:00:00Z");
  return Array.from({ length: 6 }, (_, i) => {
    const t = new Date(anchor);
    t.setUTCMonth(anchor.getUTCMonth() + i - 5);
    const month = t.toISOString().slice(0, 7);
    return {
      month,
      ...summary(shifts.filter((s) => s.date.startsWith(month))),
    };
  });
}

export function purge(d, c, w, now = Date.now()) {
  if (!w.retainUntil || w.retainUntil >= day())
    throw Error("보관기한이 지나지 않았습니다.");
  const linked = (j) => j.center === c.id && j.phone === w.phone;
  if (
    d.jobs.some(
      (j) =>
        linked(j) &&
        (["sending", "queued"].includes(j.status) ||
          Math.max(j.at || 0, ...(j.attempts || [])) > now - 86400000),
    )
  )
    throw Error("대기 중이거나 최근 24시간 발송 기록이 있습니다.");
  for (const s of c.shifts)
    for (const a of s.people)
      if (
        a.id === w.id &&
        (!["만료", "거절"].includes(a.status) ||
          a.contract ||
          a.previous ||
          a.actual ||
          a.checkin ||
          a.pay ||
          a.closed)
      )
        throw Error("근무·계약 이력 또는 진행 중인 배정이 있습니다.");
  for (const s of c.shifts) {
    s.people = s.people.filter((a) => a.id !== w.id);
    if (s.standby) s.standby = s.standby.filter((id) => id !== w.id);
  }
  d.jobs = d.jobs.filter((j) => !linked(j));
  if (c.inbox) c.inbox = c.inbox.filter((x) => x.worker !== w.id);
  c.workers = c.workers.filter((x) => x.id !== w.id);
}

export function reminderEligible(c, j) {
  const s = c.shifts.find((x) => x.id === j.shift);
  const a = s?.people.find((x) => x.id === j.worker);
  return (
    s?.notifyAt === j.sendAt &&
    a?.status === "확정" &&
    !a.absent &&
    !a.checkin &&
    !a.actual &&
    !a.closed &&
    c.workers.some((w) => w.id === j.worker && w.phone === j.phone)
  );
}
