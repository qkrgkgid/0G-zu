import { inspectContract } from "./inspection.js";
import { Inspection } from "./inspection.jsx";
import React, { useState, useRef } from "react";
import { ContractSheet, sheetData } from "./contract-sheet.js";
import {
  sampleShift,
  labelsFor,
  contractFields,
  correctionDiff,
  wageLabel,
} from "./domain.js";
import { rosterVersion } from "./roster.js";
import { convert } from "./paper-editor.jsx";
import "./agreements.css";

export function Signature({ label = "근로자 손서명 (선택)" }) {
  const [lines, set] = useState([]),
    active = useRef(null);
  function draw(e, start) {
    if (start) {
      if (active.current !== null || lines.length >= 40) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      active.current = e.pointerId;
    }
    if (active.current !== e.pointerId) return;
    const r = e.currentTarget.getBoundingClientRect();
    const scale = (value, size, max) =>
      Math.min(max, Math.max(0, Math.round((value / size) * max)));
    const point = [
      scale(e.clientX - r.left, r.width, 400),
      scale(e.clientY - r.top, r.height, 112),
    ];
    set((old) =>
      old.flat().length >= 1600
        ? old
        : start
          ? [...old, [point]]
          : [...old.slice(0, -1), [...old.at(-1), point]],
    );
  }
  return (
    <div className="ink">
      <div className="actions">
        {label}
        <button
          type="button"
          className="ghost"
          onClick={() => {
            active.current = null;
            set([]);
          }}
        >
          지우기
        </button>
      </div>
      <svg
        aria-label={label}
        viewBox="0 0 400 112"
        onPointerDown={(e) => draw(e, true)}
        onPointerMove={(e) => draw(e, false)}
        onLostPointerCapture={() => (active.current = null)}
      >
        {lines.map((line, i) => (
          <polyline key={i} points={line.join(" ")} />
        ))}
      </svg>
      <input
        type="hidden"
        name="ink"
        value={
          lines.length ? JSON.stringify(lines.filter((l) => l.length > 1)) : ""
        }
      />
      {lines.flat().length >= 1600 && (
        <small>입력 한도에 도달했습니다. 지우고 다시 작성해 주세요.</small>
      )}
    </div>
  );
}
function mark(v) {
  return v.ink ? JSON.parse(v.ink) : undefined;
}
async function download(op, data, file) {
  const res = await fetch("/admin/" + op, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw Error((await res.json()).error);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function pendingPaper(a) {
  return [a?.contract, ...(a?.previous || [])].filter(
    (doc) => doc?.paperRequested && !doc.paperDelivered,
  );
}
export function contractStatus(a) {
  if (!a) return "배정 전";
  if (a.absent) return "결근";
  if (a.status !== "확정") return a.status;
  if (a.correction) return "정정 검토 중";
  if (a.change) return "재서명 대기";
  if (!a.contract) return "미서명";
  if (a.contract.paper) return "종이 계약";
  return a.contract.received
    ? "수령 확인"
    : a.contract.opened
      ? "PDF 열람"
      : "서명 완료";
}
// Work began without a signed contract: written terms must be issued at signing.
export function lateUnsigned(s, a, now = Date.now()) {
  return (
    !!a &&
    !a.absent &&
    a.status === "확정" &&
    (!a.contract || !!a.change) &&
    Date.parse(s.date + "T" + s.start + ":00+09:00") <= now
  );
}
const tone = {
  미서명: "todo",
  "재서명 대기": "todo",
  요청: "wait",
  "정정 검토 중": "todo",
  "서명 완료": "done",
  "PDF 열람": "done",
  "수령 확인": "done",
  "종이 계약": "done",
};

// Register a contract the worker signed on paper: scans (PDF or photos) are
// redrawn in the browser, then stored with the current terms as one PDF.
function PaperContract({ s, a, name, run }) {
  const [open, toggle] = useState(false),
    [pages, setPages] = useState([]),
    [note, info] = useState(""),
    [busy, lock] = useState(false);
  if (!open)
    return (
      <button className="ghost" onClick={() => toggle(true)}>
        종이 계약 등록
      </button>
    );
  async function pick(files) {
    lock(true);
    info("변환 중…");
    try {
      const next = [...pages];
      for (const file of files) {
        const r = await convert(file, {
          max: 6,
          type: "image/jpeg",
          budget: 12000000,
        });
        next.push(...r.pages);
      }
      if (next.length > 6) throw Error("6쪽까지 등록할 수 있습니다.");
      setPages(next);
      info("");
    } catch (e) {
      info(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <form
      className="paper-contract"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        lock(true);
        const ok = await run(
          "paperContract",
          {
            shift: s.id,
            worker: a.id,
            current: a.contract?.digest,
            signedOn: f.get("signedOn"),
            pages,
            confirmed: f.get("confirmed") === "on",
            copy: f.get("copy") === "on",
          },
          name + " 종이 계약을 등록했습니다.",
        );
        lock(false);
        if (ok) toggle(false);
      }}
    >
      <h4>종이 계약 등록 · {name}</h4>
      <p className="hint">
        근로자가 서명한 종이 계약서를 스캔하거나 사진으로 찍어 올립니다. 화면의
        근로조건과 스캔본이 한 PDF로 묶여 전자계약 서명본처럼 보관됩니다.
      </p>
      <label>
        근로자 서명일
        <input type="date" name="signedOn" required max={today()} />
      </label>
      <label>
        스캔 파일 (PDF·JPG·PNG, 최대 6쪽)
        <input
          type="file"
          multiple
          accept="application/pdf,image/png,image/jpeg"
          disabled={busy}
          onChange={(e) => {
            pick([...e.target.files]);
            e.target.value = "";
          }}
        />
      </label>
      {pages.length > 0 && (
        <div className="scan-pages">
          {pages.map((x, i) => (
            <figure key={i}>
              <img src={"data:image/jpeg;base64," + x} alt={i + 1 + "쪽"} />
              <button
                type="button"
                className="ghost"
                onClick={() => setPages(pages.filter((_, k) => k !== i))}
              >
                {i + 1}쪽 빼기
              </button>
            </figure>
          ))}
        </div>
      )}
      {note && <p role="status">{note}</p>}
      <label className="check">
        <input type="checkbox" name="confirmed" required />
        종이 계약서의 근무일·시간·임금·업무가 아래 계약서 내용과 같습니다.
      </label>
      <label className="check">
        <input type="checkbox" name="copy" defaultChecked />
        근로자에게 계약서 사본을 줬습니다.
      </label>
      <div className="actions">
        <button disabled={busy || !pages.length}>
          {busy ? "처리 중…" : "등록"}
        </button>
        <button type="button" className="ghost" onClick={() => toggle(false)}>
          닫기
        </button>
      </div>
    </form>
  );
}
const today = () => new Date(Date.now() + 32400000).toISOString().slice(0, 10);
const page = 20;
export function Agreements({ c, owner, Form, Box, action, run, trial }) {
  const [more, showMore] = useState(page);
  const [mode, setMode] = useState("");
  const [lateMore, showLate] = useState(page);
  const [q, search] = useState(""),
    [date, pick] = useState(""),
    [filter, select] = useState(""),
    [modal, open] = useState("");
  const [practice, choose] = useState("");
  const t = c.contractTemplate;
  const workers = new Map(c.workers.map((w) => [w.id, w.name]));
  const reports = new Map();
  const rows = c.shifts
    .flatMap((s) =>
      (s.people.length ? s.people : [null]).map((a) => ({
        s,
        a,
        name: workers.get(a?.id) || "배정 전",
        state: !s.count && !a ? "취소" : contractStatus(a),
      })),
    )
    .filter(
      ({ s, name }) =>
        (!date || s.date === date) &&
        (name + " " + s.site).toLowerCase().includes(q.trim().toLowerCase()),
    )
    .sort((a, b) => b.s.date.localeCompare(a.s.date));
  const pendingReviews = rows.filter((r) => r.state === "정정 검토 중").length;
  const shown = rows.filter(
    (r) =>
      !filter ||
      (filter === "종이 교부 대기"
        ? pendingPaper(r.a).length > 0
        : filter === "근무 후 미서명"
          ? lateUnsigned(r.s, r.a)
          : filter === r.state),
  );
  const late = rows.filter((r) => lateUnsigned(r.s, r.a)).length;
  const counts = [
    ["미서명", rows.filter((r) => r.state === "미서명").length],
    ["재서명 대기", rows.filter((r) => r.state === "재서명 대기").length],
    ["정정 검토 중", pendingReviews],
    ["종이 교부 대기", rows.filter((r) => pendingPaper(r.a).length).length],
    ["근무 후 미서명", late],
  ];
  const checkedRows = shown.slice(0, more);
  const ids = shown.map((r) => r.a?.contract?.id).filter(Boolean);
  const auth = (
    <label>
      총괄 관리자 비밀번호
      <input
        type="password"
        required
        name="password"
        autoComplete="current-password"
      />
    </label>
  );
  const approval = (
    <label>
      <input type="checkbox" required />
      사업주 또는 위임받은 담당자로서 내용을 승인합니다.
    </label>
  );
  const manage = owner && !trial;
  const check = (row) => {
    const { s, a } = row;
    if (!reports.has(s)) reports.set(s, inspectContract(s));
    const report = a?.change ? inspectContract(s, a) : reports.get(s);
    return { ...row, report, blocked: report.errors.length > 0 };
  };
  const card = ({ s, a, name, state, report, blocked }) => (
    <article key={s.id + (a?.id || "")}>
      <div className="line">
        <div>
          <strong>
            {name} · {s.site}
          </strong>
          <small>
            {s.date} · {s.start} ~ {s.end}
          </small>
        </div>
        <span className="badges">
          <b className={"state " + (tone[state] || "")}>{state}</b>
          {lateUnsigned(s, a) && (
            <strong className="state-late">근무 후 미서명</strong>
          )}
        </span>
        {blocked && (!a?.contract || a.change) && (
          <strong role="alert">서명 차단 · {report.errors.join(" / ")}</strong>
        )}
        {pendingPaper(a).map((doc) => (
          <strong key={doc.id}>제{doc.version}판 종이 교부 대기</strong>
        ))}
        {a?.contract?.paper && (
          <small>
            종이 계약 · 서명일 {a.contract.paper.signedOn} ·{" "}
            {a.contract.paper.by} 등록
          </small>
        )}
        {a?.contract?.paperDelivered && <small>종이 교부 기록 완료</small>}
        <div className="actions">
          {state === "정정 검토 중" &&
            (s.contractTemplate && !owner ? (
              <small>총괄 관리자 승인 필요</small>
            ) : (
              <ReviewCorrection
                key={a.correction.id}
                s={s}
                a={a}
                name={name}
                run={run}
                Form={Form}
                Box={Box}
              />
            ))}
          {a?.contract && (
            <button
              onClick={() => action("계약 관리", { worker: a.id, shift: s.id })}
            >
              계약 관리
            </button>
          )}
          {["미서명", "재서명 대기"].includes(state) && !a.closed && (
            <button
              disabled={blocked}
              className="ghost"
              onClick={() =>
                confirm(
                  "기존 링크와 인증 세션이 만료됩니다. 새 서명 요청을 문자 대기열에 등록할까요?",
                ) &&
                run(
                  "remindSign",
                  {
                    worker: a.id,
                    shift: s.id,
                    current: a.contract?.digest,
                  },
                  "문자 대기열에 등록했습니다.",
                )
              }
            >
              서명 재요청
            </button>
          )}
          {["미서명", "재서명 대기"].includes(state) &&
            !a.closed &&
            !trial &&
            !blocked && <PaperContract s={s} a={a} name={name} run={run} />}
          {!a && s.count > 0 && (
            <button
              disabled={blocked}
              onClick={() => action("출근 요청", { shift: s.id })}
            >
              후보자 및 응답 보기
            </button>
          )}
        </div>
      </div>
      <details>
        <summary>계약서 보기 · 변경 이력</summary>
        <Inspection report={report} />
        {a?.contract && !a.change ? (
          a.contract.sheet ? (
            <ContractSheet
              sheet={a.contract.sheet}
              stage={"서명 완료 · 제" + a.contract.version + "판"}
              evidence={a.contract.evidence}
            />
          ) : (
            <pre>{a.contract.text}</pre>
          )
        ) : (
          <ContractSheet
            sheet={sheetData(
              { ...s, ...contractFields(s, a) },
              a ? name : undefined,
            )}
            stage={a?.change ? "변경안 · 미서명" : state}
          />
        )}
        {(a?.correction || a?.cancelled?.correction) && (
          <p className="correction-note">
            정정 요청 · {(a.correction || a.cancelled.correction).reason}
          </p>
        )}
        {a?.corrections?.map((r) => (
          <details key={r.id}>
            <summary>
              제{r.version}판 정정 검토 ·{" "}
              {new Date(r.at).toLocaleString("ko-KR")} · {r.by}
            </summary>
            <p>
              요청 · {new Date(r.requestedAt).toLocaleString("ko-KR")} ·{" "}
              {r.reason}
            </p>
            <Differences items={r.differences} />
            <p>답변 · {r.reply}</p>
          </details>
        ))}
        {a?.cancelled && (
          <p>
            배정 취소 · {a.cancelled.by} ·{" "}
            {new Date(a.cancelled.at).toLocaleString("ko-KR")}
          </p>
        )}
        {a?.change && <p>변경 사유 · {a.change.reason}</p>}
        {s.rosterLog
          ?.filter((l) => !l.worker || l.worker === a?.id)
          .map((l, i) => (
            <p key={i}>
              {new Date(l.at).toLocaleString("ko-KR")} · {l.type} {l.reason}{" "}
              {l.oldConditions && l.oldConditions + " → " + l.conditions}
            </p>
          ))}
        {a?.events?.map((e, i) => (
          <p key={i}>
            {new Date(e.at).toLocaleString("ko-KR")} · 제{e.version}판 ·{" "}
            {e.type}
          </p>
        ))}
        {!a &&
          manage &&
          t &&
          s.count > 0 &&
          t.version !== s.contractTemplate?.version && (
            <details>
              <summary>표준 특약 제{t.version}판 적용</summary>
              <ContractSheet
                sheet={sheetData({ ...s, contractTemplate: t })}
                stage="특약 적용 전 검토"
              />
              {s.employer === t.employer && s.signer === t.signer ? (
                <Form
                  label="이 근무조에 적용"
                  submit={(v) =>
                    run(
                      "applyTemplate",
                      {
                        shift: s.id,
                        version: t.version,
                        password: v.password,
                        current: rosterVersion(s),
                        approved: true,
                      },
                      "특약을 적용했습니다.",
                    )
                  }
                >
                  {approval}
                  {auth}
                </Form>
              ) : (
                <p>사업주와 서명자가 일치해야 합니다.</p>
              )}
            </details>
          )}
      </details>
    </article>
  );
  // 처리할 계약: what needs doing, nearest work first; old unsigned folded.
  const all = c.shifts.flatMap((s) =>
    s.people.map((a) => ({
      s,
      a,
      name: workers.get(a.id) || "배정 전",
      state: contractStatus(a),
    })),
  );
  const when = (r) => r.s.date + r.s.start;
  const groups = [
    [
      "근무 전에 서명 받기",
      "근무가 시작되기 전에 서명을 받아야 합니다. 가까운 근무일부터 보여줍니다.",
      all
        .filter(
          (r) =>
            ["미서명", "재서명 대기"].includes(r.state) &&
            !r.a.closed &&
            !lateUnsigned(r.s, r.a),
        )
        .sort((x, y) => when(x).localeCompare(when(y))),
    ],
    [
      "정정 요청 검토",
      "근로자가 계약 내용 정정을 요청했습니다.",
      all.filter((r) => r.state === "정정 검토 중"),
    ],
    [
      "종이 계약서 교부 기록",
      "근로자가 종이 사본을 요청했습니다. 건넨 뒤 교부를 기록하세요.",
      all.filter((r) => pendingPaper(r.a).length),
    ],
  ];
  const lateRows = all
    .filter((r) => lateUnsigned(r.s, r.a))
    .sort((x, y) => when(y).localeCompare(when(x)));
  const todo = groups.reduce((n, g) => n + g[2].length, 0) + lateRows.length;
  const view = mode || (todo ? "todo" : "all");
  return (
    <main className="agreements">
      <header>
        <div>
          <small>{c.name} / 계약 관리</small>
          <h1>전자계약</h1>
        </div>
        <div className="actions">
          {manage && (
            <button className="ghost" onClick={() => open("표준 특약 및 직인")}>
              표준 특약 및 직인
            </button>
          )}
          <button
            className="ghost"
            onClick={() => {
              choose("");
              open("모의 계약");
            }}
          >
            모의 계약
          </button>
          <button onClick={() => action("근무조 등록")}>계약서 작성</button>
          <button className="ghost" onClick={() => open("계약 양식")}>
            계약 양식 · {c.contractForms?.length || 0}개
          </button>
        </div>
      </header>
      <ol className="agreement-steps">
        <li>계약 조건 작성</li>
        <li>대상자 배정·출근 요청</li>
        <li>본인 인증·서명</li>
        <li>사본 교부·수령 확인</li>
      </ol>
      <div className="chips view-switch" role="tablist" aria-label="계약 보기">
        {[
          ["todo", "처리할 계약 " + todo + "건"],
          ["all", "전체 기록 " + rows.length + "건"],
        ].map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={view === k}
            className={view === k ? "" : "ghost"}
            onClick={() => setMode(k)}
          >
            {label}
          </button>
        ))}
      </div>
      {view === "todo" && (
        <section className="contract-todo">
          {!todo && <h2>처리할 계약이 없습니다</h2>}
          {groups
            .filter((g) => g[2].length)
            .map(([title, hint, list]) => (
              <div className="todo-group" key={title}>
                <h2>
                  {title} · {list.length}건
                </h2>
                <small>{hint}</small>
                {list.map((r) => card(check(r)))}
              </div>
            ))}
          {lateRows.length > 0 && (
            <details
              className="todo-group late-group"
              open={groups.every((g) => !g[2].length)}
            >
              <summary>
                근무 후 미서명 · {lateRows.length}건 &nbsp;
                <small>펼쳐서 종이 계약으로 정리</small>
              </summary>
              <p className="correction-note">
                근무가 시작됐는데 서명하지 않은 계약입니다. 근로계약은 근무 전에
                서면으로 체결·교부해야 합니다(근로기준법 제17조). 종이 계약서로
                체결했다면 각 줄의 [종이 계약 등록]으로 스캔본을 올려
                정리하세요.
              </p>
              {lateRows.slice(0, lateMore).map((r) => card(check(r)))}
              {lateRows.length > lateMore && (
                <button
                  className="ghost more-rows"
                  onClick={() => showLate(lateMore + page)}
                >
                  {Math.min(page, lateRows.length - lateMore)}건 더 보기 ·{" "}
                  {lateMore} / {lateRows.length}
                </button>
              )}
            </details>
          )}
        </section>
      )}
      <section hidden={view !== "all"}>
        <header>
          <h2>계약 현황 · {shown.length}건</h2>
          {pendingReviews > 0 && (
            <button
              className="ghost"
              onClick={() =>
                select(filter === "정정 검토 중" ? "" : "정정 검토 중")
              }
            >
              {filter === "정정 검토 중"
                ? "전체 상태 보기"
                : "정정 요청 " + pendingReviews + "건 보기"}
            </button>
          )}
          {manage && (
            <button
              className="ghost"
              disabled={!ids.length || ids.length > 20}
              onClick={() => open("서명본 일괄 저장")}
            >
              서명본 ZIP · {ids.length}건 / 최대 20건
            </button>
          )}
        </header>
        <div className="chips" role="group" aria-label="처리할 계약">
          {counts.map(([k, n]) => (
            <button
              key={k}
              className={
                (filter === k ? "" : "ghost") +
                (k === "근무 후 미서명" && n ? " danger" : "")
              }
              aria-pressed={filter === k}
              onClick={() => {
                select(filter === k ? "" : k);
                showMore(page);
              }}
            >
              {k} {n}
            </button>
          ))}
        </div>
        {late > 0 && (
          <p className="correction-note">
            근무가 시작됐는데 서명하지 않은 계약이 {late}건 있습니다. 근로계약은
            근무 전에 서면으로 체결·교부해야 합니다(근로기준법 제17조). 서명을
            받기 어려우면 종이 계약서로 체결하고 교부 사실을 기록하세요.
          </p>
        )}
        <div className="filters">
          <input
            type="search"
            aria-label="계약 검색"
            placeholder="이름 또는 현장 검색"
            value={q}
            onChange={(e) => {
              search(e.target.value);
              showMore(page);
            }}
          />
          <input
            type="date"
            aria-label="근무일"
            value={date}
            onChange={(e) => {
              pick(e.target.value);
              showMore(page);
            }}
          />
          <select
            aria-label="계약 상태"
            value={filter}
            onChange={(e) => {
              select(e.target.value);
              showMore(page);
            }}
          >
            <option value="">전체 상태</option>
            <option value="근무 후 미서명">근무 후 미서명 · {late}</option>
            <option value="종이 교부 대기">
              종이 교부 대기 ·{" "}
              {rows.filter((r) => pendingPaper(r.a).length).length}
            </option>
            {[
              ...new Set(
                rows
                  .map((r) => r.state)
                  .concat(
                    filter &&
                      !["종이 교부 대기", "근무 후 미서명"].includes(filter)
                      ? filter
                      : [],
                  ),
              ),
            ].map((k) => (
              <option key={k} value={k}>
                {k} · {rows.filter((r) => r.state === k).length}
              </option>
            ))}
          </select>
        </div>
        {!shown.length && (
          <div className="agreement-empty">
            <h3>
              {c.shifts.length
                ? "일치하는 계약이 없습니다"
                : "첫 계약서를 작성해 보세요"}
            </h3>
            {!c.shifts.length && (
              <>
                <p>
                  아래는 작성 예시입니다. 계약서 작성에서 근무조를 등록하거나
                  모의 계약에서 서명과 PDF 저장을 연습하세요.
                </p>
                <ContractSheet
                  sheet={sheetData(sampleShift, "홍길동")}
                  stage="양식 예시 · 가상 정보"
                />
              </>
            )}
          </div>
        )}
        {view === "all" && checkedRows.map((r) => card(check(r)))}
        {shown.length > more && (
          <button
            className="ghost more-rows"
            onClick={() => showMore(more + page)}
          >
            {Math.min(page, shown.length - more)}건 더 보기 · {more} /{" "}
            {shown.length}
          </button>
        )}
      </section>
      {modal && (
        <Box title={modal} close={() => open("")}>
          {modal === "계약 양식" ? (
            <div className="form-library">
              <strong>{c.name} · 1회 근무용 양식</strong>
              <small>
                저장한 단가와 근로조건을 불러옵니다. 근무일과 인원은 작성할 때
                지정하세요.
              </small>
              {manage && (
                <button
                  onClick={() => {
                    open("");
                    action("근무조 등록");
                  }}
                >
                  새 양식 작성
                </button>
              )}
              {!c.contractForms?.length && (
                <p>총괄 관리자가 등록한 양식이 없습니다.</p>
              )}
              {c.contractForms?.map((f) => (
                <div key={f.id} className="form-library">
                  <strong>
                    {f.name} · 제{f.version}판
                  </strong>
                  <span>
                    {f.fields.employer} · {f.fields.site}
                  </span>
                  <span>
                    {f.fields.start} ~ {f.fields.end} · {wageLabel(f.fields)}
                  </span>
                  <small>
                    최종 저장 {new Date(f.at).toLocaleDateString("ko-KR")} ·{" "}
                    {f.by}
                  </small>
                  <button
                    className="ghost"
                    onClick={() => {
                      open("");
                      action("근무조 등록", { formId: f.id });
                    }}
                  >
                    이 양식으로 작성
                  </button>
                </div>
              ))}
            </div>
          ) : modal === "모의 계약" ? (
            <Form
              label="연습용 PDF 저장"
              submit={(v) =>
                download(
                  "practice",
                  { center: c.id, shift: v.shift, mark: mark(v) },
                  "practice.pdf",
                )
              }
            >
              <p>
                가상 근로자 홍길동으로 연습합니다. 문자 발송, 인증, 계약 등록은
                진행되지 않습니다.
              </p>
              <label>
                계약 조건
                <select
                  name="shift"
                  value={practice}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">
                    예시 · 분류 업무 · 09시~18시 · 시급 13,000원
                  </option>
                  {c.shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.date} · {s.site}
                    </option>
                  ))}
                </select>
              </label>
              <ContractSheet
                sheet={sheetData(
                  c.shifts.find((s) => s.id === practice) || sampleShift,
                  "홍길동",
                )}
                stage="모의 계약 · 연습용"
              />
              <Signature />
            </Form>
          ) : modal === "서명본 일괄 저장" ? (
            <Form
              label="ZIP 저장"
              submit={async (v) => {
                await download(
                  "contractZip",
                  { center: c.id, password: v.password, ids },
                  "contracts.zip",
                );
                open("");
              }}
            >
              <p>
                현재 검색 결과의 최신 서명본 {ids.length}건입니다. 개인정보가
                포함된 파일을 안전하게 보관하세요.
              </p>
              {auth}
            </Form>
          ) : (
            <Form
              label="새 버전 저장"
              submit={(v) =>
                run(
                  "saveTemplate",
                  {
                    employer: v.employer,
                    signer: v.signer,
                    body: v.body,
                    seal: v.seal,
                    password: v.password,
                    mark: mark(v),
                    auto: v.auto === "on",
                    approved: true,
                    version: t?.version || 0,
                  },
                  "저장했습니다. 배정 전 근무조의 계약 내용에서 적용하세요.",
                ).then((ok) => ok && open(""))
              }
            >
              <p>
                센터별 표준 특약은 자동 적용을 켜면 새 근무조에 바로 붙고, 끄면
                출근 요청 전 근무조에 직접 적용합니다. 기존 적용본은 유지됩니다.
                손서명은 저장할 때마다 새로 입력하세요.
              </p>
              <label>
                사업주
                <input required name="employer" defaultValue={t?.employer} />
              </label>
              <label>
                서명자
                <input required name="signer" defaultValue={t?.signer} />
              </label>
              <label>
                표준 특약
                <textarea
                  required
                  name="body"
                  maxLength={1000}
                  defaultValue={t?.body}
                />
              </label>
              <label>
                전자직인 문구 (선택 · 8자 이내)
                <input name="seal" maxLength={8} defaultValue={t?.seal} />
              </label>
              <label>
                <input type="checkbox" name="auto" defaultChecked={!!t?.auto} />{" "}
                근무조 등록 때 자동 적용 · 사업주와 서명자가 같은 새 근무조에
                센터 관리자가 등록해도 이 특약을 붙입니다. 특약이 붙은 근무조의
                조건 변경은 총괄만 할 수 있습니다.
              </label>
              <Signature label="사업주 손서명 (선택)" />
              {approval}
              {auth}
            </Form>
          )}
        </Box>
      )}
    </main>
  );
}

