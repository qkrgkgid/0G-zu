import React, { Fragment, useState } from "react";
import { ChevronRight } from "lucide-react";
import { progress, rulesOf, span } from "./attendance.js";
import { reserved, seats, vacancies } from "./staffing.js";
import { eligible, requirements } from "./suitability.js";
import "./shiftcard.css";

const clock = (at) => new Date(at + 32400000).toISOString().slice(11, 16);

// People who need something: one line each, a few at a time.
function Rows({ rows, limit, children }) {
  const [all, show] = useState(false);
  const list = all ? rows : rows.slice(0, limit);
  return (
    <>
      {list.map((row) => (
        <Fragment key={row.a.id}>{children(row)}</Fragment>
      ))}
      {rows.length > list.length && (
        <button className="ghost" onClick={() => show(true)}>
          나머지 {rows.length - list.length}명 보기
        </button>
      )}
    </>
  );
}

// People who need nothing right now: names only.
function Names({ group, person, note }) {
  const [all, show] = useState(false);
  const rows = all ? group.rows : group.rows.slice(0, 12);
  return (
    <div className="shift-people">
      {rows.map(({ a }) => {
        return (
          <span key={a.id}>
            {person(a.id)?.name}
            <small>{note(a)}</small>
          </span>
        );
      })}
      {group.rows.length > rows.length && (
        <button className="ghost" onClick={() => show(true)}>
          외 {group.rows.length - rows.length}명
        </button>
      )}
    </div>
  );
}

