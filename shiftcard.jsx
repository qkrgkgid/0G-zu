import React, { useState } from "react";
import { ChevronRight } from "lucide-react";
import { progress, rulesOf, span } from "./attendance.js";
import { reserved, seats, vacancies } from "./staffing.js";
import { eligible, requirements } from "./suitability.js";
import "./shiftcard.css";

const clock = (at) => new Date(at + 32400000).toISOString().slice(11, 16);

// People who need nothing right now: names only.
function Names({ group, person, note, call }) {
  const [all, show] = useState(false);
  const rows = all ? group.rows : group.rows.slice(0, 12);
  return (
    <div className="shift-people">
      {rows.map(({ a }) => {
        const w = person(a.id),
          phone = call && /^010\d{8}$/.test(w?.phone || "") && w.phone;
        const text = (
          <>
            {w?.name}
            <small>{note(a)}</small>
          </>
        );
        return phone ? (
          <a key={a.id} href={"tel:" + phone} title="전화 걸기">
            {text}
          </a>
        ) : (
          <span key={a.id}>{text}</span>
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
    silent: { note: () => "시간 안에 답하지 않음", buttons: again },
    refused: { note: () => "이번엔 어렵다고 답함", buttons: again },
  };
  const notes = {
    asked: (a) => (a.until ? clock(a.until) + "까지" : ""),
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
              {g.rows.map((row) => (
                <div className="shift-row" key={row.a.id}>
                  <div>
                    <strong>{person(row.a.id)?.name}</strong>
                    <small>{todo[g.key].note(row)}</small>
                  </div>
                  <div className="actions">{todo[g.key].buttons(row)}</div>
                </div>
              ))}
            </div>
          ) : (
            <Names
              group={g}
              person={person}
              note={notes[g.key]}
              call={g.key === "asked"}
            />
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
