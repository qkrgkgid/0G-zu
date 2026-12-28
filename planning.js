import { eligible } from "./suitability.js";
import { bounds } from "./onsite.js";
import { reserved, vacancies, answerOf } from "./staffing.js";

const DAY = 86400000;
const dateAt = (start, offset) =>
  new Date(Date.parse(start) + offset * DAY).toISOString().slice(0, 10);

function group(map, key, item) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(item);
}

// A night shift on either side of the selected dates can overlap a visible shift.
export function plan(centers, start, now) {
  const days = Array.from({ length: 14 }, (_, i) => ({
    date: dateAt(start, i),
    required: 0,
    confirmed: 0,
    waiting: 0,
    open: 0,
    short: 0,
    rows: [],
  }));
  const byDate = new Map(days.map((d) => [d.date, d]));
  const before = dateAt(start, -1),
    after = dateAt(start, 14);
  const busy = new Map(),
    potential = new Map(),
    shifts = [];
  for (const center of centers) {
    const phones = new Map(center.workers.map((w) => [w.id, w.phone]));
    for (const shift of center.shifts) {
      if (shift.date < before || shift.date > after) continue;
      const [from, to] = bounds(shift);
      const item = { center, shift, from, to };
      shifts.push(item);
      for (const a of shift.people)
        if (reserved(a)) group(busy, phones.get(a.id), item);
    }
  }
  for (const item of shifts) {
    const { shift: s, center, from, to } = item;
    const open = to > now ? vacancies(s) : 0;
    const confirmed = s.people.filter(
      (a) => !a.absent && a.status === "확정",
    ).length;
    const waiting = s.people.filter((a) => a.status === "요청").length;
    const row = {
      center: center.id,
      name: center.name,
      id: s.id,
      site: s.site,
      operator: s.operator,
      start: s.start,
      end: s.end,
      required: s.count,
      confirmed,
      waiting,
      open,
      ended: to <= now,
      candidates: 0,
      unanswered: 0,
      shared: 0,
      short: 0,
    };
    if (open) {
      const assigned = new Set(
        s.people.filter((a) => a.status !== "만료").map((a) => a.id),
      );
      for (const w of center.workers) {
        const { tier } = answerOf(w, s);
        if (tier === 2 || !eligible(w, s) || assigned.has(w.id)) continue;
        if (busy.get(w.phone)?.some((x) => from < x.to && x.from < to))
          continue;
        // May be asked, but nobody knows yet whether they can come.
        if (tier === 1) {
          row.unanswered++;
          continue;
        }
        group(potential, w.phone, { row, from, to });
        row.candidates++;
      }
      row.short = Math.max(0, open - row.candidates);
    }
    const d = byDate.get(s.date);
    if (!d) continue;
    d.rows.push(row);
    for (const key of ["required", "confirmed", "waiting", "open", "short"])
      d[key] += row[key];
  }
  // For each phone, count each affected shift once even with three-way overlaps.
  for (const choices of potential.values()) {
    choices.sort((a, b) => a.from - b.from);
    let latestEnd = -Infinity;
    choices.forEach(({ row, from, to }, i) => {
      if (from < latestEnd || choices[i + 1]?.from < to) row.shared++;
      latestEnd = Math.max(latestEnd, to);
    });
  }
  for (const d of days)
    d.rows.sort(
      (a, b) =>
        b.short - a.short || b.open - a.open || a.start.localeCompare(b.start),
    );
  return days;
}
