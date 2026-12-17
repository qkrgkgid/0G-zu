import React from "react";
import { day, won } from "./domain.js";
import { balance, invoiceLines, sales, outstanding } from "./sales.js";
import { margins } from "./finance.js";

export function Consolidated({ centers, date }) {
  const month = date.slice(0, 7);
  const rows = margins(centers, month);
  const sum = (key) => rows.reduce((n, r) => n + r[key], 0);
  const { due, late } = outstanding(centers);
  return (
    <section>
      <h2>전체 센터 손익 · {month}</h2>
      <div className="stats">
        {[
          ["집계 매출", won(sum("revenue"))],
          ["급여·추가 비용", won(sum("gross") + sum("expenses"))],
          [
            "예상 손익",
            sum("missing")
              ? "매출 누락 " + sum("missing") + "건"
              : won(sum("margin")),
          ],
          ["전체 미수금", won(due)],
        ].map(([label, value]) => (
          <div key={label}>
            {label}
            <h3>{value}</h3>
          </div>
        ))}
      </div>
      <small>
        근무월 기준 · 미마감 {sum("draft")}건 · 전체 기간 중 입금 기한 경과{" "}
        {won(late)}
      </small>
    </section>
  );
}

async function download(c, inv) {
  try {
    const r = await fetch("/admin/invoicePdf", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ center: c.id, invoice: inv.id }),
    });
    if (!r.ok) throw Error((await r.json()).error);
    const a = document.createElement("a");
    a.download = "invoice-" + inv.id + ".pdf";
    a.href = URL.createObjectURL(await r.blob());
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  } catch (e) {
    alert(e.message);
  }
}

export function Accounts({ c, period, action }) {
  const { due, late } = outstanding([c]);
  return (
    <details>
      <summary>운영사·청구 관리 · 미수 {won(due)}</summary>
      <p>
        {c.name} · {period} 근무분 · 부가세 제외
      </p>
      <button onClick={() => action("거래처 등록")}>거래처 등록</button>
      <p>
        근무조 운영사명과 일치하면 출근 인원에 계약 단가를 곱합니다. 직접 입력한
        매출이 우선합니다.
      </p>
      {c.clients.map((client) => {
        const lines = invoiceLines(c, client.name, period);
        return (
          <div key={client.id}>
            <h3>{client.name}</h3>
            <details>
              <summary>계약 단가 이력</summary>
              {client.rates.map((r) => (
                <p key={r.from}>
                  {r.from}부터 · 인당 {won(r.amount)} · {r.by}
                </p>
              ))}
            </details>
            <div className="actions">
              <button
                className="ghost"
                onClick={() => action("단가 변경", { client })}
              >
                단가 변경
              </button>
              <button
                disabled={!lines.length}
                onClick={() => action("청구서 생성", { client, period, lines })}
              >
                청구서 생성 · {lines.length}건
              </button>
            </div>
          </div>
        );
      })}
      <small>근무와 급여 마감을 마친 미청구 근무조만 포함합니다.</small>
      <h3>전체 청구 내역 · 연체 {won(late)}</h3>
      {!c.invoices.length && <p>청구 내역이 없습니다.</p>}
      {c.invoices.map((inv) => {
        const remaining = balance(inv);
        return (
          <div key={inv.id}>
            <strong>
              {inv.operator} · {inv.issued} · {inv.id.slice(-8)}
            </strong>
            <p>
              청구 {won(inv.total)} ·{" "}
              {remaining
                ? (inv.due < day() ? "연체 " : "미수 ") + won(remaining)
                : "완납"}{" "}
              · 기한 {inv.due}
            </p>
            {inv.receipts.map((r, i) => (
              <small key={i}>
                {r.date} 입금 {won(r.amount)} · {r.by}
                <br />
              </small>
            ))}
            <div className="actions">
              <button className="ghost" onClick={() => download(c, inv)}>
                청구서 PDF
              </button>
              {remaining > 0 && (
                <button onClick={() => action("입금 기록", { inv })}>
                  입금 기록
                </button>
              )}
            </div>
          </div>
        );
      })}
    </details>
  );
}