export function Differences({ items }) {
  if (!items.length) return <p>기존 조건을 유지합니다.</p>;
  return (
    <div className="contract-diff">
      {items.map(([label, before, after]) => (
        <div key={label}>
          <strong>{label}</strong>
          <div>
            <small>수정 전</small>
            <span>{before}</span>
          </div>
          <div>
            <small>수정 후</small>
            <span>{after}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function ReviewCorrection({ s, a, name, run, Form, Box }) {
  const [show, toggle] = useState(false);
  const before = contractFields(s, a);
  const [after, change] = useState(before);
  const [reply, setReply] = useState("");
  const items = correctionDiff(before, after);

  return (
    <>
      <button onClick={() => toggle(true)}>정정 검토</button>
      {show && (
        <Box
          title="계약서 정정 검토"
          close={() => {
            toggle(false);
            change(before);
            setReply("");
          }}
        >
          <h3>
            {name} · {s.date} · {s.site}
          </h3>
          <p className="correction-note">요청 사유 · {a.correction.reason}</p>
          <p>
            이 근로자의 계약에만 적용합니다. 근무일, 시간, 시급 등 급여 계산
            항목이 틀렸다면 배정과 단가부터 확인하세요.
          </p>
          <Form
            label={
              items.length
                ? "수정안 승인 및 문자 요청"
                : "기존 조건 유지 및 문자 요청"
            }
            submit={(v) => {
              if (
                !confirm(
                  "이전 링크가 만료되고 새 인증 링크가 문자 대기열에 등록됩니다. 계속할까요?",
                )
              )
                return;
              return run(
                "reviewCorrection",
                {
                  shift: s.id,
                  worker: a.id,
                  request: a.correction.id,
                  ...after,
                  reply: v.reply,
                  decision: items.length ? "edit" : "keep",
                  approved: true,
                },
                "검토 결과를 저장하고 안내 문자를 등록했습니다.",
              );
            }}
          >
            {after.clauses &&
              Object.entries(labelsFor(after.clauses)).map(([key, title]) => (
                <label key={key}>
                  {title}
                  <input
                    required
                    maxLength={240}
                    name={key}
                    value={after.clauses[key]}
                    onChange={(e) =>
                      change({
                        ...after,
                        clauses: { ...after.clauses, [key]: e.target.value },
                      })
                    }
                  />
                </label>
              ))}
            <label>
              {after.clauses ? "추가 조건" : "근로조건"}
              <textarea
                required
                maxLength={1000}
                value={after.conditions}
                onChange={(e) =>
                  change({ ...after, conditions: e.target.value })
                }
              />
            </label>
            <h3>수정 전후 비교</h3>
            <Differences items={items} />
            <details>
              <summary>검토 중인 계약서 전체 보기</summary>
              <ContractSheet
                sheet={sheetData({ ...s, ...after }, name)}
                stage="승인 전"
              />
            </details>
            <label>
              근로자에게 전달할 답변 · 서명본에 기록됩니다
              <textarea
                name="reply"
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                required
                maxLength={100}
                placeholder="수정 내용 또는 유지 사유를 적어 주세요."
              />
            </label>
            <label key={JSON.stringify([after, reply])}>
              <input type="checkbox" required />
              권한자로서 계약 내용과 답변을 확인했습니다.
            </label>
          </Form>
        </Box>
      )}
    </>
  );
}
