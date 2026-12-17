import React, { useState } from "react";
import { kinds, renderNote, messageCounts, batches } from "./messaging.js";
import { day } from "./domain.js";
import { kst } from "./operations.jsx";

export function MessagePanel({
  data,
  c,
  jobs,
  action,
  run,
  dispatch,
  refresh,
}) {
  const now = Date.now();
  const groups = batches(jobs, now);
  return (
    <>
      <div className="actions">
        <button className="ghost" onClick={refresh}>
          연결 상태 갱신
        </button>
        {!dispatch && (
          <>
            <button className="ghost" onClick={() => action("문자 템플릿")}>
              문자 템플릿
            </button>
            <button onClick={() => action("희망일 일괄 조사")}>
              희망일 일괄 조사
            </button>
          </>
        )}
      </div>
      <small>
        15초마다 갱신 · 마지막 발송폰 통신{" "}
        {c.seen
          ? Math.max(0, Math.floor((now - c.seen) / 1000)) + "초 전"
          : "기록 없음"}
        {c.deviceUntil > now &&
          " · 연결 만료 " + kst(c.deviceUntil).replace("T", " ") + " KST"}
      </small>
      {!dispatch && (
        <details>
          <summary>센터별 발송 현황</summary>
          <small>
            처리 결과는 최근 24시간 등록 건 기준이며 대기와 예약은 전체 기간
            기준입니다.
          </small>
          {data.centers.map((center) => {
            const m = messageCounts(
              data.jobs.filter((j) => j.center === center.id),
              now,
            );
            return (
              <div key={center.id}>
                <h3>
                  {center.name} ·{" "}
                  {center.paused
                    ? "중지"
                    : now - center.seen < 30000
                      ? "연결됨"
                      : "오프라인"}
                </h3>
                <p>
                  대기 {m.waiting} · 예약 {m.scheduled} · 처리 중 {m.sending} ·
                  발송 처리 {m.sent} · 실패 {m.failed} · 불명 {m.unknown} · 만료{" "}
                  {m.expired} · 취소 {m.cancelled}
                </p>
              </div>
            );
          })}
        </details>
      )}
      {groups.length > 0 && !dispatch && (
        <details open>
          <summary>일괄 조사 내역 {groups.length}건</summary>
          {groups.map((g) => (
            <div key={g.id} className="line">
              <span>
                {g.scheduled ? "예약" : "조사"} · {kst(g.at).replace("T", " ")}{" "}
                KST · {g.count}명
                <small>
                  대기 {g.pending} · 실패 및 결과 불명 {g.failed}
                </small>
              </span>
              {!!g.pending && (
                <button
                  className="ghost"
                  onClick={() =>
                    confirm(
                      "이 묶음에서 발송폰으로 넘어가지 않은 대기 문자만 취소할까요?",
                    ) && run("cancelBatch", { batch: g.id })
                  }
                >
                  묶음 취소
                </button>
              )}
            </div>
          ))}
        </details>
      )}
    </>
  );
}

function Editor({ kind, c, run, Form }) {
  const [original] = useState(c.templates?.[kind]);
  const [value, change] = useState(original?.value || "");
  let preview, error;
  try {
    preview = renderNote(kind, value.trim(), c.name, {
      site: "상품 분류",
      date: day(1),
      start: "09:00",
    });
  } catch (e) {
    error = e.message;
  }
  return (
    <Form
      label="문구 저장"
      submit={() => {
        if (error) throw Error(error);
        return run("template", {
          kind,
          value,
          version: original?.version || 0,
        });
      }}
    >
      <label>
        추가 안내 문구
        <textarea
          maxLength={120}
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      <small>
        사용 가능 항목 · {"{센터}"}
        {kind !== "희망일" && " {근무일} {시작} {현장}"}
      </small>
      {error ? (
        <strong role="alert">{error}</strong>
      ) : (
        <pre>
          {preview}[{c.name}] {kind} 기본 안내
          {kind !== "출근 알림" && " 및 개인 링크"}
        </pre>
      )}
      <small>
        기존 예약은 유지됩니다. 빈 문구를 저장하면 기본 안내만 보냅니다.
        인증번호와 계약서는 변경할 수 없습니다.
      </small>
      {original && (
        <small>
          마지막 수정 · {original.by} · {kst(original.at).replace("T", " ")} KST
        </small>
      )}
    </Form>
  );
}

