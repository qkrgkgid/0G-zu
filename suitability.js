import { pay } from "./domain.js";
import { monday } from "./payroll.js";

export const levels = ["미평가", "기초", "일반", "숙련"];
export const wishes = ["미확인", "희망", "비희망"];

export function requirements(s) {
  const { minimum = 0, certificate = "", hazard } = s.criteria || {};
  return (
    [
      minimum ? levels[minimum] + " 이상" : "",
      certificate,
      hazard ? "위험·유해 업무(18세 미만 제외)" : "",
    ]
      .filter(Boolean)
      .join(" · ") || "별도 요건 없음"
  );
}

export const ages = {
  adult: "만 18세 이상",
  minor: "만 15세 이상 18세 미만",
  child: "만 15세 미만",
};
export const nations = { local: "내국인", foreign: "외국인" };
const lastDay = (s) =>
  s.end < s.start && s.end !== "00:00"
    ? new Date(Date.parse(s.date) + 86400000).toISOString().slice(0, 10)
    : s.date;
export const isMinor = (w) =>
  ["minor", "child"].includes(w?.eligibility?.age) ||
  (Number(w?.age) > 0 && Number(w?.age) < 18);

// Statutory limits checked before assignment. Labor Standards Act 64, 66, 69, 70
// and Immigration Act 18. Returns the first reason the shift cannot be offered.
export function restriction(w, s) {
  const e = w?.eligibility || {};
  if (e.nation === "foreign" && (!e.permit || !e.until || e.until < lastDay(s)))
    return "외국인 · 취업 가능 체류자격과 체류기간 만료일을 확인하세요.";
  if (!isMinor(w)) return "";
  if (e.age === "child")
    return "만 15세 미만 · 취직인허증 없이 배정할 수 없습니다.";
  if (s.criteria?.hazard)
    return "연소자 · 위험·유해 업무로 지정된 근무에는 배정할 수 없습니다.";
  if (!e.guardian)
    return "연소자 · 친권자 동의서와 가족관계기록사항 증명서 비치를 먼저 기록하세요.";
  let p;
  try {
    p = pay(s, s);
  } catch {
    return "";
  }
  if (p.night || s.holiday)
    return "연소자 · 야간(22~06시)·휴일 근무는 노동부 인가 없이 배정할 수 없습니다.";
  if (p.work > 420)
    return "연소자 · 1일 실근로 7시간을 초과하는 근무는 배정할 수 없습니다.";
  return "";
}

export function eligibilityLabel(w) {
  const e = w?.eligibility;
  if (!e) return isMinor(w) ? "연소자 · 근로 적격 미확인" : "근로 적격 미확인";
  return (
    [
      e.age === "adult" ? "" : ages[e.age],
      e.nation === "foreign"
        ? "외국인 · 체류 " + (e.until || "기간 미입력")
        : "",
    ]
      .filter(Boolean)
      .join(" · ") || "근로 적격 확인"
  );
}

export function eligible(w, s) {
  if (!w) return false;
  if (restriction(w, s)) return false;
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

// Minors may work at most 35 hours a week (Labor Standards Act 69). Counts the
// planned hours of every confirmed or pending shift in the same Monday-Sunday
// week, at any center, plus this one.
export function minorWeek(w, s, shifts) {
  if (!isMinor(w)) return "";
  const week = monday(s.date);
  let total = 0;
  for (const x of shifts) {
    if (x.id === s.id || monday(x.date) !== week) continue;
    const a = x.people.find((p) => p.id === w.id);
    if (!a || a.absent || !["확정", "요청"].includes(a.status)) continue;
    try {
      total += pay(x, x).work;
    } catch {}
  }
  let own = 0;
  try {
    own = pay(s, s).work;
  } catch {}
  if (total + own <= 2100) return "";
  return (
    "연소자 · 주 35시간 초과 (이번 주 예정 " +
    Math.round((total / 60) * 10) / 10 +
    "시간 + 이 근무 " +
    Math.round((own / 60) * 10) / 10 +
    "시간)"
  );
}
