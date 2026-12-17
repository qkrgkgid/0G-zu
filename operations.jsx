import React, { useState } from "react";
import { won } from "./domain.js";
import { ledger, months } from "./operations.js";

export const kst = (t) => new Date(t + 32400000).toISOString().slice(0, 16);
export function Trend({ c, date, open }) {
  const rows = months(c.shifts, date);
  const high = Math.max(...rows.map((x) => x.gross), 1);
  const last = rows.at(-1);
  return (
    <section className="trend">
      <header>
        <h3>월별 인건비</h3>
        <small>근무일 기준 · 공제 전</small>
      </header>
      <h2>{won(last.gross)}</h2>
      <small>
        {last.month} · 정산 {last.count}건 · 미지급 {won(last.unpaid)}
      </small>
      <div className="bars">
        {rows.map((x) => (
          <button
            className="ghost"
            key={x.month}
            aria-label={x.month + " 인건비 " + won(x.gross)}
            title={won(x.gross)}
            onClick={() => open(x.month + "-01")}
          >
            <span>
              <i style={{ height: (100 * x.gross) / high + "%" }} />
            </span>
            {Number(x.month.slice(5))}월
          </button>
        ))}
      </div>
      <small>월을 선택하면 해당 월의 정산 내역을 엽니다.</small>
    </section>
  );
}
export function History({ shifts, person }) {
  const [query, set] = useState("");
  const rows = ledger(shifts);
  return (
    <details>
      <summary>근로자별 급여 이력 · {rows.length}명</summary>
      <p>선택 기간의 근무일 기준 · 공제 후 금액</p>
      <input
        type="search"
        placeholder="근로자 이름 검색"
        aria-label="급여 이력 검색"
        value={query}
        onChange={(e) => set(e.target.value)}
      />
      {rows
        .filter((x) => person(x.id).name.includes(query.trim()))
        .map((row) => (
          <details key={row.id}>
            <summary>
              {person(row.id).name} · {row.id.slice(-6)} · 지급 {won(row.paid)}{" "}
              / {won(row.total)}
            </summary>
            {row.items.map((x) => (
              <div className="line" key={x.shift}>
                <div>
                  {x.date} · {x.site}
                  <small>
                    {x.paid
                      ? x.paid + " 지급"
                      : x.closed
                        ? "미지급"
                        : "검토 중"}
                  </small>
                </div>
                <b>{won(x.amount)}</b>
              </div>
            ))}
          </details>
        ))}
    </details>
  );
}
