import React, { useState } from "react";
import { kinds, renderNote, messageCounts, batches } from "./messaging.js";
import { day } from "./domain.js";
import { kst } from "./operations.jsx";

const when = (t) => kst(t).slice(5, 16).replace("-", ".").replace("T", " ");
// Plain words for each sending state.
export function stateLabel(j, now = Date.now()) {
  if (j.status === "queued")
    return j.sendAt > now ? "예약 " + when(j.sendAt) : "보낼 예정";
  return {
    sending: "보내는 중",
    sent: "보냄",
    failed: "보내지 못함",
    unknown: "보냈는지 확인 필요",
    expired: "기한이 지나 보내지 않음",
    cancelled: "보내지 않기로 함",
  }[j.status];
}
const tabs = [
  ["todo", "보낼 문자", (j) => ["queued", "sending"].includes(j.status)],
  ["done", "보낸 문자", (j) => j.status === "sent"],
  ["all", "전체", () => true],
];

// Replies workers texted to the sending phone, unread first.
function Inbox({ items, unread, run, limit }) {
  const list = [...unread, ...items.filter((x) => x.read)].slice(0, limit);
  return (
    <div className="sms-inbox">
      <small>
        근로자가 발송폰으로 보낸 답장입니다. 등록된 직원 번호에서 온 문자만
        보관하고 90일 뒤 지웁니다. 출근 수락·거절은 문자 링크에서 해야 기록되니,
        필요하면 근무 배정에서 직접 처리하세요.
      </small>
      {unread.length > 1 && (
        <div className="actions">
          <button
            className="ghost"
            onClick={() =>
              run("readInbox", { ids: unread.slice(0, 200).map((x) => x.id) })
            }
          >
            모두 확인함 ({unread.length})
          </button>
        </div>
      )}
      {!list.length && (
        <p className="empty-note">
          받은 문자가 없습니다. 발송폰 앱 0.7 이상에서 받은 문자를 넘겨줍니다.
        </p>
      )}
      {list.map((x) => (
        <div className={"line inbox-line" + (x.read ? "" : " new")} key={x.id}>
          <div>
            <strong>
              {x.name} ({x.phone}) · {when(x.at)}
            </strong>
            <p>{x.text}</p>
            {x.read && (
              <small>
                {x.read.by} 확인 · {when(x.read.at)}
              </small>
            )}
          </div>
          {!x.read && (
            <div className="actions">
              <button onClick={() => run("readInbox", { ids: [x.id] })}>
                확인함
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// The SMS screen answers three questions: is sending working, is anything
// waiting on me, and what went to whom. Messages themselves are created by
// the other screens (requests, contracts, surveys, payslips).
export function MessageCenter({
  data,
  c,
  jobs,
  run,
  action,
  call,
  refresh,
  dispatch,
  trial,
}) {
  const inbox = c.inbox || [],
    unread = inbox.filter((x) => !x.read);
  const [tab, setTab] = useState(unread.length ? "inbox" : "todo"),
    [limit, setLimit] = useState(30);
  const now = Date.now(),
    owner = data.owner,
    online = now - c.seen < 30000;
  const waiting = jobs.filter(
    (j) => j.status === "queued" && !(j.sendAt > now),
  );
  const reserved = jobs.filter((j) => j.status === "queued" && j.sendAt > now);
  const attention = jobs.filter(
    (j) =>
      ["failed", "unknown"].includes(j.status) &&
      j.created > now - 3 * 86400000,
  );
  const shown = jobs.filter(
    tabs.find(([k]) => k === tab)?.[2] || (() => false),
  );
  const who = (j) => (j.name || "직원") + " (" + j.phone + ")";
  const since = c.seen
    ? Math.max(0, Math.round((now - c.seen) / 60000)) + "분 전"
    : "기록 없음";
  let status;
  if (c.paused)
    status = [
      "stop",
      "문자 발송이 중지되어 있습니다",
      c.paused +
        ". 새 문자는 쌓이기만 하고 나가지 않습니다." +
        (owner
          ? " 발송폰을 점검한 뒤 아래 [고급 설정]에서 중지를 해제하세요."
          : " 총괄 관리자에게 알려 주세요."),
    ];
  else if (!online && waiting.length)
    status = [
      "warn",
      "발송폰이 연결되어 있지 않아 문자 " + waiting.length + "건이 기다리는 중",
      "업무용 안드로이드 폰에서 일터 발송 앱을 열어 주세요. 앱이 켜져 있는데도 계속 이 상태면 [센터 설정 → 안드로이드 발송폰]에서 다시 연결하세요. 마지막 연결 " +
        since +
        ".",
    ];
  else if (c.warning)
    status = [
      "warn",
      "발송폰에서 경고가 왔습니다",
      c.warning.message + " 잠시 후 발송폰 앱에서 다시 시작하세요.",
    ];
  else
    status = [
      online ? "ok" : "idle",
      online
        ? "정상 · 발송폰 연결됨"
        : "발송폰 꺼짐 · 지금 보낼 문자는 없습니다",
      (waiting.length
        ? "곧 보낼 문자 " + waiting.length + "건. "
        : "기다리는 문자 없음. ") +
        (reserved.length ? "예약 " + reserved.length + "건. " : "") +
        "마지막 연결 " +
        since +
        ".",
    ];
  function buttons(j) {
    if (j.retryable && !c.paused)
      return (
        <button
          onClick={() =>
            confirm(
              "발송폰의 보낸 문자함에서 이 문자가 나가지 않은 것을 확인했나요? 확인하지 않고 다시 보내면 두 번 받을 수 있습니다.",
            ) && run("retry", { job: j.id }, "다시 보내도록 등록했습니다.")
          }
        >
          다시 보내기
        </button>
      );
    if (
      j.status !== "queued" ||
      j.kind === "인증" ||
      !(owner || (!dispatch && j.kind === "출근 알림"))
    )
      return null;
    return (
      <>
        <button
          className="ghost"
          onClick={() =>
            confirm(who(j) + "에게 이 문자를 보내지 않을까요?") &&
            run("cancel", { job: j.id })
          }
        >
          보내지 않기
        </button>
        {owner && !trial && !(j.sendAt > now) && (
          <button
            className="ghost"
            title="발송폰이 안 될 때 이 기기의 문자 앱으로 직접 보냅니다."
            onClick={async () => {
              try {
                const msg = await call("admin/manual", {
                  center: c.id,
                  job: j.id,
                });
                location.href =
                  "sms:" + msg.phone + "?body=" + encodeURIComponent(msg.body);
                refresh();
              } catch (err) {
                alert(err.message);
              }
            }}
          >
            내 폰으로 직접 보내기
          </button>
        )}
      </>
    );
  }
  const row = (j) => (
    <div className="line" key={j.id}>
      <div>
        <strong>
          {who(j)} · {j.kind}
        </strong>
        <small>
          <b className={"sms-state " + j.status}>{stateLabel(j, now)}</b> · 등록{" "}
          {when(j.created)}
          {j.attempts > 1 && " · " + j.attempts + "번 시도"}
        </small>
        {owner && j.status === "failed" && !j.retryable && (
          <small>
            다시 보낼 수 없습니다(3번 시도했거나 링크 기한이 지남). 출근
            요청·서명 재요청 등 원래 화면에서 새로 보내세요.
          </small>
        )}
      </div>
      <div className="actions">{buttons(j)}</div>
    </div>
  );
  const groups = batches(jobs, now);
  return (
    <section className="sms-center">
      <h2>문자</h2>
      <p className="hint">
        출근 요청, 계약서 서명, 희망일 조사, 임금명세서 문자는 각 화면에서
        자동으로 만들어져 업무용 발송폰으로 나갑니다. 이 화면에서는 잘 나갔는지
        확인하고, 문제가 있는 문자만 처리하면 됩니다.
      </p>
      <div className={"sms-status " + status[0]} role="status">
        <strong>{status[1]}</strong>
        <p>{status[2]}</p>
      </div>
      <div className="actions">
        {!dispatch && (
          <button onClick={() => action("희망일 조사 문자 보내기")}>
            희망일 조사 문자 보내기
          </button>
        )}
        <button className="ghost" onClick={refresh}>
          새로고침
        </button>
      </div>
      {attention.length > 0 && (
        <div className="sms-attention">
          <h3>확인이 필요한 문자 {attention.length}건</h3>
          <small>
            ‘보내지 못함’은 다시 보낼 수 있습니다. ‘보냈는지 확인 필요’는
            발송폰의 보낸 문자함에서 먼저 확인하세요.
            {!owner && " 다시 보내기는 총괄 관리자가 할 수 있습니다."}
          </small>
          {attention.map(row)}
        </div>
      )}
      {unread.length > 0 && tab !== "inbox" && (
        <div className="sms-attention">
          <h3>읽지 않은 답장 {unread.length}건</h3>
          <small>근로자가 발송폰으로 보낸 문자입니다.</small>
          <div className="actions">
            <button onClick={() => setTab("inbox")}>답장 보기</button>
          </div>
        </div>
      )}
      <div className="tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === "inbox"}
          className={tab === "inbox" ? "" : "ghost"}
          onClick={() => setTab("inbox")}
        >
          받은 문자 {unread.length ? "· 새 " + unread.length : inbox.length}
        </button>
        {tabs.map(([k, title, test]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? "" : "ghost"}
            onClick={() => {
              setTab(k);
              setLimit(30);
            }}
          >
            {title} {jobs.filter(test).length}
          </button>
        ))}
      </div>
      {tab === "inbox" && (
        <Inbox items={inbox} unread={unread} run={run} limit={limit} />
      )}
      {tab === "inbox" && inbox.length > limit && (
        <button className="ghost" onClick={() => setLimit(limit + 30)}>
          더 보기 ({inbox.length - limit}건 남음)
        </button>
      )}
      {tab !== "inbox" && !shown.length && (
        <p className="empty-note">
          {tab === "todo" ? "보낼 문자가 없습니다." : "문자가 없습니다."}
        </p>
      )}
      {tab !== "inbox" && shown.slice(0, limit).map(row)}
      {tab !== "inbox" && shown.length > limit && (
        <button className="ghost" onClick={() => setLimit(limit + 30)}>
          더 보기 ({shown.length - limit}건 남음)
        </button>
      )}
      {!dispatch && (
        <details className="sms-advanced">
          <summary>고급 설정 · 문구, 발송 한도, 긴급 중지</summary>
          <div className="actions">
            <button
              className="ghost"
              onClick={() => action("문자 문구 바꾸기")}
            >
              문자 문구 바꾸기
            </button>
            {owner && !c.paused && (
              <button
                className="ghost"
                onClick={() =>
                  confirm(
                    "모든 새 문자 발송을 멈춥니다. 이미 발송폰으로 넘어간 문자는 멈출 수 없습니다. 중지할까요?",
                  ) && run("pause")
                }
              >
                발송 긴급 중지
              </button>
            )}
            {owner && c.paused && (
              <button
                onClick={() =>
                  confirm("발송폰 상태를 점검했습니까?") && run("resume")
                }
              >
                발송 중지 해제
              </button>
            )}
          </div>
          {c.quota && (
            <p>
              발송 한도 · 1분에 {c.quota.recent}/15건 · 하루 {c.quota.daily}
              /200건. 한도를 넘으면 잠시 뒤에 이어서 보냅니다.
            </p>
          )}
          <p>
            ‘보냄’은 발송폰이 문자를 보냈다는 뜻이며, 근로자가 읽었는지는 알 수
            없습니다. 실패한 문자는 처음을 포함해 3번까지 보낼 수 있습니다.
          </p>
          {groups.length > 0 && (
            <>
              <h4>희망일 조사 묶음</h4>
              {groups.map((g) => (
                <div key={g.id} className="line">
                  <span>
                    {g.scheduled ? "예약" : "보냄"} · {when(g.at)} · {g.count}명
                    <small>
                      보낼 예정 {g.pending} · 확인 필요 {g.failed}
                    </small>
                  </span>
                  {!!g.pending && (
                    <button
                      className="ghost"
                      onClick={() =>
                        confirm(
                          "이 묶음에서 아직 보내지 않은 문자만 취소할까요?",
                        ) && run("cancelBatch", { batch: g.id })
                      }
                    >
                      남은 문자 취소
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
          {owner && (
            <>
              <h4>센터별 현황</h4>
              {data.centers.map((center) => {
                const m = messageCounts(
                  data.jobs.filter((j) => j.center === center.id),
                  now,
                );
                return (
                  <p key={center.id}>
                    <strong>{center.name}</strong> ·{" "}
                    {center.paused
                      ? "중지"
                      : now - center.seen < 30000
                        ? "연결됨"
                        : "발송폰 꺼짐"}{" "}
                    · 보낼 예정 {m.waiting} · 예약 {m.scheduled} · 실패{" "}
                    {m.failed} · 확인 필요 {m.unknown}
                  </p>
                );
              })}
            </>
          )}
        </details>
      )}
    </section>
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
        어떤 문자의 문구를 바꿀까요?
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
          (at ? at.replace("T", " ") + "에 보내도록 예약" : "바로 보내기") +
          "를 진행할까요?",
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
      chosen.length +
        "명에게 " +
        (at ? "예약했습니다." : "보냅니다. 발송폰이 순서대로 보냅니다."),
    );
  }
  return (
    <Form label={at ? "예약하기" : "보내기"} submit={submit}>
      <p className="hint">
        앞으로 14일 동안 일할 수 있는 날을 묻는 문자를 보냅니다. 근로자가 문자
        링크에서 답하면 직원의 희망일에 자동으로 반영되고, 근무 배정 후보에
        쓰입니다.
      </p>
      <h3>받는 사람 {chosen.length}명 선택 · 한 번에 100명까지</h3>
      <small>
        재근무를 원하지 않는 직원은 목록에서 뺐습니다.
        {pending > 0 &&
          " 아직 안 나간 조사 문자 " +
            pending +
            "건이 있습니다. 같은 사람을 다시 고르면 보내지 않습니다."}
      </small>
      <label>
        이름 또는 연락처 끝 4자리로 찾기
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
          {search.trim() ? "찾은 사람" : "전체"} 선택 (
          {Math.min(matches.length, 100)}명)
        </button>
        <button type="button" className="ghost" onClick={() => select([])}>
          선택 해제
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
        보낼 시각 (비우면 바로 보냄 · 7일 이내 예약 가능)
        <input
          type="datetime-local"
          value={at}
          onChange={(e) => schedule(e.target.value)}
        />
      </label>
      <small>보낼 문구 미리보기</small>
      <pre>
        {renderNote("희망일", template?.value, c.name)}[{c.name}] 향후 14일 출근
        가능일을 입력해 주세요. [개인 링크]
      </pre>
      <label>
        <input type="checkbox" required /> 받는 사람과 보낼 시각을 확인했습니다.
      </label>
    </Form>
  );
}
