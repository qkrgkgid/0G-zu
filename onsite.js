import { wageMismatch } from "./inspection.js";
import { interval } from "./domain.js";
import { settle } from "./payroll.js";
import { vacancies } from "./staffing.js";

const minute = 60000;
export function bounds(s) {
  const midnight = Date.parse(s.date + "T00:00:00+09:00");
  return interval(s.start, s.end).map((n) => midnight + n * minute);
}
export function canScan(s, mode, now) {
  const [start, end] = bounds(s);
  return mode === "in"
    ? now >= start - 60 * minute && now < end
    : now >= start - 60 * minute && now < end + 240 * minute;
}
export function punch(s, a, mode, now) {
  if (
    a.status !== "확정" ||
    a.closed ||
    a.actual ||
    a.absent ||
    a.qrOut ||
    !canScan(s, mode, now)
  )
    throw Error("배정 상태와 출퇴근 가능 시간을 확인하세요.");
  const local = new Date(now + 540 * minute).toISOString().slice(11, 16);
  if (mode === "in") {
    if (a.checkin) throw Error("이미 출근했습니다.");
    a.qrIn = now;
    a.checkin = local;
  } else {
    if (!a.checkin) throw Error("먼저 출근하세요.");
    const [start] = bounds(s);
    const t = Date.parse(s.date + "T" + a.checkin + ":00+09:00");
    const arrival = a.qrIn ?? t + Math.round((start - t) / 86400000) * 86400000;
    const elapsed = Math.floor(now / minute) - Math.floor(arrival / minute);
    if (elapsed <= 0 || elapsed >= 1440)
      throw Error("퇴근 시각을 담당자에게 확인하세요.");
    a.qrOut = now;
    a.checkout = local;
  }
}

export function staffing(shifts, now) {
  const row = {
    required: 0,
    confirmed: 0,
    waiting: 0,
    open: 0,
    missing: 0,
    lateOut: 0,
    sites: [],
  };
  for (const s of shifts) {
    const [start, end] = bounds(s);
    const people = s.people.filter((a) => a.status === "확정" && !a.absent);
    const missing = people.filter(
      (a) => !a.checkin && !a.actual && now >= start + 10 * minute,
    ).length;
    const lateOut = people.filter(
      (a) => a.checkin && !a.checkout && !a.actual && now >= end + 10 * minute,
    ).length;
    const open = now < end ? vacancies(s) : 0;
    row.required += s.count;
    row.confirmed += people.length;
    row.waiting += s.people.filter((a) => a.status === "요청").length;
    row.open += open;
    row.missing += missing;
    row.lateOut += lateOut;
    if (open || missing || lateOut)
      row.sites.push({
        id: s.id,
        site: s.site,
        start: s.start,
        open,
        missing,
        lateOut,
      });
  }
  return row;
}

export function payError(s, a) {
  if (!a.pay && !a.actual && !a.paid && !a.closed) return "";
  if (!a.pay || !a.actual || a.absent || a.status !== "확정")
    return "근태와 급여 상태 불일치";
  try {
    if (wageMismatch(s, a)) return "서명본과 시간·임금 기준 불일치";
    const expected = settle(s, a.actual, a.review);
    for (const [key, value] of Object.entries(expected)) {
      const stored =
        a.pay[key] ??
        (key === "net"
          ? a.pay.total
          : ["weekly", "adjustment", "deduction", "holiday"].includes(key)
            ? 0
            : undefined);
      if (stored !== value) return "급여 재계산 결과 불일치";
    }
    if (a.paid && (!a.closed || a.paid.amount !== expected.net))
      return "지급 기록 불일치";
  } catch {
    return "근무시간·휴게·공제 확인 필요";
  }
  return "";
}
