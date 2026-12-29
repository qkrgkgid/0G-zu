import React, { useState, useEffect, useRef } from "react";
import { kinds, renderNote, messageCounts, batches } from "./messaging.js";
import { day } from "./domain.js";
import { phoneOn } from "./link.js";
import { kst } from "./operations.jsx";

const when = (t) => kst(t).slice(5, 16).replace("-", ".").replace("T", " ");
// Plain words for each sending state.
export function stateLabel(j, now = Date.now()) {
  if (j.status === "queued")
    return j.sendAt > now ? "예약 " + when(j.sendAt) : "보낼 예정";
  return {
    sending: j.accepted ? "휴대폰에 넘김 · 결과 대기" : "보내는 중",
    sent: j.delivered ? "도착함" : "보냄",
    failed: "보내지 못함",
    unknown: "보냈는지 확인 필요",
    expired: "기한이 지나 보내지 않음",
    cancelled: "보내지 않기로 함",
  }[j.status];
}
const kindLabel = {
  문자: "직접 보낸 문자",
  희망일: "희망일 조사",
  인증: "본인 인증번호",
  시험: "연결 시험 문자",
};
// The open conversation survives the screen reloading after a send.
const remembered = {};
const sendingWords = {
  ok: "발송폰 연결됨",
  idle: "발송폰 연결 안 됨",
};

