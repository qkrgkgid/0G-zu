import { eligible, restriction } from "./suitability.js";
import { interval, minutes } from "./domain.js";

export const reserved = (a) => !a.absent && ["확정", "요청"].includes(a.status);
export const vacancies = (s) =>
  Math.max(0, s.count - s.people.filter(reserved).length);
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

// Why a worker is not a candidate for this shift, in the order a manager
// would check it. Empty when available() holds.
export function unavailableReason(w, s) {
  const why = restriction(w, s);
  if (why) return why;
  if (w.preference === "비희망") return "재근무 비희망";
  const { skill = 0, certificates = [], hold } = w.profile || {};
  const last =
    s.end < s.start && s.end !== "00:00"
      ? new Date(Date.parse(s.date) + 86400000).toISOString().slice(0, 10)
      : s.date;
  if (hold && hold.from <= last && hold.until >= s.date)
    return "배정 보류 기간 (" + hold.from + "~" + hold.until + ")";
  const { minimum = 0, certificate = "" } = s.criteria || {};
  if (skill < minimum) return "숙련도 부족";
  if (
    certificate &&
    !certificates.some(
      (x) => x.name === certificate && (!x.until || x.until >= last),
    )
  )
    return "자격증 없음 · " + certificate;
  const choice = w.days[s.date];
  if (!choice || choice === "미정") return "희망 일정 미제출";
  if (choice === "불가") return "근무 불가로 응답";
  if (!available(w, s)) return "희망 시간대가 다름 (" + choice + ")";
  return "";
}

// Use the date closest to the planned start when a night shift crosses midnight.
export function attendance(s, a) {
  if (a.absent) return ["결근"];
  if (!a.checkin && !a.actual) return ["미입력"];
  const [start, end] = interval(s.start, s.end);
  let t = minutes(a.actual?.start || a.checkin);
  const offset = Math.round((start - t) / 1440) * 1440;
  const result = [];
  if (t + offset > start) result.push("지각");
  if (a.actual && interval(a.actual.start, a.actual.end)[1] + offset < end)
    result.push("조퇴");
  return result.length ? result : [a.actual ? "정상" : "출근"];
}

export function stats(shifts) {
  const all = {
    total: 0,
    present: 0,
    absent: 0,
    late: 0,
    early: 0,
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
        minutes: 0,
        history: [],
      };
      const labels = attendance(s, a);
      row.history.push({ date: s.date, site: s.site, labels });
      for (const x of [all, row]) {
        x.total++;
        if (a.absent) x.absent++;
        else if (a.actual || a.checkin) x.present++;
        if (labels.includes("지각")) x.late++;
        if (labels.includes("조퇴")) x.early++;
        x.minutes += a.pay?.work || 0;
      }
      workers.set(a.id, row);
    }
  return { all, workers: [...workers.values()] };
}
