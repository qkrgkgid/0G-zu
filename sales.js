import { day } from "./domain.js";

export function price(c, s) {
  const client = c.clients?.find((x) => x.name === s.operator);
  return client?.rates.find((r) => r.from <= s.date)?.amount;
}

export function sales(c, s) {
  const saved = c.billing?.[s.id];
  const count = s.people.filter(
    (a) => a.status === "확정" && !a.absent && (a.checkin || a.actual),
  ).length;
  if (saved?.invoice || saved?.revenue != null) return { ...saved, count };
  const rate = price(c, s);
  if (rate)
    return {
      ...saved,
      count,
      rate,
      revenue: count * rate,
      expenses: saved?.expenses || 0,
    };
}

export function invoiceLines(c, operator, period) {
  return c.shifts
    .filter(
      (s) =>
        s.operator === operator &&
        s.count &&
        s.date.startsWith(period) &&
        !c.billing?.[s.id]?.invoice,
    )
    .flatMap((s) => {
      const b = sales(c, s);
      if (
        !b?.revenue ||
        !b.count ||
        s.date > day() ||
        s.people.some(
          (a) =>
            !a.absent &&
            (a.status === "요청" ||
              (a.status === "확정" &&
                (!a.closed || !a.actual || !a.pay || a.needsReview))),
        )
      )
        return [];
      return [
        {
          shift: s.id,
          date: s.date,
          site: s.site,
          start: s.start,
          count: b.count,
          rate: b.rate ?? null,
          revenue: b.revenue,
        },
      ];
    })
    .sort(
      (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start),
    );
}

export function balance(invoice) {
  return invoice.total - invoice.receipts.reduce((n, r) => n + r.amount, 0);
}
export function outstanding(centers, today = day()) {
  const result = { due: 0, late: 0 };
  for (const c of centers)
    for (const inv of c.invoices || []) {
      const amount = balance(inv);
      result.due += amount;
      if (inv.due < today) result.late += amount;
    }
  return result;
}