// One conversation per person, like a phone's message app: what went out
// (requests, contracts, surveys, typed messages) and what they texted back.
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
  inspect,
}) {
  const inbox = c.inbox || [];
  const [current, choose] = useState(remembered[c.id] || null),
    [search, find] = useState(""),
    [filter, setFilter] = useState("all");
  const pick = (key) => {
    remembered[c.id] = key;
    choose(key);
  };
  const now = Date.now(),
    owner = data.owner,
    online = phoneOn(c, now);
  const waiting = jobs.filter(
    (j) => j.status === "queued" && !(j.sendAt > now),
  );
  const reserved = jobs.filter((j) => j.status === "queued" && j.sendAt > now);
  const problem = (j) =>
    ["failed", "unknown"].includes(j.status) && j.created > now - 3 * 86400000;
  const since = c.seen
    ? Math.max(0, Math.round((now - c.seen) / 60000)) + "분 전"
    : "기록 없음";

  // Group everything by person.
  const threads = new Map();
  const thread = (key, name, phone) => {
    if (!threads.has(key))
      threads.set(key, {
        key,
        name,
        phone,
        items: [],
        unread: 0,
        problems: 0,
        last: 0,
      });
    return threads.get(key);
  };
  for (const w of c.workers) thread(w.id, w.name, w.phone);
  for (const j of jobs) {
    const t = thread(
      j.worker || "phone:" + j.phone,
      j.name || "등록되지 않은 번호",
      j.phone,
    );
    const at = j.sendAt > j.created ? j.sendAt : j.created;
    t.items.push({ out: true, at, j });
    t.last = Math.max(t.last, j.created);
    if (problem(j)) t.problems++;
  }
  for (const x of inbox) {
    const t = thread(x.worker, x.name, x.phone);
    t.items.push({ out: false, at: x.at, x });
    t.last = Math.max(t.last, x.at);
    if (!x.read) t.unread++;
  }
  const all = [...threads.values()];
  const unread = all.reduce((n, t) => n + t.unread, 0),
    problems = all.reduce((n, t) => n + t.problems, 0);
  const q = search.trim();
  const list = all
    .filter((t) =>
      q
        ? t.name?.includes(q) || String(t.phone).replace(/\D/g, "").endsWith(q)
        : t.items.length,
    )
    .filter((t) =>
      filter === "unread" ? t.unread : filter === "problem" ? t.problems : true,
    )
    .sort(
      (a, b) =>
        !!b.unread - !!a.unread ||
        !!b.problems - !!a.problems ||
        b.last - a.last,
    );
  const open = current && threads.get(current);

  // Opening a conversation marks its replies as read, as on a phone.
  const reading = open?.items
    .filter((i) => !i.out && !i.x.read)
    .map((i) => i.x.id)
    .join();
  useEffect(() => {
    if (!reading) return;
    call("admin/readInbox", { center: c.id, ids: reading.split(",") })
      .then(refresh)
      .catch(() => {});
  }, [reading]);

  let alarm = null;
  if (c.paused)
    alarm = [
      "stop",
      "문자 발송이 중지되어 있습니다",
      c.paused +
        ". 새 문자는 쌓이기만 하고 나가지 않습니다." +
        (owner
          ? " 발송폰을 점검한 뒤 아래 [설정]에서 중지를 해제하세요."
          : " 총괄 관리자에게 알려 주세요."),
    ];
  else if (!online && waiting.length)
    alarm = [
      "warn",
      "발송폰이 연결되지 않아 문자 " + waiting.length + "건이 기다리는 중",
      "업무용 휴대폰의 전원과 인터넷, SMSGate 앱의 Online 표시를 확인하세요. 계속 이 상태면 총괄이 [센터 설정 → 문자 보내는 휴대폰]에서 [연결 점검]을 누르세요. 마지막 연결 " +
        since +
        ".",
    ];
  else if (c.warning)
    alarm = [
      "warn",
      "문자 발송이 잠시 멈췄습니다",
      c.warning.message + " 한도가 풀리면 이어서 보냅니다.",
    ];

  function buttons(j) {
    if (j.retryable && !c.paused)
      return (
        <button
          className="ghost"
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
      !(
        owner ||
        (!dispatch && j.kind === "출근 알림") ||
        (j.kind === "문자" && !(j.sendAt > now))
      )
    )
      return null;
    return (
      <>
        <button
          className="ghost"
          onClick={() =>
            confirm("이 문자를 보내지 않을까요?") &&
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
            내 폰으로 보내기
          </button>
        )}
      </>
    );
  }

  return (
    <section className="sms-center">
      <div className="sms-top">
        <span
          className={"sms-dot " + (c.paused ? "stop" : online ? "ok" : "idle")}
          role="status"
        >
          {c.paused ? "발송 중지" : sendingWords[online ? "ok" : "idle"]}
          {" · 보낼 문자 " + waiting.length}
          {reserved.length ? " · 예약 " + reserved.length : ""}
          {" · 마지막 연결 " + since}
        </span>
        <div className="actions">
          <button onClick={() => action("새 문자")}>새 문자</button>
          {!dispatch && (
            <button
              className="ghost"
              onClick={() => action("희망일 조사 문자 보내기")}
            >
              희망일 조사
            </button>
          )}
        </div>
      </div>
      {alarm && (
        <div className={"sms-status " + alarm[0]} role="alert">
          <strong>{alarm[1]}</strong>
          <p>{alarm[2]}</p>
        </div>
      )}
      <div className={"sms-chat" + (open ? " reading" : "")}>
        <div className="sms-list" role="region" aria-label="대화 목록">
          <input
            type="search"
            aria-label="이름 또는 번호 끝 4자리로 찾기"
            placeholder="이름 또는 번호 끝 4자리"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <div className="chips" role="group" aria-label="대화 거르기">
            {[
              ["all", "전체"],
              ["unread", "안 읽은 답장 " + unread],
              ["problem", "확인 필요 " + problems],
            ].map(([k, label]) => (
              <button
                key={k}
                className={filter === k ? "on" : "ghost"}
                aria-pressed={filter === k}
                onClick={() => setFilter(k)}
              >
                {label}
              </button>
            ))}
          </div>
          {!list.length && (
            <p className="empty-note">
              {q
                ? "찾는 직원이 없습니다."
                : filter === "all"
                  ? "주고받은 문자가 없습니다. 이름을 검색해 문자를 보내세요."
                  : "해당하는 대화가 없습니다."}
            </p>
          )}
          {list.slice(0, 200).map((t) => {
            const last = t.items.reduce((a, b) => (b.at > a.at ? b : a), {
              at: 0,
            });
            return (
              <button
                key={t.key}
                className={
                  "sms-person" +
                  (t.key === current ? " on" : "") +
                  (t.unread ? " new" : "")
                }
                onClick={() => pick(t.key)}
              >
                <strong>
                  {t.name}
                  {t.unread > 0 && <b className="badge">{t.unread}</b>}
                  {t.problems > 0 && <b className="badge warn">!</b>}
                </strong>
                <small>
                  {last.j
                    ? "↗ " +
                      (last.j.kind === "문자"
                        ? last.j.preview.replace(/^\[[^\]]*\]\s*/, "")
                        : kindLabel[last.j.kind] || last.j.kind)
                    : last.x
                      ? last.x.text
                      : "대화 없음 · 눌러서 문자 보내기"}
                </small>
                {last.at > 0 && <time>{when(last.at)}</time>}
              </button>
            );
          })}
        </div>
        {open ? (
          <Conversation
            key={open.key}
            t={open}
            c={c}
            now={now}
            run={run}
            buttons={buttons}
            back={() => pick(null)}
            inspect={inspect}
            dispatch={dispatch}
          />
        ) : (
          <div className="sms-empty">
            <p>
              왼쪽에서 사람을 고르면 주고받은 문자가 대화처럼 보이고, 바로
              답장할 수 있습니다.
            </p>
            <small>
              출근 요청·계약서·희망일 조사·임금명세서 문자는 각 화면에서
              자동으로 만들어져 업무용 발송폰으로 나갑니다. 여러 명에게
              공지하려면 [새 문자]를 누르세요.
            </small>
          </div>
        )}
      </div>
      {!dispatch && (
        <Settings
          data={data}
          c={c}
          jobs={jobs}
          run={run}
          action={action}
          owner={owner}
          now={now}
        />
      )}
    </section>
  );
}

