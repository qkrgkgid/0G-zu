import { Accounts, SaleRow } from "./sales.jsx";
import React, { useState } from "react";
import { insurance, margins, payouts } from "./finance.js";
import { won } from "./domain.js";
import { settle } from "./payroll.js";

export function reviewData(v) {
  return {
    ...v,
    eligible: !!v.eligible,
    average: +v.average,
    adjustment: +v.adjustment,
    deduction: +v.deduction,
    statutory: !v.mode
      ? undefined
      : {
          mode: v.mode,
          exempt: +v.exempt || 0,
          income: +v.income || 0,
          local: +v.local || 0,
          ...Object.fromEntries(
            Object.keys(insurance).map((k) => [
              k,
              { applies: v[k] === "yes", amount: +v[k + "Amount"] || 0 },
            ]),
          ),
        },
  };
}

function Money({ name, title, value = 0 }) {
  return (
    <label>
      {title}
      <input
        type="number"
        min="0"
        max="10000000"
        required
        name={name}
        defaultValue={value}
      />
    </label>
  );
}

export function Statutory({ a, s }) {
  const p = a.review?.statutory;
  const [mode, set] = useState(p?.mode || "");
  const [preview, show] = useState("");
  const selector = React.useRef(null);
  React.useEffect(() => {
    const form = selector.current.form;
    const reset = () => show("");
    form.addEventListener("input", reset);
    return () => form.removeEventListener("input", reset);
  }, []);
  function calculate(e) {
    try {
      const v = reviewData(Object.fromEntries(new FormData(e.target.form)));
      const next = settle(s, a.actual, v);
      show(
        "소득세 " +
          won(next.income) +
          " · 지방소득세 " +
          won(next.local) +
          " · 공제 합계 " +
          won(next.deduction) +
          " · 실수령 " +
          won(next.net),
      );
    } catch {
      show("입력 금액과 보험 적용 여부를 확인하세요.");
    }
  }
  return (
    <>
      <label>
        세금·보험 처리
        <select
          ref={selector}
          name="mode"
          value={mode}
          onChange={(e) => {
            set(e.target.value);
            show("");
          }}
        >
          <option value="">기존 공제액 직접 입력</option>
          <option value="daily">일용근로소득세 추정 · 하루치 단독 지급</option>
          <option value="manual">검토 세액 입력 · 합산 지급 등</option>
        </select>
      </label>
      {mode && (
        <>
          <small>
            위 공제액에는 기타 공제만 입력하세요. 세금과 보험을 중복 입력하지
            마세요.
          </small>
          {mode === "daily" ? (
            <>
              <Money
                title="확인된 비과세액 (원)"
                name="exempt"
                value={p?.exempt}
              />
              <small>
                과세 일급에서 15만원 차감 후 2.7% 적용 · 소득세 1천원 미만
                미징수 · 지방소득세 10%. 복수 근무·합산 지급은 검토 세액을
                입력하세요.
              </small>
            </>
          ) : (
            <div className="two">
              <Money title="소득세" name="income" value={p?.income} />
              <Money title="지방소득세" name="local" value={p?.local} />
            </div>
          )}
          <h3>보험 적용 및 이번 지급분 공제</h3>
          <small>
            가입 대상과 고지액을 확인하세요. 건강보험에 장기요양을 포함하며
            산재보험은 사업주 부담입니다.
          </small>
          {Object.entries(insurance).map(([k, title]) => (
            <div key={k} className="two">
              <label>
                {title}
                <select
                  name={k}
                  required
                  defaultValue={p ? (p[k].applies ? "yes" : "no") : ""}
                >
                  <option value="">선택</option>
                  <option value="yes">적용</option>
                  <option value="no">제외</option>
                </select>
              </label>
              {k !== "injury" && (
                <Money
                  title={title + " 근로자 부담액"}
                  name={k + "Amount"}
                  value={p?.[k].amount}
                />
              )}
            </div>
          ))}
          <button className="ghost" type="button" onClick={calculate}>
            실수령액 미리 계산
          </button>
          {preview && <p role="status">계산 시점 추정 · {preview}</p>}
          <label>
            <input type="checkbox" required /> 지급 단위와 세액, 보험 적용 및
            공제 내역을 확인했습니다.
          </label>
        </>
      )}
    </>
  );
}

