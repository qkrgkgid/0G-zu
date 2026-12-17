import { Consolidated } from "./sales.jsx";
import { Planner } from "./planning.jsx";
import React, { useState, useMemo } from "react";
import {
  Users,
  ClipboardCheck,
  Smartphone,
  Wallet,
  ArrowUpRight,
  Search,
} from "lucide-react";
import { day, won } from "./domain.js";
import { overview } from "./overview.js";
import "./overview.css";

function Metric({ icon: Icon, label, value, detail, accent }) {
  return (
    <div className={accent ? "metric accent" : "metric"}>
      <div>
        <Icon size={18} />
        {label}
      </div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}
function Row({ r, open }) {
  const go = (label, page, children, month = false) => (
    <button
      aria-label={r.name + " " + label}
      onClick={() => open(r.id, page, month)}
    >
      {children}
    </button>
  );
  const gaps = r.missing + r.lateOut;
  return (
    <article className="center-row">
      {go(
        "근무 배정",
        0,
        <>
          <b>
            {r.name} <ArrowUpRight />
          </b>
          <small>구직자 {r.registrations}명</small>
          {r.withdrawals > 0 && (
            <small className="attention">취소 요청 {r.withdrawals}건</small>
          )}
        </>,
      )}
      {go(
        "충원 현황",
        0,
        <>
          <span className="cell-title">확정 / 필요</span>
          <b>
            {r.confirmed} / {r.required}
          </b>
          <div className="fill-track">
            <i
              style={{
                width:
                  (r.required ? (100 * r.confirmed) / r.required : 0) + "%",
              }}
            />
          </div>
          <small className={r.open ? "attention" : ""}>
            {r.open
              ? "추가 요청 가능 " + r.open + "건"
              : r.required
                ? "추가 요청 없음"
                : "근무조 없음"}
            {r.waiting > 0 && " · 대기 " + r.waiting}
          </small>
        </>,
      )}
      {go(
        "일별 근태",
        2,
        <>
          <span className="cell-title">근태</span>
          <b>
            출근 {r.present} · 결근 {r.absent}
          </b>
          <small className={gaps ? "attention" : ""}>
            출근 누락 {r.missing} · 퇴근 누락 {r.lateOut}
          </small>
        </>,
      )}
      {go(
        "월별 정산",
        2,
        <>
          <span className="cell-title">월 인건비</span>
          <b>{won(r.gross)}</b>
          <small className={r.unpaid ? "attention" : ""}>
            미지급 {won(r.unpaid)}
          </small>
        </>,
        true,
      )}
      {go(
        "문자 내역",
        3,
        <>
          <span className="cell-title">발송폰</span>
          <b className={r.offline ? "attention" : "connected"}>{r.phone}</b>
          <small>
            대기 {r.queued} · 오류 {r.failed}
          </small>
        </>,
      )}
    </article>
  );
}
export function Overview({ data, date, pick, open, review }) {
  const [planning, toggle] = useState(false);
  return (
    <main className="overview">
      <header>
        <div>
          <small>전체 {data.centers.length}개 센터 · 총괄 관리자</small>
          <h1>전체 총괄</h1>
        </div>
        <div className="actions">
          {!planning &&
            ["어제", "오늘", "내일"].map((label, i) => (
              <button
                key={label}
                aria-pressed={date === day(i - 1)}
                className={date === day(i - 1) ? "" : "ghost"}
                onClick={() => pick(day(i - 1))}
              >
                {label}
              </button>
            ))}
          {planning && <small>계획 시작일</small>}
          <input
            aria-label="총괄 기준일"
            type="date"
            value={date}
            onChange={(e) => pick(e.target.value || day())}
          />
        </div>
      </header>
      <div className="plan-switch">
        <button aria-pressed={!planning} onClick={() => toggle(false)}>
          운영 현황
        </button>
        <button aria-pressed={planning} onClick={() => toggle(true)}>
          2주 인력 계획
        </button>
      </div>
      {planning ? (
        <Planner
          key={date}
          data={data}
          date={date}
          pick={pick}
          review={review}
          details={(id, d) => {
            pick(d);
            open(id, 0);
          }}
        />
      ) : (
        <Daily data={data} date={date} open={open} />
      )}
    </main>
  );
}
function Daily({ data, date, open }) {
  const [filter, setFilter] = useState(false),
    [query, search] = useState("");
  const { total: t, rows } = useMemo(() => overview(data, date), [data, date]);
  const selected = rows.filter(
    (r) =>
      (!filter || r.attention) &&
      r.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const month = Number(date.slice(5, 7)) + "월";
  const ratio = t.required
    ? Math.round((t.confirmed / t.required) * 100) + "%"
    : "—";
  return (
    <>
      <div className="metrics">
        <Metric
          icon={Users}
          label="배정 확정률"
          value={ratio}
          detail={"필요 " + t.required + "건 중 확정 " + t.confirmed + "건"}
          accent
        />
        <Metric
          icon={ClipboardCheck}
          label="출근 기록"
          value={t.present + "건"}
          detail={
            "결근 " + t.absent + " · 출퇴근 누락 " + (t.missing + t.lateOut)
          }
        />
        <Metric
          icon={Users}
          label="추가 요청 가능"
          value={t.open + "건"}
          detail={"응답 대기 " + t.waiting + "건 제외"}
        />
        <Metric
          icon={Smartphone}
          label="발송폰 연결"
          value={rows.length - t.offline + " / " + rows.length}
          detail={"문자 대기 " + t.queued + " · 오류 " + t.failed}
        />
      </div>
      <Consolidated centers={data.centers} date={date} />
      <section className="comparison">
        <header>
          <div>
            <h2>센터별 운영 현황</h2>
            <small>
              전체 구직자 등록 {t.registrations}건 · 중복 제외 연락처{" "}
              {t.contacts}개
            </small>
          </div>
          <div className="actions">
            <label>
              <Search size={16} />
              <input
                type="search"
                aria-label="센터 검색"
                placeholder="센터 검색"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <button
              className={filter ? "" : "ghost"}
              aria-pressed={filter}
              onClick={() => setFilter(!filter)}
            >
              확인 필요 {rows.filter((r) => r.attention).length}
            </button>
          </div>
        </header>
        <div className="center-head">
          <span>센터</span>
          <span>확정 / 필요</span>
          <span>근태</span>
          <span>{month} 인건비 · 공제 전</span>
          <span>발송폰</span>
        </div>
        {selected.map((r) => (
          <Row key={r.id} r={r} open={open} />
        ))}
        {!selected.length && (
          <p>
            조건에 맞는 센터가 없습니다.{" "}
            <button
              className="ghost"
              onClick={() => {
                setFilter(false);
                search("");
              }}
            >
              전체 보기
            </button>
          </p>
        )}
        <small className="legend">
          각 항목을 누르면 센터 상세 화면이 열립니다. 근무 시작일 기준 · 출퇴근
          누락은 예정 시각 10분 후부터 표시 · 문자 오류는 최근 24시간 등록 건 중
          실패와 결과 불명
        </small>
      </section>
      <section className="finance">
        <header>
          <h2>
            <Wallet size={20} />
            {month} 전체 급여
          </h2>
          <small>근무일 기준 · 정산 입력분</small>
        </header>
        <div>
          {[
            ["공제 전 인건비", t.gross],
            ["검토 중", t.draft],
            ["마감 후 미지급", t.unpaid],
            ["지급 완료", t.paid],
          ].map(([name, value]) => (
            <div key={name}>
              <small>{name}</small>
              <strong>{won(value)}</strong>
            </div>
          ))}
        </div>
        <small className="legend">
          검토 중·미지급·지급 완료 금액은 공제 후 기준입니다.
        </small>
      </section>
      <small>
        한국 시간{" "}
        {new Date(data.now).toLocaleTimeString("ko-KR", {
          timeZone: "Asia/Seoul",
          hour12: false,
        })}{" "}
        기준 · 15초마다 갱신 · 상단 합계는 검색과 관계없이 전체 센터 기준입니다.
      </small>
    </>
  );
}
