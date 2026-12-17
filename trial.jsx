import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  MessageSquareText,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
export const trial = document.documentElement.dataset.demo === "true";

export function Trial({ call, admin, portal }) {
  const [data, set] = useState(),
    [error, fail] = useState(""),
    [busy, lock] = useState(false),
    [opened, show] = useState(false);
  async function reload() {
    try {
      set(await call("demo/state"));
      fail("");
    } catch {
      fail("체험 서버와 연결되지 않았습니다.");
    }
  }
  useEffect(() => {
    reload();
    const timer = setInterval(reload, 5000);
    window.addEventListener("trial-message", reload);
    return () => {
      clearInterval(timer);
      window.removeEventListener("trial-message", reload);
    };
  }, []);
  async function start() {
    if (data?.expires && !confirm("현재 체험 기록을 지우고 새로 시작할까요?"))
      return;
    lock(true);
    try {
      await call("demo/start", {});
      location.replace("/");
    } catch (e) {
      fail(e.message);
      lock(false);
    }
  }
  if (!data?.expires)
    return (
      <main className="welcome">
        <section>
          <div className="trial-mark">
            <Building2 /> 일터 <span>v1.0 체험판</span>
          </div>
          <h1>
            배정부터 급여까지,
            <br />
            하루 업무를 체험하세요
          </h1>
          <p>
            가상 센터 2곳과 구직자 14명이 준비되어 있습니다. 관리자와 근로자
            화면을 오가며 확인해 보세요.
          </p>
          <div className="tour-step">
            <CalendarDays />
            <div>
              <b>관리자 · 인력 배정</b>
              <small>오늘의 결원과 내일 출근 가능한 인원 확인</small>
            </div>
          </div>
          <div className="tour-step">
            <MessageSquareText />
            <div>
              <b>근로자 · 출근 수락</b>
              <small>가상 수신함에서 인증번호와 근로조건 확인</small>
            </div>
          </div>
          <button disabled={busy || !data} onClick={start}>
            {busy ? "준비 중…" : "체험 시작"}
            <ArrowRight />
          </button>
          <small>
            <ShieldCheck /> 실제 문자 발송 없음 · 한 시간 후 자료 삭제
          </small>
          <p>실제 개인정보나 서명을 입력하지 마세요.</p>
          {error && <p role="alert">{error}</p>}
        </section>
      </main>
    );
  const isWorker = !!location.hash;
  const otp = data.inbox.find((x) => x.code);
  return (
    <>
      <div className="trial-bar">
        <strong>
          체험판 <small>가상 자료 전용 · 실제 문자 발송 없음</small>
        </strong>
        <div className="actions">
          {isWorker && <a href="/">관리자</a>}
          <button
            onClick={async () => {
              if (!opened) await reload();
              show(!opened);
            }}
          >
            <MessageSquareText />
            {opened ? "수신함 닫기" : "가상 수신함"}
          </button>
          <button
            aria-label="체험 초기화"
            title="체험 초기화"
            onClick={start}
            disabled={busy}
          >
            <RotateCcw />
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {opened && (
        <section className="inbox">
          <h2>근로자 화면 열기</h2>
          <p>
            문자를 선택한 뒤 인증번호를 요청하세요. 가상 인증번호가 화면에
            표시됩니다.
          </p>
          {[...data.inbox, ...data.links].map((x, i) => (
            <div
              className="line"
              key={
                x.token
                  ? x.title + x.token + x.until
                  : x.title + x.name + x.until + i
              }
            >
              <div>
                <b>{x.title}</b>
                <small>
                  {x.center} · {x.name}
                </small>
              </div>
              {x.token ? (
                <a href={"#" + x.token} onClick={() => show(false)}>
                  열기 <ArrowRight />
                </a>
              ) : x.code ? (
                <b>{x.code}</b>
              ) : (
                <small>모의 발송 완료</small>
              )}
            </div>
          ))}
        </section>
      )}
      {isWorker && otp && (
        <div className="trial-pin" role="status">
          가상 문자 · {otp.name} 인증번호 <b>{otp.code}</b>
        </div>
      )}
      {isWorker ? portal : admin}
    </>
  );
}
