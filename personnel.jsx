import React, { useState } from "react";
import { day, won } from "./domain.js";
import { willing } from "./staffing.js";
import { statusText, rulesOf } from "./attendance.js";
import { summary } from "./payroll.js";
import { History, expiry, summaryLabel } from "./profile.jsx";
import { contractStatus } from "./agreements.jsx";
import { ages, nations, eligibilityLabel } from "./suitability.js";
import "./personnel.css";

const events = {
  verified: "대면 확인 완료",
  name: "성명 변경",
  phone: "연락처 변경",
  both: "성명·연락처 변경",
};
export function identityLabel(w) {
  const last = w.identityLog?.at(-1);
  return !last
    ? "대면 미확인"
    : last.type === "verified"
      ? events.verified
      : "대면 재확인 필요";
}
const stamp = (at) =>
  new Date(at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });

function BankPanel({ w, run, owner, Form, Field }) {
  const [mode, change] = useState("");
  const account = w.payAccount,
    remove = mode === "remove";
  return (
    <section className="bank-panel">
      <h3>급여 계좌</h3>
      <p>
        {account
          ? account.bank + " · **** " + account.last + " · " + w.name
          : "미등록 · 이체 파일을 만들 때 한 번만 입력할 수도 있습니다."}
      </p>
      {account?.disabled && (
        <p role="alert">
          직원 정보 변경으로 사용이 중지됐습니다. 대면 재확인 후 계좌를 다시
          등록하세요.
        </p>
      )}
      {!mode ? (
        <div className="actions">
          {(owner || !account || account.disabled) && (
            <button type="button" onClick={() => change("save")}>
              {account ? "계좌 변경" : "급여 계좌 등록"}
            </button>
          )}
          {!owner && account && !account.disabled && (
            <small>변경과 삭제는 총괄 관리자가 합니다.</small>
          )}
          {owner && account && (
            <button
              type="button"
              className="ghost"
              onClick={() => change("remove")}
            >
              계좌 삭제
            </button>
          )}
        </div>
      ) : (
        <>
          <Form
            label={remove ? "재인증 후 계좌 삭제" : "재인증 후 계좌 저장"}
            submit={async (v) => {
              if (
                !remove &&
                (v.holder.trim() !== w.name || v.account !== v.repeat)
              )
                throw Error(
                  "직원 성명과 예금주, 두 계좌번호가 일치하는지 확인하세요.",
                );
              if (
                await run(
                  remove ? "removeBank" : "saveBank",
                  {
                    ...v,
                    worker: w.id,
                    revision: w.revision || 0,
                    confirmed: true,
                  },
                  remove
                    ? "등록 계좌를 삭제했습니다."
                    : "급여 계좌를 저장했습니다.",
                )
              )
                change("");
            }}
          >
            {!remove && (
              <>
                <small>
                  급여 이체용으로 암호화해 저장합니다. 은행의 실명 조회는
                  지원하지 않습니다. 통장 비밀번호는 입력하지 마세요.
                </small>
                <Field
                  title="은행"
                  name="bank"
                  maxLength={30}
                  autoComplete="off"
                />
                <Field
                  title="예금주"
                  name="holder"
                  autoComplete="off"
                  placeholder="직원 본인 성명"
                />
                <Field
                  title="계좌번호 (숫자만)"
                  name="account"
                  inputMode="numeric"
                  pattern="[0-9]{6,20}"
                  autoComplete="off"
                />
                <Field
                  title="계좌번호 다시 입력"
                  name="repeat"
                  inputMode="numeric"
                  pattern="[0-9]{6,20}"
                  autoComplete="off"
                />
              </>
            )}
            <label>
              <input type="checkbox" required />
              {remove
                ? "해당 직원의 등록 계좌를 삭제합니다."
                : "직원 본인에게 예금주와 계좌번호를 확인했습니다."}
            </label>
            <Field
              title="내 로그인 비밀번호"
              name="password"
              type="password"
              autoComplete="current-password"
            />
          </Form>
          <button className="ghost" type="button" onClick={() => change("")}>
            취소
          </button>
        </>
      )}
    </section>
  );
}

