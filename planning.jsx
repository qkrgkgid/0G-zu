import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Users, CalendarDays } from "lucide-react";
import { day } from "./domain.js";
import { plan } from "./planning.js";
import "./planning.css";

const weekday = new Intl.DateTimeFormat("ko-KR", {
  weekday: "short",
  timeZone: "Asia/Seoul",
});
const label = (d) =>
  d.slice(5).replace("-", "/") + " (" + weekday.format(new Date(d)) + ")";
export function Planner({ data, date, pick, review, details }) {
  const days = useMemo(() => plan(data.centers, date, data.now), [data, date]);
  const [choice, select] = useState(date),
    [only, setOnly] = useState(false),
    [center, filter] = useState("");
  const selected = days.find((d) => d.date === choice) ?? days[0];
  const rows = selected.rows.filter(
    (r) => (!only || r.open > 0) && (!center || center === r.center),
  );
  const shiftRange = (delta) => {
    const next = new Date(Date.parse(date) + delta * 86400000)
      .toISOString()
      .slice(0, 10);
    pick(next);
    select(next);
  };
  const sum = (key) => days.reduce((n, d) => n + d[key], 0);
  return (
    <div className="planner">
      <section>
        <header>
          <div>
            <h2>
              <CalendarDays size={20} />
              2주 인력 계획
            </h2>
            <small>
              {date} ~ {days[13].date} · 전체 센터
            </small>
          </div>
          <div className="actions">
            <button className="ghost" onClick={() => shiftRange(-14)}>
              <ChevronLeft />
              이전 2주
            </button>
            <button
              className="ghost"
              onClick={() => {
                pick(day());
                select(day());
              }}
            >
              오늘부터
            </button>
            <button className="ghost" onClick={() => shiftRange(14)}>
              다음 2주
              <ChevronRight />
            </button>
          </div>
        </header>
        <div className="plan-summary">
          {[
            ["필요", sum("required")],
            ["확정", sum("confirmed")],
            ["응답 대기", sum("waiting")],
            ["추가 요청 가능", sum("open")],
          ].map(([k, n]) => (
            <div key={k}>
              <small>{k}</small>
              <b>{n}건</b>
            </div>
          ))}
        </div>
        <div className="plan-calendar">
          {days.map((d) => (
            <button
              key={d.date}
              aria-label={d.date + " 근무조 보기"}
              aria-pressed={selected.date === d.date}
              onClick={() => select(d.date)}
              className={d.short ? "short" : d.open ? "vacant" : ""}
            >
              <span className="wide-day">{label(d.date)}</span>
              <span className="small-day">
                {weekday.format(new Date(d.date))}
                <br />
                {Number(d.date.slice(-2))}
              </span>
              <b className="wide-day">
                {d.required ? d.confirmed + " / " + d.required : "—"}
              </b>
              <b className="small-day">
                {d.required ? d.confirmed + "/" + d.required : "—"}
              </b>
              <small className="wide-day">
                {d.short
                  ? "후보 부족 " + d.short
                  : d.open
                    ? "추가 " + d.open
                    : d.waiting
                      ? "대기 " + d.waiting
                      : !d.required
                        ? "미등록"
                        : d.confirmed === d.required
                          ? "충원 완료"
                          : "종료"}
              </small>
              <small className="small-day">
                {d.short
                  ? "부족"
                  : d.open
                    ? "모집"
                    : d.waiting
                      ? "대기"
                      : d.required
                        ? d.confirmed === d.required
                          ? "완료"
                          : "종료"
                        : ""}
              </small>
            </button>
          ))}
        </div>
        <small>
          날짜별 확정 / 필요 건수입니다. 날짜를 누르면 아래에서 근무조별 후보를
          확인할 수 있습니다.
        </small>
      </section>
      <section>
        <header>
          <h2>{label(selected.date)} 근무조</h2>
          <div className="actions">
            <select
              aria-label="계획표 센터"
              value={center}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="">전체 센터</option>
              {data.centers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              aria-pressed={only}
              className={only ? "" : "ghost"}
              onClick={() => setOnly(!only)}
            >
              빈자리만
            </button>
          </div>
        </header>
        {!rows.length && (
          <p>
            {selected.rows.length
              ? "조건에 맞는 근무조가 없습니다."
              : "등록된 근무조가 없습니다."}
          </p>
        )}
        {rows.map((r) => (
          <article className="plan-shift" key={r.id}>
            <div>
              <small>
                {r.name}
                {r.operator && " · " + r.operator}
              </small>
              <h3>{r.site}</h3>
              <span>
                {r.start} ~ {r.end}
                {r.end < r.start && " (익일)"}
              </span>
            </div>
            <div>
              <strong>
                확정 {r.confirmed} / 필요 {r.required}
              </strong>
              <small>
                응답 대기 {r.waiting} · 추가 요청 가능 {r.open}
              </small>
              {r.open > 0 && (
                <div className="pool">
                  <Users size={15} />
                  후보 {r.candidates}명{" "}
                  {r.unanswered > 0 &&
                    "· 희망일 미제출 " + r.unanswered + "명 "}
                  {r.short > 0 && <b>{r.short}명 부족</b>}
                </div>
              )}
              {r.shared > 0 && (
                <small className="overlap">
                  시간이 겹치는 다른 근무조에도 후보 {r.shared}명
                </small>
              )}
            </div>
            <div className="actions">
              <button
                className="ghost"
                onClick={() => details(r.center, selected.date)}
              >
                센터 배정표
              </button>
              {r.open > 0 && (
                <button onClick={() => review(r.center, r.id)}>
                  후보 확인
                </button>
              )}
            </div>
          </article>
        ))}
        <small className="legend">
          희망 시간과 다른 센터의 확정·응답 대기 근무를 확인합니다. 후보 부족은
          근무조별 빈자리와 희망일을 낸 후보 수의 차이입니다. 희망일을 내지 않은
          직원에게도 출근 요청을 보낼 수 있습니다. 여러 조에 후보로 표시된
          연락처는 한 곳에 요청하면 겹치는 조에서 제외됩니다.
        </small>
      </section>
    </div>
  );
}
