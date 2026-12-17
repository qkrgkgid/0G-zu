import { deductions, insurance } from "./finance.js";
import { pay, won } from "./domain.js";

export function monday(date) {
  const t = new Date(date);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}

// This is a review aid for one center. Eligibility and average contracted hours
// require records outside a single week's assignments.
export function indexWeeks(shifts) {
  const weeks = new Map();
  const key = (s, id) => JSON.stringify([monday(s.date), s.employer, id]);
  for (const s of shifts) {
    const planned = Math.min(480, pay(s, s).work);
    for (const a of s.people) {
      if (a.status !== "확정" || a.absent) continue;
      const k = key(s, a.id);
      const row = weeks.get(k) ?? {
        scheduled: 0,
        actual: 0,
        missing: 0,
        credited: [],
      };
      row.scheduled += planned;
      row.actual += a.pay?.work || 0;
      if (!a.actual) row.missing++;
      if (a.pay?.weekly) row.credited.push(s.id);
      weeks.set(k, row);
    }
  }
  return (s, id) => {
    const { scheduled, actual, missing, credited } = weeks.get(key(s, id)) ?? {
      scheduled: 0,
      actual: 0,
      missing: 0,
      credited: [],
    };
    return {
      start: monday(s.date),
      scheduled,
      actual,
      missing,
      assigned: credited.some((x) => x !== s.id),
    };
  };
}
export function weekInfo(center, shift, worker) {
  return indexWeeks(
    center.shifts.filter(
      (s) =>
        s.employer === shift.employer && monday(s.date) === monday(shift.date),
    ),
  )(shift, worker);
}

export function settle(s, actual, review = {}) {
  const p = pay(s, actual);
  const avg = review.average || 0;
  const weekly =
    review.eligible && avg >= 900
      ? Math.round((s.hourly * Math.min(2400, avg)) / 300)
      : 0;
  const adjustment = review.adjustment || 0;

  const total = p.total + weekly + adjustment;
  const fees = deductions(total, review);
  const deduction =
    (review.deduction || 0) + Object.values(fees).reduce((n, x) => n + x, 0);
  if (total < deduction || total < 0)
    throw Error("지급액과 공제액을 확인하세요.");
  return {
    ...p,
    ...fees,
    weekly,
    adjustment,
    deduction,
    total,
    net: total - deduction,
  };
}

export function breakdown(s, a) {
  const p = a.pay;
  return [
    "실근무 " +
      p.work +
      "분 · 연장 " +
      p.overtime +
      "분 · 야간 " +
      p.night +
      "분",
    "기준 시급 " +
      won(s.hourly) +
      " · 기본급 " +
      Math.min(p.work, 480) +
      "분 = " +
      won(p.base),
    "식대 " +
      won(s.meal) +
      " · 교통비 " +
      won(s.transport || 0) +
      " · 기타수당 " +
      won(s.allowance || 0),
    "연장분 " +
      (s.premium ? "150" : "100") +
      "% " +
      won(p.extra) +
      " · 휴일 추가 " +
      won(p.holiday || 0),
    "야간수당 " +
      won(Math.max(p.dark, s.fixed)) +
      " (고정 " +
      won(s.fixed) +
      ", 계산 " +
      won(p.dark) +
      ")",
    "주휴수당 " +
      won(p.weekly || 0) +
      (p.weekly ? " · 평균 주 " + a.review.average + "분 ÷ 5, 최대 480분" : ""),
    "정산 조정 " + won(p.adjustment || 0) + " · 공제 전 합계 " + won(p.total),
    ...(a.review?.statutory
      ? [
          "소득세 " +
            won(p.income) +
            " · 지방소득세 " +
            won(p.local) +
            (a.review.statutory.mode === "daily"
              ? " (일급 단독 지급)"
              : " (검토액)"),
          ...Object.entries(insurance).map(
            ([k, title]) =>
              title +
              " " +
              (a.review.statutory[k].applies ? "적용" : "제외") +
              " · 근로자 부담 " +
              won(p[k]),
          ),
          "기타 공제 " + won(a.review.deduction),
        ]
      : []),
    "공제 " +
      won(p.deduction || 0) +
      (a.review?.detail ? " · " + a.review.detail : ""),
    "지급액 " + won(p.net ?? p.total),
  ].join("\n");
}

export function summary(shifts) {
  const result = { count: 0, gross: 0, net: 0, paid: 0, unpaid: 0, draft: 0 };
  for (const s of shifts)
    for (const a of s.people) {
      if (!a.pay) continue;
      const value = a.pay.net ?? a.pay.total;
      result.count++;
      result.gross += a.pay.total;
      result.net += value;
      result[a.paid ? "paid" : a.closed ? "unpaid" : "draft"] += value;
    }
  return result;
}