// One shift from request to leaving work. Everybody appears once, under what
// is going on with them now, with only the buttons that move them on.
export function ShiftCard({ c, s, now, person, action, run, dispatch, wage }) {
  const { grace } = rulesOf(c);
  const { phase, soon, groups, closed } = progress(s, now, grace, dispatch);
  const sure = s.people.filter((a) => a.status === "확정" && !a.absent).length;
  const live = phase !== "after" && s.count > 0,
    open = seats(s),
    short = live ? vacancies(s) : 0;
  const rules = requirements(s);
  const act = (kind, a, extra) =>
    action(kind, { shift: s.id, worker: a.id, ...extra });
  const invite = (rows) =>
    confirm(
      (rows.length === 1
        ? person(rows[0].a.id)?.name + "님"
        : rows.length + "명") + "에게 출근 요청 문자를 다시 보낼까요?",
    ) &&
    run(
      "invite",
      { shift: s.id, workers: rows.map(({ a }) => a.id) },
      "출근 요청을 다시 보냅니다.",
    );
  // They called or said it in person instead of answering the text.
  const answer = (a, coming) => {
    const name = person(a.id)?.name + "님";
    return (
      confirm(
        coming
          ? name +
              "이 전화나 구두로 출근하겠다고 했나요?\n\n바로 확정하고, 계약서 링크가 담긴 확정 문자를 보냅니다."
          : name + "이 못 온다고 했나요?",
      ) &&
      run(
        "answer",
        { shift: s.id, workers: [a.id], coming },
        coming ? name + "을 확정했습니다." : "",
      )
    );
  };
  const accept = (a, main) =>
    live &&
    open > 0 && (
      <button className={main ? "" : "ghost"} onClick={() => answer(a, true)}>
        확정
      </button>
    );
  const enter = (a) => (
    <button
      className="ghost"
      onClick={() =>
        act("근태 입력", a, { punchRevision: a.qrOut || a.qrIn || 0 })
      }
    >
      근태 입력
    </button>
  );
  const dial = (a) => {
    const phone = person(a.id)?.phone;
    return (
      /^010\d{8}$/.test(phone || "") && (
        <a className="att-call" href={"tel:" + phone}>
          전화
        </a>
      )
    );
  };
  const again = (row) =>
    live &&
    open > 0 && (
      <button className="ghost" onClick={() => invite([row])}>
        다시 요청
      </button>
    );
  const back = (row) => (
    <>
      {again(row)}
      {accept(row.a)}
      {dial(row.a)}
    </>
  );
  // Groups that wait for a decision: what to say and which buttons to offer.
  const todo = {
    withdraw: {
      note: () => "근로자가 배정 취소를 요청했습니다",
      buttons: () =>
        !dispatch && (
          <button onClick={() => action("배정 변경", { shift: s.id })}>
            승인·반려
          </button>
        ),
    },
    missing: {
      note: ({ a, minutes }) =>
        (minutes ? span(minutes) + "째 " : "") +
        "출근 기록 없음" +
        (a.nudgedAt ? " · 확인 문자 " + clock(a.nudgedAt) : ""),
      buttons: ({ a }) => (
        <>
          <button onClick={() => act("출근 기록", a)}>출근</button>
          <button className="ghost" onClick={() => act("결근 기록", a)}>
            결근
          </button>
          {dial(a)}
          {phase === "on" ? (
            <button
              className="ghost"
              disabled={a.nudgedAt > now - 600000}
              onClick={() =>
                run(
                  "nudge",
                  { shift: s.id, worker: a.id },
                  person(a.id)?.name + "님에게 확인 문자를 보냅니다.",
                )
              }
            >
              확인 문자
            </button>
          ) : (
            enter(a)
          )}
        </>
      ),
    },
    noOut: {
      note: ({ a }) => "출근 " + a.checkin + " · 퇴근 기록 없음",
      buttons: ({ a }) => enter(a),
    },
    asked: {
      note: ({ a }) => (a.until ? clock(a.until) + "까지 답변 대기" : ""),
      buttons: ({ a }) => (
        <>
          {accept(a, true)}
          {live && (
            <button className="ghost" onClick={() => answer(a, false)}>
              못 온대요
            </button>
          )}
          {dial(a)}
        </>
      ),
    },
    silent: { note: () => "시간 안에 답하지 않음", buttons: back },
    refused: {
      note: ({ a }) =>
        a.answered?.by ? "전화·구두로 못 온다고 함" : "이번엔 어렵다고 답함",
      buttons: back,
    },
  };
  const notes = {
    sure: (a) =>
      dispatch || (a.contract && !a.change)
        ? ""
        : a.change
          ? "재서명 대기"
          : "계약 미서명",
    here: (a) => a.checkin,
    left: (a) =>
      a.actual
        ? a.actual.start + "~" + a.actual.end
        : a.checkin + "~" + a.checkout,
    absent: () => "",
  };
  return (
    <section className="shift-card">
      <header>
        <div>
          <h2>
            {s.operator && s.operator + " · "}
            {s.site}
          </h2>
          <small>
            {s.start} – {s.end}
            {wage && " · " + wage}
            {s.criteria && rules !== "별도 요건 없음" && " · " + rules}
          </small>
        </div>
        <strong className={live && open ? "short" : ""}>
          {s.count === 0
            ? "전체 취소"
            : "확정 " +
              sure +
              " / " +
              s.count +
              "명" +
              (live && open ? " · " + open + "명 부족" : "")}
        </strong>
      </header>
      {!dispatch &&
        s.people.some(
          (a) =>
            a.status === "확정" &&
            !a.absent &&
            !a.actual &&
            !eligible(person(a.id), s),
        ) && <strong>확정자 배정 요건 재검토 필요</strong>}
      {!groups.length && <p>아직 요청한 사람이 없습니다.</p>}
      {groups.map((g) => (
        <div className={"shift-group " + g.key} key={g.key}>
          <h3>
            {g.label} <em>{g.rows.length}</em>
          </h3>
          {todo[g.key] ? (
            <div>
              {g.key === "silent" && g.rows.length > 1 && live && open > 0 && (
                <button
                  className="ghost"
                  onClick={() => invite(g.rows.slice(0, 100))}
                >
                  {Math.min(100, g.rows.length)}명 모두 다시 요청
                </button>
              )}
              <Rows
                rows={g.rows}
                limit={
                  ["asked", "silent", "refused"].includes(g.key) ? 5 : Infinity
                }
              >
                {(row) => (
                  <div className="shift-row">
                    <div>
                      <strong>{person(row.a.id)?.name}</strong>
                      <small>{todo[g.key].note(row)}</small>
                    </div>
                    <div className="actions">{todo[g.key].buttons(row)}</div>
                  </div>
                )}
              </Rows>
            </div>
          ) : (
            <Names group={g} person={person} note={notes[g.key]} />
          )}
        </div>
      ))}
      {s.standby?.length > 0 && (
        <small>
          예비 {s.standby.length}명 ·{" "}
          {s.standby
            .slice(0, 5)
            .map((id) => person(id)?.name)
            .join(", ")}
          {s.standby.length > 5 && " 외"}
        </small>
      )}
      {closed > 0 && <small>정원이 차서 마감된 요청 {closed}명</small>}
      <div className="actions shift-actions">
        {live && open > 0 && (
          <button
            className={short ? "" : "ghost"}
            onClick={() => action("출근 요청", { shift: s.id })}
          >
            {short ? "출근 요청 보내기" : "더 요청하기"}
            <ChevronRight />
          </button>
        )}
        {!dispatch &&
          soon &&
          ["in", "out"].map((mode) => {
            const label = mode === "in" ? "출근 QR" : "퇴근 QR";
            return (
              <button
                key={mode}
                className="ghost"
                onClick={() => action("현장 " + label, { shift: s.id, mode })}
              >
                {label}
              </button>
            );
          })}
        <details className="shift-more">
          <summary>더보기</summary>
          <div className="actions">
            {!dispatch && (
              <button
                className="ghost"
                onClick={() => action("배정 변경", { shift: s.id })}
              >
                인원 변경·배정 취소
              </button>
            )}
            {live && !open && (
              <button
                className="ghost"
                onClick={() => action("출근 요청", { shift: s.id })}
              >
                예비 명단
              </button>
            )}
            {!dispatch && s.count > 0 && (
              <button
                className="ghost"
                onClick={() =>
                  action("출근 알림 예약", {
                    shift: s.id,
                    previous: s.notifyAt ?? null,
                  })
                }
              >
                출근 알림 예약{s.notifyAt && " · " + clock(s.notifyAt)}
              </button>
            )}
            {!dispatch && (
              <button
                className="ghost"
                onClick={() => action("근무 복사", { from: s.id })}
              >
                다른 날에 복사
              </button>
            )}
            {!dispatch && s.count > 0 && !s.people.some(reserved) && (
              <button
                className="ghost"
                onClick={() => action("배정 요건", { shift: s.id })}
              >
                배정 요건
              </button>
            )}
          </div>
        </details>
      </div>
    </section>
  );
}
