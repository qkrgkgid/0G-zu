import { jobText } from "./skills.js";
import { requirements, eligible } from "./suitability.js";
import React, { useState, useEffect } from "react";
import { day, won, wageLabel, fullLabels } from "./domain.js";
import { workerColumns, guide } from "./registry.js";
import { span } from "./attendance.js";
import { seats, stats, vacancies, willing } from "./staffing.js";

const shiftLabels = {
  operator: "운영사",
  date: "근무일",
  site: "현장·직무",
  count: "필요인원",
  start: "출근",
  end: "퇴근",
  breaks: "휴게",
  holiday: "휴일",
  employer: "사업주",
  signer: "승인자",
  conditions: "추가 조건",
  ...fullLabels,
};
const shifts = Object.fromEntries(
  Object.entries(shiftLabels).map(([k, label]) => [
    k,
    { label, required: true },
  ]),
);
// Never show whole phone, account or registration numbers in the preview.
const hidden = {
  phone: (v) => v.replace(/[^0-9]/g, "").replace(/\d{4}(?=\d{4}$)/, "****"),
  account: (v) => v && "****" + v.slice(-4),
  resident: (v) => v && v.replace(/[\s-]/g, "").slice(0, 6) + "-*******",
};
export function workbook(columns, options) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("/sheet-worker.js");
    function stop() {
      clearTimeout(timer);
      worker.terminate();
    }
    const timer = setTimeout(() => {
      stop();
      reject(Error("파일 처리 시간 초과"));
    }, 15000);
    worker.onmessage = ({ data }) => {
      stop();
      if (data.error) reject(Error(data.error));
      else resolve(data);
    };
    worker.onerror = () => {
      stop();
      reject(Error("엑셀 처리 실패"));
    };
    worker.postMessage({ columns, ...options });
  });
}

