import { z } from "zod";
import { randomUUID } from "node:crypto";
import { day, won } from "./domain.js";
import { balance, invoiceLines } from "./sales.js";
import { renderPdf, sha256 } from "./contracts.js";
import { payError } from "./onsite.js";

const name = z.string().trim().min(1).max(100);
const amount = z.number().int().min(1).max(10000000);
function requireValid(ok, msg) {
  if (!ok) throw Error(msg);
}
export function contractRate(c, b, by) {
  c.clients ??= [];
  const operator = name.parse(b.operator);
  let client = c.clients.find((x) => x.name === operator);
  if (b.client) {
    requireValid(
      client && client.id === b.client && client.rates.length === b.revision,
      "거래처 단가가 변경되었습니다.",
    );
  } else {
    requireValid(!client, "이미 등록된 운영사입니다.");
    client = { name: operator, id: randomUUID(), rates: [] };
    c.clients.push(client);
  }
  const from = z.iso.date().parse(b.from);
  requireValid(
    !client.rates.length || client.rates[0].from < from,
    "최근 적용일보다 늦은 날짜를 선택하세요.",
  );
  client.rates.unshift({
    from,
    amount: amount.parse(b.amount),
    by,
    at: Date.now(),
  });
  return client.id;
}
export function issueInvoice(c, b, by) {
  const client = c.clients?.find((x) => x.id === b.client);
  requireValid(client, "등록된 거래처를 확인하세요.");
  const period = z
    .union([z.iso.date(), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)])
    .parse(b.period);
  const lines = invoiceLines(c, client.name, period);
  requireValid(
    lines.length && JSON.stringify(lines) === b.version,
    "청구 대상이 변경되었거나 없습니다. 다시 확인하세요.",
  );
  const due = z.iso.date().parse(b.due);
  requireValid(due >= day(), "입금 기한을 확인하세요.");
  const total = lines.reduce((n, x) => n + x.revenue, 0);
  requireValid(Number.isSafeInteger(total), "청구 기간을 줄여 주세요.");
  const inv = {
    id: randomUUID(),
    center: c.name,
    operator: client.name,
    client: client.id,
    issued: day(),
    due,
    total,
    lines,
    by,
    at: Date.now(),
    receipts: [],
  };
  c.billing ??= {};
  for (const line of lines) {
    const s = c.shifts.find((x) => x.id === line.shift);
    requireValid(
      s.people.every((a) => !a.pay || !payError(s, a)),
      "급여 검산이 필요합니다.",
    );
    const old = c.billing[s.id];
    c.billing[s.id] = {
      ...old,
      invoice: inv.id,
      revenue: line.revenue,
      rate: line.rate,
      expenses: old?.expenses || 0,
      revision: (old?.revision || 0) + 1,
    };
  }
  c.invoices ??= [];
  c.invoices.unshift(inv);
  return inv.id;
}
export function receive(c, b, by) {
  const inv = c.invoices?.find((x) => x.id === b.invoice);
  requireValid(
    inv && inv.receipts.length === b.revision,
    "입금 내역이 변경되었습니다. 다시 확인하세요.",
  );
  const date = z.iso.date().parse(b.date);
  requireValid(
    date >= inv.issued && date <= day(),
    "청구일부터 오늘까지의 입금일을 선택하세요.",
  );
  const value = z.number().int().positive().parse(b.amount);
  requireValid(value <= balance(inv), "미수 잔액을 초과합니다.");
  inv.receipts.push({ amount: value, date, by, at: Date.now() });
  return inv.id;
}
export async function invoicePdf(inv) {
  const text = [
    "청구번호 " + inv.id,
    "청구처  " + inv.operator + " 귀중",
    "공급처  " + inv.center,
    "청구일 " + inv.issued + "    입금 기한 " + inv.due,
    "청구 합계 (부가세 제외)   " + won(inv.total),
    "",
    ...inv.lines.map(
      (x) =>
        x.date +
        " " +
        x.start +
        "  " +
        x.site +
        "  ·  " +
        x.count +
        "명" +
        (x.rate ? " × " + won(x.rate) : " (직접 입력)") +
        "  =  " +
        won(x.revenue),
    ),
    "",
    "근무 실적에 따른 청구 내역입니다. 세금계산서 용도로 사용할 수 없습니다.",
  ].join("\n");
  return renderPdf({ text, digest: sha256(text) }, "용역비 청구서");
}
