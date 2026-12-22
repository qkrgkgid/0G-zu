import React, { useState } from "react";
import { day } from "./domain.js";
import { stats, reserved } from "./staffing.js";
import { levels, wishes, eligible, requirements } from "./suitability.js";

export function Preference({ value }) {
  return (
    <label>
      이 센터 재근무 희망 여부
      <select name="preference" defaultValue={value || wishes[0]}>
        {wishes.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}

function Level({ value, name, title }) {
  return (
    <label>
      {title}
      <select name={name} defaultValue={value || 0}>
        {levels.map((x, i) => (
          <option key={x} value={i}>
            {!i && name === "minimum" ? "제한 없음" : x}
          </option>
        ))}
      </select>
    </label>
  );
}

export function expiry(until) {
  if (!until) return "기한 없음";
  return (
    until + (until < day() ? " 만료" : until <= day(30) ? " 만료 임박" : "")
  );
}

export function summaryLabel(w) {
  const p = w.profile;
  return [
    p?.skill ? levels[p.skill] : null,
    w.preference &&
      (w.preference === "미확인"
        ? "재근무 의사 미확인"
        : "재근무 " + w.preference),
    p?.hold?.until >= day() &&
      "배정 제한 " + p.hold.from + " ~ " + p.hold.until,
    ...(p?.certificates || []).map(
      (x) => x.name + " (" + expiry(x.until) + ")",
    ),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function History({ c, w, compact = false }) {
  const row = stats(c.shifts).workers.find((r) => r.id === w.id);
  const n = row ? row.present + row.absent : 0;
  const rate = (count) => Math.round((count * 1000) / n) / 10 + "%";
  const sites = new Map();
  for (const s of c.shifts)
    if (
      s.people.some(
        (a) => a.id === w.id && a.status === "확정" && !a.absent && a.actual,
      )
    )
      sites.set(s.site, (sites.get(s.site) || 0) + 1);
  return (
    <>
      {n ? (
        <p>
          출근율 {rate(row.present)} ({row.present}건) · 결근율{" "}
          {rate(row.absent)} ({row.absent}건) · 지각 {row.late}건
        </p>
      ) : (
        <p>기록된 근태가 없습니다.</p>
      )}
      <small>
        출근 또는 결근이 기록된 근무조 기준입니다. 미입력과 취소는 제외합니다.
      </small>
      {sites.size > 0 && (
        <p>
          실근무 ·{" "}
          {[...sites]
            .map(([site, count]) => site + " " + count + "회")
            .join(" · ")}
        </p>
      )}
      {!compact && n > 0 && (
        <details>
          <summary>근태 이력 {n}건</summary>
          {row.history
            .filter((h) => !h.labels.includes("미입력"))
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((h, i) => (
              <p key={i}>
                {h.date} · {h.site} · {h.labels.join(" · ")}
              </p>
            ))}
        </details>
      )}
    </>
  );
}

export function Profile({ c, w, run, Form, Field }) {
  const [base] = useState(w);
  const p = base.profile || {};
  const [hold, toggle] = useState(!!p.hold && p.hold.until >= day());
  const [certs, set] = useState(p.certificates || []);
  const version = base.profileLog?.length || 0;
  const stale = version !== (w.profileLog?.length || 0);
  const confirmed = c.shifts.filter(
    (s) =>
      s.date >= day() &&
      s.people.some((a) => a.id === w.id && a.status === "확정" && !a.absent),
  );
  function submit(v) {
    if (stale) throw Error("정보가 변경되었습니다. 창을 다시 열어 주세요.");
    const profile = {
      skill: +v.skill,
      certificates: certs.map((x) => ({ name: x.name.trim(), until: x.until })),
      hold: hold
        ? { from: v.from, until: v.until, reason: v.holdReason }
        : null,
    };
    const next = { profile, preference: v.preference };
    const pending = c.shifts.filter(
      (s) =>
        s.people.some((a) => a.id === w.id && a.status === "요청") &&
        !eligible(next, s),
    );
    if (
      pending.length &&
      !confirm(
        "요건에 맞지 않는 응답 대기 요청 " +
          pending.length +
          "건과 이전 링크가 만료됩니다. 저장할까요?",
      )
    )
      return;
    return run(
      "profile",
      { worker: w.id, version, ...next, reason: v.reason },
      "근무 정보를 저장했습니다. 기존 확정 근무는 유지됩니다.",
    );
  }
  return (
    <>
      <h3>
        {c.name} · {w.name} · {w.phone.slice(-4)}
      </h3>
      <History c={c} w={w} />
      {confirmed.map((s) => (
        <p key={s.id}>
          {s.date} · {s.site} · 확정
          {!eligible(w, s) && " · 배정 요건 재검토 필요"}
        </p>
      ))}
      <Form submit={submit} label="근무 정보 저장">
        <div className="two">
          <Level value={p.skill} name="skill" title="센터 숙련도" />
          <Preference value={base.preference} />
        </div>
        <small>
          비희망 선택 시 신규 추천과 출근 요청에서 제외합니다. 본인 의사를
          확인한 뒤 변경하세요.
        </small>
        <h3>확인한 자격증</h3>
        <small>
          기존 기재 내용 · {w.license || "없음"}. 증빙 확인 후 등록하세요.
          유효기간이 없는 자격만 만료일을 비워 두세요.
        </small>
        {certs.map((x, i) => {
          const change = (patch) =>
            set(
              certs.map((item, j) => (i === j ? { ...item, ...patch } : item)),
            );
          return (
            <div key={i}>
              <div className="two">
                <label>
                  자격증명
                  <input
                    required
                    maxLength={100}
                    value={x.name}
                    onChange={(e) => change({ name: e.target.value })}
                  />
                </label>
                <label>
                  만료일
                  <input
                    type="date"
                    value={x.until}
                    onChange={(e) => change({ until: e.target.value })}
                  />
                </label>
              </div>
              <small>{expiry(x.until)}</small>
              <button
                type="button"
                className="ghost"
                onClick={() => set(certs.filter((_, j) => j !== i))}
              >
                자격증 삭제
              </button>
            </div>
          );
        })}
        <button
          type="button"
          className="ghost"
          disabled={certs.length >= 20}
          onClick={() => set([...certs, { name: "", until: "" }])}
        >
          자격증 추가
        </button>
        <label>
          <input
            type="checkbox"
            checked={hold}
            onChange={(e) => toggle(e.target.checked)}
          />{" "}
          기간 지정 배정 제한
        </label>
        {hold && (
          <>
            <div className="two">
              <Field
                name="from"
                type="date"
                title="제한 시작일"
                value={p.hold?.from || day()}
              />
              <Field
                name="until"
                type="date"
                title="제한 종료일"
                min={day()}
                value={p.hold?.until || day()}
              />
            </div>
            <Field
              name="holdReason"
              title="제한 사유"
              maxLength={100}
              value={p.hold?.reason}
              placeholder="예) 현장 안전교육 이수 확인 대기"
            />
          </>
        )}
        <Field
          name="reason"
          title="변경 사유"
          maxLength={100}
          placeholder="민감한 개인정보는 입력하지 마세요"
        />
        {stale && <strong>다른 변경이 있습니다. 창을 다시 열어 주세요.</strong>}
      </Form>
      <h3>변경 이력</h3>
      {[...(w.profileLog || [])].reverse().map((x, i) => (
        <details key={i}>
          <summary>
            {new Date(x.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}{" "}
            · {x.actor}
          </summary>
          <p>
            {x.reason} · 재근무 {x.preference} · {levels[x.profile?.skill || 0]}
          </p>
          {x.profile?.hold && (
            <p>
              {x.profile.hold.from} ~ {x.profile.hold.until} ·{" "}
              {x.profile.hold.reason}
            </p>
          )}
          {x.profile?.certificates.map((t) => (
            <p key={t.name}>
              {t.name} · {expiry(t.until)}
            </p>
          ))}
        </details>
      ))}
    </>
  );
}

export function Criteria({ c, s, run, Form, Field }) {
  const [base] = useState(s.criteria || {});
  const names = [
    ...new Set(
      c.workers.flatMap(
        (w) => w.profile?.certificates.map((x) => x.name) || [],
      ),
    ),
  ];
  return (
    <Form
      label="배정 요건 저장"
      submit={(v) =>
        run("criteria", {
          shift: s.id,
          version: base.version || 0,
          minimum: +v.minimum,
          certificate: v.certificate,
          hazard: v.hazard === "on",
        })
      }
    >
      <h3>
        {s.date} · {s.site}
      </h3>
      <Level title="최소 숙련도" name="minimum" value={base.minimum} />
      <Field
        title="필수 자격증 (선택)"
        name="certificate"
        value={base.certificate}
        list="certNames"
        maxLength={100}
        optional
      />
      <datalist id="certNames">
        {names.map((x) => (
          <option value={x} key={x} />
        ))}
      </datalist>
      <small>
        확인된 자격증 이름이 정확히 일치하고 근무 종료까지 유효해야 합니다. 배정
        전 설정하세요.
      </small>
      <label>
        <input type="checkbox" name="hazard" defaultChecked={!!base.hazard} />{" "}
        위험·유해 업무 · 18세 미만 배정 금지 (근로기준법 제65조: 높은 곳,
        중량물, 유해물질, 위험 기계 등)
      </label>
    </Form>
  );
}

export function CriteriaSummary({ s, c, action, dispatch }) {
  const review =
    !dispatch &&
    s.people.some(
      (a) =>
        a.status === "확정" &&
        !a.absent &&
        !a.actual &&
        !eligible(
          c.workers.find((w) => w.id === a.id),
          s,
        ),
    );
  return (
    <>
      <small>{requirements(s)}</small>
      {review && <strong>확정자 배정 요건 재검토 필요</strong>}
      {!dispatch && s.count > 0 && !s.people.some(reserved) && (
        <button
          className="ghost"
          onClick={() => action("배정 요건", { shift: s.id })}
        >
          배정 요건
        </button>
      )}
    </>
  );
}
