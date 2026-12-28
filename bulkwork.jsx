import React, { useState } from "react";
import { day, won } from "./domain.js";
import {
  asRecorded,
  beyond,
  needsReason,
  recognized,
  span,
} from "./attendance.js";

export const bulkKinds = {
  checkin: "출근 한꺼번에 기록",
  attend: "근태 한꺼번에 입력",
  close: "한꺼번에 마감",
  paid: "한꺼번에 지급 확인",
};
const help = {
  checkin:
    "실제로 출근한 사람만 체크하고, 늦은 사람은 시각을 고치세요. 체크하지 않은 사람은 그대로 남습니다.",
  attend:
    "급여에 인정할 시각입니다. 일찍 오거나 늦게 나간 시간은 빼 두었으니, 실제로 일을 시켰다면 [찍은 시각대로]를 누르세요. 예정과 10분 이상 다르거나 출근 기록이 없는 사람은 위로 모아 체크를 꺼 두었습니다.",
  close:
    "지급액을 확인하고 마감합니다. 마감하면 수정할 수 없습니다. 주휴수당 검토가 필요한 사람은 체크가 꺼져 있습니다.",
  paid: "은행에서 실제로 이체를 마친 사람만 체크하세요. 이 화면은 이체를 실행하지 않습니다.",
};
const urgent = (r) => (r.a.checkin ? (r.gap >= 10 ? 1 : 0) : 2);
const added = (r) => {
  try {
    const x = beyond(r.s, r);
    return x.early + x.over;
  } catch {
    return 0;
  }
};
const net = (a) => a.pay.net ?? a.pay.total;

