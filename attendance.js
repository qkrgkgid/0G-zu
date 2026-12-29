import { interval, minutes, minutesOf, workIntervals } from "./domain.js";

// Attendance rules of one center. `grace`: minutes late that still count as on
// time and are paid from the planned start. `nudge`: text a no-show
// automatically `after` minutes past the start.
export const rulesOf = (c) => ({
  grace: 0,
  nudge: true,
  after: 10,
  version: 0,
  ...c?.attendanceRules,
});

// Minutes of a clock time, on the day closest to `near` (night shifts cross
// midnight, so 00:10 belongs after 23:50).
const place = (time, near) => {
  const t = minutes(time);
  return t + Math.round((near - t) / 1440) * 1440;
};

export function pausesWithin(breaks, start, end) {
  const [a, b] = interval(start, end);
  return (breaks || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => {
      if (!/^\d\d:\d\d-\d\d:\d\d$/.test(x)) return false;
      let [from, to] = interval(...x.split("-"));
      if (from < a) [from, to] = [from + 1440, to + 1440];
      return from >= a && to <= b;
    })
    .join(", ");
}

// The hours pay starts from. Coming early or leaving late does not add hours
// by itself: the plan stands until a person confirms the extra work. Coming
// late or leaving early shortens them. The recorded times are never changed.
export function recognized(s, a, grace = 0) {
  const [start, end] = interval(s.start, s.end);
  const came = a.checkin ? place(a.checkin, start) : start,
    left = a.checkout ? place(a.checkout, end) : end;
  const late = Math.max(0, came - start),
    leave = Math.max(0, end - left);
  const from = late > grace ? a.checkin : s.start,
    to = leave ? a.checkout : s.end;
  return {
    start: from,
    end: to,
    breaks: from === to ? "" : pausesWithin(s.breaks, from, to),
    early: Math.max(0, start - came),
    over: Math.max(0, left - end),
    late,
    leave,
  };
}
// The recorded times as they are, for confirmed extra work.
export function asRecorded(s, a) {
  const start = a.checkin || s.start,
    end = a.checkout || s.end;
  return {
    start,
    end,
    breaks: start === end ? "" : pausesWithin(s.breaks, start, end),
  };
}

// Minutes of `actual` outside the planned shift, before it and after it.
export function beyond(s, actual) {
  const [start, end] = interval(s.start, s.end);
  const from = place(actual.start, start);
  const [a, b] = interval(actual.start, actual.end);
  return {
    early: Math.max(0, start - from),
    over: Math.max(0, from + b - a - end),
  };
}

// A scanned time may be used as it is, or replaced by the planned one. Any
// other value, or a missing scan out, has to be explained.
export function needsReason(s, a, actual, grace = 0) {
  if (!a.qrIn && !a.qrOut) return false;
  const plan = recognized(s, a, grace);
  return (
    !!(a.qrIn && !a.qrOut) ||
    !!(a.qrIn && ![a.checkin, plan.start].includes(actual.start)) ||
    !!(a.qrOut && ![a.checkout, plan.end].includes(actual.end))
  );
}

