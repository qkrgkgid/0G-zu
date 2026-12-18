import Excel from "exceljs";
import { z } from "zod";
import { payouts } from "./finance.js";
import { payError } from "./onsite.js";

const destination = z.object({
  worker: z.string().min(1),
  amount: z.number().int().positive(),
  items: z.array(z.string()).min(1),
  bank: z
    .string()
    .trim()
    .regex(/^[가-힣A-Za-z0-9 ]{1,30}$/),
  account: z.string().regex(/^[0-9]{6,20}$/),
  holder: z.string().trim().min(1).max(100),
});
export const bankDetails = destination.pick({
  bank: true,
  account: true,
  holder: true,
});
export function transferBook(c, shifts, values, openBank) {
  const people = new Map(c.workers.map((w) => [w.id, w]));
  const requests = z
    .array(
      destination
        .pick({ worker: true, amount: true, items: true })
        .extend({ accountId: z.string().optional() })
        .passthrough(),
    )
    .min(1)
    .max(500)
    .parse(values);
  const rows = requests.map((v) => {
    const w = people.get(v.worker),
      saved = w?.payAccount;
    if (!saved && !v.accountId) return destination.parse(v);
    if (!saved || saved.disabled || saved.id !== v.accountId || !openBank)
      throw Error(
        "등록 계좌가 변경되었거나 재확인이 필요합니다. 직원 인사카드를 확인한 뒤 이체 명단을 다시 여세요.",
      );
    return destination.parse({ ...v, ...openBank(c.id, w) });
  });
  const expected = payouts(shifts);
  if (rows.length !== expected.length)
    throw Error("미지급 명단을 다시 확인하세요.");
  for (const s of shifts)
    for (const a of s.people)
      if (a.closed && !a.paid && (a.needsReview || !a.pay || payError(s, a)))
        throw Error("급여 재검토가 필요합니다.");
  const book = new Excel.Workbook(),
    sheet = book.addWorksheet("이체 명단");
  sheet.addRow(["은행", "계좌번호", "예금주", "이체금액"]);
  const used = new Set();
  for (const [i, r] of expected.entries()) {
    const v = rows[i];
    if (
      r.worker !== v.worker ||
      r.amount !== v.amount ||
      JSON.stringify(r.items) !== JSON.stringify(v.items)
    )
      throw Error("미지급 내역이 변경되었습니다.");
    if (r.daily && r.items.length > 1)
      throw Error("일급 단독 지급 건은 날짜별로 내려받으세요.");
    if (c.workers.find((w) => w.id === r.worker)?.name !== v.holder)
      throw Error("본인 명의 계좌를 확인하세요.");
    const key = v.bank + "/" + v.account;
    if (used.has(key)) throw Error("중복된 계좌가 있습니다.");
    used.add(key);
    sheet.addRow([v.bank, v.account, v.holder, r.amount]);
  }
  sheet.columns.forEach((col) => (col.width = 24));
  sheet.getColumn(2).numFmt = "@";
  sheet.getColumn(4).numFmt = "#,##0";
  sheet.getRow(1).font = { bold: true };
  return book;
}
