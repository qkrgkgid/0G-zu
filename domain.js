export function minutes(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
export function interval(start, end) {
  const a = minutes(start),
    b = minutes(end);
  if (a === b) throw Error("시작과 종료 시간을 다르게 입력하세요.");
  return [a, b + (a > b ? 1440 : 0)];
}
export function pay(rate, actual) {
  const [start, end] = interval(actual.start, actual.end);
  const pauses = actual.breaks.trim()
    ? actual.breaks
        .split(",")
        .map((pair) => {
          if (
            !/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(
              pair.trim(),
            )
          )
            throw Error("휴게시간 형식을 확인하세요. 예시 12:00-13:00");
          const [a, b] = interval(...pair.trim().split("-"));
          return a < start ? [a + 1440, b + 1440] : [a, b];
        })
        .sort((a, b) => a[0] - b[0])
    : [];
  let prev = start;
  for (const [a, b] of pauses) {
    if (a < prev || b > end) throw Error("휴게시간 중복 또는 근무 범위 초과");
    prev = b;
  }
  let work = 0,
    night = 0;
  for (let t = start; t < end; t++) {
    if (pauses.some(([a, b]) => a <= t && t < b)) continue;
    work++;
    if (t % 1440 >= 1320 || t % 1440 < 360) night++;
  }
  if (!work) throw Error("실근무 시간이 없습니다.");
  const overtime = Math.max(0, work - 480);
  const base = Math.round((rate.hourly * Math.min(work, 480)) / 60);
  const extra = Math.round(
    (rate.hourly * overtime * (rate.premium ? 1.5 : 1)) / 60,
  );
  const dark = rate.premium ? Math.round((rate.hourly * night) / 120) : 0;
  // The overtime component already includes 50% after 8 hours.
  const holiday =
    rate.premium && rate.holiday ? Math.round((rate.hourly * work) / 120) : 0;
  const total =
    base +
    rate.meal +
    extra +
    Math.max(rate.fixed, dark) +
    holiday +
    (rate.transport || 0) +
    (rate.allowance || 0);
  return { work, night, overtime, base, extra, dark, holiday, total };
}
export const day = (offset = 0) =>
  new Date(Date.now() + 32400000 + offset * 86400000)
    .toISOString()
    .slice(0, 10);
export const won = (n) => n.toLocaleString("ko-KR") + "원";
export const terms = (s) =>
  [
    s.date + " · " + s.site,
    s.start + " ~ " + s.end + " / 휴게 " + (s.breaks || "없음"),
    "시급 " +
      won(s.hourly) +
      " · 식대 " +
      won(s.meal) +
      " · 고정 야간수당 " +
      won(s.fixed),
    ...(s.transport || s.allowance
      ? [
          "교통비 " +
            won(s.transport || 0) +
            " · 기타수당 " +
            won(s.allowance || 0),
        ]
      : []),
    s.premium
      ? "일 8시간 초과 50% 가산 · 야간(22~06시) 50%와 고정 야간수당 중 큰 금액 지급"
      : "추가 가산 없음",
    ...(s.holiday
      ? [
          s.premium
            ? "휴일 근무 · 실근무 전체 50% 추가 가산"
            : "휴일 근무 · 가산 미적용",
        ]
      : []),
    "예상 일급 " + won(pay(s, s).total),
    s.employer + " / " + s.signer,
    s.conditions,
    ...(s.contractTemplate
      ? [
          "센터 표준 특약 · 제" + s.contractTemplate.version + "판",
          s.contractTemplate.body,
          s.contractTemplate.seal &&
            "전자직인 문구 · " + s.contractTemplate.seal,
          s.contractTemplate.markHash &&
            "사업주 손서명 SHA-256 · " + s.contractTemplate.markHash,
        ].filter(Boolean)
      : []),
  ].join("\n");
