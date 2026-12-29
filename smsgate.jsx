import React, { useState } from "react";
import { phoneOn } from "./link.js";

const at = (t) =>
  new Date(t).toLocaleString("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const results = {
  accepted: "처리함",
  duplicate: "중복이라 건너뜀",
  unlisted: "등록되지 않은 번호",
  old: "오래된 문자",
  ignored: "해당 없음",
};
const events = {
  "sms:received": "답장",
  "mms:received": "장문 답장 도착",
  "mms:downloaded": "장문 답장 내용",
  "sms:sent": "보냄",
  "sms:delivered": "도착",
  "sms:failed": "실패",
  "sms:cancelled": "취소",
};

// Center settings: the phone every center shares, and optionally another one
// for this center alone.
export function PhoneLink({ c, data, ...props }) {
  const own = c.sms && !c.sms.shared ? c.sms : null,
    common = data.sms;
  const special = data.centers.filter((x) => x.sms && !x.sms.shared);
  const [separate, open] = useState(false);
  return (
    <section>
      <h2>문자 보내는 휴대폰</h2>
      {own ? (
        <>
          <h3>{c.name} 전용 휴대폰</h3>
          <p>이 센터의 문자만 이 번호로 보내고 받습니다.</p>
          <Phone key="own" c={c} sms={own} {...props} />
          {!common && data.centers.length > 1 && (
            <button
              className="secondary"
              onClick={() =>
                confirm(
                  "이 휴대폰을 전용 휴대폰이 없는 모든 센터가 함께 쓰도록 바꿀까요?",
                ) && props.run("smsShare", {}, "전체 공통으로 바꿨습니다.")
              }
            >
              이 휴대폰을 전체 공통으로 쓰기
            </button>
          )}
          {common && (
            <details>
              <summary>
                전체 공통 휴대폰 · {common.device || "휴대폰"} (이 센터는 쓰지
                않음)
              </summary>
              <Phone key="shared" c={c} sms={common} shared idle {...props} />
            </details>
          )}
        </>
      ) : (
        <>
          <h3>전체 공통 휴대폰</h3>
          <p>
            한 번만 등록하면 모든 센터가 이 번호로 보내고 받습니다.
            {special.length > 0 &&
              " 전용 휴대폰을 쓰는 센터: " +
                special.map((x) => x.name).join(", ")}
          </p>
          <Phone key="shared" c={c} sms={common} shared {...props} />
          <details open={separate} onToggle={(e) => open(e.target.open)}>
            <summary>{c.name}만 다른 번호로 보내기</summary>
            {separate && (
              <>
                <p>
                  전용 휴대폰을 등록하면 이 센터만 그 번호로 보내고 받습니다.
                  해제하면 전체 공통 휴대폰으로 돌아갑니다.
                </p>
                <Phone key="own" c={c} sms={null} {...props} />
              </>
            )}
          </details>
        </>
      )}
    </section>
  );
}

