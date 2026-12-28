import React, { useState } from "react";
import { day } from "./domain.js";
import { experience, jobKey, jobsOf, jobText, levels } from "./skills.js";
import { stats, reserved } from "./staffing.js";
import { wishes, eligible, requirements } from "./suitability.js";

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

function Level({ value, name, title, first }) {
  return (
    <label>
      {title}
      <select name={name} defaultValue={value || 0}>
        {levels.map((x, i) => (
          <option key={x} value={i}>
            {(!i && first) || x}
          </option>
        ))}
      </select>
    </label>
  );
}

export function summaryLabel(w) {
  const p = w.profile;
  return [
    p?.skill ? "기본 숙련도 " + levels[p.skill] : null,
    w.preference &&
      (w.preference === "미확인"
        ? "재근무 의사 미확인"
        : "재근무 " + w.preference),
    p?.hold?.until >= day() &&
      "배정 제한 " + p.hold.from + " ~ " + p.hold.until,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function History({ c, w, compact = false, jobless = false }) {
  const row = stats(c.shifts).workers.find((r) => r.id === w.id);
  const n = row ? row.present + row.absent : 0;
  const rate = (count) => Math.round((count * 1000) / n) / 10 + "%";
  const jobs = jobsOf(w, experience(c.shifts).get(w.id));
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
      {!jobless && jobs.length > 0 && (
        <dl aria-label="직무별 경험">
          {jobs.map((x) => (
            <div key={x.job}>
              <dt>{x.job}</dt>
              <dd>
                {[
                  levels[x.level],
                  x.count ? x.count + "회" : "근무 기록 없음",
                  x.minutes > 0 && Math.round(x.minutes / 60) + "시간",
                  x.last && "최근 " + x.last,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </dd>
            </div>
          ))}
        </dl>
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
  // Every job this person has done or is rated for, plus ones added here.
  const [jobs, rate] = useState(() =>
    jobsOf(base, experience(c.shifts).get(base.id)).map((x) => ({
      ...x,
      level: p.skills?.find((q) => jobKey(q.job) === jobKey(x.job))?.level || 0,
    })),
  );
  const names = [...new Set(c.shifts.map((s) => s.site))].sort();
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
      skills: jobs
        .filter((x) => x.level)
        .map((x) => ({ job: x.job.trim(), level: x.level })),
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
      <History c={c} w={w} jobless />
      {confirmed.map((s) => (
        <p key={s.id}>
          {s.date} · {s.site} · 확정
          {!eligible(w, s) && " · 배정 요건 재검토 필요"}
        </p>
      ))}
      <Form submit={submit} label="근무 정보 저장">
        <h3>직무별 숙련도</h3>
        <small>
          근무 횟수와 시간은 근태에서 자동으로 셉니다. 등급은 일하는 것을 보고
          정하세요. 후보 추천 순서와 근무조의 최소 숙련도에 쓰입니다.
        </small>
        {jobs.map((x, i) => {
          const change = (patch) =>
            rate(jobs.map((q, j) => (i === j ? { ...q, ...patch } : q)));
          return (
            <div className="two" key={i}>
              {x.added ? (
                <label>
                  현장·직무
                  <input
                    required
                    list="jobNames"
                    maxLength={100}
                    value={x.job}
                    onChange={(e) => change({ job: e.target.value })}
                  />
                </label>
              ) : (
                <p>
                  <strong>{x.job}</strong>
                  <br />
                  <small>
                    {x.count
                      ? jobText({ ...x, job: "", level: 0 }) +
                        " · 최근 " +
                        x.last
                      : "근무 기록 없음"}
                  </small>
                </p>
              )}
              <label>
                {(x.job || "새 직무") + " 등급"}
                <select
                  value={x.level}
                  onChange={(e) => change({ level: +e.target.value })}
                >
                  {levels.map((q, j) => (
                    <option key={q} value={j}>
                      {j ? q : "기본 숙련도 따름"}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          );
        })}
        <datalist id="jobNames">
          {names.map((x) => (
            <option value={x} key={x} />
          ))}
        </datalist>
        <button
          type="button"
          className="ghost"
          disabled={jobs.length >= 50}
          onClick={() =>
            rate([...jobs, { job: "", level: 1, count: 0, added: true }])
          }
        >
          다른 직무 추가
        </button>
        <div className="two">
          <Level value={p.skill} name="skill" title="기본 숙련도" />
          <Preference value={base.preference} />
        </div>
        <small>
          비희망 선택 시 신규 추천과 출근 요청에서 제외합니다. 본인 의사를
          확인한 뒤 변경하세요.
        </small>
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
            {x.reason} · 재근무 {x.preference} · 기본{" "}
            {levels[x.profile?.skill || 0]}
            {(x.profile?.skills || []).map(
              (q) => " · " + q.job + " " + levels[q.level],
            )}
          </p>
          {x.profile?.hold && (
            <p>
              {x.profile.hold.from} ~ {x.profile.hold.until} ·{" "}
              {x.profile.hold.reason}
            </p>
          )}
        </details>
      ))}
    </>
  );
}

export function Criteria({ c, s, run, Form, Field }) {
  const [base] = useState(s.criteria || {});
  return (
    <Form
      label="배정 요건 저장"
      submit={(v) =>
        run("criteria", {
          shift: s.id,
          version: base.version || 0,
          minimum: +v.minimum,
          hazard: v.hazard === "on",
        })
      }
    >
      <h3>
        {s.date} · {s.site}
      </h3>
      <Level
        title={"최소 숙련도 · " + s.site}
        name="minimum"
        value={base.minimum}
        first="제한 없음"
      />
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
