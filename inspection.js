import {
  contractFields,
  contractRows,
  fullLabels,
  workIntervals,
  pay,
  won,
  hourlyOf,
} from "./domain.js";

// Internal screening against the configured base hourly wage only.
// Hourly minimum wage notices by the Ministry of Employment and Labor (2027 notice: 2026-08-05).
const hourlyFloor = { 2024: 9860, 2025: 10030, 2026: 10320, 2027: 10700 };

export function timeReview(s, actual = s) {
  const p = pay(s, actual);
  const { start, end, pauses: spans } = workIntervals(actual);
  // Contiguous time off at the start or end does not count as an in-shift break.
  let left = start,
    right = end;
  for (const [a, b] of spans) if (a === left) left = b;
  for (const [a, b] of spans.reverse()) if (b === right) right = a;
  const rest = right - left - p.work,
    required = Math.floor(p.work / 240) * 30;
  const warnings = [];
  if ((p.night || p.overtime || s.holiday) && !s.premium)
    warnings.push(
      "가산 미적용 · 사업장 규모와 연장·야간·휴일 가산 의무를 확인하세요.",
    );
  if (p.night && s.fixed)
    warnings.push(
      "고정 야간수당과 계산한 야간가산액 중 큰 금액을 반영합니다. 약정과 대조하세요.",
    );
  if (left !== start || right !== end)
    warnings.push(
      "근무 앞뒤에 붙은 휴게 구간은 근무 도중 휴게에서 제외했습니다.",
    );
  return { p, rest, required, warnings };
}
export function inspectContract(s, a) {
  const errors = [],
    warnings = [];
  const { clauses, conditions } = contractFields(s, a);
  const mandatory = {
    site: "현장",
    employer: "사업주",
    signer: "승인자",
    date: "근무일",
    conditions: "근로조건",
  };
  const missing = Object.keys(mandatory)
    .filter((k) => !(k === "conditions" ? conditions : s[k])?.trim())
    .map((k) => mandatory[k]);
  if (clauses) {
    for (const [k, label] of Object.entries(fullLabels)) {
      if (!clauses[k]?.trim()) {
        if (!clauses.address && !Object.hasOwn(clauses, k)) continue;
        missing.push(label);
      }
    }
  }
  if (!clauses?.address)
    warnings.push(
      "구형 양식 · 자유 문구의 근무 장소, 업무, 지급 조건, 휴일·휴가 등은 직접 확인하세요.",
    );
  if (missing.length) errors.push("미입력 · " + missing.join(", "));
  const year = s.date?.slice(0, 4);
  const floor = hourlyFloor[year];
  // A daily wage is checked through its hourly equivalent over the contracted hours.
  let hourly = null;
  try {
    hourly = hourlyOf(s);
  } catch (e) {
    errors.push(e.message);
  }
  const short = (n) => won(Math.ceil(n - hourly));
  const basis = s.wage === "daily" ? "일급의 시간급 환산액이 " : "기준 시급이 ";
  if (hourly !== null && floor && hourly < floor)
    errors.push(
      basis +
        year +
        "년 최저시급 " +
        won(floor) +
        "보다 " +
        short(floor) +
        " 낮습니다.",
    );
  if (year && !floor)
    warnings.push(
      year + "년 최저임금 미등록 · 해당 연도 고시액을 직접 확인하세요.",
    );
  if (s.date?.endsWith("-12-31") && s.end < s.start && s.end !== "00:00") {
    // Hours after midnight fall under the next year's minimum wage notice.
    const next = String(Number(year) + 1),
      later = hourlyFloor[next];
    if (!later)
      warnings.push(
        "연도 변경 근무 · 자정 이후 적용 단가를 별도로 확인하세요.",
      );
    else if (hourly !== null && hourly < later)
      errors.push(
        "연도 변경 근무 · 자정 이후 " +
          next +
          "년 최저시급 " +
          won(later) +
          "보다 " +
          short(later) +
          " 낮습니다.",
      );
  }
  let time;
  try {
    time = timeReview(s);
    warnings.push(...time.warnings);
    if (time.rest < time.required)
      errors.push(
        "근무 도중 휴게 " +
          time.rest +
          "분 · 최소 " +
          time.required +
          "분 필요 (" +
          (time.required - time.rest) +
          "분 부족)",
      );
  } catch (e) {
    errors.push(e.message);
  }
  if (s.layout)
    warnings.push("회사 파일의 고정 문구와 아래 근로조건을 대조하세요.");
  return { errors, warnings, year, floor, time };
}
export function requireContract(s, a) {
  const result = inspectContract(s, a);
  if (result.errors.length)
    throw Error("계약 사전검사 · " + result.errors.join(" / "));
  return result;
}
export function wageMismatch(s, a) {
  if (a.wageMismatch) return true;
  const rows = a.contract?.sheet?.rows;
  if (!rows) return false;
  const terms = new Map(rows);
  return contractRows(s).some(
    ([label, value]) =>
      ["근로시간", "무급 휴게", "임금 구성", "가산 기준", "예상 일급"].includes(
        label,
      ) && terms.get(label) !== value,
  );
}