export function Templates({ c, run, Form }) {
  const [kind, set] = useState(kinds[0]);
  return (
    <>
      <label>
        문자 유형
        <select value={kind} onChange={(e) => set(e.target.value)}>
          {kinds.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <Editor key={kind} kind={kind} c={c} run={run} Form={Form} />
    </>
  );
}

export function SurveyBatch({ c, jobs, run, Form }) {
  const [chosen, select] = useState([]);
  const [roster] = useState(c.workers);
  const [search, find] = useState("");
  const [template] = useState(c.templates?.["희망일"]);
  const [at, schedule] = useState("");
  const matches = roster.filter(
    (w) =>
      w.preference !== "비희망" &&
      [w.name, w.phone.slice(-4)].some((x) => x.includes(search.trim())),
  );
  const people = chosen.map((id) => roster.find((w) => w.id === id));
  const pending = jobs.filter(
    (j) => j.kind === "희망일" && j.status === "queued",
  ).length;
  const valid =
    people.length > 0 && people.every((w) => w && w.preference !== "비희망");
  async function submit() {
    if (!valid) throw Error("대상자를 확인하세요.");
    if (
      !confirm(
        c.name +
          " · " +
          chosen.length +
          "명 · " +
          (at ? at.replace("T", " ") + " KST 예약" : "즉시 대기열 등록") +
          "을 진행할까요?",
      )
    )
      return;
    await run(
      "surveyBatch",
      {
        workers: chosen,
        revisions: people.map((w) => w.revision || 0),
        at: at || null,
        version: template?.version || 0,
      },
      chosen.length + "명 조사 문자를 등록했습니다.",
    );
  }
  return (
    <Form label={at ? "예약 등록" : "즉시 등록"} submit={submit}>
      <h3>
        {c.name} · 선택 {chosen.length} / 100명
      </h3>
      <small>
        재근무 비희망 제외 · 기존 조사 대기 {pending}건. 중복 대상이 있으면 전체
        등록이 중단됩니다.
      </small>
      <label>
        이름 또는 연락처 끝 4자리
        <input
          type="search"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
      </label>
      <div className="actions">
        <button
          type="button"
          className="ghost"
          onClick={() => select(matches.slice(0, 100).map((w) => w.id))}
        >
          검색 결과 최대 100명 선택
        </button>
        <button type="button" className="ghost" onClick={() => select([])}>
          전체 해제
        </button>
      </div>
      <div style={{ maxHeight: "30vh", overflowY: "auto" }}>
        {matches.map((w) => (
          <label key={w.id}>
            <input
              type="checkbox"
              checked={chosen.includes(w.id)}
              disabled={chosen.length >= 100 && !chosen.includes(w.id)}
              onChange={(e) =>
                select(
                  e.target.checked
                    ? [...chosen, w.id]
                    : chosen.filter((x) => x !== w.id),
                )
              }
            />
            {w.name} · {w.phone.slice(-4)}
          </label>
        ))}
      </div>
      {chosen.length > 0 && (
        <details>
          <summary>선택한 명단 검토</summary>
          {people.map((w, i) => (
            <p key={chosen[i]}>
              {w ? w.name + " · " + w.phone.slice(-4) : "삭제된 대상"}
            </p>
          ))}
        </details>
      )}
      <label>
        예약 시각 (한국 시간 · 7일 이내, 비우면 즉시)
        <input
          type="datetime-local"
          value={at}
          onChange={(e) => schedule(e.target.value)}
        />
      </label>
      <pre>
        {renderNote("희망일", template?.value, c.name)}[{c.name}] 향후 14일 출근
        가능일을 입력해 주세요. [개인 링크]
      </pre>
      <label>
        <input type="checkbox" required /> 수신 대상과 발송 시각, 통신 요금 및
        발송 한도를 확인했습니다.
      </label>
    </Form>
  );
}
