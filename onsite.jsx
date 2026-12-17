import React, { useState, useEffect, useRef } from "react";
import qr from "qrcode-generator";
import jsQR from "jsqr";
import { staffing, payError } from "./onsite.js";

export function Display({ call, center, shift, mode }) {
  const [token, set] = useState(""),
    [error, fail] = useState(""),
    [left, tick] = useState(0);
  const canvas = useRef();
  useEffect(() => {
    let live = true,
      timer,
      deadline = 0;
    async function refresh() {
      set("");
      try {
        const start = performance.now();
        const result = await call("admin/qr", {
          center,
          shift: shift.id,
          mode,
        });
        if (!live) return;
        deadline = start + 60000;
        set(result.token);
        timer = setTimeout(
          refresh,
          Math.max(1000, deadline - performance.now()),
        );
      } catch (e) {
        if (live) fail(e.message);
      }
    }
    refresh();
    const heartbeat = setInterval(
      () => tick(Math.max(0, Math.ceil((deadline - performance.now()) / 1000))),
      250,
    );
    return () => {
      live = false;
      clearInterval(heartbeat);
      clearTimeout(timer);
    };
  }, [call, center, shift.id, mode]);
  useEffect(() => {
    if (!token) return;
    const code = qr(0, "M");
    code.addData("daycenter/" + mode + "/" + token);
    code.make();
    const n = code.getModuleCount(),
      el = canvas.current;
    el.width = el.height = (n + 8) * 10;
    const ctx = el.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, el.width, el.height);
    ctx.fillStyle = "#122741";
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (code.isDark(y, x)) ctx.fillRect((x + 4) * 10, (y + 4) * 10, 10, 10);
  }, [token]);
  return (
    <div className="qr-panel">
      <h3>
        {shift.site} · {shift.start} ~ {shift.end}
      </h3>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          <canvas hidden={!token} ref={canvas} aria-label="현장 인증 QR" />
          <strong>{left}초 후 자동 갱신</strong>
          <p>
            근로자 문자 링크에서 본인 인증 후 스캔하세요. 현장 밖으로 공유하지
            마세요.
          </p>
        </>
      )}
    </div>
  );
}

function Camera({ mode, finish }) {
  const video = useRef();
  useEffect(() => {
    let live = true,
      stream,
      timer;
    const stop = () => {
      live = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    async function read() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } },
        });
        if (!live) return stop();
        const el = video.current;
        el.srcObject = stream;
        await el.play();
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        function frame() {
          if (!live) return;
          const size = Math.min(el.videoWidth, el.videoHeight);
          if (size) {
            canvas.width = canvas.height = Math.min(640, size);
            ctx.drawImage(
              el,
              (el.videoWidth - size) / 2,
              (el.videoHeight - size) / 2,
              size,
              size,
              0,
              0,
              canvas.width,
              canvas.height,
            );
            const result = jsQR(
              ctx.getImageData(0, 0, canvas.width, canvas.height).data,
              canvas.width,
              canvas.height,
              { inversionAttempts: "dontInvert" },
            );
            if (result) {
              stop();
              const parsed = /^daycenter\/(in|out)\/([a-f0-9]{48})$/.exec(
                result.data,
              );
              return parsed?.[1] === mode
                ? finish(parsed[2])
                : finish(null, "출퇴근 QR 종류를 확인하세요.");
            }
          }
          timer = setTimeout(frame, 180);
        }
        frame();
      } catch {
        if (live) {
          stop();
          finish(null, "카메라 접근 권한과 HTTPS 연결을 확인하세요.");
        }
      }
    }
    read();
    const cancel = () => {
      stop();
      finish(null);
    };
    const timeout = setTimeout(cancel, 90000);
    window.addEventListener("pagehide", cancel);
    return () => {
      stop();
      clearTimeout(timeout);
      window.removeEventListener("pagehide", cancel);
    };
  }, [mode]);
  return <video className="scan" ref={video} muted playsInline />;
}
export function Scanner({ a, shift, act }) {
  const [active, show] = useState(false),
    [busy, lock] = useState(false),
    [message, note] = useState("");
  const mode = a.checkin ? "out" : "in";
  async function finish(token, error) {
    show(false);
    note(error || "");
    if (!token) return;
    lock(true);
    try {
      await act("punch", { shift, token, mode });
      note("기록했습니다.");
    } catch (e) {
      note(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="punch">
      <b>
        출근 {a.checkin || "—"} · 퇴근 {a.checkout || "—"}
      </b>
      {!a.closed && !a.recorded && !a.checkout && (
        <>
          <p>현장 QR을 화면 중앙에 맞추면 바로 기록됩니다.</p>
          {active && <Camera mode={mode} finish={finish} />}
          <button
            disabled={busy}
            onClick={() => {
              note("");
              show(!active);
            }}
          >
            {active
              ? "촬영 취소"
              : mode === "in"
                ? "출근 QR 스캔"
                : "퇴근 QR 스캔"}
          </button>
        </>
      )}
      <div role="status">{message}</div>
    </div>
  );
}

export function Board({ centers, date, now, select }) {
  return (
    <section>
      <h3>센터별 충원 현황</h3>
      <small>확정 / 필요 · 미응답 예약 제외 · 15초마다 갱신</small>
      {centers.map((c) => {
        const x = staffing(
          c.shifts.filter((s) => s.date === date),
          now,
        );
        return (
          <div key={c.id} className="coverage">
            <button className="ghost" onClick={() => select(c.id)}>
              {c.name} · {x.confirmed} / {x.required}명
            </button>
            <progress max={x.required || 1} value={x.confirmed} />
            <div role="status">
              {x.sites.map((s) => (
                <p key={s.id}>
                  {s.site} {s.start} ·{" "}
                  {[
                    s.open && "결원 " + s.open + "명",
                    s.missing && "출근 미기록 " + s.missing + "명",
                    s.lateOut && "퇴근 미기록 " + s.lateOut + "명",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

export function Checks({ shifts, person, now, field }) {
  const issues = [];
  for (const s of shifts)
    for (const a of s.people) {
      if (a.status !== "확정") continue;
      const x = staffing([{ ...s, people: [a] }], now);
      const error = !field && payError(s, a);
      const msg = [
        x.missing && "출근 미기록",
        x.lateOut && "퇴근 미기록",
        a.checkout && !a.actual && "휴게·근태 확인 필요",
        a.needsReview && "정산 재검토",
        error,
      ]
        .filter(Boolean)
        .join(" · ");
      if (msg)
        issues.push(
          <p key={s.id + a.id}>
            {s.date} · {s.site} · {person(a.id).name} — {msg}
          </p>,
        );
    }
  return (
    <details className="checks" open={!!issues.length}>
      <summary>
        근태{!field && "·정산"} 확인 {issues.length}건
      </summary>
      <small>예정 시각 10분 후부터 미기록을 표시합니다.</small>
      <div role="status">{issues}</div>
    </details>
  );
}
