// Synthetic contracts only. Never open the service database or its key.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vault } from "../security.js";
import { renderPdf, sha256, signedDocument } from "../contracts.js";
const dir = mkdtempSync(join(tmpdir(), "day-size-"));
const file = join(dir, "day.db");
process.umask(0o077);
const db = vault(file, randomBytes(32).toString("hex"));
try {
  const shift = {
    id: "sample",
    date: "2026-01-15",
    site: "가상 물류센터",
    start: "18:00",
    end: "04:00",
    breaks: "23:30-00:30",
    hourly: 13000,
    meal: 10000,
    fixed: 0,
    transport: 3000,
    allowance: 2000,
    holiday: true,
    premium: true,
    conditions: "금요일 계좌 이체 지급, 작업 전 안전교육 실시",
    employer: "가상 운영사",
    signer: "시험 대표",
    approval: { by: "owner", at: Date.now() },
    people: [],
  };
  const center = { id: "sample", workers: [], shifts: [shift] };
  const data = { centers: [center], jobs: [] };
  db.save(data);
  const before = statSync(file).size;
  let total = 0;
  const count = 10;
  for (let i = 0; i < count; i++) {
    const worker = {
      id: randomBytes(24).toString("hex"),
      name: "시험 근로자" + i,
    };
    center.workers.push(worker);
    const a = { id: worker.id, status: "확정" };
    shift.people.push(a);
    const doc = signedDocument(shift, a, worker, { verified: Date.now() });
    const pdf = await renderPdf(doc);
    total += pdf.length;
    doc.pdfHash = sha256(pdf);
    a.contract = doc;
    db.commitDocument(data, center, worker, doc, pdf);
  }
  const backup = await db.snapshot(dir);
  console.log({
    count,
    pdfBytes: total / count,
    dbBytesPerContract: (statSync(file).size - before) / count,
    fullBackupBytes: statSync(backup).size,
  });
} finally {
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