export function Finance({ centers, c, period, shifts, action, trial }) {
  const rows = margins(centers, period);
  const targets = payouts(shifts);
  const split = targets.some((r) => r.daily && r.items.length > 1);
  return (
    <section>
      <details>
        <summary>센터·운영사별 수익 분석 · {period}</summary>
        <small>
          부가세 제외 매출에서 공제 전 급여와 추가 비용을 뺀 금액입니다. 마감
          전에는 입력된 급여 기준 추정치입니다.
        </small>
        {rows.map((r) => (
          <div key={r.key}>
            <h3>
              {r.center} · {r.operator}
            </h3>
            <p>
              매출 {won(r.revenue)} · 인건비 {won(r.gross)} · 추가 비용{" "}
              {won(r.expenses)}
            </p>
            <strong>
              {r.missing
                ? "매출·비용 미입력 " + r.missing + "건"
                : "예상 손익 " + won(r.margin)}
            </strong>{" "}
            · 미마감 {r.draft}건
          </div>
        ))}
        <h3>{c.name} 매출 관리</h3>
        {shifts
          .filter((s) => s.count)
          .map((s) => (
            <SaleRow key={s.id} c={c} s={s} action={action} />
          ))}
      </details>
      <Accounts c={c} period={period} action={action} />
      <p>
        이체 대상 {targets.length}명 ·{" "}
        {won(targets.reduce((sum, r) => sum + r.amount, 0))}
      </p>
      {split ? (
        <p>단독 지급 건이 포함되어 있습니다. 일별로 이체 명단을 확인하세요.</p>
      ) : targets.length > 500 ? (
        <p>이체 파일은 500명까지 지원합니다. 기간을 줄여 주세요.</p>
      ) : trial ? (
        <small>체험판에서는 이체 파일을 만들 수 없습니다.</small>
      ) : (
        <button
          disabled={!targets.length}
          onClick={() =>
            action("이체용 엑셀", {
              targets: targets.map((r) => ({
                ...r,
                accountId: c.workers.find((w) => w.id === r.worker)?.payAccount
                  ?.id,
              })),
              period,
            })
          }
        >
          이체용 엑셀
        </button>
      )}
    </section>
  );
}

export function Transfer({ c, modal, close, Form, Field }) {
  const { targets, period } = modal;
  const changed = targets.some((r) => {
    const w = c.workers.find((w) => w.id === r.worker);
    return !w || w.payAccount?.disabled || w.payAccount?.id !== r.accountId;
  });
  if (changed)
    return (
      <p role="alert">
        계좌가 변경되었거나 사용 중지된 직원이 있습니다. 직원 인사카드에서
        계좌를 확인한 후 이체 명단을 다시 여세요.
      </p>
    );
  async function submit(v) {
    const transfer = targets.map((r, i) => ({
      ...r,
      bank: v["bank" + i],
      account: v["account" + i],
      holder: v["holder" + i],
    }));
    const res = await fetch("/admin/export/" + c.id, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        period,
        transfer,
        password: v.password,
        confirmed: true,
      }),
    });
    if (!res.ok) throw Error((await res.json()).error || "다운로드 실패");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await res.blob());
    a.download = "transfer-" + period + ".xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    close();
  }
  return (
    <Form label="재인증 후 이체 파일 생성" submit={submit}>
      <p>
        {c.name} · {period} · 마감 후 미지급분 {targets.length}명
      </p>
      <small>
        등록 계좌는 자동 반영되며 여기서 직접 입력하는 계좌는 저장하지 않습니다.
        파일은 암호화되지 않으므로 안전하게 보관하세요. 은행 양식 확인 후 직접
        이체하고 지급 완료를 별도로 기록하세요.
      </small>
      {targets.map((r, i) => {
        const w = c.workers.find((x) => x.id === r.worker);
        return (
          <div key={r.worker}>
            <h3>
              {w.name} · {w.phone.slice(-4)} · {r.items.length}건 ·{" "}
              {won(r.amount)}
            </h3>
            {w.payAccount ? (
              <p>
                등록 계좌 · {w.payAccount.bank} **** {w.payAccount.last} ·{" "}
                {w.name}
              </p>
            ) : (
              <>
                <Field title="은행" name={"bank" + i} autoComplete="off" />
                <Field
                  title="계좌번호 (숫자만)"
                  name={"account" + i}
                  inputMode="numeric"
                  pattern="[0-9]{6,20}"
                  autoComplete="off"
                />
                <Field title="예금주" name={"holder" + i} autoComplete="off" />
              </>
            )}
          </div>
        );
      })}
      <label>
        <input type="checkbox" required /> 본인 계좌와 지급 내역, 중복 이체
        여부를 확인했습니다.
      </label>
      <Field
        title="관리자 비밀번호"
        name="password"
        type="password"
        autoComplete="current-password"
      />
    </Form>
  );
}
