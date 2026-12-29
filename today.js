import { phoneOn } from "./link.js";
// "오늘 할 일": everything a signed-in role can act on now, across the
// centers it can see, most urgent first. Pure so tests can run it in node.
import { bounds } from "./onsite.js";
import { vacancies } from "./staffing.js";
import { dueDates } from "./presets.js";

const minute = 60000;
const order = { urgent: 0, warn: 1, info: 2 };
const dateOf = (now, offset = 0) =>
  new Date(now + 540 * minute + offset * 86400000).toISOString().slice(0, 10);
const short = (d) => +d.slice(5, 7) + "/" + +d.slice(8, 10);
const working = (a) => a.status === "확정" && !a.absent;

// perms: which pages the role can open (see web.jsx `visible`) and the role.
export function todayTasks(centers, jobs, now, { pages, role }) {
  const can = (p) => pages.includes(p);
  const today = dateOf(now),
    tomorrow = dateOf(now, 1);
  const tasks = [];
  const add = (c, t) => tasks.push({ center: c.id, centerName: c.name, ...t });
  for (const c of centers) {
    const live = c.shifts.filter((s) => s.date >= dateOf(now, -1));
    // Staffing: vacancies today/tomorrow, cancellation requests.
    if (can(0)) {
      for (const s of live) {
        const [start, end] = bounds(s);
        if (end <= now || s.date > tomorrow || !s.count) continue;
        const gap = vacancies(s);
        if (gap > 0) {
          const asked = s.people.filter((a) => a.status === "요청").length;
          add(c, {
            key: "gap" + s.id,
            tone:
              s.date === today || start - now < 12 * 60 * minute
                ? "urgent"
                : "warn",
            title: `출근 요청 필요 ${gap}명 · ${s.date === today ? "오늘" : "내일"} ${s.site} ${s.start}`,
            detail:
              (asked ? `답변 대기 ${asked}명 · ` : "") +
              `확정 ${s.people.filter(working).length} / ${s.count}명`,
            button: "출근 요청 보내기",
            page: 0,
            date: s.date,
            modal: { kind: "출근 요청", shift: s.id },
          });
        }
      }
      if (role !== "dispatch") {
        // The coming week of the fixed shifts, not made yet.
        const week = Array.from({ length: 7 }, (_, i) => dateOf(now, i + 1));
        const due = (c.presets || [])
          .flatMap((p) => dueDates(c, p, week, now))
          .sort();
        if (due.length)
          add(c, {
            key: "plan" + c.id,
            tone: due[0] === tomorrow ? "urgent" : "warn",
            title: `고정 근무 ${due.length}건 만들 차례`,
            detail: `${short(due[0])}부터 근무조가 없습니다. 2주 근무표에서 한 번에 만드세요.`,
            button: "근무표 열기",
            page: 0,
            date: due[0],
            modal: { kind: "2주 근무표" },
          });
        for (const s of live) {
          const n = s.people.filter((a) => a.withdrawal).length;
          if (n && bounds(s)[0] > now)
            add(c, {
              key: "withdraw" + s.id,
              tone: "urgent",
              title: `배정 취소 요청 ${n}건 · ${short(s.date)} ${s.site}`,
              detail: "근로자가 취소를 요청했습니다. 승인하거나 반려하세요.",
              button: "취소 요청 보기",
              page: 0,
              date: s.date,
              modal: { kind: "배정 변경", shift: s.id },
            });
        }
      }
    }
    // Contracts: unsigned before work (urgent), after work (warn), corrections.
    if (can(7)) {
      let before = 0,
        soonest = "",
        after = 0,
        corrections = 0;
      for (const s of c.shifts)
        for (const a of s.people) {
          if (a.correction) corrections++;
          if (!working(a) || (a.contract && !a.change)) continue;
          if (bounds(s)[0] > now) {
            if (s.date <= tomorrow) {
              before++;
              if (!soonest || s.date < soonest) soonest = s.date;
            }
          } else after++;
        }
      if (before)
        add(c, {
          key: "sign" + c.id,
          tone: "urgent",
          title: `근무 전 서명 필요 ${before}명`,
          detail: `${soonest === today ? "오늘" : "내일"} 근무자가 아직 계약서에 서명하지 않았습니다.`,
          button: "서명 받기",
          page: 7,
        });
      if (corrections)
        add(c, {
          key: "correction" + c.id,
          tone: "warn",
          title: `계약 정정 요청 ${corrections}건`,
          detail: "근로자가 계약 내용 정정을 요청했습니다.",
          button: "검토하기",
          page: 7,
        });
      if (after)
        add(c, {
          key: "late" + c.id,
          tone: "warn",
          title: `근무 후 미서명 ${after}건`,
          detail: "종이 계약서로 체결했다면 계약 화면에서 등록하세요.",
          button: "정리하기",
          page: 7,
        });
    }
    // Attendance: no check-in yet, or past days without hours.
    if (can(2) && role !== "payroll") {
      const asked = c.shifts
        .filter((s) => s.people.some((a) => a.timeRequest && !a.closed))
        .map((s) => s.date)
        .sort();
      if (asked.length)
        add(c, {
          key: "time" + c.id,
          tone: "warn",
          title: `근태 정정 요청 ${c.shifts.reduce((n, s) => n + s.people.filter((a) => a.timeRequest && !a.closed).length, 0)}건`,
          detail: "근로자가 출퇴근 시각을 고쳐 달라고 요청했습니다.",
          button: "요청 보기",
          page: 2,
          date: asked[0],
          monthly: true,
        });
      let missing = 0,
        missed = "",
        old = 0,
        oldest = "";
      for (const s of c.shifts) {
        const [start] = bounds(s);
        for (const a of s.people) {
          if (!working(a) || a.actual || a.closed) continue;
          if (
            s.date >= dateOf(now, -1) &&
            !a.checkin &&
            now >= start + 10 * minute
          ) {
            missing++;
            if (s.date > missed) missed = s.date;
          } else if (s.date < today && role !== "field") {
            old++;
            if (!oldest || s.date < oldest) oldest = s.date;
          }
        }
      }
      if (missing)
        add(c, {
          key: "checkin" + c.id,
          tone: "urgent",
          title: `출근 기록 없음 ${missing}명`,
          detail: "근무 시작 10분이 지났습니다. 출근 또는 결근을 기록하세요.",
          button: "출근 확인",
          // Those who arrange shifts handle arrivals on the same card.
          page: can(0) && role !== "dispatch" ? 0 : 2,
          date: missed,
        });
      if (old)
        add(c, {
          key: "hours" + c.id,
          tone: "warn",
          title: `지난 근태 미입력 ${old}건`,
          detail: `${short(oldest)}부터 퇴근 시각이 입력되지 않았습니다.`,
          button: "근태 입력",
          page: 2,
          date: oldest,
          monthly: true,
        });
    }
    // Payroll: review, close, pay.
    if (can(2) && role !== "field") {
      // Count, and open the month of the oldest one: early in a month the
      // work left over is usually last month's.
      const find = (test) => {
        const dates = c.shifts.flatMap((s) =>
          s.people.filter((a) => working(a) && test(a)).map(() => s.date),
        );
        return [dates.length, dates.sort()[0]];
      };
      const [review, reviewFrom] = find((a) => a.needsReview),
        [close, closeFrom] = find((a) => a.pay && !a.closed && !a.needsReview),
        [pay, payFrom] = find((a) => a.pay && a.closed && !a.paid);
      if (review)
        add(c, {
          key: "review" + c.id,
          tone: "warn",
          title: `급여 재검토 ${review}건`,
          detail: "근태가 바뀌어 지급액을 다시 확인해야 합니다.",
          button: "검토하기",
          page: 2,
          date: reviewFrom,
          monthly: true,
        });
      if (close)
        add(c, {
          key: "close" + c.id,
          tone: "info",
          title: `정산 마감 대기 ${close}건`,
          detail: "근태가 입력됐습니다. 지급액을 확인하고 마감하세요.",
          button: "마감하기",
          page: 2,
          date: closeFrom,
          monthly: true,
        });
      if (pay)
        add(c, {
          key: "pay" + c.id,
          tone: "info",
          title: `지급 대기 ${pay}건`,
          detail: "마감됐지만 지급 확인이 안 된 급여입니다.",
          button: "지급 확인",
          page: 2,
          date: payFrom,
          monthly: true,
        });
    }
    // Messages and the sending phone.
    if (can(3)) {
      const mine = jobs.filter((j) => j.center === c.id);
      const failed = mine.filter(
        (j) =>
          ["failed", "unknown"].includes(j.status) &&
          j.created > now - 3 * 86400000,
      ).length;
      const queued = mine.filter(
        (j) => j.status === "queued" && !(j.sendAt > now),
      ).length;
      const replies = (c.inbox || []).filter((x) => !x.read).length;
      if (replies)
        add(c, {
          key: "reply" + c.id,
          tone: "warn",
          title: `읽지 않은 답장 ${replies}건`,
          detail: "근로자가 발송폰으로 보낸 문자입니다.",
          button: "답장 보기",
          page: 3,
        });
      if (failed)
        add(c, {
          key: "sms" + c.id,
          tone: "warn",
          title: `확인이 필요한 문자 ${failed}건`,
          detail: "보내지 못했거나 보냈는지 알 수 없는 문자입니다.",
          button: "문자 확인",
          page: 3,
        });
      if (queued && !phoneOn(c, now))
        add(c, {
          key: "phone" + c.id,
          tone: "urgent",
          title: `발송폰 꺼짐 · 문자 ${queued}건 대기`,
          detail: "발송폰이 켜져 있고 인터넷에 연결되어야 문자가 나갑니다.",
          button: can(4) ? "발송폰 연결" : "문자 보기",
          page: can(4) ? 4 : 3,
        });
    }
  }
  return tasks.sort((a, b) => order[a.tone] - order[b.tone]);
}

// Today's shifts per center for the summary under the task list.
export function todayShifts(centers, now) {
  const today = dateOf(now);
  return centers.flatMap((c) =>
    c.shifts
      .filter((s) => s.date === today && s.count)
      .map((s) => ({
        center: c.id,
        centerName: c.name,
        s,
        confirmed: s.people.filter(working).length,
        checked: s.people.filter((a) => working(a) && (a.checkin || a.actual))
          .length,
      })),
  );
}
