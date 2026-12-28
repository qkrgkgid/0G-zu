import { levelFor, levels } from "./skills.js";
import { eligible, restriction } from "./suitability.js";
import { interval, minutes } from "./domain.js";
import { detail, statusText } from "./attendance.js";

export const reserved = (a) => !a.absent && ["확정", "요청"].includes(a.status);
export const vacancies = (s) =>
  Math.max(0, s.count - s.people.filter(reserved).length);
// Seats nobody has accepted yet. More people may be asked than there are seats:
// whoever accepts first gets one. vacancies() also leaves out seats that
// pending requests may still fill, for "how many more to ask".
export const seats = (s) =>
  Math.max(
    0,
    s.count - s.people.filter((a) => a.status === "확정" && !a.absent).length,
  );
const timeRange = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;
export function customHours(value) {
  return (
    typeof value === "string" &&
    timeRange.test(value) &&
    value.slice(0, 5) !== value.slice(6)
  );
}
export const willing = (value) =>
  ["가능", "주간", "야간"].includes(value) || customHours(value);
export function available(w, s) {
  const choice = w.days[s.date];
  if (customHours(choice)) {
    const [from, to] = interval(...choice.split("-"));
    const [start, end] = interval(s.start, s.end);
    return eligible(w, s) && start >= from && end <= to;
  }
  const start = minutes(s.start);
  return (
    eligible(w, s) &&
    ["가능", start >= 1080 || start < 360 ? "야간" : "주간"].includes(
      w.days[s.date],
    )
  );
}

// What the person said about that day. The request itself asks whether they
// can come and plans change, so no answer rules anybody out: it only decides
// who is recommended. tier 0 said yes, 1 has not answered, 2 said otherwise.
export function answerOf(w, s) {
  const choice = w.days[s.date] || "미정";
  if (choice === "미정") return { tier: 1, answer: "희망일 미제출" };
  if (choice === "불가") return { tier: 2, answer: "불가로 답함" };
  if (!available(w, s))
    return { tier: 2, answer: choice + "만 가능하다고 답함" };
  return { tier: 0, answer: "" };
}

// Why a worker cannot be asked for this shift at all, in the order a manager
// would check it. Empty when eligible() holds.
export function unavailableReason(w, s) {
  const why = restriction(w, s);
  if (why) return why;
  if (w.preference === "비희망") return "재근무 비희망";
  const { hold } = w.profile || {};
  const last =
    s.end < s.start && s.end !== "00:00"
      ? new Date(Date.parse(s.date) + 86400000).toISOString().slice(0, 10)
      : s.date;
  if (hold && hold.from <= last && hold.until >= s.date)
    return "배정 보류 기간 (" + hold.from + "~" + hold.until + ")";
  const level = levelFor(w, s.site);
  if (level < (s.criteria?.minimum || 0))
    return "숙련도 부족 (" + s.site + " " + levels[level] + ")";
  return "";
}

export function attendance(s, a, grace = 0) {
  if (a.absent) return ["결근"];
  if (!a.checkin && !a.actual) return ["미입력"];
  const x = detail(s, a, grace);
  const result = [x.late && "지각", x.early && "조퇴"].filter(Boolean);
  return result.length ? result : [a.actual ? "정상" : "출근"];
}

export function stats(shifts, grace = 0) {
  const all = {
    total: 0,
    present: 0,
    absent: 0,
    late: 0,
    early: 0,
    lateMinutes: 0,
    earlyMinutes: 0,
    minutes: 0,
  };
  const workers = new Map();
  for (const s of shifts)
    for (const a of s.people) {
      if (a.status !== "확정") continue;
      const row = workers.get(a.id) || {
        id: a.id,
        total: 0,
        present: 0,
        absent: 0,
        late: 0,
        early: 0,
        lateMinutes: 0,
        earlyMinutes: 0,
        minutes: 0,
        history: [],
      };
      const labels = attendance(s, a, grace);
      row.history.push({
        date: s.date,
        site: s.site,
        labels,
        text: statusText(s, a, grace),
      });
      for (const x of [all, row]) {
        x.total++;
        if (a.absent) x.absent++;
        else if (a.actual || a.checkin) x.present++;
        if (labels.includes("지각")) x.late++;
        if (labels.includes("조퇴")) x.early++;
        const { late, early } = detail(s, a, grace);
        x.lateMinutes += late;
        x.earlyMinutes += early;
        x.minutes += a.pay?.work || 0;
      }
      workers.set(a.id, row);
    }
  return { all, workers: [...workers.values()] };
}
