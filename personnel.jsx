import React, { useState } from "react";
import { day, won } from "./domain.js";
import { attendance, willing } from "./staffing.js";
import { summary } from "./payroll.js";
import { History, expiry, summaryLabel } from "./profile.jsx";
import { contractStatus } from "./agreements.jsx";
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

export function PersonnelCard({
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
                action("구직자 수정", {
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
          <h3>대면 본인확인</h3>
          {identity === "대면 재확인 필요" && (
            <p className="correction-note">
              정보 변경 후 재확인이 필요합니다. 재확인 전에는 전자서명과 기존
              서명본의 근로자 링크 접근이 제한됩니다.
            </p>
          )}
          <p>
            담당자가 직접 확인한 사실만 기록합니다. 신분증 사본이나
            주민등록번호를 입력하지 마세요.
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
                    : attendance(s, a).join(" · ")}
                </small>
                {!a.absent && (a.actual || a.checkin) && (
                  <p>
                    실제 {a.actual?.start || a.checkin} ~{" "}
                    {a.actual?.end || a.checkout || "퇴근 미입력"} · 휴게{" "}
                    {a.actual ? a.actual.breaks || "없음" : "미확인"}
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