function Conversation({ t, c, now, run, buttons, back, inspect, dispatch }) {
  const [text, write] = useState(""),
    [busy, setBusy] = useState(false),
    [limit, setLimit] = useState(40);
  const items = [...t.items].sort((a, b) => a.at - b.at);
  const shown = items.slice(-limit);
  const end = useRef(null);
  // Braces matter: newer browsers return a promise from scrollIntoView.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [items.length]);
  const registered = !String(t.key).startsWith("phone:");
  async function send(e) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await run("message", { workers: [t.key], text: text.trim() });
    setBusy(false);
    if (ok) write("");
  }
  return (
    <div className="sms-thread" aria-label={t.name + "님과 주고받은 문자"}>
      <header>
        <button className="ghost back" onClick={back}>
          ← 목록
        </button>
        <div>
          <strong>{t.name}</strong>
          <small>{t.phone}</small>
        </div>
        {registered && inspect && !dispatch && (
          <button className="ghost" onClick={() => inspect(t.key, true)}>
            인사카드
          </button>
        )}
      </header>
      <div className="bubbles" role="log">
        {items.length > limit && (
          <button className="ghost" onClick={() => setLimit(limit + 40)}>
            이전 문자 더 보기 ({items.length - limit}건)
          </button>
        )}
        {!items.length && (
          <p className="empty-note">
            아직 주고받은 문자가 없습니다. 아래에 써서 보내세요.
          </p>
        )}
        {shown.map((i) =>
          i.out ? (
            <div
              key={i.j.id}
              className={"bubble out " + i.j.status}
              aria-label="보낸 문자"
            >
              {i.j.kind !== "문자" && (
                <em>{kindLabel[i.j.kind] || i.j.kind}</em>
              )}
              <p>
                {i.j.kind === "인증"
                  ? "본인 인증번호 (보안을 위해 내용을 보여 주지 않습니다)"
                  : i.j.preview ||
                    "내용은 보관하지 않았습니다 (90일이 지났거나 이전 버전에서 보낸 문자)."}
              </p>
              <small>
                <b className={"sms-state " + i.j.status}>
                  {stateLabel(i.j, now)}
                  {i.j.status === "failed" && i.j.reason
                    ? " · " + i.j.reason
                    : ""}
                </b>{" "}
                · {when(i.at)}
                {i.j.attempts > 1 && " · " + i.j.attempts + "번 시도"}
              </small>
              <div className="actions">{buttons(i.j)}</div>
            </div>
          ) : (
            <div key={i.x.id} className="bubble in" aria-label="받은 문자">
              <p>{i.x.text}</p>
              <small>{when(i.at)}</small>
            </div>
          ),
        )}
        <span ref={end} />
      </div>
      {registered ? (
        <form className="composer" onSubmit={send}>
          <textarea
            aria-label="보낼 문자"
            placeholder={t.name + "님에게 보낼 문자"}
            maxLength={300}
            rows={2}
            value={text}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send(e);
            }}
          />
          <button disabled={busy || !text.trim()}>
            {busy ? "보내는 중…" : "보내기"}
          </button>
          <small>
            앞에 [{c.name}]이 붙어 업무용 발송폰으로 나갑니다 · 링크 불가 ·{" "}
            {text.length}/300자
            {c.paused && " · 지금은 발송이 중지되어 있어 쌓이기만 합니다"}
          </small>
        </form>
      ) : (
        <p className="hint">직원 명단에 없는 번호라 여기서 보낼 수 없습니다.</p>
      )}
    </div>
  );
}