// Needed only for tax and social insurance reports. Shown masked; the whole
// number appears after the owner's password and every look is recorded.
function ResidentPanel({ w, run, reveal, owner, Form, Field }) {
  const [mode, change] = useState("");
  const [number, show] = useState("");
  const labels = {
    save: "주민등록번호 저장",
    view: "전체 번호 보기",
    remove: "주민등록번호 삭제",
  };
  const start = (next) => {
    show("");
    change(next);
  };
  return (
    <section className="bank-panel">
      <h3>주민등록번호</h3>
      <p>{number || w.resident || "미등록 · 세금·보험 신고에 필요합니다."}</p>
      {!mode ? (
        <div className="actions">
          {(owner || !w.resident) && (
            <button
              type="button"
              className={w.resident ? "ghost" : ""}
              onClick={() => start("save")}
            >
              {w.resident ? "번호 변경" : "주민등록번호 등록"}
            </button>
          )}
          {!owner && w.resident && (
            <small>변경, 삭제, 전체 보기는 총괄 관리자가 합니다.</small>
          )}
          {owner && w.resident && (
            <>
              <button
                type="button"
                className="ghost"
                onClick={() => (number ? show("") : start("view"))}
              >
                {number ? "번호 가리기" : "전체 보기"}
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => start("remove")}
              >
                번호 삭제
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          <Form
            label={labels[mode]}
            submit={async (v) => {
              if (mode === "view") {
                show(await reveal(w.id, v.password));
                return change("");
              }
              if (
                await run(
                  mode === "save" ? "saveResident" : "removeResident",
                  {
                    ...v,
                    worker: w.id,
                    revision: w.revision || 0,
                    confirmed: true,
                  },
                  mode === "save"
                    ? "주민등록번호를 저장했습니다."
                    : "주민등록번호를 삭제했습니다.",
                )
              )
                change("");
            }}
          >
            {mode === "save" && (
              <>
                <small>
                  암호화해 저장하고 화면에는 뒷자리를 가립니다. 외국인은
                  외국인등록번호를 입력하세요. 임금 신고와 4대보험 업무에만
                  사용하세요.
                </small>
                <Field
                  title="주민등록번호"
                  name="resident"
                  inputMode="numeric"
                  pattern="[0-9]{6}-?[0-9]{7}"
                  placeholder="000000-0000000"
                  autoComplete="off"
                />
              </>
            )}
            {mode === "view" && <small>열람 기록이 남습니다.</small>}
            <Field
              title="내 로그인 비밀번호"
              name="password"
              type="password"
              autoComplete="current-password"
            />
          </Form>
          <button className="ghost" type="button" onClick={() => change("")}>
            취소
          </button>
        </>
      )}
    </section>
  );
}

// Statutory work eligibility: age group and foreign work permit, checked in person.
function EligibilityPanel({ w, run, Form, Field }) {
  const e = w.eligibility;
  const [editing, edit] = useState(false);
  const [age, setAge] = useState(e?.age || "adult");
  const [nation, setNation] = useState(e?.nation || "local");
  return (
    <section className="eligibility-panel">
      <h3>근로 적격 확인</h3>
      <p className={e ? "" : "correction-note"}>
        {e
          ? eligibilityLabel(w) + " · " + stamp(e.at) + " · " + e.actor
          : "미확인 · 첫 근무 전에 나이와 체류자격을 대면으로 확인하세요."}
      </p>
      {!editing ? (
        <button type="button" className="ghost" onClick={() => edit(true)}>
          {e ? "적격 확인 수정" : "근로 적격 기록"}
        </button>
      ) : (
        <>
          <Form
            label="확인 결과 저장"
            submit={async (v) => {
              if (
                await run(
                  "eligibility",
                  {
                    worker: w.id,
                    revision: w.revision || 0,
                    eligibility: {
                      age,
                      nation,
                      guardian: v.guardian === "on",
                      permit: v.permit === "on",
                      until: v.until || "",
                    },
                  },
                  "근로 적격 확인을 기록했습니다.",
                )
              )
                edit(false);
            }}
          >
            <small>
              신분증·외국인등록증을 눈으로 확인한 결과만 기록합니다. 신분증
              사본은 저장하지 않습니다.
            </small>
            <label>
              연령 구분
              <select value={age} onChange={(x) => setAge(x.target.value)}>
                {Object.entries(ages).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {age !== "adult" && (
              <>
                <p className="correction-note">
                  {age === "child"
                    ? "만 15세 미만은 고용노동부 취직인허증이 있어야 합니다. 이 서비스에서는 배정할 수 없습니다."
                    : "연소자는 1일 7시간 이내로만 배정되고 야간(22~06시)·휴일 근무는 자동 제외됩니다. 위험·유해 업무에 배치하지 마세요."}
                </p>
                <label>
                  <input
                    type="checkbox"
                    name="guardian"
                    defaultChecked={e?.guardian}
                  />
                  친권자(후견인) 동의서와 가족관계기록사항 증명서를 받아
                  비치했습니다.
                </label>
              </>
            )}
            <label>
              국적 구분
              <select
                value={nation}
                onChange={(x) => setNation(x.target.value)}
              >
                {Object.entries(nations).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {nation === "foreign" && (
              <>
                <label>
                  <input
                    type="checkbox"
                    name="permit"
                    required
                    defaultChecked={e?.permit}
                  />
                  외국인등록증 등으로 취업 활동이 가능한 체류자격임을
                  확인했습니다.
                </label>
                <Field
                  title="체류기간 만료일"
                  name="until"
                  type="date"
                  min={day()}
                  value={e?.until || ""}
                />
              </>
            )}
          </Form>
          <button type="button" className="ghost" onClick={() => edit(false)}>
            취소
          </button>
        </>
      )}
    </section>
  );
}

export function PersonnelCard({
  manageBank,
  owner,
  reveal,
  Form,
  Field,
  c,
  w,
  action,
  run,
  PayButton,
  PdfButton,
  inspectWorker,
}) {
  const [tab, select] = useState("기본정보");
  const rows = c.shifts
    .flatMap((s) => {
      const a = s.people.find((x) => x.id === w.id);
      return a ? [{ s, a }] : [];
    })
    .sort((x, y) => (y.s.date + y.s.start).localeCompare(x.s.date + x.s.start));
  const dates = Array.from({ length: 14 }, (_, i) => day(i));
  const upcoming = rows
    .filter(
      ({ s, a }) =>
        s.date >= day() &&
        ["확정", "요청"].includes(a.status) &&
        !a.absent &&
        !a.actual &&
        !a.checkin,
    )
    .reverse();
  const [month, pickMonth] = useState("");
  const months = [...new Set(rows.map(({ s }) => s.date.slice(0, 7)))];
  const history = rows.filter(({ s }) => s.date.startsWith(month));
  const wages = history.filter(({ a }) => a.pay);
  const totals = summary(wages.map(({ a }) => ({ people: [a] })));
  const params = (s) => ({ center: c.id, worker: w.id, shift: s.id });
  const identity = identityLabel(w);
  const log = w.identityLog || [];
  const contracts = history.filter(
    ({ a }) => a.contract || (a.status === "확정" && !a.absent),
  );
  return (
    <div className="personnel">
      <div className="person-head">
        <div>
          <small>
            {c.name} · 등록번호 {w.id.slice(-8)}
          </small>
          <h2>{w.name}</h2>
          {w.phone}
        </div>
        <strong className={log.at(-1)?.type === "verified" ? "checked" : ""}>
          {identity}
        </strong>
      </div>
      <div className="person-tabs">
        {["기본정보", "희망 일정", "근태 이력", "전자계약", "급여 지급"].map(
          (label) => (
            <button
              key={label}
              className={tab === label ? "" : "ghost"}
              aria-pressed={tab === label}
              onClick={() => select(label)}
            >
              {label}
            </button>
          ),
        )}
      </div>
      {["근태 이력", "전자계약", "급여 지급"].includes(tab) && (
        <label>
          근무월
          <select value={month} onChange={(e) => pickMonth(e.target.value)}>
            <option value="">전체 기간</option>
            {months.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      )}
      {tab === "기본정보" && (
        <>
          <dl>
            {[
              [
                "나이·성별",
                [w.age && w.age + "세", w.gender].filter(Boolean).join(" · "),
              ],
              ["희망 직무·메모", w.memo],
              [
                "자격증",
                [
                  w.license,
                  ...(w.profile?.certificates || []).map(
                    (x) => x.name + " (" + expiry(x.until) + ")",
                  ),
                ]
                  .filter(Boolean)
                  .join(" · "),
              ],
              [
                "근무 정보",
                summaryLabel({
                  ...w,
                  profile: { ...w.profile, certificates: [] },
                }),
              ],
              ["배정 제한 사유", w.profile?.hold?.reason],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value || "미등록"}</dd>
              </div>
            ))}
          </dl>
          <div className="actions">
            <button
              className="ghost"
              onClick={() =>
                action("직원 수정", {
                  worker: w.id,
                  revision: w.revision || 0,
                })
              }
            >
              기본정보 수정
            </button>
            <button className="ghost" onClick={() => inspectWorker(w.id)}>
              자격증·근무 정보 관리
            </button>
          </div>
          {manageBank && (
            <>
              <BankPanel
                owner={owner}
                w={w}
                run={run}
                Form={Form}
                Field={Field}
              />
              <ResidentPanel
                owner={owner}
                w={w}
                run={run}
                reveal={reveal}
                Form={Form}
                Field={Field}
              />
            </>
          )}
          <EligibilityPanel w={w} run={run} Form={Form} Field={Field} />
          <h3>대면 본인확인</h3>
          {identity === "대면 재확인 필요" && (
            <p className="correction-note">
              정보 변경 후 재확인이 필요합니다. 재확인 전에는 전자서명과 기존
              서명본의 근로자 링크 접근이 제한됩니다.
            </p>
          )}
          <p>
            담당자가 신분증을 직접 확인한 사실만 기록합니다. 신분증 사본은
            저장하지 않습니다.
          </p>
          {log.at(-1)?.type !== "verified" && (
            <button
              onClick={() =>
                confirm(
                  w.name +
                    " 님의 성명과 등록 연락처를 대면 확인했습니까? 현재 시각과 담당자가 기록됩니다.",
                ) &&
                run("verifyIdentity", {
                  worker: w.id,
                  revision: w.revision || 0,
                  confirmed: true,
                })
              }
            >
              대면 확인 기록
            </button>
          )}
          {log
            .slice()
            .reverse()
            .map((event, i) => (
              <div className="person-row" key={i}>
                {events[event.type]}
                <small>
                  {stamp(event.at)} · {event.actor}
                </small>
              </div>
            ))}
        </>
      )}
      {tab === "희망 일정" && (
        <>
          <h3>
            2주간 희망 일정 · 가능{" "}
            {dates.filter((d) => willing(w.days[d])).length}일
          </h3>
          <div className="person-days">
            {dates.map((d) => (
              <div key={d}>
                <small>
                  {d.slice(5)} ({"일월화수목금토"[new Date(d).getUTCDay()]})
                </small>
                {w.days[d] || "미정"}
              </div>
            ))}
          </div>
          <button onClick={() => action("희망일 입력", { worker: w.id })}>
            희망일 수정
          </button>
          <h3>예정된 배정</h3>
          {!upcoming.length && <p>예정된 배정이 없습니다.</p>}
          {upcoming.map(({ s, a }) => (
            <div className="person-row" key={s.id}>
              {s.date} · {s.site} · {a.status}
              <small>
                {s.start} ~ {s.end < s.start ? "다음 날 " : ""}
                {s.end}
              </small>
            </div>
          ))}
        </>
      )}
      {tab === "근태 이력" && (
        <>
          <History
            c={{ shifts: history.map(({ s, a }) => ({ ...s, people: [a] })) }}
            w={w}
            compact
          />
          {history
            .filter(({ a }) => a.status === "확정" || a.status === "취소")
            .map(({ s, a }) => (
              <div key={s.id} className="person-row">
                <strong>
                  {s.date} · {s.site}
                </strong>
                <small>
                  예정 {s.start} ~ {s.end} ·{" "}
                  {a.status === "취소"
                    ? "배정 취소"
                    : statusText(s, a, rulesOf(c).grace)}
                </small>
                {!a.absent && (a.actual || a.checkin) && (
                  <p>
                    실제 {a.actual?.start || a.checkin} ~{" "}
                    {a.actual?.end || a.checkout || "퇴근 미입력"} · 휴게{" "}
                    {a.actual ? a.actual.breaks || "없음" : "미확인"}
                    {a.actual &&
                      a.checkin &&
                      ` · 기록 ${a.checkin} ~ ${a.checkout || "—"}`}
                  </p>
                )}
              </div>
            ))}
        </>
      )}
      {tab === "전자계약" && (
        <>
          {!contracts.length && <p>계약 대상 근무가 없습니다.</p>}
          {contracts.map(({ s, a }) => (
            <div key={s.id} className="person-row">
              <strong>
                {s.date} · {s.site}
              </strong>
              <p>
                {contractStatus(a)}{" "}
                {a.contract && "· 제" + (a.contract.version || 1) + "판"}{" "}
                {a.contract?.paperDelivered
                  ? "· 종이 교부 기록"
                  : a.contract?.paperRequested
                    ? "· 종이 교부 대기"
                    : ""}
              </p>
              <div className="actions">
                {a.contract ? (
                  <>
                    <PdfButton
                      path="admin"
                      doc={a.contract}
                      params={params(s)}
                    />
                    <button onClick={() => action("계약 관리", params(s))}>
                      서명본·이력 보기
                    </button>
                  </>
                ) : (
                  <small>
                    전자계약 메뉴에서 서명 상태와 정정 요청을 관리하세요.
                  </small>
                )}
              </div>
            </div>
          ))}
        </>
      )}
      {tab === "급여 지급" && (
        <>
          {manageBank && (
            <BankPanel
              key={w.revision || 0}
              owner={owner}
              w={w}
              run={run}
              Form={Form}
              Field={Field}
            />
          )}
          <h3>{month || "전체 기간"} · 공제 후 금액</h3>
          <dl>
            {[
              ["지급 완료", totals.paid],
              ["마감 미지급", totals.unpaid],
              ["마감 전 예상", totals.draft],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{won(value)}</dd>
              </div>
            ))}
          </dl>
          {!wages.length && <p>계산된 급여가 없습니다.</p>}
          {wages.map(({ s, a }) => (
            <div key={s.id} className="person-row">
              <strong>
                {s.date} · {s.site}
              </strong>
              <p>
                {won(a.pay.net ?? a.pay.total)} ·{" "}
                {a.paid
                  ? "지급 완료 " + a.paid.date
                  : a.closed
                    ? "마감 미지급"
                    : "마감 전 예상"}
              </p>
              <small>
                공제 전 {won(a.pay.total)} · 공제 {won(a.pay.deduction || 0)}
              </small>
              {a.closed && <PayButton params={params(s)} />}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
