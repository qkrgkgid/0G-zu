import React from "react";
import { won } from "./domain.js";
import { timeReview, wageMismatch } from "./inspection.js";

export function Inspection({ report }) {
  if (!report) return null;
  const { errors, warnings, year, floor, time } = report;
  return (
    <div
      className={
        "inspection " +
        (errors.length ? "stop" : warnings.length ? "review" : "")
      }
      aria-live="polite"
    >
      <strong>
        계약 사전검사 ·{" "}
        {errors.length
          ? "수정 필요 " + errors.length + "건"
          : warnings.length
            ? "직접 확인 " + warnings.length + "건"
            : "입력 오류 없음"}
      </strong>
      {errors.map((v) => (
        <div key={v}>{v}</div>
      ))}
      {warnings.map((v) => (
        <div key={v}>확인 · {v}</div>
      ))}
      <details>
        <summary>
          {floor ? year + "년 최저시급 " + won(floor) : "기준액 미확인"}
          {time && " · 휴게 " + time.rest + "분 / 필요 " + time.required + "분"}
        </summary>
        {time && (
          <div>
            실근로 {time.p.work}분 · 일 8시간 초과 {time.p.overtime}분 · 야간{" "}
            {time.p.night}분
          </div>
        )}
        <small>
          기본 시급만 비교합니다. 최저임금 산입 범위, 주간 누계, 예외 및 실제
          휴게 보장 여부는 별도 확인하세요.
        </small>
      </details>
    </div>
  );
}
export function PayInspection({ s, a }) {
  const { warnings, rest, required } = timeReview(s, a.actual);
  const gap = a.pay.total - timeReview(s).p.total;
  if (rest < required)
    warnings.push(
      "실제 근무 도중 휴게 " +
        rest +
        "분 · 필요 " +
        required +
        "분. 실제 기록을 유지하고 사유를 확인하세요.",
    );
  if (wageMismatch(s, a))
    warnings.unshift(
      "서명한 계약의 시간·임금 기준과 정산 설정이 달라 마감할 수 없습니다.",
    );
  return (
    <div className={"inspection " + (warnings.length ? "review" : "")}>
      <strong>
        예상 일급 대비 공제 전 차액 {gap > 0 ? "+" : ""}
        {won(gap)}
      </strong>
      <div>실제 근태·주휴·조정액이 반영된 차액입니다.</div>
      {warnings.map((v) => (
        <div key={v}>{v}</div>
      ))}
    </div>
  );
}
