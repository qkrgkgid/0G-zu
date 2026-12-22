import React from "react";
import { ChevronRight, CircleCheck } from "lucide-react";
import { todayTasks, todayShifts } from "./today.js";

const toneLabel = { urgent: "지금", warn: "오늘 중", info: "확인" };

// First screen for every role: only what this person can act on, most urgent
// first. Each row opens the exact screen (and dialog) that resolves it.
export function Today({ data, pages, roleLabel, dateLabel, go }) {
  const tasks = todayTasks(data.centers, data.jobs, data.now, {
    pages,
    role: data.role,
  });
  const many = data.centers.length > 1;
  const shifts = pages.includes(0) ? todayShifts(data.centers, data.now) : [];
  const urgent = tasks.filter((t) => t.tone === "urgent").length;
  return (
    <main className="today">
      <header>
        <div>
          <small>
            {many
              ? "전체 " + data.centers.length + "개 센터"
              : data.centers[0].name}{" "}
            &nbsp;/&nbsp; {roleLabel}
          </small>
          <h1>오늘 할 일</h1>
        </div>
        <span className="today-date">{dateLabel(data.now)}</span>
      </header>
      <section className="today-tasks">
        <h2>
          {tasks.length
            ? `처리할 일 ${tasks.length}건` +
              (urgent ? ` · 지금 해야 할 일 ${urgent}건` : "")
            : "지금 처리할 일이 없습니다"}
        </h2>
        <small>
          {tasks.length
            ? "급한 순서대로 정리했습니다. 버튼을 누르면 바로 처리 화면이 열립니다."
            : "새 일이 생기면 15초 안에 여기에 나타납니다."}
        </small>
        {!tasks.length && (
          <p className="today-clear">
            <CircleCheck /> 모두 처리했습니다
          </p>
        )}
        <ul>
          {tasks.map((t) => (
            <li key={t.key} className={"task " + t.tone}>
              <b className="task-tone">{toneLabel[t.tone]}</b>
              <div>
                <strong>{t.title}</strong>
                <small>
                  {many && t.centerName + " · "}
                  {t.detail}
                </small>
              </div>
              <button
                className={t.tone === "urgent" ? "" : "ghost"}
                onClick={() => go(t)}
              >
                {t.button} <ChevronRight />
              </button>
            </li>
          ))}
        </ul>
      </section>
      {shifts.length > 0 && (
        <section className="today-shifts">
          <h2>오늘 근무 {shifts.length}곳</h2>
          {shifts.map(({ center, centerName, s, confirmed, checked }) => (
            <button
              key={s.id}
              className="ghost today-shift"
              onClick={() => go({ center, page: 0, date: s.date })}
            >
              <span>
                <strong>
                  {many && centerName + " · "}
                  {s.site} {s.start}
                </strong>
                <small>
                  확정 {confirmed} / {s.count}명 · 출근 {checked}명
                </small>
              </span>
              <progress max={s.count || 1} value={confirmed} />
              <ChevronRight />
            </button>
          ))}
        </section>
      )}
    </main>
  );
}
