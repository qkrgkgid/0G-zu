import { sales } from "./sales.js";
export const insurance = {
  pension: "국민연금",
  health: "건강보험",
  employment: "고용보험",
  injury: "산재보험",
};

// Single daily payment only. The withholding threshold is applied per payment.
export function dailyTax(gross, exempt = 0) {
  if (!Number.isSafeInteger(exempt) || exempt < 0 || exempt > gross)
    throw Error("비과세액을 확인하세요.");
  const raw = Math.floor((Math.max(0, gross - exempt - 150000) * 27) / 1000);
  const income = raw < 1000 ? 0 : Math.floor(raw / 10) * 10;
  return { income, local: Math.floor(income / 100) * 10 };
}

export function deductions(total, r) {
  const p = r.statutory;
  if (!p) return {};
  const { income, local } = p.mode === "daily" ? dailyTax(total, p.exempt) : p;
  const result = { income, local };
  for (const key of Object.keys(insurance)) {
    const fee = p[key];
    if (fee.amount && (!fee.applies || key === "injury"))
      throw Error("보험 적용 여부와 근로자 부담액을 확인하세요.");
    result[key] = fee.amount;
  }
  return result;
}

export function margins(centers, period) {
  const rows = new Map();
  for (const c of centers)
    for (const s of c.shifts) {
      if (!s.date.startsWith(period) || !s.count) continue;
      const operator = s.operator || "운영사 미등록";
      const key = JSON.stringify([c.id, operator]);
      const row = rows.get(key) || {
        key,
        center: c.name,
        operator,
        gross: 0,
        revenue: 0,
        expenses: 0,
        missing: 0,
        draft: 0,
      };
      const b = sales(c, s);
      if (b) {
        row.revenue += b.revenue;
        row.expenses += b.expenses;
      } else row.missing++;
      for (const a of s.people) {
        if (a.status !== "확정" || a.absent) continue;
        row.gross += a.pay?.total || 0;
        if (!a.closed || !a.pay) row.draft++;
      }
      row.margin = row.missing ? null : row.revenue - row.gross - row.expenses;
      rows.set(key, row);
    }
  return [...rows.values()];
}

export function payouts(shifts) {
  const map = new Map();
  for (const s of shifts)
    for (const a of s.people) {
      if (!a.closed || a.paid || !a.pay) continue;
      const amount = a.pay.net ?? a.pay.total;
      if (!amount) continue;
      const row = map.get(a.id) || {
        worker: a.id,
        amount: 0,
        items: [],
        daily: false,
      };
      row.items.push(s.id);
      row.amount += amount;
      if (a.review?.statutory?.mode === "daily") row.daily = true;
      map.set(a.id, row);
    }
  return [...map.values()];
}
