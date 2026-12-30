import { requirements } from "./suitability.js";
import React, { useState } from "react";
import { rosterVersion, canRelease } from "./roster.js";
import { reserved } from "./staffing.js";

export function Revision({ s, c, run, archive, jobs }) {
  const [base] = useState(s),
    [count, resize] = useState(s.count),
    [conditions, edit] = useState(s.conditions),
    [choices, select] = useState({}),
    [busy, lock] = useState(false);
  const people = new Map(
    c.workers.map((w) => [w.id, w.name + " · " + w.phone.slice(-4)]),
  );
  const name = (id) => people.get(id) || "삭제된 직원";
  const active = base.people.filter(reserved);
  const ids = (mode) =>
    active.filter((a) => choices[a.id] === mode).map((a) => a.id);
  const cancelled = ids("cancel"),
    keep = ids("keep");
  const remaining = active.length - cancelled.length;
  // Open requests hold no seat, unless the whole shift is called off.
  const holding = active.filter(
    (a) =>
      choices[a.id] !== "cancel" && (!Number(count) || a.status === "확정"),
  ).length;
  const update = conditions.trim() !== base.conditions;
  const notices = update ? active.length : cancelled.length + keep.length;
  const version = rosterVersion(base),
    stale = version !== rosterVersion(s);
  const status = new Map(jobs.map((j) => [j.id, j.status]));
  async function submit(e) {
    e.preventDefault();
    const reason = new FormData(e.currentTarget).get("reason");
    if (
      !confirm(
        "필요 인원 " +
          count +
          "명 · 배정 취소 " +
          cancelled.length +
          "명 · 문자 " +
          notices +
          "건을 등록할까요?",
      )
    )
      return;
    lock(true);
    try {
      await run(
        "revise",
        {
          shift: s.id,
          count: Number(count),
          version,
          cancelled,
          keep,
          reason,
          conditions,
          approved: true,
        },
        "배정 변경을 저장했습니다. 빈자리는 후보자 및 응답 보기에서 충원하세요.",
      );
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <h3>
        {s.date} · {s.site} · {s.start} ~ {s.end}
      </h3>
      <form onSubmit={submit}>
        <label>
          필요 인원 (기존 {base.count}명)
          <input
            type="number"
            min="0"
            max="500"
            required
            value={count}
            onChange={(e) => resize(e.target.value)}
          />
        </label>
        <small>
          0명으로 변경하면 전체 취소됩니다. 취소할 사람을 직접 선택하세요.
        </small>
        {active.map((a) => (
          <label key={a.id}>
            {name(a.id)} · {a.status}
            {a.contract ? " · 서명 완료" : ""}
            {a.withdrawal && <strong>취소 요청 · {a.withdrawal.reason}</strong>}
            {canRelease(a) || a.withdrawal ? (
              <select
                aria-label={name(a.id) + " 배정 처리"}
                value={choices[a.id] || ""}
                onChange={(e) => select({ ...choices, [a.id]: e.target.value })}
              >
                <option value="">{a.withdrawal ? "검토 중" : "유지"}</option>
                {canRelease(a) && <option value="cancel">배정 취소</option>}
                {a.withdrawal && (
                  <option value="keep">요청 반려 · 배정 유지</option>
                )}
              </select>
            ) : (
              <small>근태·정산 기록으로 취소 불가</small>
            )}
          </label>
        ))}
        <label>
          {s.clauses
            ? "공통 추가 조건 · 기본 계약 항목은 유지됩니다"
            : "공통 근무조건"}
          <textarea
            required
            maxLength={1000}
            value={conditions}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        {update && (
          <p>
            남은 전원에게 변경 안내를 보냅니다. 기존 서명본은 재서명 전까지
            유지됩니다.
          </p>
        )}
        <label>
          변경 사유 (내부 기록용)
          <input
            name="reason"
            required
            maxLength={100}
            placeholder="민감한 개인정보는 제외하세요"
          />
        </label>
        <p>
          유지 {remaining}명 · 취소 {cancelled.length}명 · 안내 문자 {notices}건
        </p>
        {holding > count && (
          <strong>취소할 인원을 {holding - count}명 더 선택하세요.</strong>
        )}
        {stale && <strong>배정이 바뀌었습니다. 창을 다시 열어 주세요.</strong>}
        <label>
          <input type="checkbox" required /> 대상자와 계약·보상 의무를
          확인했습니다. 배정 취소만으로 계약이 해지되지는 않습니다.
        </label>
        <button
          disabled={
            stale ||
            busy ||
            holding > count ||
            (!notices && !update && Number(count) === base.count)
          }
        >
          변경 승인
        </button>
      </form>
      {s.people
        .filter((a) => a.status === "취소" && a.contract)
        .map((a) => (
          <button key={a.id} className="ghost" onClick={() => archive(a.id)}>
            {name(a.id)} · 취소 전 계약 보기
          </button>
        ))}
      <h3>처리 이력</h3>
      {!s.rosterLog?.length && <p>아직 변경 이력이 없습니다.</p>}
      {[...(s.rosterLog || [])].reverse().map((r, i) => (
        <details key={i}>
          <summary>
            {r.type} · {r.actor} ·{" "}
            {new Date(r.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
          </summary>
          {r.worker && <p>{name(r.worker)}</p>}
          {r.workers && <p>{r.workers.map(name).join(", ")}</p>}
          {r.criteria && <p>{requirements(r)}</p>}
          {r.reason && <p>{r.reason}</p>}
          {r.after != null && (
            <p>
              필요 인원 {r.before}명 → {r.after}명
            </p>
          )}
          {r.keep?.length > 0 && (
            <p>취소 요청 반려 · {r.keep.map(name).join(", ")}</p>
          )}
          {r.conditions && (
            <pre>
              {r.oldConditions} → {r.conditions}
            </pre>
          )}
          {r.messages?.map((m) => (
            <p key={m.job}>
              {name(m.worker)} · {m.label} ·{" "}
              {{
                queued: "대기",
                sent: "발송 처리",
                failed: "실패",
                cancelled: "취소",
                expired: "만료",
                unknown: "결과 불명",
                sending: "처리 중",
              }[status.get(m.job)] || "상태 없음"}
            </p>
          ))}
        </details>
      ))}
    </>
  );
}
