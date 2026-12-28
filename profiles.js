import { z } from "zod";
import { day } from "./domain.js";
import { ages, eligible, nations, wishes } from "./suitability.js";
import { record } from "./roster.js";
import { jobKey, levels } from "./skills.js";
import { reserved } from "./staffing.js";
import { sha256 } from "./contracts.js";

const text = z.string().trim().min(1).max(100);
const wish = z.enum(wishes);
const level = z
  .number()
  .int()
  .min(0)
  .max(levels.length - 1);
// Left out: the stored value stays.
const profile = z.object({
  skill: level.optional(),
  skills: z
    .array(z.object({ job: text, level: level.min(1) }))
    .max(50)
    .optional(),
  hold: z
    .object({ from: z.iso.date(), until: z.iso.date(), reason: text })
    .nullable(),
});

function expirePending(d, c, w, actor) {
  for (const s of c.shifts) {
    const a = s.people.find((x) => x.id === w.id && x.status === "요청");
    if (!a || eligible(w, s)) continue;
    a.status = "만료";
    const digest = w.links?.[s.id]?.digest;
    if (digest) {
      for (const j of d.jobs) {
        if (
          j.center === c.id &&
          j.phone === w.phone &&
          ["queued", "failed"].includes(j.status) &&
          j.body &&
          sha256(j.body.split("/#").at(-1)) === digest
        ) {
          j.status = "cancelled";
          j.body = "";
        }
      }
      delete w.links[s.id];
    }
    record(s, actor, "배정 요건 변경으로 요청 만료", { worker: w.id });
  }
}

export function saveProfile(d, c, w, b, actor, self = false) {
  if (b.version !== (w.profileLog?.length || 0))
    throw Error("근무 정보가 변경되었습니다. 다시 확인하세요.");
  const preference = wish.parse(b.preference);
  if (self && preference === (w.preference || "미확인")) return;
  // Certificates recorded by earlier versions stay on file.
  const next = self ? w.profile : { ...w.profile, ...profile.parse(b.profile) };
  if (!self) {
    if (
      next.hold &&
      (next.hold.from > next.hold.until || next.hold.until < day())
    )
      throw Error("제한 기간을 확인하세요.");
    const jobs = (next.skills || []).map((x) => jobKey(x.job));
    if (new Set(jobs).size !== jobs.length)
      throw Error("같은 직무가 두 번 있습니다.");
  }
  w.profileLog ??= [];
  w.profileLog.push({
    actor,
    at: Date.now(),
    reason: self ? "본인 희망일 조사" : text.parse(b.reason),
    preference,
    profile: next,
  });
  w.profile = next;
  w.preference = preference;
  if (preference === "비희망")
    for (const j of d.jobs) {
      if (
        j.center === c.id &&
        j.batch &&
        j.worker === w.id &&
        ["queued", "failed"].includes(j.status)
      ) {
        j.status = "cancelled";
        j.body = "";
        delete j.surveyDigest;
      }
    }
  expirePending(d, c, w, actor);
}

export function setCriteria(s, b, actor) {
  if (
    b.version !== (s.criteria?.version || 0) ||
    s.people.some(reserved) ||
    !s.count
  )
    throw Error("배정 전 최신 근무조에서 설정하세요.");
  s.criteria = {
    minimum: level.parse(b.minimum ?? 0),
    hazard: b.hazard === true,
    version: b.version + 1,
  };
  record(s, actor, "배정 요건 변경", { criteria: s.criteria });
}

const eligibility = z
  .object({
    age: z.enum(Object.keys(ages)),
    nation: z.enum(Object.keys(nations)),
    guardian: z.boolean(),
    permit: z.boolean(),
    until: z.union([z.iso.date(), z.literal("")]),
  })
  .strict();

// Records what the staff member checked in person. No ID numbers or document copies.
export function saveEligibility(d, c, w, b, actor) {
  if (b.revision !== (w.revision || 0))
    throw Error("수정된 정보입니다. 다시 확인하세요.");
  const e = eligibility.parse(b.eligibility);
  if (e.nation === "foreign" && (!e.permit || !e.until))
    throw Error(
      "외국인은 취업 가능 체류자격 확인과 체류기간 만료일이 필요합니다.",
    );
  if (e.nation === "foreign" && e.until < day())
    throw Error("체류기간이 지났습니다. 갱신 여부를 확인하세요.");
  if (e.age === "minor" && !e.guardian)
    throw Error(
      "연소자는 친권자(후견인) 동의서와 가족관계기록사항 증명서 비치를 확인하세요.",
    );
  const next = {
    ...e,
    guardian: e.age !== "adult" && e.guardian,
    permit: e.nation === "foreign" && e.permit,
    until: e.nation === "foreign" ? e.until : "",
    actor,
    at: Date.now(),
  };
  w.eligibilityLog ??= [];
  if (w.eligibility) w.eligibilityLog.push(w.eligibility);
  w.eligibility = next;
  w.revision = b.revision + 1;
  expirePending(d, c, w, actor);
}