// The same checks as the one-person dialogs, sent one person at a time, so a
// refused row never blocks the others and its reason is shown next to the name.
export function BulkWork({
  kind,
  items,
  person,
  center,
  call,
  refresh,
  grace = 0,
}) {
  const [rows, setRows] = useState(() =>
    items
      .map(({ s, a, hold }) => {
        const plan = recognized(s, a, grace);
        const gap = plan.early + plan.over;
        return {
          key: s.id + a.id,
          s,
          a,
          hold,
          // Arrivals and transfers are facts only a person can confirm.
          on:
            kind === "attend"
              ? !!a.checkin && gap < 10
              : kind === "close" && !hold,
          gap,
          plan,
          start: kind === "checkin" ? s.start : plan.start,
          end: plan.end,
          breaks: plan.breaks,
          error: "",
        };
      })
      .sort((x, y) => (kind === "attend" ? urgent(y) - urgent(x) : 0)),
  );
  const [reason, setReason] = useState(""),
    [date, setDate] = useState(day()),
    [notify, setNotify] = useState(true),
    [sure, confirmAll] = useState(false),
    [busy, setBusy] = useState(null),
    [finished, finish] = useState(0);
  const change = (key, values) => {
    confirmAll(false);
    setRows((list) =>
      list.map((r) => (r.key === key ? { ...r, ...values, error: "" } : r)),
    );
  };
  const chosen = rows.filter((r) => r.on);
  // A scanned time that is changed, or a missing scan out, needs a reason.
  const explain =
    kind === "attend" && chosen.some((r) => needsReason(r.s, r.a, r, grace));
  const extra =
    kind === "attend" ? chosen.reduce((n, r) => n + added(r), 0) : 0;
  const sum = chosen.reduce(
    (n, r) => n + (kind === "close" || kind === "paid" ? net(r.a) : 0),
    0,
  );
  function body(r) {
    if (kind === "checkin") return { start: r.start };
    if (kind === "attend")
      return {
        start: r.start,
        end: r.end,
        breaks: r.breaks,
        reason: needsReason(r.s, r.a, r, grace) ? reason : undefined,
        extra: added(r) > 0,
        punchRevision: r.a.qrOut || r.a.qrIn || 0,
      };
    if (kind === "close") return { revision: r.a.changes?.length || 0 };
    return { date, amount: net(r.a), notify };
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const failed = new Map(),
      done = new Set();
    for (const [i, r] of chosen.entries()) {
      setBusy(i + 1 + " / " + chosen.length + "명 처리 중…");
      try {
        await call("admin/" + kind, {
          center,
          shift: r.s.id,
          worker: r.a.id,
          ...body(r),
        });
        done.add(r.key);
      } catch (err) {
        failed.set(r.key, err.message);
      }
    }
    setRows((list) =>
      list
        .filter((r) => !done.has(r.key))
        .map((r) => ({ ...r, error: failed.get(r.key) || r.error })),
    );
    finish((n) => n + done.size);
    confirmAll(false);
    setBusy(null);
    await refresh();
  }
  const many = new Set(items.map((x) => x.s.date)).size > 1;
  const failures = rows.filter((r) => r.error).length;
  return (
    <form className="bulk-work" onSubmit={submit}>
      <p className="hint">{help[kind]}</p>
      {finished > 0 && (
        <p role="status" className="bulk-done">
          {finished}명 처리했습니다.
          {failures > 0 &&
            " " + failures + "명은 아래 이유로 처리하지 못했습니다."}
        </p>
      )}
      {!rows.length ? (
        <p>남은 사람이 없습니다. 창을 닫으세요.</p>
      ) : (
        <>
          <div className="actions">
            <button
              type="button"
              className="ghost"
              onClick={() => {
                confirmAll(false);
                const on = chosen.length < rows.length;
                setRows((list) => list.map((r) => ({ ...r, on })));
              }}
            >
              {chosen.length < rows.length ? "전체 선택" : "선택 해제"}
            </button>
          </div>
          <ul>
            {rows.map((r) => (
              <li key={r.key} className={r.on ? "on" : ""}>
                <label>
                  <input
                    type="checkbox"
                    checked={r.on}
                    onChange={(e) => change(r.key, { on: e.target.checked })}
                  />
                  <span>
                    <strong>{person(r.a.id).name}</strong>
                    <small>
                      {(many || kind === "close" || kind === "paid") &&
                        r.s.date.slice(5).replace("-", ".") + " · "}
                      {r.s.site}
                      {kind === "attend" &&
                        (r.a.checkin ? "" : " · 출근 기록 없음")}
                      {r.hold && " · " + r.hold}
                    </small>
                    {kind === "attend" && r.gap > 0 && (
                      <small className="bulk-gap">
                        기록 {r.a.checkin} ~ {r.a.checkout || "—"} ·{" "}
                        {[
                          r.plan.early && span(r.plan.early) + " 일찍",
                          r.plan.over && span(r.plan.over) + " 늦게",
                        ]
                          .filter(Boolean)
                          .join(", ")}
                        {added(r) > 0 && " → " + span(added(r)) + " 추가 인정"}
                      </small>
                    )}
                  </span>
                </label>
                {kind === "checkin" && (
                  <input
                    type="time"
                    required
                    aria-label={person(r.a.id).name + " 출근 시각"}
                    value={r.start}
                    onChange={(e) =>
                      change(r.key, { start: e.target.value, on: true })
                    }
                  />
                )}
                {kind === "attend" && (
                  <span className="bulk-hours">
                    {[
                      ["start", "출근"],
                      ["end", "퇴근"],
                    ].map(([k, label]) => (
                      <input
                        key={k}
                        type="time"
                        required
                        aria-label={person(r.a.id).name + " " + label}
                        value={r[k]}
                        onChange={(e) => change(r.key, { [k]: e.target.value })}
                      />
                    ))}
                    <input
                      aria-label={person(r.a.id).name + " 무급 휴게"}
                      placeholder="휴게 없음"
                      value={r.breaks}
                      onChange={(e) =>
                        change(r.key, { breaks: e.target.value })
                      }
                    />
                  </span>
                )}
                {kind === "attend" && r.gap > 0 && (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() =>
                      change(r.key, {
                        ...(added(r)
                          ? {
                              start: r.plan.start,
                              end: r.plan.end,
                              breaks: r.plan.breaks,
                            }
                          : asRecorded(r.s, r.a)),
                        on: true,
                      })
                    }
                  >
                    {added(r) ? "예정 시각으로" : "찍은 시각대로"}
                  </button>
                )}
                {(kind === "close" || kind === "paid") && (
                  <b>{won(net(r.a))}</b>
                )}
                {r.error && <em role="alert">{r.error}</em>}
              </li>
            ))}
          </ul>
          {explain && (
            <label>
              기록과 다르게 입력하거나 퇴근 기록이 없는 사유
              <input
                required
                maxLength={100}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}
          {kind === "paid" && (
            <>
              <label>
                실제 지급일
                <input
                  type="date"
                  required
                  max={day()}
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    confirmAll(false);
                  }}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={notify}
                  onChange={(e) => setNotify(e.target.checked)}
                />{" "}
                임금명세서 문자도 보내기
              </label>
            </>
          )}
          <label>
            <input
              type="checkbox"
              required
              checked={sure}
              onChange={(e) => confirmAll(e.target.checked)}
            />{" "}
            {
              {
                checkin: "선택한 사람의 실제 출근을 확인했습니다.",
                attend:
                  "선택한 사람의 실제 근무와 휴게를 확인했습니다." +
                  (extra
                    ? " 추가 인정 " + span(extra) + "은 실제로 일한 시간입니다."
                    : ""),
                close: "선택한 사람의 지급액을 확인했습니다.",
                paid: "선택한 사람에게 표시된 금액을 실제로 이체했습니다.",
              }[kind]
            }
          </label>
          <button disabled={!!busy || !chosen.length}>
            {busy ||
              chosen.length + "명 처리" + (sum ? " · 합계 " + won(sum) : "")}
          </button>
        </>
      )}
    </form>
  );
}