function Settings({ data, c, jobs, run, action, owner, now }) {
  const groups = batches(jobs, now);
  return (
    <details className="sms-advanced">
      <summary>설정 · 문구, 발송 한도, 긴급 중지</summary>
      <div className="actions">
        <button className="ghost" onClick={() => action("문자 문구 바꾸기")}>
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
          발송 한도{c.sms?.shared ? "(전체 공통 휴대폰의 모든 센터 합계)" : ""}{" "}
          · 1분에 {c.quota.recent}/{c.quota.most.minute}건 · 하루{" "}
          {c.quota.daily}/{c.quota.most.day}건. 한도를 넘으면 잠시 뒤에 이어서
          보냅니다.
        </p>
      )}
      <p>
        ‘보냄’은 발송폰이 문자를 보냈다는 뜻이고, ‘도착함’은 통신사가 도착을
        알려 준 것입니다. 근로자가 읽었는지는 알 수 없습니다. 실패한 문자는
        처음을 포함해 3번까지 보낼 수 있습니다. 보낸 문자의 내용은 개인 링크를
        가린 채 90일간, 받은 답장은 등록된 직원 번호에서 온 것만 90일간
        보관합니다.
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
                · 보낼 예정 {m.waiting} · 예약 {m.scheduled} · 실패 {m.failed} ·
                확인 필요 {m.unknown}
              </p>
            );
          })}
        </>
      )}
    </details>
  );
}

// Pick people from the roster: search, quick select, roomy checkboxes.
function Recipients({ roster, chosen, select, max = 100 }) {
  const [search, find] = useState("");
  const q = search.trim();
  const matches = roster.filter((w) =>
    [w.name, w.phone.replace(/\D/g, "").slice(-4)].some((x) => x.includes(q)),
  );
  return (
    <fieldset className="recipients">
      <legend>
        받는 사람 <b>{chosen.length}명</b> · 한 번에 {max}명까지
      </legend>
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
          onClick={() =>
            select(
              [...new Set([...chosen, ...matches.map((w) => w.id)])].slice(
                0,
                max,
              ),
            )
          }
        >
          {q ? "찾은 사람" : "전체"} 선택 ({Math.min(matches.length, max)}명)
        </button>
        <button type="button" className="ghost" onClick={() => select([])}>
          선택 해제
        </button>
      </div>
      <div className="pick-grid">
        {matches.map((w) => (
          <label key={w.id} className={chosen.includes(w.id) ? "on" : ""}>
            <input
              type="checkbox"
              checked={chosen.includes(w.id)}
              disabled={chosen.length >= max && !chosen.includes(w.id)}
              onChange={(e) =>
                select(
                  e.target.checked
                    ? [...chosen, w.id]
                    : chosen.filter((x) => x !== w.id),
                )
              }
            />
            <span>
              {w.name}
              <small>{w.phone.replace(/\D/g, "").slice(-4)}</small>
            </span>
          </label>
        ))}
        {!matches.length && <small>찾는 직원이 없습니다.</small>}
      </div>
    </fieldset>
  );
}