// One phone linked through SMSGate.
function Phone({
  c,
  sms,
  shared = false,
  idle,
  run,
  call,
  refresh,
  Form,
  Field,
}) {
  const on = phoneOn({ sms }, Date.now());
  const [plain, setPlain] = useState(sms ? !sms.sealed : false),
    [rows, show] = useState(null),
    [busy, lock] = useState(false);
  const connect = (
    <Form
      label={sms ? "바꾼 정보로 다시 연결" : "연결하기"}
      submit={async (v) => {
        await call("admin/smsConnect", {
          center: c.id,
          user: v.user,
          pass: v.pass,
          passphrase: v.passphrase || "",
          plain,
          shared,
        });
        show(null);
        await refresh();
        alert("연결했습니다. [시험 문자 보내기]로 확인해 보세요.");
      }}
    >
      <Field
        title="사용자명 (앱 화면의 Username)"
        name="user"
        value={sms?.user}
        autoComplete="off"
        maxLength={100}
      />
      <Field
        title={
          "비밀번호 (앱 화면의 Password)" + (sms ? " · 비우면 그대로" : "")
        }
        name="pass"
        type="password"
        optional={!!sms}
        autoComplete="new-password"
        maxLength={200}
      />
      {!plain && (
        <Field
          title={
            "암호화 문구 (앱 Settings의 Passphrase와 같게, 8자 이상)" +
            (sms?.sealed ? " · 비우면 그대로" : "")
          }
          name="passphrase"
          type="password"
          optional={!!sms?.sealed}
          minLength={8}
          pattern="[!-~]{8,200}"
          placeholder="영문·숫자·기호 (한글·띄어쓰기 불가)"
          maxLength={200}
          autoComplete="new-password"
        />
      )}
      <label>
        <input
          type="checkbox"
          checked={plain}
          onChange={(e) => setPlain(e.target.checked)}
        />{" "}
        암호화하지 않기 (전화번호와 문자 내용이 SMSGate 서버를 그대로
        지나갑니다)
      </label>
    </Form>
  );
  return (
    <>
      <p role="status">
        {sms
          ? on
            ? "연결됨 · " + (sms.device || "휴대폰")
            : "연결 확인 필요 · " +
              (sms.error ||
                (sms.seen
                  ? "휴대폰이 " + at(sms.seen) + " 이후 접속하지 않았습니다."
                  : "휴대폰 상태를 확인하는 중입니다."))
          : "아직 연결된 휴대폰이 없습니다."}
      </p>
      {!sms && (
        <ol>
          <li>
            회사 번호 안드로이드폰에 <b>SMSGate</b> 앱을 설치하고 문자·전화
            권한을 허용합니다.
          </li>
          <li>
            앱에서 <b>Cloud server</b>를 켜고 <b>Offline</b> 단추를 눌러{" "}
            <b>Online</b>으로 바꿉니다.
          </li>
          <li>
            앱 화면에 나온 사용자명과 비밀번호를 아래에 입력하고 연결합니다.
          </li>
        </ol>
      )}
      {sms ? (
        <>
          <div className="actions">
            <button
              disabled={busy}
              onClick={async () => {
                lock(true);
                try {
                  show(
                    (await call("admin/smsCheck", { center: c.id, shared }))
                      .rows,
                  );
                  await refresh();
                } catch (e) {
                  alert(e.message);
                } finally {
                  lock(false);
                }
              }}
            >
              {busy ? "점검 중…" : "연결 점검"}
            </button>
            <button
              className="ghost"
              onClick={() =>
                confirm(
                  shared
                    ? "전체 공통 휴대폰을 해제할까요? 전용 휴대폰이 없는 모든 센터의 문자가 다시 연결할 때까지 나가지 않습니다."
                    : "이 센터의 전용 휴대폰을 해제할까요? 전체 공통 휴대폰이 있으면 그 번호로 보내고, 없으면 문자가 나가지 않습니다.",
                ) && run("disconnect", { shared })
              }
            >
              연결 해제
            </button>
          </div>
          {rows && (
            <ul>
              {rows.map((r) => (
                <li key={r.text}>
                  <b>{r.ok ? "정상" : "확인 필요"}</b> · {r.text}
                </li>
              ))}
            </ul>
          )}
          {!idle && (
            <Form
              label="시험 문자 보내기"
              submit={(v) =>
                run(
                  "smsTest",
                  { phone: v.phone.replace(/\D/g, "") },
                  "시험 문자를 보냈습니다. 결과는 문자함에서 확인하세요.",
                )
              }
            >
              <Field
                title="시험 문자를 받을 번호"
                name="phone"
                inputMode="tel"
                placeholder="010-0000-0000"
              />
            </Form>
          )}
          <Form
            label="발송 속도 저장"
            submit={(v) =>
              run(
                "smsLimits",
                { minute: Number(v.minute), day: Number(v.day), shared },
                "저장했습니다.",
              )
            }
          >
            <Field
              title="1분에 최대 몇 건"
              name="minute"
              type="number"
              min={1}
              max={60}
              value={sms.quota.most.minute}
            />
            <Field
              title="24시간에 최대 몇 건"
              name="day"
              type="number"
              min={1}
              max={2000}
              value={sms.quota.most.day}
            />
            <small>
              {shared &&
                "이 휴대폰을 쓰는 모든 센터를 합친 건수입니다. 지금 24시간 " +
                  sms.quota.daily +
                  "건을 보냈습니다. "}
              인증번호는 휴대폰에서 다른 문자보다 먼저 나갑니다. 통신사 요금제의
              하루 문자 한도를 넘지 않게 정하세요.
            </small>
          </Form>
          <details>
            <summary>
              최근 휴대폰 신호 {sms.log?.length || 0}건
              {sms.last ? " · 마지막 답장 " + at(sms.last) : ""}
            </summary>
            {sms.log?.map((x, i) => (
              <p key={i}>
                {at(x.at)} · {events[x.event] || x.event} ·{" "}
                {results[x.result] || x.result}
              </p>
            ))}
          </details>
          <details>
            <summary>연결 정보 바꾸기</summary>
            {connect}
          </details>
        </>
      ) : (
        connect
      )}
      <details>
        <summary>휴대폰에서 꼭 확인할 것</summary>
        <ul>
          <li>충전기를 꽂아 두고, SMSGate를 배터리 최적화에서 제외합니다.</li>
          <li>
            채팅+(RCS)를 끕니다. 채팅+로 온 답장은 어떤 앱도 읽을 수 없습니다.
          </li>
          <li>문자·전화 권한을 모두 허용합니다.</li>
        </ul>
      </details>
    </>
  );
}
