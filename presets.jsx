import React, { useState } from "react";
import { day, wageLabel, pay, won } from "./domain.js";
import { ContractSheet, sheetData } from "./contract-sheet.js";
import { inspectContract } from "./inspection.js";
import { recentKinds, sameSlot } from "./repeat.js";
import { rosterVersion } from "./roster.js";
import {
  cellOf,
  dueDates,
  shiftFrom,
  weekdayOf,
  weekdays,
  window as days14,
} from "./presets.js";

const short = (d) => Number(d.slice(5, 7)) + "/" + Number(d.slice(8));
const slot = (s) =>
  (s.operator ? s.operator + " · " : "") +
  s.site +
  " · " +
  s.start +
  "~" +
  s.end;

function PresetForm({ c, p, kinds, run, done }) {
  const [source, choose] = useState(p ? "" : kinds[0]?.id || "");
  const s = kinds.find((x) => x.id === source);
  const [days, pick] = useState(p?.days || [1, 2, 3, 4, 5]);
  const [count, setCount] = useState(p?.count || s?.count || 1);
  const [busy, lock] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        lock(true);
        const ok = await run("savePreset", {
          preset: p?.id,
          version: p?.version || 0,
          ...(s ? { shift: s.id, shiftVersion: rosterVersion(s) } : {}),
          days,
          count,
        });
        lock(false);
        if (ok) done();
      }}
    >
      <label>
        {p ? "근로조건" : "어떤 근무를 고정할까요?"}
        <select
          value={source}
          onChange={(e) => {
            choose(e.target.value);
            const next = kinds.find((x) => x.id === e.target.value);
            if (!p && next) setCount(next.count || 1);
          }}
        >
          {p && <option value="">지금 조건 그대로</option>}
          {kinds.map((x) => (
            <option key={x.id} value={x.id}>
              {(p ? "이 근무의 조건으로 교체 · " : "") +
                slot(x) +
                " · " +
                wageLabel(x) +
                " (" +
                short(x.date) +
                " 근무)"}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="preset-days">
        <legend>매주 근무하는 요일</legend>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <button
            key={d}
            type="button"
            className={days.includes(d) ? "on" : "ghost"}
            aria-pressed={days.includes(d)}
            onClick={() =>
              pick(
                days.includes(d) ? days.filter((x) => x !== d) : [...days, d],
              )
            }
          >
            {weekdays[d]}
          </button>
        ))}
      </fieldset>
      <small>
        고른 요일은 근무표에 미리 채워집니다. 일정하지 않으면 모두 끄세요.
      </small>
      <label>
        하루 기본 인원
        <input
          type="number"
          min="1"
          max="500"
          required
          value={count || ""}
          onChange={(e) => setCount(+e.target.value)}
        />
      </label>
      <div className="actions">
        <button disabled={busy || (!p && !s)}>
          {p ? "변경 저장" : "고정 근무로 저장"}
        </button>
        {p && (
          <button
            type="button"
            className="ghost"
            disabled={busy}
            onClick={() =>
              confirm(
                "고정 근무만 삭제합니다. 이미 만든 근무조는 그대로 남습니다. 삭제할까요?",
              ) && run("removePreset", { preset: p.id, version: p.version })
            }
          >
            고정 근무 삭제
          </button>
        )}
      </div>
    </form>
  );
}