// When to send: now, a common time, or a time the user types.
function When({ at, schedule }) {
  const [custom, setCustom] = useState(false);
  const local = (offset, hour) => {
    const t = new Date(Date.now() + 9 * 3600000 + offset * 86400000);
    return t.toISOString().slice(0, 10) + "T" + hour;
  };
  const evening = local(0, "18:00"),
    morning = local(1, "09:00");
  const later = Date.now() + 9 * 3600000 < Date.parse(evening + ":00Z");
  const options = [
    ["지금 보내기", ""],
    ...(later ? [["오늘 저녁 6시", evening]] : []),
    ["내일 아침 9시", morning],
  ];
  return (
    <fieldset className="when">
      <legend>보낼 때</legend>
      <div className="chips">
        {options.map(([label, value]) => (
          <button
            type="button"
            key={label}
            className={!custom && at === value ? "on" : "ghost"}
            aria-pressed={!custom && at === value}
            onClick={() => {
              setCustom(false);
              schedule(value);
            }}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className={custom ? "on" : "ghost"}
          aria-pressed={custom}
          onClick={() => setCustom(true)}
        >
          직접 정하기
        </button>
      </div>
      {custom && (
        <label>
          보낼 날짜와 시각 (한국 시간 · 7일 이내)
          <input
            type="datetime-local"
            value={at}
            onChange={(e) => schedule(e.target.value)}
          />
        </label>
      )}
    </fieldset>
  );
}

// Typed notice to several people at once.
export function Compose({ c, run, Form }) {
  const [chosen, select] = useState([]);
  const [text, write] = useState("");
  const roster = c.workers.filter((w) => w.phone);
  async function submit() {
    if (!chosen.length) throw Error("받는 사람을 고르세요.");
    if (!text.trim()) throw Error("보낼 내용을 쓰세요.");
    if (!confirm(chosen.length + "명에게 이 문자를 보낼까요?")) return;
    await run(
      "message",
      { workers: chosen, text: text.trim() },
      chosen.length + "명에게 보냅니다. 발송폰이 순서대로 보냅니다.",
    );
  }
  return (
    <Form label={"보내기 (" + chosen.length + "명)"} submit={submit}>
      <Recipients roster={roster} chosen={chosen} select={select} />
      <label>
        보낼 내용 ({text.length}/300자 · 링크 불가)
        <textarea
          rows={4}
          maxLength={300}
          value={text}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <small>보낼 문구 미리보기</small>
      <pre>
        [{c.name}] {text.trim() || "…"}
      </pre>
      <small>
        희망일을 물어보려면 이 창 대신 [희망일 조사]를 쓰세요. 근로자가 링크에서
        답하면 희망일에 자동으로 반영됩니다.
      </small>
    </Form>
  );
}

export function SurveyBatch({ c, jobs, run, Form }) {
  const [chosen, select] = useState([]);
  const [roster] = useState(
    c.workers.filter((w) => w.preference !== "비희망" && w.phone),
  );
  const [template] = useState(c.templates?.["희망일"]);
  const [at, schedule] = useState("");
  const people = chosen.map((id) => roster.find((w) => w.id === id));
  const pending = jobs.filter(
    (j) => j.kind === "희망일" && j.status === "queued",
  ).length;
  async function submit() {
    if (!people.length || people.some((w) => !w))
      throw Error("받는 사람을 고르세요.");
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
    <Form
      label={(at ? "예약하기" : "보내기") + " (" + chosen.length + "명)"}
      submit={submit}
    >
      <p className="hint">
        앞으로 14일 동안 일할 수 있는 날을 묻는 문자입니다. 근로자가 문자
        링크에서 답하면 직원의 희망일에 자동으로 반영되고, 근무 배정 후보에
        쓰입니다. 재근무를 원하지 않는 직원은 목록에서 뺐습니다.
        {pending > 0 &&
          " 아직 안 나간 조사 문자 " +
            pending +
            "건이 있습니다. 같은 사람을 다시 고르면 보내지 않습니다."}
      </p>
      <Recipients roster={roster} chosen={chosen} select={select} />
      <When at={at} schedule={schedule} />
      <small>보낼 문구 미리보기</small>
      <pre>
        {renderNote("희망일", template?.value, c.name)}[{c.name}] 향후 14일 출근
        가능일을 입력해 주세요. [개인 링크]
      </pre>
    </Form>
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