// Time out during the shift is unpaid like a break, and also kept on its own.
export function withOut({ out, ...actual }) {
  const list = (out || "").trim();
  if (!list) return actual;
  const merged = {
    ...actual,
    breaks: [actual.breaks.trim(), list].filter(Boolean).join(", "),
  };
  workIntervals(merged);
  return { ...merged, out: list };
}
export function plainBreaks(actual) {
  const out = (actual.out || "").split(",").map((x) => x.trim());
  return (actual.breaks || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x && !out.includes(x))
    .join(", ");
}
const lengthOf = (list) =>
  (list || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .reduce((n, x) => {
      const [a, b] = interval(...x.split("-"));
      return n + b - a;
    }, 0);

export function detail(s, a, grace = 0) {
  const none = { late: 0, early: 0, out: 0, extra: 0 };
  if (a.absent || (!a.checkin && !a.actual)) return none;
  const [start, end] = interval(s.start, s.end);
  const from = place(a.actual?.start || a.checkin, start);
  const late = Math.max(0, from - start);
  let early = 0,
    extra = 0;
  if (a.actual) {
    const [x, y] = interval(a.actual.start, a.actual.end);
    early = Math.max(0, end - (from + y - x));
    const more = beyond(s, a.actual);
    extra = more.early + more.over;
  }
  return {
    late: late > grace ? late : 0,
    early,
    out: lengthOf(a.actual?.out),
    extra,
  };
}
export const span = (n) =>
  n < 60
    ? n + "분"
    : Math.floor(n / 60) + "시간" + (n % 60 ? " " + (n % 60) + "분" : "");
export function statusText(s, a, grace = 0) {
  if (a.absent) return "결근";
  if (!a.checkin && !a.actual) return "미입력";
  const x = detail(s, a, grace);
  return (
    [
      x.late && "지각 " + span(x.late),
      x.early && "조퇴 " + span(x.early),
      x.out && "외출 " + span(x.out),
      x.extra && "추가 인정 " + span(x.extra),
    ]
      .filter(Boolean)
      .join(" · ") || (a.actual ? "정상" : "출근")
  );
}

// Who is where right now, for one shift.
export function board(s, now, grace = 0, wait = 10) {
  const midnight = Date.parse(s.date + "T00:00:00+09:00");
  const [start, end] = interval(s.start, s.end).map(
    (n) => midnight + n * 60000,
  );
  const out = {
    phase: now < start ? "before" : now < end ? "on" : "after",
    total: 0,
    missing: [],
    here: [],
    left: [],
    noOut: [],
    absent: [],
    late: 0,
  };
  for (const a of s.people) {
    if (a.status !== "확정") continue;
    if (a.absent) {
      out.absent.push(a);
      continue;
    }
    out.total++;
    if (detail(s, a, grace).late) out.late++;
    if (!a.checkin && !a.actual) {
      if (now >= start)
        out.missing.push({
          a,
          minutes: Math.floor((now - start) / 60000),
        });
    } else if (a.actual || a.checkout) out.left.push(a);
    else if (now >= end + wait * 60000) out.noOut.push(a);
    else out.here.push(a);
  }
  return out;
}

// Everybody of one shift, once each, under what is going on with them now and
// what needs a hand first. Scheduling staff do not see attendance.
export function progress(s, now, grace = 0, plain = false) {
  const b = board(s, now, grace);
  const start = Date.parse(s.date + "T" + s.start + ":00+09:00");
  const pick = (test) => s.people.filter(test).map((a) => ({ a }));
  const leaving = new Set(
    s.people
      .filter((a) => a.status === "확정" && a.withdrawal)
      .map((a) => a.id),
  );
  const stay = (rows) => rows.filter(({ a }) => !leaving.has(a.id));
  const wrap = (list) => list.map((a) => ({ a }));
  const waiting = pick(
    (a) => a.status === "확정" && !a.absent && !a.checkin && !a.actual,
  );
  const groups = [
    ["withdraw", "취소 요청", pick((a) => leaving.has(a.id))],
    ["missing", "출근 확인", plain ? [] : stay(b.missing)],
    ["noOut", "퇴근 확인", plain ? [] : stay(wrap(b.noOut))],
    ["asked", "답변 대기", pick((a) => a.status === "요청")],
    ["silent", "답변 없음", pick((a) => a.status === "만료" && !a.full)],
    ["refused", "못 온다고 함", pick((a) => a.status === "거절")],
    [
      "sure",
      "확정",
      plain
        ? stay(pick((a) => a.status === "확정" && !a.absent))
        : b.phase === "before"
          ? stay(waiting)
          : [],
    ],
    ["here", "근무 중", plain ? [] : stay(wrap(b.here))],
    ["left", "퇴근", plain ? [] : stay(wrap(b.left))],
    ["absent", "결근", wrap(b.absent)],
  ];
  return {
    phase: b.phase,
    // From when people may scan in until nobody is left to scan.
    soon:
      now >= start - 60 * 60000 &&
      b.total > 0 &&
      (b.phase !== "after" || b.missing.length + b.noOut.length > 0),
    closed: s.people.filter((a) => a.status === "만료" && a.full).length,
    groups: groups
      .filter(([, , rows]) => rows.length)
      .map(([key, label, rows]) => ({ key, label, rows })),
  };
}

// Still worth texting: confirmed, and nothing recorded yet.
export function nudgeEligible(c, j) {
  const s = c.shifts.find((x) => x.id === j.shift);
  const a = s?.people.find((x) => x.id === j.worker);
  return (
    a?.status === "확정" &&
    !a.absent &&
    !a.checkin &&
    !a.actual &&
    !a.closed &&
    c.workers.some((w) => w.id === j.worker && w.phone === j.phone)
  );
}
// Automatic texts go out once per person, within the first hour, and only when
// someone else on the shift has checked in: a center that writes arrivals down
// later must not text everybody.
export function toNudge(c, now) {
  const rules = rulesOf(c);
  if (!rules.nudge) return [];
  const list = [];
  for (const s of c.shifts) {
    const start = Date.parse(s.date + "T" + s.start + ":00+09:00");
    if (now < start + rules.after * 60000 || now >= start + 60 * 60000)
      continue;
    if (!s.people.some((a) => a.status === "확정" && (a.checkin || a.actual)))
      continue;
    for (const a of s.people)
      if (
        a.status === "확정" &&
        !a.absent &&
        !a.checkin &&
        !a.actual &&
        !a.nudgedAt
      )
        list.push({ s, a });
  }
  return list;
}

// One row per worker, one cell per day of the month.
// Shifts after `today` have nothing to record yet and are left out.
export function timesheet(shifts, month, grace = 0, today = "9999") {
  const days = new Date(
    Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0),
  ).getUTCDate();
  const rows = new Map();
  for (const s of shifts) {
    if (!s.date.startsWith(month) || s.date > today) continue;
    for (const a of s.people) {
      if (a.status !== "확정") continue;
      const row =
        rows.get(a.id) ||
        rows
          .set(a.id, {
            id: a.id,
            cells: Array.from({ length: days }, () => null),
            days: 0,
            work: 0,
            overtime: 0,
            night: 0,
            late: 0,
            lateMinutes: 0,
            early: 0,
            earlyMinutes: 0,
            absent: 0,
            open: 0,
          })
          .get(a.id);
      const i = +s.date.slice(8, 10) - 1;
      const cell = (row.cells[i] ??= { work: 0, marks: [], worked: false });
      const mark = (x) => cell.marks.includes(x) || cell.marks.push(x);
      if (a.absent) {
        row.absent++;
        mark("결");
        continue;
      }
      if (!a.actual) {
        row.open++;
        mark("미");
        continue;
      }
      if (!cell.worked) row.days++;
      cell.worked = true;
      const m = minutesOf(a.actual),
        x = detail(s, a, grace);
      cell.work += m.work;
      row.work += m.work;
      row.overtime += m.overtime;
      row.night += m.night;
      if (x.late) {
        row.late++;
        row.lateMinutes += x.late;
        mark("지");
      }
      if (x.early) {
        row.early++;
        row.earlyMinutes += x.early;
        mark("조");
      }
      if (x.out) mark("외");
    }
  }
  return { days, rows: [...rows.values()] };
}
export const hoursText = (n) => String(Math.round((n / 60) * 10) / 10);
export const cellText = (x) =>
  !x
    ? ""
    : [x.worked && hoursText(x.work), ...x.marks].filter(Boolean).join(" ");
