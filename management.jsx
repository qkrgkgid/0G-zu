import React, { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";

const roles = {
  owner: "총괄 관리자",
  manager: "센터장",
  dispatch: "배정 담당",
  field: "현장 담당",
  payroll: "급여 담당",
};
const labels = {
  "review-alerts": "알림 확인 처리",
  invite: "관리자 계정 초대",
  withdraw: "초대 취소",
  assign: "권한 변경",
  disable: "사용 중지",
  enable: "사용 재개",
  revoke: "세션 종료",
  reset: "비밀번호·인증 앱 재설정",
  remove: "계정 삭제",
  snapshot: "백업 생성",
  verify: "무결성 검사",
  recover: "격리 복구",
  "login-policy": "로그인 방식 변경",
};
const events = {
  login: "로그인",
  logout: "로그아웃",
  "login-failed": "로그인 실패",
  "otp-disabled": "2단계 인증 끔",
  "otp-enabled": "2단계 인증 켬",
  "otp-enrolled": "인증 앱 등록",
  denied: "권한 거부",
  "shift-denied": "근태 권한 거부",
  "reauth-failed": "재인증 실패",
  view: "세션 최초 자료 조회",
  "card-view": "인사카드 열람",
  verifyIdentity: "대면 본인확인",
  "profile-view": "근무 정보 열람",
  profile: "근무 정보 변경",
  saveBank: "급여 계좌 등록·변경",
  removeBank: "급여 계좌 삭제",
  saveResident: "주민등록번호 등록·변경",
  removeResident: "주민등록번호 삭제",
  revealResident: "주민등록번호 열람",
  importWorkers: "직원 엑셀 등록",
  editWorker: "직원 수정",
  document: "계약서 다운로드",
  payslip: "임금명세서 조회",
  export: "정산 내보내기",
  "transfer-export": "이체 파일 생성",
  "export-denied": "내보내기 거부",
  "account-added": "계정 생성",
  "account-removed": "계정 삭제",
  "account-reset": "비밀번호·인증 앱 재설정 완료",
  "reset-issued": "재설정 코드 발급",
  "role-changed": "권한 변경",
  "session-revoked": "세션 종료",
  "password-changed": "암호 변경",
  invited: "초대 발급",
  "invite-cancelled": "초대 취소",
  enabled: "사용 재개",
  disabled: "사용 중지",
  paused: "발송 중지",
  "backup-failed": "백업 작업 실패",
  ...labels,
};
const stamp = (t) =>
  new Date(t).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
function NewPassword({ Field }) {
  return (
    <>
      <Field
        title="새 비밀번호 (12~256자)"
        name="next"
        type="password"
        minLength={12}
        maxLength={256}
        autoComplete="new-password"
      />
      <Field
        title="새 비밀번호 확인"
        name="repeat"
        type="password"
        autoComplete="new-password"
      />
    </>
  );
}
function check(v) {
  if (v.next !== v.repeat) throw Error("두 비밀번호가 다릅니다.");
}
export function ChangePassword({ Form, Field, call }) {
  return (
    <Form
      label="변경 후 로그아웃"
      submit={async (v) => {
        check(v);
        await call("admin/password", { password: v.current, next: v.next });
        location.reload();
      }}
    >
      <Field
        title="현재 비밀번호"
        name="current"
        type="password"
        autoComplete="current-password"
      />
      <NewPassword Field={Field} />
    </Form>
  );
}
export function Registration({ call, Form, Field }) {
  const [mode, set] = useState(null);
  useEffect(() => {
    if (!mode?.expires) return;
    const timer = setTimeout(
      () => set(null),
      Math.max(0, mode.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [mode]);
  if (!mode)
    return (
      <button className="ghost" onClick={() => set({})}>
        초대·재설정 코드로 등록
      </button>
    );
  return (
    <section>
      <h2>{mode.reset ? "비밀번호·인증 앱 재설정" : "관리자 계정 등록"}</h2>
      {mode.token ? (
        <Form
          key="finish"
          label="등록 완료"
          submit={async (v) => {
            check(v);
            await call("register/finish", {
              token: mode.token,
              next: v.next,
              code: v.otp,
            });
            set(null);
            alert(
              (mode.reset ? "재설정했습니다." : "등록했습니다.") +
                (mode.secret
                  ? " 인증 앱의 다음 번호로 로그인하세요."
                  : " 아이디와 새 비밀번호로 로그인하세요."),
            );
          }}
        >
          <strong>
            {mode.name} · 등록 기한 {stamp(mode.expires)}
          </strong>
          {mode.secret ? (
            <>
              <p>
                인증 앱에 아래 비밀 키를 등록하세요. 시간 기반 SHA1, 6자리,
                30초를 사용합니다. 키를 타인에게 보내지 마세요.
              </p>
              <pre>{mode.secret}</pre>
            </>
          ) : (
            <p>
              2단계 인증이 꺼져 있어 새 비밀번호만 정합니다. 나중에 다시 켜지면
              총괄 관리자에게 재설정 코드를 받아 인증 앱을 등록합니다.
            </p>
          )}
          <NewPassword Field={Field} />
          {mode.secret && (
            <Field
              title="인증 앱 확인 번호"
              name="otp"
              inputMode="numeric"
              pattern="[0-9]{6}"
            />
          )}
        </Form>
      ) : (
        <Form
          key="start"
          label="등록 시작"
          submit={async (v) => set(await call("register/start", v))}
        >
          <Field
            title="일회용 초대·재설정 코드"
            name="token"
            autoComplete="off"
            maxLength={48}
          />
        </Form>
      )}
      <button className="ghost" onClick={() => set(null)}>
        등록 닫기
      </button>
    </section>
  );
}

// A fresh authenticator key, kept by the page only until it is confirmed.
function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  return {
    hex: [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(""),
    text: bits
      .match(/.{5}/g)
      .map((x) => abc[parseInt(x, 2)])
      .join(""),
  };
}
export function Security({ data, refresh, call, Form, Field, Box, trial }) {
  const [info, set] = useState(),
    [task, open] = useState(),
    [filter, choose] = useState("all"),
    [error, fail] = useState(""),
    [kind, setKind] = useState("");
  const center = (id) => data.centers.find((c) => c.id === id)?.name || "전체";
  useEffect(() => {
    let live = true;
    call("admin/security")
      .then((x) => {
        if (live) {
          set(x);
          fail("");
        }
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [data, task]);
  useEffect(() => {
    if (!task?.expires) return;
    const timer = setTimeout(
      () => open(null),
      Math.max(0, task.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [task]);
  if (!info) return <main>{error || "보안 현황 확인 중…"}</main>;
  const controls = (action, item = {}) => (
    <button
      className="ghost"
      disabled={trial}
      onClick={() => {
        setKind(item.role || "");
        open({
          action,
          item,
          seed: action === "login-policy" ? newKey() : null,
        });
      }}
    >
      {labels[action]}
    </button>
  );
  const alerts = info.events.filter((e) => e.alert);
  const active = info.accounts.filter((x) => x.until);
  const pending = alerts.filter((e) => !e.reviewed);
  const item = task?.item || {};
  const me = info.accounts.find((x) => x.name === data.name);
  const enrolling = !info.otp && me && !me.otp;
  const missing = info.accounts.filter((x) => !x.otp && x.name !== data.name);
  async function submit(v) {
    const { action } = task;
    const r = await call("admin/control", {
      ...v,
      ...(action === "login-policy"
        ? { otp: !info.otp, ...(enrolling ? { seed: task.seed.hex } : {}) }
        : {}),
      action,
      name: v.name || item.name,
      id: item.id,
      ids: item.rows?.map((e) => e.id),
      revision: item.revision,
      expires: item.expires,
    });
    open(r.code ? r : null);
    if (action === "review-alerts" || action === "snapshot") await refresh();
    if (r.output) alert(labels[action] + " 완료 · " + r.output);
  }
  return (
    <main className="security">
      <header>
        <h1>
          <ShieldCheck /> 보안 관리
        </h1>
        <span>{data.name} · 15초마다 갱신</span>
      </header>
      {trial && (
        <p>
          가상 자료 조회 전용입니다. 계정과 백업 변경은 운영 서버에서 사용할 수
          있습니다.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="stats">
        {[
          ["등록 계정", info.accounts.length],
          ["접속 중", active.length],
          ["사용 중지", info.accounts.filter((x) => x.disabled).length],
          ["미확인 알림", pending.length],
        ].map(([k, n]) => (
          <div key={k}>
            {k}
            <b>{n}건</b>
          </div>
        ))}
      </div>
      {pending.length > 0 && (
        <section role="alert">
          <h2>확인할 보안 기록</h2>
          <small>최근 200건 중 24시간 이내 · 한국 시간</small>
          {pending.slice(0, 5).map((e, i) => (
            <p key={i}>
              {stamp(e.time)} · {e.actor} · {events[e.event] || e.event}
            </p>
          ))}
          {pending.length > 5 && <p>외 {pending.length - 5}건</p>}
          {!trial && controls("review-alerts", { rows: pending })}
          <button
            className="ghost"
            onClick={() => {
              choose("alerts");
              document.getElementById("activity").scrollIntoView();
            }}
          >
            주의 기록 모아보기
          </button>
        </section>
      )}
      <section className="login-policy">
        <header>
          <h2>로그인 방식</h2>
          {data.owner &&
            !trial &&
            controls("login-policy", {
              name: info.otp ? "2단계 인증 끄기" : "2단계 인증 켜기",
            })}
        </header>
        <p className={info.otp ? "" : "correction-note"}>
          {info.otp
            ? "아이디 · 비밀번호 · 인증 앱(Google Authenticator 등) 6자리 번호"
            : "아이디 · 비밀번호만 사용 중 · 비밀번호가 유출되면 누구나 관리자 화면에 들어올 수 있습니다."}
        </p>
        {info.otpChanged && (
          <small>
            마지막 변경 {stamp(info.otpChanged.at)} · {info.otpChanged.by}
          </small>
        )}
      </section>
      <section>
        <header>
          <h2>계정 및 세션</h2>
          {controls("invite")}
        </header>
        {info.pending.map((x) => (
          <div key={x.name} className="line">
            <span>
              {x.name} · {center(x.center)} · {roles[x.role]}
              <small>초대 만료 {stamp(x.expires)}</small>
            </span>
            {controls("withdraw", x)}
          </div>
        ))}
        {info.accounts.map((x) => (
          <div key={x.name} className="line">
            <div>
              <strong>
                {x.name}
                {data.name === x.name && " · 나"}
              </strong>{" "}
              · {roles[x.role]} · {center(x.center)}
              <small>
                {!x.otp && info.otp ? "인증 앱 미등록 · 재설정 필요 · " : ""}
                {x.disabled
                  ? "사용 중지"
                  : x.until
                    ? "접속 중 · 만료 " + stamp(x.until)
                    : "로그아웃 상태"}
              </small>
            </div>
            {data.name !== x.name && (
              <div className="actions">
                {x.center && controls("assign", x)}
                {controls(x.disabled ? "enable" : "disable", x)}
                {x.until && controls("revoke", x)}
                {controls("reset", x)}
                {controls("remove", x)}
              </div>
            )}
          </div>
        ))}
      </section>
      <section>
        <header>
          <h2>백업 및 복구</h2>
          {info.configured &&
            !info.unavailable &&
            !info.busy &&
            controls("snapshot")}
        </header>
        {!info.configured ? (
          <p>
            {trial
              ? "체험판은 백업 파일을 만들지 않습니다."
              : "서버에서 DAY_BACKUP_DIR을 설정하세요."}
          </p>
        ) : info.unavailable ? (
          <p role="alert">백업 저장소를 확인하세요.</p>
        ) : (
          <>
            {info.busy && <p>백업 작업 진행 중…</p>}
            {info.stale && <p role="alert">최근 36시간 내 백업이 없습니다.</p>}
            <small>
              최근 20개 · 격리 복구는 별도 디렉터리에 복구본을 생성합니다. 운영
              DB는 유지됩니다.
            </small>
            {info.files.map((f) => (
              <div className="line" key={f.id}>
                <div>
                  {stamp(f.at)}
                  <small>
                    {f.id} · {Math.ceil(f.size / 1024)} KB
                  </small>
                </div>
                {!info.busy && (
                  <div className="actions">
                    {controls("verify", f)}
                    {controls("recover", f)}
                  </div>
                )}
              </div>
            ))}
          </>
        )}
      </section>
      <section id="activity">
        <h2>접근 및 변경 이력</h2>
        <small>
          최근 200건 · 세션 최초 자료 조회와 주요 업무 기록 · 한국 시간
        </small>
        <label>
          기록 필터
          <select value={filter} onChange={(e) => choose(e.target.value)}>
            <option value="all">전체</option>
            <option value="alerts">주의 기록</option>
            <option value="login">로그인·로그아웃</option>
            <option value="personal">개인정보 접근</option>
          </select>
        </label>
        {info.events
          .filter(
            (x) =>
              filter === "all" ||
              (filter === "alerts" && x.alert) ||
              (filter === "login" &&
                ["login", "login-failed", "logout"].includes(x.event)) ||
              (filter === "personal" &&
                [
                  "view",
                  "profile-view",
                  "card-view",
                  "verifyIdentity",
                  "saveBank",
                  "removeBank",
                  "saveResident",
                  "removeResident",
                  "revealResident",
                  "importWorkers",
                  "document",
                  "payslip",
                  "export",
                  "transfer-export",
                  "editWorker",
                  "profile",
                ].includes(x.event)),
          )
          .map((x, i) => (
            <div className="line" key={i}>
              <div>
                <strong>{events[x.event] || x.event}</strong> · {x.actor}{" "}
                {x.subject && " → " + x.subject}
                <small>
                  {center(x.center)} · {stamp(x.time)}
                  {x.alert &&
                    (x.reviewed
                      ? " · 확인 " +
                        x.reviewed.actor +
                        " · " +
                        stamp(x.reviewed.time)
                      : " · 미확인")}
                </small>
              </div>
            </div>
          ))}
      </section>
      {task && (
        <Box
          title={
            task.code
              ? task.reset
                ? "일회용 재설정 코드"
                : "일회용 초대 코드"
              : labels[task.action]
          }
          close={() => open(null)}
        >
          {task.code ? (
            <>
              <p>담당자에게 안전하게 전달하세요. 한 번만 사용할 수 있습니다.</p>
              <pre>{task.code}</pre>
              <small>만료 {stamp(task.expires)}</small>
            </>
          ) : (
            <Form
              submit={submit}
              label={
                task.action === "review-alerts"
                  ? "검토 완료"
                  : labels[task.action] + " 확인"
              }
            >
              <strong>{item.name || item.id}</strong>
              {task.action === "review-alerts" && (
                <>
                  <b>미확인 알림 {item.rows.length}건</b>
                  <p>
                    아래 기록을 검토한 뒤 확인 처리하세요. 원본은 남으며, 계정과
                    발송 상태는 바뀌지 않습니다.
                  </p>
                  <div className="review-list">
                    {item.rows.map((e) => (
                      <p key={e.id}>
                        {stamp(e.time)} · {center(e.center)} · {e.actor} ·{" "}
                        {events[e.event] || e.event}
                      </p>
                    ))}
                  </div>
                </>
              )}
              {task.action === "invite" && (
                <Field
                  name="name"
                  title="계정명 (영숫자, 밑줄, 하이픈)"
                  minLength={3}
                  maxLength={40}
                  autoComplete="off"
                />
              )}
              {["invite", "assign"].includes(task.action) && (
                <>
                  <label>
                    직무
                    <select
                      required
                      name="role"
                      value={kind}
                      onChange={(e) => setKind(e.target.value)}
                    >
                      <option value="">선택</option>
                      {Object.entries(roles)
                        .filter(
                          ([k]) => k !== "owner" || task.action === "invite",
                        )
                        .map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                    </select>
                  </label>
                  {kind === "owner" ? (
                    <p className="correction-note">
                      총괄 관리자는 모든 센터의 직원·계약·급여와 계정, 백업을
                      관리합니다. 꼭 필요한 사람에게만 초대하세요.
                    </p>
                  ) : (
                    <label>
                      소속 센터
                      <select
                        required
                        name="center"
                        defaultValue={item.center || ""}
                      >
                        <option value="">선택</option>
                        {data.centers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
              {task.action === "reset" && (
                <p>
                  일회용 재설정 코드를 발급합니다. 본인이 15분 안에 로그인
                  화면의 <b>초대·재설정 코드로 등록</b>에서 새 비밀번호와 인증
                  앱을 등록하면 기존 비밀번호와 인증 앱은 더 이상 쓸 수 없고
                  로그인 중인 화면도 종료됩니다. 등록 전까지는 기존 정보로
                  로그인할 수 있습니다.
                </p>
              )}
              {task.action === "remove" && (
                <>
                  <p className="correction-note">
                    계정을 완전히 삭제하고 로그인 중인 화면을 종료합니다. 같은
                    이름은 다시 초대할 수 있습니다. 업무 기록과 감사 이력은
                    남습니다. 잠시 막으려면 사용 중지를 쓰세요.
                  </p>
                  <Field
                    title="삭제할 계정명 입력"
                    name="confirm"
                    autoComplete="off"
                  />
                </>
              )}
              {["assign", "disable", "revoke", "remove"].includes(
                task.action,
              ) && <p>해당 계정의 로그인 세션이 종료됩니다.</p>}
              {task.action === "login-policy" &&
                (info.otp ? (
                  <>
                    <p className="correction-note">
                      모든 관리자 계정이 아이디와 비밀번호만으로 로그인합니다.
                      외부 접속을 켠 상태라면 비밀번호만 알면 인터넷 어디서나
                      로그인할 수 있습니다. 각 계정의 인증 앱 등록은 남아 있어
                      다시 켜면 그대로 사용합니다.
                    </p>
                    <Field
                      title="내 인증 앱의 현재 6자리 번호"
                      name="code"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      autoComplete="one-time-code"
                    />
                  </>
                ) : (
                  <>
                    <p>
                      다음 로그인부터 모든 관리자 계정이 인증 앱 번호를 다시
                      입력합니다. 휴대폰을 바꾼 계정은 인증 앱 등록을
                      확인하세요.
                    </p>
                    {missing.length > 0 && (
                      <p className="correction-note">
                        인증 앱 미등록 {missing.length}명(
                        {missing.map((x) => x.name).join(", ")})은 켜는 즉시
                        로그인할 수 없습니다. 켠 뒤 각 계정에{" "}
                        <b>비밀번호·인증 앱 재설정</b> 코드를 발급하세요.
                      </p>
                    )}
                    {enrolling && (
                      <>
                        <p>
                          내 계정에 인증 앱이 없습니다. 아래 비밀 키를 인증 앱에
                          등록하세요(시간 기반 SHA1, 6자리, 30초).
                        </p>
                        <pre>{task.seed.text}</pre>
                      </>
                    )}
                    <Field
                      title="내 인증 앱의 현재 6자리 번호"
                      name="code"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      autoComplete="one-time-code"
                    />
                  </>
                ))}
              {task.action === "recover" && (
                <p>
                  격리 복구본의 계정과 개인 링크를 폐기하고 문자 발송을
                  중지합니다.
                </p>
              )}
              <Field
                title="내 비밀번호 재확인"
                name="password"
                type="password"
                autoComplete="current-password"
              />
            </Form>
          )}
        </Box>
      )}
    </main>
  );
}
