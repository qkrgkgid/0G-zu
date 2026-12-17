import { z } from "zod";
import { day } from "./domain.js";
import { eligible, levels, wishes } from "./suitability.js";
import { record } from "./roster.js";
import { reserved } from "./staffing.js";
import { sha256 } from "./contracts.js";

const text = z.string().trim().min(1).max(100);
const level = z
  .number()
  .int()
  .min(0)
  .max(levels.length - 1);
const wish = z.enum(wishes);
const profile = z.object({
  skill: level,
  certificates: z
    .array(
      z.object({ name: text, until: z.union([z.iso.date(), z.literal("")]) }),
    )
    .max(20),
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
  const next = self ? w.profile : profile.parse(b.profile);
  if (!self) {
    if (
      next.hold &&
      (next.hold.from > next.hold.until || next.hold.until < day())
    )
      throw Error("제한 기간을 확인하세요.");
    if (
      new Set(next.certificates.map((x) => x.name)).size !==
      next.certificates.length
    )
      throw Error("중복된 자격증입니다.");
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
    minimum: level.parse(b.minimum),
    certificate: z.string().trim().max(100).parse(b.certificate),
    version: b.version + 1,
  };
  record(s, actor, "배정 요건 변경", { criteria: s.criteria });
}