export function SalesDialog({ modal, c, run, Form, Field }) {
  const { kind, client, lines, inv, period } = modal;
  if (kind === "거래처 등록" || kind === "단가 변경")
    return (
      <Form
        label="계약 단가 저장"
        submit={(v) =>
          run("client", {
            operator: client?.name || v.operator,
            amount: +v.amount,
            from: v.from,
            client: client?.id,
            revision: client?.rates.length,
          })
        }
      >
        <h3>
          {c.name} · {client?.name || "신규 운영사"}
        </h3>
        {!client && (
          <>
            <Field
              name="operator"
              title="운영사명"
              list="operators"
              maxLength={100}
            />
            <datalist id="operators">
              {[
                ...new Set(c.shifts.map((s) => s.operator).filter(Boolean)),
              ].map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </>
        )}
        <Field name="from" type="date" title="단가 적용 시작일" value={day()} />
        <Field
          name="amount"
          type="number"
          min="1"
          max="10000000"
          title="1인 1근무조 계약 단가 (부가세 제외)"
        />
        <small>
          적용일 이후 미청구 자동 매출이 다시 계산됩니다. 이전 적용일보다 늦은
          날짜로 등록하세요.
        </small>
      </Form>
    );
  if (kind === "청구서 생성")
    return (
      <Form
        label="청구 확정"
        submit={(v) =>
          run("invoice", {
            client: client.id,
            period,
            due: v.due,
            version: JSON.stringify(lines),
          })
        }
      >
        <h3>
          {c.name} → {client.name} · {period}
        </h3>
        {lines.map((x) => (
          <p key={x.shift}>
            {x.date} {x.start} · {x.site} · {x.count}명{" "}
            {x.rate ? "× " + won(x.rate) : "직접 입력"} · {won(x.revenue)}
          </p>
        ))}
        <h3>청구 합계 {won(lines.reduce((sum, x) => sum + x.revenue, 0))}</h3>
        <Field
          name="due"
          title="입금 기한"
          type="date"
          min={day()}
          value={day(30)}
        />
        <label>
          <input type="checkbox" required /> 부가세 제외 금액을 확인했습니다.
          확정 후 근무조와 매출은 수정할 수 없습니다.
        </label>
      </Form>
    );
  if (kind === "입금 기록")
    return (
      <Form
        label="입금 저장"
        submit={(v) =>
          run("receipt", {
            invoice: inv.id,
            date: v.date,
            amount: +v.amount,
            revision: inv.receipts.length,
          })
        }
      >
        <h3>
          {inv.operator} · 미수 {won(balance(inv))}
        </h3>
        <Field
          name="date"
          title="입금일"
          type="date"
          min={inv.issued}
          max={day()}
          value={day()}
        />
        <Field
          name="amount"
          title="실제 입금액"
          type="number"
          min="1"
          max={balance(inv)}
          value={balance(inv)}
        />
        <label>
          <input type="checkbox" required /> 실제 입금과 기존 기록을
          대조했습니다. 저장 후 취소할 수 없습니다.
        </label>
      </Form>
    );
  return null;
}

export function SaleRow({ c, s, action }) {
  const b = sales(c, s);
  return (
    <div className="line">
      <span>
        {s.date} · {s.site} · {s.start} · {s.operator}
        {b?.rate && (
          <small>
            {" "}
            · {b.count}명 × {won(b.rate)}
          </small>
        )}
      </span>
      {b?.invoice ? (
        <strong>청구 완료 · {won(b.revenue)}</strong>
      ) : (
        <button
          className="ghost"
          onClick={() =>
            action("매출·비용 입력", {
              shift: s.id,
              previous: c.billing?.[s.id],
              estimate: b,
            })
          }
        >
          {b ? won(b.revenue) : "매출 입력"}
        </button>
      )}
    </div>
  );
}
