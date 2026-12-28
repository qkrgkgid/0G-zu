import { pay, won, wageLabel } from "./domain.js";

// Keep the free-text contract, names and signatures behind phone verification.
export function invitation(center, s, until) {
  const deadline = new Date(until + 9 * 3600000)
    .toISOString()
    .slice(5, 16)
    .replace("T", " ");
  return [
    "[" + center + "] 출근 요청 · " + s.date + " " + s.site,
    s.start +
      "~" +
      s.end +
      " · " +
      wageLabel(s) +
      " · 예상 일급 " +
      won(pay(s, s).total),
    deadline +
      "(한국시간)까지 링크에서 출근 여부를 눌러 주세요. 먼저 수락한 순서로 확정되며, 계약서는 본인 인증 후 서명합니다.",
  ].join("\n");
}
export const kinds = ["희망일", "출근 요청", "출근 확정", "출근 알림"];
export function renderNote(kind, value, center, shift) {
  if (!value || !kinds.includes(kind)) return "";
  const variables = { 센터: center };
  if (kind !== "희망일" && shift)
    Object.assign(variables, {
      근무일: shift.date,
      시작: shift.start,
      현장: shift.site,
    });
  if (
    value.length > 120 ||
    /[\u0000-\u0009\u000b-\u001f\u202a-\u202e\u2066-\u2069]|:\/\/|www\.|[a-z0-9-]+\.[a-z]{2,}/i.test(
      value,
    )
  )
    throw Error("추가 문구는 링크 없이 120자까지 가능합니다.");
  const result = value.replace(/\{([^{}]+)\}/g, (match, key) =>
    Object.hasOwn(variables, key) ? variables[key] : match,
  );
  if (/[{}]/.test(result))
    throw Error("사용할 수 있는 치환 항목을 확인하세요.");
  return result + "\n";
}

export function messageCounts(jobs, now) {
  const counts = {
    sent: 0,
    failed: 0,
    unknown: 0,
    sending: 0,
    waiting: 0,
    scheduled: 0,
    expired: 0,
    cancelled: 0,
  };
  for (const j of jobs) {
    if (j.status === "queued")
      counts[j.sendAt > now ? "scheduled" : "waiting"]++;
    else if (j.created > now - 86400000 && Object.hasOwn(counts, j.status))
      counts[j.status]++;
  }
  return counts;
}

export function batches(jobs, now) {
  const groups = new Map();
  for (const j of jobs) {
    if (!j.batch) continue;
    if (!groups.has(j.batch)) groups.set(j.batch, []);
    groups.get(j.batch).push(j);
  }
  return [...groups].map(([id, items]) => ({
    id,
    at: items[0].sendAt || items[0].created,
    count: items.length,
    pending: items.filter((j) => j.status === "queued").length,
    scheduled: items[0].sendAt > now,
    failed: items.filter((j) => j.status === "failed" || j.status === "unknown")
      .length,
  }));
}

// Staff see what went out, but never the worker's personal link.
export function redact(body) {
  return String(body || "")
    .replace(/https?:\/\/\S+/g, "[개인 링크]")
    .trim();
}
