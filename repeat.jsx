import React, { useState } from "react";
import { day, won, wageLabel, pay } from "./domain.js";
import { ContractSheet, sheetData } from "./contract-sheet.js";
import { inspectContract } from "./inspection.js";
import { rosterVersion } from "./roster.js";
import {
  repeated,
  recentKinds,
  sameSlot,
  canRepeat,
  nextDays,
} from "./repeat.js";

const weekday = (d) => "일월화수목금토"[new Date(d + "T00:00:00Z").getUTCDay()];
const short = (d) => Number(d.slice(5, 7)) + "/" + Number(d.slice(8));

// Register the same shift again on other days without retyping the contract.
export function RepeatShift({ c, first, run, done }) {
  const [kinds] = useState(() => {
    const list = recentKinds(c.shifts);
    const s = c.shifts.find((x) => x.id === first);
    return s && canRepeat(s) ? [s, ...list.filter((x) => x.id !== s.id)] : list;
  });
  const [id, choose] = useState(kinds[0]?.id);
  const s = c.shifts.find((x) => x.id === id);
  const [dates, pick] = useState([]);
  const [count, setCount] = useState(s?.count || 1);
  const [holiday, setHoliday] = useState(!!s?.holiday);
  const [approved, approve] = useState(false);
  const [busy, lock] = useState(false);
  if (!s)
    return (
      <p>
        복사할 근무조가 없습니다. 근무조를 한 번 등록하면 다음부터 날짜만 골라
        다시 등록할 수 있습니다.
      </p>
    );
  const standard = c.contractTemplate?.auto
    ? c.contractTemplate
    : c.autoTemplate;
  const make = (date) => repeated(s, { date, count, holiday }, standard);
  const taken = (date) => c.shifts.some((x) => sameSlot(x, make(date)));
  const sample = make([...dates].sort()[0] || day(1));
  const errors = [
    ...new Set(dates.flatMap((d) => inspectContract(make(d)).errors)),
  ];
  const reset = () => approve(false);
  return (
    <form
      className="repeat"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        lock(true);
        try {
          const list = [...dates].sort();
          const r = await run("copyShift", {
            shift: s.id,
            version: rosterVersion(s),
            templateVersion: sample.contractTemplate?.version || 0,
            dates: list,
            count,
            holiday,
            approved,
          });
          if (r) done(r, list);
        } finally {
          lock(false);
        }
      }}
    >
      <label>
        어떤 근무를 다시 등록할까요?
        <select
          value={id}
          onChange={(e) => {
            const next = c.shifts.find((x) => x.id === e.target.value);
            choose(next.id);
            setCount(next.count || 1);
            setHoliday(!!next.holiday);
            pick([]);
            reset();
          }}
        >
          {kinds.map((x) => (
            <option key={x.id} value={x.id}>
              {x.site} · {x.start}~{x.end} · {wageLabel(x)} ({short(x.date)}{" "}
              근무)
            </option>
          ))}
        </select>
      </label>
      <fieldset className="when">
        <legend>
          근무일 <b>{dates.length}일</b> 선택
        </legend>
        <div className="day-grid">
          {nextDays().map((d) => {
            const has = taken(d),
              on = dates.includes(d);
            return (
              <button
                key={d}
                type="button"
                className={on ? "on" : "ghost"}
                aria-pressed={on}
                aria-label={d + (has ? " 이미 등록됨" : "")}
                disabled={has}
                onClick={() => {
                  pick(on ? dates.filter((x) => x !== d) : [...dates, d]);
                  reset();
                }}
              >
                {short(d)}
                <small>
                  {has ? "등록됨" : d === day() ? "오늘" : weekday(d)}
                </small>
              </button>
            );
          })}
        </div>
      </fieldset>
      <label>
        하루 필요 인원
        <input
          type="number"
          min="1"
          max="500"
          required
          value={count || ""}
          onChange={(e) => {
            setCount(+e.target.value);
            reset();
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={holiday}
          onChange={(e) => {
            setHoliday(e.target.checked);
            reset();
          }}
        />{" "}
        휴일 근무 (선택한 날짜 모두 휴일 가산 기준 적용)
      </label>
      <p className="hint">
        1명 예상 일급 {won(pay(sample, sample).total)} · 시간, 임금, 계약 조건,
        배정 요건은 그대로 가져옵니다. 배정된 사람은 가져오지 않습니다.
      </p>
      {errors.length > 0 && (
        <p role="alert" className="form-error">
          {errors.join(" / ")}
        </p>
      )}
      <details>
        <summary>계약서 내용 보기</summary>
        <ContractSheet sheet={sheetData(sample)} stage="작성 중 · 미서명" />
      </details>
      <label>
        <input
          type="checkbox"
          required
          checked={approved}
          onChange={(e) => approve(e.target.checked)}
        />{" "}
        권한자로서 위 조건의 계약 내용을 검토하고 승인합니다.
      </label>
      <button disabled={busy || !dates.length || !count || errors.length > 0}>
        {busy ? "등록 중…" : dates.length + "일 근무조 등록"}
      </button>
    </form>
  );
}
