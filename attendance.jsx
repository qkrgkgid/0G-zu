import React, { useState } from "react";
import { day, interval } from "./domain.js";
import { vacancies } from "./staffing.js";
import {
  asRecorded,
  beyond,
  board,
  cellText,
  detail,
  hoursText,
  needsReason,
  plainBreaks,
  recognized,
  rulesOf,
  span,
  timesheet,
  withOut,
} from "./attendance.js";
import "./attendance.css";

const clockOf = (at) => new Date(at + 32400000).toISOString().slice(11, 16);

// Live state of each shift of the day, problems first, handled on the spot.
export function Board({
  c,
  shifts,
  now,
  person,
  action,
  run,
  call,
  canInvite,
  contracts,
}) {
  const { grace } = rulesOf(c);
  const rows = shifts
    .map((s) => ({ s, b: board(s, now, grace) }))
    .filter(({ b }) => b.total || b.absent.length);
  if (!rows.length) return null;
  const act = (kind, s, a, extra = {}) =>
    action(kind, { worker: a.id, shift: s.id, ...extra });
  const contract = (s, a) =>
    contracts &&
    a.contract && (
      <button className="ghost" onClick={() => act("계약 관리", s, a)}>
        계약 관리
      </button>
    );
  return (
    <div className="att-board" aria-label="출근 현황판">
      {rows.map(({ s, b }) => {
        const came = b.total - b.missing.length;
        const open = b.phase !== "after" ? vacancies(s) : 0;
        const done =
          b.phase === "after" && !b.missing.length && !b.noOut.length;
        return (
          <article key={s.id}>
            <header>
              <div>
                <strong>{s.site}</strong>
                <small>
                  {s.start} ~ {s.end} ·{" "}
                  {{ before: "시작 전", on: "근무 중", after: "종료" }[b.phase]}
                </small>
              </div>
              {!done && (
                <div className="actions">
                  {["in", "out"].map((mode) => {
                    const label = mode === "in" ? "출근 QR" : "퇴근 QR";
                    return (
                      <button
                        key={mode}
                        className="ghost"
                        onClick={() =>
                          action("현장 " + label, { shift: s.id, mode })
                        }
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}
            </header>
            <dl className="att-counts">
              {[
                ["출근", b.phase === "before" ? b.here.length : came, ""],
                ["확정", b.total, ""],
                ["미출근", b.missing.length, "bad"],
                ["지각", b.late, "warn"],
                ["퇴근 누락", b.noOut.length, "warn"],
                ["결근", b.absent.length, "bad"],
              ].map(([label, n, tone]) => (
                <div key={label} className={n && tone ? tone : ""}>
                  <dt>{label}</dt>
                  <dd>{n}</dd>
                </div>
              ))}
            </dl>
            {b.missing.map(({ a, minutes }) => {
              const w = person(a.id);
              const phone = /^010\d{8}$/.test(w.phone || "") && w.phone;
              const recent = a.nudgedAt > now - 600000;
              return (
                <div className="att-issue bad" key={a.id}>
                  <div>
                    <strong>{w.name}</strong>
                    <small>
                      {minutes ? span(minutes) + "째 " : ""}출근 기록 없음
                      {a.nudgedAt &&
                        " · 확인 문자 " + clockOf(a.nudgedAt) + " 등록"}
                    </small>
                  </div>
                  <div className="actions">
                    {phone && (
                      <a className="att-call" href={"tel:" + phone}>
                        전화
                      </a>
                    )}
                    {b.phase === "after" && (
                      <button
                        className="ghost"
                        onClick={() =>
                          act("근태 입력", s, a, {
                            punchRevision: a.qrOut || a.qrIn || 0,
                          })
                        }
                      >
                        근태 입력
                      </button>
                    )}
                    {b.phase === "on" && (
                      <button
                        className="ghost"
                        disabled={recent}
                        onClick={() =>
                          run(
                            "nudge",
                            { worker: a.id, shift: s.id },
                            w.name + "님에게 보낼 확인 문자를 등록했습니다.",
                          )
                        }
                      >
                        확인 문자
                      </button>
                    )}
                    <button onClick={() => act("출근 기록", s, a)}>출근</button>
                    <button
                      className="ghost"
                      onClick={() => act("결근 기록", s, a)}
                    >
                      결근
                    </button>
                    {contract(s, a)}
                  </div>
                </div>
              );
            })}
            {b.noOut.map((a) => (
              <div className="att-issue warn" key={a.id}>
                <div>
                  <strong>{person(a.id).name}</strong>
                  <small>출근 {a.checkin} · 퇴근 기록 없음</small>
                </div>
                <div className="actions">
                  <button
                    className="ghost"
                    onClick={() =>
                      act("근태 입력", s, a, {
                        punchRevision: a.qrOut || a.qrIn || 0,
                      })
                    }
                  >
                    근태 입력
                  </button>
                  {contract(s, a)}
                </div>
              </div>
            ))}
            {open > 0 && canInvite && (
              <div className="att-issue">
                <div>
                  <strong>빈자리 {open}명</strong>
                  <small>
                    {b.absent.length
                      ? "결근 " +
                        b.absent.map((a) => person(a.id).name).join(", ")
                      : "아직 채우지 못한 인원입니다."}
                  </small>
                </div>
                <button onClick={() => action("출근 요청", { shift: s.id })}>
                  대체 인력 요청
                </button>
              </div>
            )}
            {(b.here.length > 0 || b.left.length > 0) && (
              <details>
                <summary>
                  근무 중 {b.here.length}명 · 퇴근 {b.left.length}명
                </summary>
                <p className="att-names">
                  {[...b.here, ...b.left].map((a) => {
                    const { late } = detail(s, a, grace);
                    return (
                      <span key={a.id} className={late ? "late" : ""}>
                        {person(a.id).name}{" "}
                        <small>
                          {a.checkin || a.actual?.start}
                          {(a.checkout || a.actual) &&
                            "~" + (a.checkout || a.actual.end)}
                          {late > 0 && " 지각 " + span(late)}
                        </small>
                      </span>
                    );
                  })}
                </p>
              </details>
            )}
          </article>
        );
      })}
    </div>
  );
}

const valid = (x) => {
  try {
    interval(x.start, x.end);
    return withOut(x);
  } catch {
    return null;
  }
};

// One person's hours: starts from the recognized times, shows what was
// recorded, and asks before anything beyond the plan is paid.
export function HoursForm({ c, s, a, w, field, run, revision }) {
  const { grace } = rulesOf(c);
  const plan = recognized(s, a, grace);
  const first = a.actual
    ? { ...a.actual, breaks: plainBreaks(a.actual), out: a.actual.out || "" }
    : { start: plan.start, end: plan.end, breaks: plan.breaks, out: "" };
  const [v, set] = useState(first),
    [reason, explain] = useState(""),
    [extra, vouch] = useState(false),
    [sure, confirmAll] = useState(false),
    [busy, lock] = useState(false),
    [reply, answer] = useState(null);
  const change = (next) => {
    set({ ...v, ...next });
    vouch(false);
    confirmAll(false);
  };
  const actual = valid(v);
  const more = actual ? beyond(s, actual) : { early: 0, over: 0 };
  const added = more.early + more.over,
    recorded = plan.early + plan.over;
  const why = !!a.actual || (actual && needsReason(s, a, actual, grace));
  const ask = a.timeRequest;
  const input = (name, title, props = {}) => (
    <label>
      {title}
      <input
        name={name}
        value={v[name]}
        onChange={(e) => change({ [name]: e.target.value })}
        {...props}
      />
    </label>
  );
  return (
    <>
      {ask && (
        <div className="att-request">
          <strong>
            근로자 정정 요청 · {ask.start} ~ {ask.end}
          </strong>
          <p>{ask.reason}</p>
          <div className="actions">
            <button
              type="button"
              className="ghost"
              onClick={() => {
                change({ start: ask.start, end: ask.end });
                explain("근로자 정정 요청 반영");
              }}
            >
              요청 시각 넣기
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => answer(reply === null ? "" : null)}
            >
              {reply === null ? "반려" : "반려 취소"}
            </button>
          </div>
          {reply !== null && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                lock(true);
                await run(
                  "rejectTime",
                  { shift: s.id, worker: w.id, request: ask.id, reply },
                  "반려 사유를 문자로 등록했습니다.",
                );
                lock(false);
              }}
            >
              <label>
                반려 사유 · 근로자에게 문자로 보냅니다
                <input
                  required
                  maxLength={100}
                  value={reply}
                  onChange={(e) => answer(e.target.value)}
                />
              </label>
              <button disabled={busy}>반려하기</button>
            </form>
          )}
        </div>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          lock(true);
          await run("attend", {
            start: v.start,
            end: v.end,
            breaks: v.breaks,
            out: v.out,
            reason: reason || undefined,
            extra,
            request: ask?.id,
            shift: s.id,
            worker: w.id,
            punchRevision: revision,
          });
          lock(false);
        }}
      >
        <p className="att-plan">
          예정 {s.start} ~ {s.end}
          {(a.checkin || a.checkout) &&
            ` · 기록 ${a.checkin || "—"} ~ ${a.checkout || "—"}`}
        </p>
        {!a.actual && recorded > 0 && (
          <div className="att-note">
            <p>
              {[
                plan.early && span(plan.early) + " 일찍",
                plan.over && span(plan.over) + " 늦게",
              ]
                .filter(Boolean)
                .join(", ")}{" "}
              찍혔습니다. 아래에는 예정 시각이 들어 있습니다. 그 시간에 준비나
              정리 등 일을 시켰다면 근무시간이므로 넣어야 합니다.
            </p>
            <button
              type="button"
              className="ghost"
              onClick={() => change(asRecorded(s, a))}
            >
              찍은 시각대로 인정
            </button>
          </div>
        )}
        <div className="two">
          {input("start", "인정 출근", { type: "time", required: true })}
          {input("end", "인정 퇴근", { type: "time", required: true })}
        </div>
        {input("breaks", "무급 휴게 구간 · 여러 구간은 쉼표로 구분", {
          placeholder: "12:00-13:00",
        })}
        {input("out", "외출 구간 · 없으면 비워 두세요 (무급)", {
          placeholder: "15:00-15:30",
        })}
        {!actual && (
          <p role="alert">
            시각과 구간을 확인하세요. 휴게와 외출은 근무시간 안에서 겹치지 않게
            12:00-13:00처럼 적습니다.
          </p>
        )}
        {why && (
          <label>
            {a.actual ? "근태 수정 사유" : "기록과 다르게 입력하는 사유"}
            <input
              name="reason"
              required
              maxLength={100}
              value={reason}
              onChange={(e) => explain(e.target.value)}
            />
          </label>
        )}
        {added > 0 && (
          <label className="att-extra">
            <input
              type="checkbox"
              name="extra"
              required
              checked={extra}
              onChange={(e) => vouch(e.target.checked)}
            />{" "}
            예정보다 {span(added)} 더 인정합니다. 실제로 일한 시간입니다.
          </label>
        )}
        <label>
          <input
            type="checkbox"
            required
            checked={sure}
            onChange={(e) => confirmAll(e.target.checked)}
          />{" "}
          실제 근무와 휴게를 확인했습니다.
        </label>
        <button disabled={busy || !actual}>
          {busy ? "처리 중…" : field ? "근태 저장" : "근태 저장 및 계산"}
        </button>
      </form>
    </>
  );
}

export function Timesheet({ c, shifts, month, person, workbook }) {
  const { grace } = rulesOf(c);
  const { days, rows } = timesheet(shifts, month, grace, day());
  const [error, fail] = useState("");
  if (!rows.length) return null;
  const list = rows
    .map((r) => ({ ...r, name: person(r.id).name }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  const heads = Array.from({ length: days }, (_, i) => i + 1);
  const weekday = (d) =>
    new Date(month + "-" + String(d).padStart(2, "0")).getUTCDay();
  const totals = [
    ["근무일", (r) => r.days],
    ["실근무(시간)", (r) => +hoursText(r.work)],
    ["연장(시간)", (r) => +hoursText(r.overtime)],
    ["야간(시간)", (r) => +hoursText(r.night)],
    ["지각", (r) => r.late],
    ["지각(분)", (r) => r.lateMinutes],
    ["조퇴", (r) => r.early],
    ["조퇴(분)", (r) => r.earlyMinutes],
    ["결근", (r) => r.absent],
    ["미입력", (r) => r.open],
  ];
  async function save() {
    fail("");
    try {
      const { bytes } = await workbook(
        {},
        {
          table: {
            name: month + " 출근부",
            rows: [
              [
                "성명",
                ...heads.map((d) => d + "일"),
                ...totals.map(([k]) => k),
              ],
              ...list.map((r) => [
                r.name,
                ...r.cells.map(cellText),
                ...totals.map(([, f]) => f(r)),
              ]),
              [],
              [
                "숫자는 실근무 시간 · 지 지각 · 조 조퇴 · 외 외출 · 결 결근 · 미 근태 미입력",
              ],
            ],
            widths: [14, ...heads.map(() => 7), ...totals.map(() => 11)],
          },
        },
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([bytes]));
      link.download = "timesheet-" + month + ".xlsx";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    } catch (e) {
      fail(e.message);
    }
  }
  return (
    <section className="timesheet">
      <header className="work-head">
        <h2>
          월별 출근부
          <small>
            {c.name} · {rows.length}명
          </small>
        </h2>
        <button className="ghost" onClick={save}>
          출근부 엑셀
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      <div className="grid-scroll">
        <table>
          <thead>
            <tr>
              <th>성명</th>
              {heads.map((d) => (
                <th key={d} data-weekend={[0, 6].includes(weekday(d)) || null}>
                  {d}
                </th>
              ))}
              {totals.map(([k]) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id}>
                <th>{r.name}</th>
                {r.cells.map((x, i) => (
                  <td
                    key={i}
                    className={
                      x?.marks.includes("결")
                        ? "bad"
                        : x?.marks.length
                          ? "warn"
                          : x
                            ? "ok"
                            : ""
                    }
                  >
                    {cellText(x)}
                  </td>
                ))}
                {totals.map(([k, f]) => (
                  <td key={k} className="sum">
                    {f(r) || ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        숫자는 실근무 시간 · 지 지각 · 조 조퇴 · 외 외출 · 결 결근 · 미 근태
        미입력
      </small>
    </section>
  );
}

export function AttendanceRules({ c, run, Form, Field }) {
  const r = rulesOf(c);
  return (
    <section key={c.id + r.version}>
      <h2>근태 기준</h2>
      <Form
        submit={(v) =>
          run(
            "attendanceRules",
            {
              grace: Number(v.grace),
              after: Number(v.after),
              nudge: v.nudge === "on",
              version: r.version,
            },
            "근태 기준을 저장했습니다.",
          )
        }
      >
        <Field
          title="지각으로 보지 않는 시간(분)"
          name="grace"
          type="number"
          min="0"
          max="30"
          value={r.grace}
        />
        <small>
          이 시간 안에 온 사람은 정시 출근으로 표시하고 예정 시각부터 임금을
          계산합니다. 0이면 1분만 늦어도 지각입니다.
        </small>
        <label>
          <input type="checkbox" name="nudge" defaultChecked={r.nudge} /> 출근
          기록이 없는 사람에게 확인 문자 자동 발송
        </label>
        <Field
          title="시작 몇 분 뒤에 보낼까요?"
          name="after"
          type="number"
          min="5"
          max="50"
          value={r.after}
        />
        <small>
          한 사람에게 한 번만 보냅니다. 같은 근무조에 출근 기록이 한 명도 없으면
          보내지 않습니다.
        </small>
      </Form>
    </section>
  );
}

// The worker's own record, and a way to say it is wrong before it is closed.
export function MyTimes({ a, brief, shift, act }) {
  const [open, show] = useState(false),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  if (!a.checkin && !a.actual && !a.canRequestTime && !a.timeRequest)
    return null;
  return (
    <div className="my-times">
      <h3>내 출퇴근 기록</h3>
      <dl>
        <div>
          <dt>찍은 시각</dt>
          <dd>
            {a.checkin || "—"} ~ {a.checkout || "—"}
          </dd>
        </div>
        <div>
          <dt>급여에 인정된 시각</dt>
          <dd>
            {a.actual
              ? a.actual.start +
                " ~ " +
                a.actual.end +
                (a.actual.breaks ? " · 휴게 " + a.actual.breaks : "")
              : "담당자 확인 전"}
          </dd>
        </div>
      </dl>
      {a.timeRequest && (
        <p role="status">
          정정 요청 확인 중 · {a.timeRequest.start} ~ {a.timeRequest.end}
        </p>
      )}
      {!a.timeRequest && a.timeAnswer && (
        <p role="status">
          {a.timeAnswer.result === "반영"
            ? "담당자가 정정 요청을 확인했습니다. 인정된 시각을 다시 확인하세요."
            : "정정 요청이 반영되지 않았습니다. 사유 · " + a.timeAnswer.reply}
        </p>
      )}
      {a.canRequestTime && !open && (
        <button type="button" className="ghost" onClick={() => show(true)}>
          시각이 달라요 · 정정 요청
        </button>
      )}
      {a.canRequestTime && open && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const v = Object.fromEntries(new FormData(e.currentTarget));
            lock(true);
            fail("");
            try {
              await act("requestTime", { shift, ...v });
              show(false);
            } catch (err) {
              fail(err.message);
            } finally {
              lock(false);
            }
          }}
        >
          <div className="two">
            <label>
              실제 출근
              <input
                type="time"
                name="start"
                required
                defaultValue={a.actual?.start || a.checkin || brief.start}
              />
            </label>
            <label>
              실제 퇴근
              <input
                type="time"
                name="end"
                required
                defaultValue={a.actual?.end || a.checkout || brief.end}
              />
            </label>
          </div>
          <label>
            무엇이 다른가요?
            <input
              name="reason"
              required
              maxLength={100}
              placeholder="예) 퇴근 QR을 못 찍었습니다"
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button disabled={busy}>요청 보내기</button>
            <button type="button" className="ghost" onClick={() => show(false)}>
              취소
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
