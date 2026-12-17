export const levels = ["미평가", "기초", "일반", "숙련"];
export const wishes = ["미확인", "희망", "비희망"];

export function requirements(s) {
  const { minimum = 0, certificate = "" } = s.criteria || {};
  return (
    [minimum ? levels[minimum] + " 이상" : "", certificate]
      .filter(Boolean)
      .join(" · ") || "별도 요건 없음"
  );
}

export function eligible(w, s) {
  if (!w) return false;
  const { skill = 0, certificates = [], hold } = w.profile || {};
  if (w.preference === "비희망") return false;
  const last =
    s.end < s.start && s.end !== "00:00"
      ? new Date(Date.parse(s.date) + 86400000).toISOString().slice(0, 10)
      : s.date;
  if (hold && hold.from <= last && hold.until >= s.date) return false;
  const { minimum = 0, certificate = "" } = s.criteria || {};
  return (
    skill >= minimum &&
    (!certificate ||
      certificates.some(
        (x) => x.name === certificate && (!x.until || x.until >= last),
      ))
  );
}
