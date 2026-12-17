import { staffing } from "./onsite.js";
import { summary } from "./payroll.js";
import { stats } from "./staffing.js";

export function overview({ centers, jobs, now }, date) {
  const messages = new Map();
  for (const job of jobs) {
    const counts = messages.get(job.center) ?? { queued: 0, failed: 0 };
    if (job.status === "queued") counts.queued++;
    if (
      job.created > now - 86400000 &&
      ["failed", "unknown"].includes(job.status)
    )
      counts.failed++;
    messages.set(job.center, counts);
  }
  const phones = new Set();
  const rows = centers.map((c) => {
    for (const w of c.workers) if (w.phone) phones.add(w.phone);
    const shifts = c.shifts.filter((s) => s.date === date);
    const withdrawals = shifts
      .flatMap((s) => s.people)
      .filter((a) => a.withdrawal).length;
    const { required, confirmed, waiting, open, missing, lateOut } = staffing(
      shifts,
      now,
    );
    const { present, absent } = stats(shifts).all;
    const pay = summary(
      c.shifts.filter((s) => s.date.startsWith(date.slice(0, 7))),
    );
    const { queued, failed } = messages.get(c.id) ?? { queued: 0, failed: 0 };
    const phone = c.paused
      ? "중지"
      : c.seen && now - c.seen < 30000
        ? "연결됨"
        : "오프라인";
    return {
      id: c.id,
      name: c.name,
      registrations: c.workers.length,
      required,
      confirmed,
      waiting,
      open,
      missing,
      lateOut,
      present,
      absent,
      gross: pay.gross,
      paid: pay.paid,
      unpaid: pay.unpaid,
      draft: pay.draft,
      queued,
      failed,
      phone,
      offline: Number(phone !== "연결됨"),
      withdrawals,
      attention: !!(
        withdrawals ||
        open ||
        missing ||
        lateOut ||
        failed ||
        pay.unpaid ||
        c.paused ||
        (queued && phone !== "연결됨")
      ),
    };
  });
  const total = { contacts: phones.size };
  for (const key of [
    "registrations",
    "required",
    "confirmed",
    "waiting",
    "open",
    "missing",
    "lateOut",
    "present",
    "absent",
    "gross",
    "paid",
    "unpaid",
    "draft",
    "queued",
    "failed",
    "offline",
  ])
    total[key] = rows.reduce((sum, row) => sum + row[key], 0);
  return { total, rows };
}