// Two weeks of the center's fixed shifts, filled in by weekday: tap the days
// that differ, then make them all at once.
export function ShiftPlan({ c, now, run, done }) {
  const presets = c.presets || [];
  const dates = days14();
  const standard = c.contractTemplate?.auto
    ? c.contractTemplate
    : c.autoTemplate;
  const kinds = recentKinds(c.shifts);
  const fresh = kinds.filter(
    (s) => !presets.some((p) => sameSlot(s, { ...p.terms, date: s.date })),
  );
  const [edits, edit] = useState({});
  const [holidays, mark] = useState([]);
  const [open, show] = useState(null);
  const [busy, lock] = useState(false);
  const plan = presets.map((p) => {
    const due = dueDates(c, p, dates, now);
    const cells = dates.map((date) => {
      const state = cellOf(c, p, date, now);
      const free = !state.shift && !state.past;
      const count = free
        ? (edits[p.id + date] ?? (due.includes(date) ? p.count : null))
        : null;
      return { date, ...state, count };
    });
    const items = cells
      .filter((x) => x.count !== null)
      .map((x) => ({
        preset: p.id,
        date: x.date,
        count: x.count,
        holiday: holidays.includes(x.date),
      }));
    const errors = [
      ...new Set(
        items.flatMap(
          (x) =>
            inspectContract(shiftFrom(p, { ...x, count: 1 }, standard)).errors,
        ),
      ),
    ];
    return { p, cells, items, errors };
  });
  const items = plan.flatMap((x) => x.items);
  const chosen = [...new Set(items.map((x) => x.date))].sort();
  const set = (p, date, count) => edit({ ...edits, [p.id + date]: count });
  const bad =
    plan.some((x) => x.errors.length) || items.some((x) => !(x.count >= 1));
  const missing = plan.some((x) => dueDates(c, x.p, dates, now).length);

  return (
    <div className="shift-plan">
      {presets.length === 0 ? (
        <p>
          자주 하는 근무를 한 번 고정해 두면, 다음부터는 이 표에서 날짜만 눌러
          근무조를 만듭니다. 시간·임금·계약 조건을 다시 쓰지 않습니다.
        </p>
      ) : (
        <p className="hint">
          정해 둔 요일이 미리 채워져 있습니다. 쉬는 날은 눌러서 빼고, 더 필요한
          날은 눌러서 넣으세요. 숫자는 그날 필요한 인원입니다.
        </p>
      )}
      {plan.map(({ p, cells, errors }) => {
        const sample = shiftFrom(
          p,
          { date: cells.find((x) => x.count)?.date || day(1), count: p.count },
          standard,
        );
        return (
          <section key={p.id} aria-label={slot(p.terms)}>
            <header>
              <div>
                <strong>{slot(p.terms)}</strong>
                <small>
                  {wageLabel(p.terms)} · 1명 예상{" "}
                  {won(pay(sample, sample).total)}
                </small>
              </div>
              <button
                type="button"
                className="ghost"
                onClick={() => show(open === p.id ? null : p.id)}
              >
                {open === p.id ? "닫기" : "설정"}
              </button>
            </header>
            {open === p.id && (
              <PresetForm
                key={p.version}
                c={c}
                p={p}
                kinds={kinds}
                run={run}
                done={() => {
                  edit(
                    Object.fromEntries(
                      Object.entries(edits).filter(
                        ([k]) => !k.startsWith(p.id),
                      ),
                    ),
                  );
                  show(null);
                }}
              />
            )}
            <div className="plan-week" aria-hidden="true">
              {cells.slice(0, 7).map((x) => (
                <span key={x.date}>{weekdays[weekdayOf(x.date)]}</span>
              ))}
            </div>
            <div className="plan-days">
              {cells.map((x) => {
                const on = x.count !== null;
                const label = short(x.date) + " " + weekdays[weekdayOf(x.date)];
                return (
                  <div
                    key={x.date}
                    className={
                      x.shift ? "made" : x.past ? "past" : on ? "on" : ""
                    }
                  >
                    <button
                      type="button"
                      disabled={!!x.shift || x.past}
                      aria-pressed={on}
                      aria-label={
                        label +
                        (x.shift ? " 이미 등록됨" : x.past ? " 지난 시간" : "")
                      }
                      onClick={() => set(p, x.date, on ? null : p.count)}
                    >
                      {short(x.date)}
                      <small>
                        {x.shift
                          ? "등록 " + x.shift.count + "명"
                          : x.past
                            ? "지남"
                            : on
                              ? "만들기"
                              : "—"}
                      </small>
                    </button>
                    {on && (
                      <input
                        type="number"
                        min="1"
                        max="500"
                        aria-label={label + " 인원"}
                        value={x.count || ""}
                        onChange={(e) => set(p, x.date, +e.target.value)}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            {errors.length > 0 && (
              <p role="alert" className="form-error">
                {errors.join(" / ")} · 새 조건으로 근무조를 한 번 등록한 뒤
                [설정]에서 교체하세요.
              </p>
            )}
            <details>
              <summary>계약서 내용 보기</summary>
              <ContractSheet
                sheet={sheetData(sample)}
                stage="작성 중 · 미서명"
              />
            </details>
          </section>
        );
      })}
      {presets.length > 0 && (
        <>
          {chosen.length > 0 && (
            <details>
              <summary>
                휴일 근무로 계산할 날짜
                {holidays.filter((d) => chosen.includes(d)).length > 0 &&
                  " · " +
                    holidays.filter((d) => chosen.includes(d)).length +
                    "일"}
              </summary>
              <small>
                공휴일은 자동으로 표시되지 않습니다. 휴일 가산을 적용할 날짜를
                고르세요.
              </small>
              <div className="preset-days">
                {chosen.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={holidays.includes(d) ? "on" : "ghost"}
                    aria-pressed={holidays.includes(d)}
                    onClick={() =>
                      mark(
                        holidays.includes(d)
                          ? holidays.filter((x) => x !== d)
                          : [...holidays, d],
                      )
                    }
                  >
                    {short(d)} {weekdays[weekdayOf(d)]}
                  </button>
                ))}
              </div>
            </details>
          )}
          <button
            className="plan-create"
            disabled={busy || bad || (!items.length && !missing)}
            onClick={async () => {
              lock(true);
              const r = await run("createShifts", {
                presets: presets.map(({ id, version }) => ({ id, version })),
                templateVersion: standard?.version || 0,
                items,
                approved: true,
              });
              lock(false);
              if (r) done(r, chosen);
            }}
          >
            {busy
              ? "만드는 중…"
              : items.length
                ? "계약 조건 승인하고 근무조 " + items.length + "개 만들기"
                : missing
                  ? "이번 2주는 만들지 않음"
                  : "만들 날짜를 고르세요"}
          </button>
          <small>
            문자는 나가지 않습니다. 만든 뒤 날짜마다 후보자에게 출근 요청을
            보내세요.
          </small>
        </>
      )}
      {fresh.length > 0 &&
        (open === "new" || !presets.length ? (
          <section>
            <h3>고정 근무 추가</h3>
            <PresetForm
              key={fresh.map((x) => x.id).join()}
              c={c}
              kinds={fresh}
              run={run}
              done={() => show(null)}
            />
          </section>
        ) : (
          <button type="button" className="ghost" onClick={() => show("new")}>
            고정 근무 추가
          </button>
        ))}
      {!fresh.length && !presets.length && (
        <p>먼저 [근무조 등록]으로 근무를 한 번 등록하세요.</p>
      )}
    </div>
  );
}
