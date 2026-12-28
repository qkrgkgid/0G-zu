import { day, interval } from "./domain.js";
import { repeated, sameSlot } from "./repeat.js";

// 고정 근무: the terms of a shift kept by the center, with the weekdays it
// runs on and the usual headcount. Shifts are made from it for real dates.
export const weekdays = "일월화수목금토";
export const weekdayOf = (date) => new Date(date + "T00:00:00Z").getUTCDay();
export const span = 14;
export const window = (n = span) => Array.from({ length: n }, (_, i) => day(i));

export function termsOf(s) {
  const { date, count, holiday, contractTemplate, ...terms } = repeated(s, {});
  return terms;
}
export const shiftFrom = (p, { date, count, holiday = false }, standard) =>
  repeated(p.terms, { date, count, holiday }, standard);

const passed = (s, date, now, edge) =>
  Date.parse(date + "T00:00:00+09:00") +
    interval(s.start, s.end)[edge] * 60000 <=
  now;

// What stands in the way of a new shift on this date: the shift that is
// already there, or the hour. A day somebody cancelled entirely is free again.
export function cellOf(c, p, date, now) {
  const want = { ...p.terms, date };
  const shift = c.shifts.find((x) => sameSlot(x, want));
  return { shift, past: !shift && passed(p.terms, date, now, 1) };
}

// Dates the preset runs on, not started, that nobody has decided about yet. Creating shifts
// marks the whole window as decided, so a day left out stays left out, and a
// day that was cancelled is not proposed again.
export function dueDates(c, p, dates, now) {
  return dates.filter(
    (date) =>
      p.days.includes(weekdayOf(date)) &&
      date > (p.reviewed || "") &&
      !passed(p.terms, date, now, 0) &&
      !c.shifts.some((x) => sameSlot({ ...x, count: 1 }, { ...p.terms, date })),
  );
}
