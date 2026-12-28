// What a person has done, and how well, per job. The job is the shift's
// "현장·직무" name; spacing and case do not make a different job.
export const levels = ["미평가", "기초", "일반", "숙련"];
export const jobKey = (name) =>
  String(name ?? "")
    .replace(/\s/g, "")
    .toLowerCase();

// The level set for this job, or the general one when none was set.
export function levelFor(w, job) {
  const p = w?.profile || {};
  const own = p.skills?.find((x) => jobKey(x.job) === jobKey(job));
  return own ? own.level : p.skill || 0;
}

// Worker id → job key → {job, count, minutes, last}, from recorded work only.
export function experience(shifts, before = "9999") {
  const all = new Map();
  for (const s of shifts) {
    if (s.date >= before) continue;
    for (const a of s.people) {
      if (a.status !== "확정" || a.absent || !a.actual) continue;
      if (!all.has(a.id)) all.set(a.id, new Map());
      const jobs = all.get(a.id),
        key = jobKey(s.site);
      const x = jobs.get(key) || {
        job: s.site,
        count: 0,
        minutes: 0,
        last: "",
      };
      x.count++;
      x.minutes += a.pay?.work || 0;
      if (s.date > x.last) Object.assign(x, { last: s.date, job: s.site });
      jobs.set(key, x);
    }
  }
  return all;
}

// Jobs done or rated, the most experienced first.
export function jobsOf(w, done = new Map()) {
  const rows = new Map(
    [...done].map(([key, x]) => [key, { ...x, level: levelFor(w, x.job) }]),
  );
  for (const x of w?.profile?.skills || [])
    if (!rows.has(jobKey(x.job)))
      rows.set(jobKey(x.job), { ...x, count: 0, minutes: 0, last: "" });
  return [...rows.values()].sort(
    (a, b) => b.count - a.count || b.level - a.level,
  );
}

export const jobText = (x) =>
  [
    x.job,
    x.count > 0 && x.count + "회",
    x.minutes > 0 && Math.round(x.minutes / 60) + "시간",
    x.level > 0 && levels[x.level],
  ]
    .filter(Boolean)
    .join(" ");

// "상품 분류:숙련, 입고 검수:기초" in the staff workbook.
export function parseSkills(text) {
  const rows = text
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const at = x.lastIndexOf(":"),
        job = x.slice(0, at).trim(),
        level = levels.indexOf(x.slice(at + 1).trim());
      if (at < 1 || !job || job.length > 100 || level < 1)
        throw Error(
          "직무별 숙련도는 '상품 분류:숙련'처럼 적으세요. 등급은 " +
            levels.slice(1).join(", ") +
            "입니다.",
        );
      return { job, level };
    });
  if (new Set(rows.map((x) => jobKey(x.job))).size !== rows.length)
    throw Error("직무별 숙련도에 같은 직무가 두 번 있습니다.");
  return rows;
}