export function Bulk({ center, people, call, run, owner, secrets, card }) {
  const [preview, set] = useState(null),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  const rate = preview?.rate || center.rate;
  const fields = people ? workerColumns(secrets, card) : shifts,
    op = people ? "importWorkers" : "importShifts";
  async function load(file, fill) {
    lock(true);
    fail("");
    try {
      const { bytes, rows, notes } = await workbook(fields, {
        file,
        fill,
        guide: people && card ? guide : undefined,
      });
      if (!file) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([bytes]));
        a.download = people ? "workers.xlsx" : "shifts.xlsx";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        return;
      }
      const result = await call("admin/" + op, { center: center.id, rows });
      set({
        ...result,
        rows,
        warnings: [...(notes || []), ...result.warnings],
      });
    } catch (e) {
      fail(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <div className="actions">
        <button className="ghost" disabled={busy} onClick={() => load()}>
          엑셀 양식 받기
        </button>
        {people && owner && center.workers.length > 0 && (
          <button
            className="ghost"
            disabled={busy}
            onClick={() =>
              load(
                undefined,
                center.workers
                  .slice(0, 200)
                  .map((w) => ({ name: w.name, phone: w.phone })),
              )
            }
          >
            현재 직원 {Math.min(center.workers.length, 200)}명으로 양식 받기
          </button>
        )}
      </div>
      <p>첫 시트 · 최대 200건 · 1MB 이내 .xlsx</p>
      {people ? (
        <p>
          이름과 연락처만 필수입니다. 이미 등록된 직원은 적은 칸만 바뀌고 빈
          칸은 그대로 둡니다.
          {card && " 칸별 작성법은 양식의 '작성 안내' 시트에 있습니다."}
          {!card &&
            " 주민등록번호와 급여 계좌는 총괄 관리자와 센터장만 등록할 수 있습니다."}
        </p>
      ) : (
        <>
          <p>
            새 양식을 내려받아 계약 항목까지 입력하세요. 추가 조건이 없으면
            ‘없음’을 적으세요. 근무일 YYYY-MM-DD · 시간 HH:MM · 휴게 12:00-13:00
            · 휴일 예/아니오
          </p>
          <p>
            모든 행에 센터 기본 단가 적용 · {wageLabel(rate)}, 식대{" "}
            {won(rate.meal)}, 교통비 {won(rate.transport || 0)}, 기타수당{" "}
            {won(rate.allowance || 0)}, 고정 야간 {won(rate.fixed)}, 가산{" "}
            {rate.premium ? "적용" : "없음"}
          </p>
        </>
      )}
      <input
        aria-label="엑셀 파일"
        disabled={busy}
        type="file"
        accept=".xlsx"
        onChange={(e) => {
          const f = e.target.files[0];
          set(null);
          e.target.value = "";
          if (f) load(f);
        }}
      />
      {busy && <p>검토 중…</p>}
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <h3>
            등록 가능 {preview.count}건 · 오류 {preview.errors.length}건
          </h3>
          {preview.warnings?.map((x) => (
            <p key={x.row + x.message}>
              {x.row}행 · 확인 · {x.message}
            </p>
          ))}
          {preview.errors.map((x) => (
            <p key={x.row} role="alert">
              {x.row}행 · {x.message}
            </p>
          ))}
          <div className="grid-scroll">
            <table>
              <thead>
                <tr>
                  {Object.values(fields).map((x) => (
                    <th key={x.label}>{x.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r, i) => (
                  <tr key={i}>
                    {Object.keys(fields).map((k) => (
                      <td key={k}>
                        {people && hidden[k] ? hidden[k](r[k]) : r[k]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!preview.errors.length && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const password = new FormData(e.currentTarget).get("password");
                lock(true);
                try {
                  await run(
                    op,
                    {
                      rows: preview.rows,
                      commit: preview.digest,
                      approved: true,
                      ...(password ? { password } : {}),
                    },
                    preview.count + "건 등록 완료",
                  );
                } finally {
                  lock(false);
                }
              }}
            >
              <label>
                <input type="checkbox" required />
                {people
                  ? "본인에게 받은 정보이고, 국적은 신분증으로 확인했습니다."
                  : "권한자로서 각 근무조의 단가와 근로조건을 승인합니다."}
              </label>
              {preview.secret && (
                <label>
                  이미 등록된 직원의 주민등록번호나 계좌가 바뀝니다 · 내 로그인
                  비밀번호
                  <input
                    type="password"
                    name="password"
                    required
                    autoComplete="current-password"
                  />
                </label>
              )}
              <button disabled={busy}>일괄 등록</button>
            </form>
          )}
        </>
      )}
    </>
  );
}

export function Schedule({ c, edit }) {
  const dates = Array.from({ length: 14 }, (_, i) => day(i));
  return (
    <details>
      <summary>2주 출근 가능 일정표</summary>
      <p>
        날짜별 희망 인원입니다. 배정 요건은 근무조별 후보 조회에서 확인하세요.
      </p>
      <div className="grid-scroll">
        <table>
          <thead>
            <tr>
              <th>직원</th>
              {dates.map((d) => (
                <th key={d}>
                  {d.slice(5)}
                  <br />
                  {c.workers.filter((w) => willing(w.days[d])).length}명
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {c.workers.map((w) => (
              <tr key={w.id}>
                <th>
                  <button className="ghost" onClick={() => edit(w.id)}>
                    {w.name} · {w.phone.slice(-4)}
                  </button>
                </th>
                {dates.map((d) => (
                  <td key={d} data-day={w.days[d]}>
                    {w.days[d] || "미정"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function Candidates({ c, s, call, run, dispatch }) {
  const [list, set] = useState([]),
    [out, setOut] = useState([]),
    [selected, pick] = useState([]),
    [message, info] = useState("조회 중…"),
    [busy, lock] = useState(false);
  const open = seats(s),
    left = vacancies(s),
    asked = s.people.filter((a) => a.status === "요청").length,
    max = 100,
    pace = c.quota?.most.minute || 20;
  useEffect(() => {
    let active = true;
    call("admin/candidates", { center: c.id, shift: s.id })
      .then((r) => {
        if (active) {
          set(r.candidates);
          setOut(r.excluded || []);
          pick((ids) =>
            ids.filter((id) => r.candidates.some((x) => x.id === id)),
          );
          info("");
        }
      })
      .catch((e) => info(e.message));
    return () => {
      active = false;
    };
  }, [c.id, s, call]);
  const people = new Map(c.workers.map((w) => [w.id, w]));
  const standby = s.standby || [];
  async function reserve(ids, add) {
    lock(true);
    try {
      for (const worker of ids)
        await run("standby", { shift: s.id, worker, add });
      if (add) pick([]);
    } finally {
      lock(false);
    }
  }
  async function invite(ids) {
    const many = asked + ids.length > open;
    if (
      !confirm(
        ids.length +
          "명에게 출근 요청 문자를 등록할까요?" +
          (many
            ? "\n\n빈자리는 " +
              open +
              "명입니다. 먼저 수락한 순서로 확정되고, 정원이 차면 남은 요청은 자동으로 마감됩니다."
            : "") +
          (ids.length > pace
            ? "\n\n문자는 1분에 " +
              pace +
              "건까지 나가므로 모두 보내는 데 " +
              Math.ceil(ids.length / pace) +
              "분쯤 걸립니다."
            : ""),
      )
    )
      return;
    lock(true);
    try {
      await run(
        "invite",
        { shift: s.id, workers: ids },
        ids.length + "명 출근 요청을 대기열에 추가했습니다.",
      );
    } finally {
      lock(false);
    }
  }
  // They already said yes on the phone or in person: no request needed.
  async function settle(ids) {
    const names = ids.map((id) => people.get(id)?.name);
    if (
      !confirm(
        names.slice(0, 10).join(", ") +
          (names.length > 10 ? " 외 " + (names.length - 10) + "명" : "") +
          "\n\n전화나 구두로 출근하겠다고 한 직원이 맞나요? 바로 확정하고, 계약서 링크가 담긴 확정 문자를 보냅니다.",
      )
    )
      return;
    lock(true);
    try {
      await run(
        "answer",
        { shift: s.id, workers: ids, coming: true },
        ids.length + "명을 확정했습니다.",
      );
    } finally {
      lock(false);
    }
  }
  const first = list.filter((x) => x.tier < 2),
    later = list.filter((x) => x.tier === 2);
  const row = ({ id, answer, level, count, minutes, willing }) => {
    const w = people.get(id);
    if (!w) return null;
    const on = selected.includes(id);
    return (
      <div className="line" key={id}>
        <label>
          <input
            type="checkbox"
            checked={on}
            disabled={!on && selected.length >= max}
            onChange={() =>
              pick(on ? selected.filter((k) => k !== id) : [...selected, id])
            }
          />{" "}
          {w.name} · {w.phone.slice(-4)}
          <small>
            {[
              answer,
              (count > 0 || level > 0) &&
                jobText({ job: s.site, count, minutes, level }),
              willing && "재근무 희망",
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </label>
        {standby.includes(id) && <small>예비</small>}
      </div>
    );
  };
  return (
    <>
      <p>
        {open
          ? "빈자리 " +
            open +
            "명" +
            (asked > 0 ? " · 답변 대기 " + asked + "명" : "") +
            " · 먼저 수락한 순서로 확정됩니다."
          : "정원이 찼습니다. 빠지는 사람에 대비해 예비로 넣어 둘 수 있습니다."}
      </p>
      <h3>요청할 수 있는 직원 {first.length}명</h3>
      {message && <p>{message}</p>}
      <div className="actions">
        {first.length > 0 && (
          <button
            className="ghost"
            onClick={() => pick(first.slice(0, max).map((x) => x.id))}
          >
            전체 선택 {Math.min(first.length, max)}명
          </button>
        )}
        {left > 0 && left < first.length && (
          <button
            className="ghost"
            onClick={() => pick(first.slice(0, left).map((x) => x.id))}
          >
            추천순 {left}명
          </button>
        )}
        {selected.length > 0 && (
          <button className="ghost" onClick={() => pick([])}>
            선택 해제
          </button>
        )}
      </div>
      {first.map(row)}
      {later.length > 0 && (
        <details>
          <summary>
            불가·다른 시간으로 답한 직원 {later.length}명 · 다시 물어보기
          </summary>
          <small>
            일정이 바뀌었을 수 있어 요청은 보낼 수 있습니다. 위의 [전체
            선택]에는 들어가지 않습니다.
          </small>
          {later.length > 0 && (
            <button
              className="ghost"
              onClick={() =>
                pick(
                  [...new Set([...selected, ...later.map((x) => x.id)])].slice(
                    0,
                    max,
                  ),
                )
              }
            >
              이 {later.length}명도 모두 선택
            </button>
          )}
          {later.map(row)}
        </details>
      )}
      {standby.length > 0 && (
        <details>
          <summary>예비 명단 {standby.length}명</summary>
          <small>문자를 보내거나 자리를 잡아 두지는 않습니다.</small>
          {standby.map((id, i) => (
            <div className="line" key={id}>
              {i + 1}. {people.get(id)?.name} ·{" "}
              {people.get(id)?.phone.slice(-4)}
              {!message && !list.some((x) => x.id === id) && " · 요청 불가"}
              <button
                className="ghost"
                disabled={busy}
                onClick={() => reserve([id], false)}
              >
                예비 해제
              </button>
            </div>
          ))}
        </details>
      )}
      {out.length > 0 && (
        <details className="excluded">
          <summary>후보에서 빠진 직원 {out.length}명 · 사유 보기</summary>
          <small>
            직원 화면에서 근무 정보, 인사카드의 근로 적격을 고치면 후보에 다시
            나타납니다.
          </small>
          {[...Map.groupBy(out, (x) => x.reason)]
            .sort((a, b) => b[1].length - a[1].length)
            .map(([reason, rows]) => (
              <p key={reason}>
                <strong>
                  {reason} {rows.length}명
                </strong>
                <br />
                {rows
                  .map((x) => people.get(x.id))
                  .filter(Boolean)
                  .map((w) => w.name + "(" + w.phone.slice(-4) + ")")
                  .join(", ")}
              </p>
            ))}
        </details>
      )}
      <div className="actions pick-bar">
        <button
          disabled={busy || !open || !selected.length || selected.length > max}
          onClick={() => invite(selected)}
        >
          {selected.length
            ? "선택 " + selected.length + "명에게 출근 요청"
            : "직원을 선택하세요"}
        </button>
        {open > 0 && selected.length > 0 && (
          <button
            className="ghost"
            disabled={busy || selected.length > open}
            title={
              selected.length > open
                ? "빈자리 " + open + "명까지만 확정할 수 있습니다."
                : undefined
            }
            onClick={() => settle(selected)}
          >
            {selected.length > open
              ? "바로 확정은 " + open + "명까지"
              : "전화·구두로 답 받음 · 바로 확정"}
          </button>
        )}
        {selected.some((id) => !standby.includes(id)) && (
          <button
            className="ghost"
            disabled={busy}
            onClick={() =>
              reserve(
                selected.filter((id) => !standby.includes(id)),
                true,
              )
            }
          >
            예비로 넣기
          </button>
        )}
      </div>
    </>
  );
}

export function Statistics({ shifts, person, grace }) {
  const { all, workers } = stats(shifts, grace);
  function rate(row) {
    const n = row.present + row.absent;
    return n ? ((100 * row.present) / n).toFixed(1) + "%" : "미집계";
  }
  return (
    <details>
      <summary>
        출근율 {rate(all)} · 지각 {all.late} · 결근 {all.absent} · 조퇴{" "}
        {all.early}
      </summary>
      <p>
        출근 {all.present}건 / 출근·결근 기록 {all.present + all.absent}건 ·
        미입력 {all.total - all.present - all.absent}건 제외
      </p>
      {workers.map((row) => (
        <details key={row.id}>
          <summary>
            {person(row.id).name} · {rate(row)} · 실근무 {span(row.minutes)}
            {row.late > 0 && ` · 지각 ${row.late}회 ${span(row.lateMinutes)}`}
            {row.early > 0 &&
              ` · 조퇴 ${row.early}회 ${span(row.earlyMinutes)}`}
          </summary>
          {row.history.map((x, i) => (
            <p key={i}>
              {x.date} · {x.site} · {x.text}
            </p>
          ))}
        </details>
      ))}
    </details>
  );
}
