import { inspectContract } from "./inspection.js";
import { Inspection, PayInspection } from "./inspection.jsx";
import { Security, Registration, ChangePassword } from "./management.jsx";
import {
  MessageCenter,
  Templates,
  SurveyBatch,
  Compose,
} from "./messaging.jsx";
import {
  Criteria,
  CriteriaSummary,
  Profile,
  Preference,
  summaryLabel,
} from "./profile.jsx";
import { SalesDialog } from "./sales.jsx";
import { price } from "./sales.js";
import { Finance, Transfer, Statutory, reviewData } from "./finance.jsx";
import { Revision } from "./roster.jsx";
import { Overview } from "./overview.jsx";
import { trial, Trial } from "./trial.jsx";
import { staffing, bounds } from "./onsite.js";
import { Checks, Scanner, Display } from "./onsite.jsx";
import { RepeatShift } from "./repeat.jsx";
import { ShiftPlan } from "./presets.jsx";
import { lastTerms, bulkRows } from "./repeat.js";
import { BulkWork, bulkKinds } from "./bulkwork.jsx";
import { kst, Trend, History } from "./operations.jsx";
import {
  Board,
  HoursForm,
  Timesheet,
  AttendanceRules,
  MyTimes,
} from "./attendance.jsx";
import { experience, jobsOf, jobText } from "./skills.js";
import { rulesOf, statusText } from "./attendance.js";
import {
  Bulk,
  workbook,
  Schedule,
  Candidates,
  Statistics,
} from "./staffing.jsx";
import { customHours, willing, vacancies } from "./staffing.js";
import { breakdown, weekInfo, summary, indexWeeks } from "./payroll.js";
import React, { useState as state, useEffect as effect } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  ShieldCheck,
  KeyRound,
  Building2,
  Users,
  CalendarDays,
  MessageSquareText,
  Wallet,
  LogOut,
  Plus,
  Smartphone,
  ChevronRight,
  ChevronLeft,
  ClipboardCheck,
  Settings2,
  Download,
  Clock3,
  BookOpen,
  ListChecks,
  Ellipsis,
} from "lucide-react";
import { Today } from "./today.jsx";
import { Manual } from "./manual.jsx";
import "./manual.css";
import { PaperEditor } from "./paper-editor.jsx";
import { ContractSheet, sheetData } from "./contract-sheet.js";
import "./contract-sheet.css";
import { day, won, wageLabel, fullLabels, insuranceLabels } from "./domain.js";
import "./web.css";
import { PersonnelCard, identityLabel } from "./personnel.jsx";
import { eligibilityLabel, isMinor } from "./suitability.js";
import {
  Agreements,
  Signature,
  Differences,
  lateUnsigned,
} from "./agreements.jsx";

const pages = [
  "근무 배정",
  "직원",
  "근태·정산",
  "문자함",
  "센터 설정",
  "전체 총괄",
  "보안 관리",
  "전자계약",
  "사용 설명서",
  "오늘 할 일",
];
const icons = [
  CalendarDays,
  Users,
  Wallet,
  MessageSquareText,
  Settings2,
  LayoutDashboard,
  ShieldCheck,
  ClipboardCheck,
  BookOpen,
  ListChecks,
];
const dateLabel = (d) =>
  new Date(d).toLocaleDateString("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "short",
    timeZone: "Asia/Seoul",
  });
async function call(path, data) {
  const res = await fetch(
    "/" + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  const result = await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}
function Form({ submit, children, label = "저장", className = "" }) {
  const [busy, set] = state(false);
  return (
    <form
      className={className}
      onSubmit={async (e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.currentTarget));
        set(true);
        try {
          await submit(data);
        } catch (err) {
          alert(err.message);
        } finally {
          set(false);
        }
      }}
    >
      {children}
      <button disabled={busy}>{busy ? "처리 중…" : label}</button>
    </form>
  );
}
// Center contract defaults: filled into each new shift's contract terms.
function ContractDefaults({ c, run }) {
  const d = c.contractDefaults || {},
    f = d.fields || {},
    forms = c.contractForms || [];
  const groups = [
    [
      "계약 당사자",
      ["employer", "signer", "representative", "address", "contact"],
    ],
    ["근무와 지급", ["place", "task", "bonus", "payday", "method"]],
    ["휴일·휴가", ["leave", "annual"]],
    ["사회보험", Object.keys(insuranceLabels)],
  ];
  const titles = {
    ...fullLabels,
    employer: "실제 고용 사업주",
    signer: "승인 권한자 성명",
  };
  return (
    <section key={c.id + (d.version || 0)}>
      <h2>계약 기본 정보</h2>
      <p>
        근무조를 등록할 때 계약 조건에 자동으로 채워집니다. 비워 둔 칸은 그때
        입력합니다. 기본 양식을 고르면 양식 내용이 우선합니다.
      </p>
      <Form
        label="계약 기본 정보 저장"
        submit={(v) =>
          run(
            "contractDefaults",
            {
              version: d.version || 0,
              defaultForm: v.defaultForm,
              fields: Object.fromEntries(
                Object.keys(titles).map((k) => [k, (v[k] || "").trim()]),
              ),
            },
            "저장했습니다. 새로 등록하는 근무조부터 적용됩니다.",
          )
        }
      >
        <label>
          기본 계약 양식
          <select name="defaultForm" defaultValue={d.defaultForm || ""}>
            <option value="">사용 안 함 · 아래 기본 정보 사용</option>
            {forms.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} · 제{x.version}판
              </option>
            ))}
          </select>
        </label>
        {groups.map(([title, keys]) => (
          <fieldset key={title} className="defaults-group">
            <legend>{title}</legend>
            <div className="two">
              {keys.map((k) => (
                <Field
                  key={k}
                  name={k}
                  title={titles[k]}
                  value={f[k] || ""}
                  maxLength={240}
                  optional
                />
              ))}
            </div>
          </fieldset>
        ))}
        {d.by && (
          <small>
            최근 수정 · {d.by} · {new Date(d.at).toLocaleString("ko-KR")}
          </small>
        )}
      </Form>
    </section>
  );
}

// Owner: people registered at other centers who can be added to this one.
function OtherCenterWorkers({ data, c, centerName, run }) {
  const [q, setQ] = state("");
  const here = new Set(c.workers.map((w) => w.id));
  const others = [
    ...new Map(
      data.centers
        .flatMap((x) => x.workers)
        .filter((w) => !here.has(w.id))
        .map((w) => [w.id, w]),
    ).values(),
  ];
  if (!others.length) return null;
  const needle = q.trim().replace(/[- ]/g, "");
  const found = needle
    ? others.filter((w) =>
        [w.name, w.phone].some((x) => x?.replace(/[- ]/g, "").includes(needle)),
      )
    : [];
  return (
    <details className="other-workers">
      <summary>다른 센터 직원 불러오기 · {others.length}명</summary>
      <p>
        다른 센터에 이미 등록된 사람을 이 센터 명단에 추가합니다. 새로 등록하지
        않으므로 인사카드·근로 적격·급여 계좌를 다시 입력할 필요가 없습니다.
      </p>
      <input
        type="search"
        aria-label="다른 센터 직원 검색"
        placeholder="이름 또는 전화번호"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {needle && !found.length && <p>찾는 직원이 없습니다.</p>}
      {found.slice(0, 20).map((w) => (
        <div className="line" key={w.id}>
          <span>
            {w.name} · {w.phone}
            <small>{(w.centers || []).map(centerName).join(", ")}</small>
          </span>
          <button
            className="ghost"
            onClick={() =>
              run(
                "linkWorker",
                { worker: w.id },
                w.name + "님을 이 센터 명단에 추가했습니다.",
              )
            }
          >
            이 센터에 추가
          </button>
        </div>
      ))}
    </details>
  );
}
function Field({
  title,
  name,
  type = "text",
  value = "",
  optional = false,
  ...rest
}) {
  return (
    <label>
      {title}
      <input
        name={name}
        type={type}
        required={!optional}
        defaultValue={value}
        {...rest}
      />
    </label>
  );
}
const Brand = () => (
  <h2>
    <span className="logo">
      <Building2 size={23} />
    </span>
    일터
  </h2>
);
function Box({ title, children, close }) {
  effect(() => {
    const key = (e) => e.key === "Escape" && close();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [close]);
  return (
    <div className="veil">
      <section role="dialog">
        <header>
          <h2>{title}</h2>
          <button className="ghost" onClick={close}>
            닫기
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
function Days({ days, submit, preference, version }) {
  const [picked, change] = state(days);
  const dates = Array.from({ length: 14 }, (_, i) => day(i));
  const count = dates.filter((d) => willing(picked[d])).length;
  function fill(value) {
    change(Object.fromEntries(dates.map((d) => [d, value])));
  }
  return (
    <Form
      submit={({ preference: choice }) => {
        const days = Object.fromEntries(
          dates.map((d) => [d, picked[d] || "미정"]),
        );
        if (Object.values(days).some((v) => v.includes("-") && !customHours(v)))
          throw Error("시작·종료 시각을 다르게 입력하세요.");
        return submit({ days, preference: choice, version });
      }}
      label="희망일 저장"
    >
      <small>
        주간은 06~18시 전 시작, 야간은 그 외 시간입니다. 모두 가능하면 가능을
        선택하세요. 시간 지정은 해당 날짜에 시작해 종료까지 가능한 근무만
        포함합니다. 종료가 더 이르면 다음 날입니다.
      </small>
      <div className="actions">
        <b aria-live="polite">가능 {count}일 / 14일</b>
        <button type="button" className="ghost" onClick={() => fill("가능")}>
          모두 가능
        </button>
        <button type="button" className="ghost" onClick={() => change(days)}>
          변경 취소
        </button>
      </div>
      <div className="days">
        {dates.map((d) => {
          const value = picked[d] || "미정",
            timed = value.includes("-");
          const [start, end] = value.split("-");
          return (
            <div key={d}>
              <label>
                {dateLabel(d)}
                <select
                  name={d}
                  value={timed ? "시간 지정" : value}
                  onChange={(e) =>
                    change({
                      ...picked,
                      [d]:
                        e.target.value === "시간 지정"
                          ? "09:00-18:00"
                          : e.target.value,
                    })
                  }
                >
                  <option>미정</option>
                  <option>가능</option>
                  <option>주간</option>
                  <option>야간</option>
                  <option>불가</option>
                  <option>시간 지정</option>
                </select>
              </label>
              {timed && (
                <div className="time-choice">
                  <label>
                    시작
                    <input
                      required
                      type="time"
                      value={start}
                      onChange={(e) =>
                        change({ ...picked, [d]: e.target.value + "-" + end })
                      }
                    />
                  </label>
                  <label>
                    종료 {end && start && end < start ? "(다음 날)" : ""}
                    <input
                      required
                      type="time"
                      value={end}
                      onChange={(e) =>
                        change({ ...picked, [d]: start + "-" + e.target.value })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="ghost"
                    disabled={!customHours(value)}
                    onClick={() =>
                      confirm("미정인 날짜에만 이 시간을 복사할까요?") &&
                      change({
                        ...picked,
                        ...Object.fromEntries(
                          dates
                            .filter((x) => !picked[x] || picked[x] === "미정")
                            .map((x) => [x, value]),
                        ),
                      })
                    }
                  >
                    미정일에 복사
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {preference && (
        <>
          <Preference value={preference} />
          <small>
            비희망을 선택하면 응답 대기 요청이 만료되고 새 출근 요청을 받지
            않습니다. 확정 근무는 유지됩니다.
          </small>
        </>
      )}
    </Form>
  );
}
function Hours({ s = {} }) {
  return (
    <>
      <div className="two">
        <Field
          title="출근"
          type="time"
          name="start"
          value={s.start || "09:00"}
        />
        <Field title="퇴근" type="time" name="end" value={s.end || "18:00"} />
      </div>
      <Field
        title="무급 휴게 구간 · 여러 구간은 쉼표로 구분"
        name="breaks"
        optional
        value={s.breaks ?? "12:00-13:00"}
        placeholder="12:00-13:00"
      />
    </>
  );
}
function Rates({ r }) {
  const [wage, setWage] = state(r.wage || "hourly");
  const [inclusive, setInclusive] = state(!!r.inclusive);
  return (
    <>
      <fieldset className="wage-kind">
        <legend>임금 형태</legend>
        {[
          ["hourly", "시급"],
          ["daily", "일급"],
        ].map(([k, v]) => (
          <label key={k}>
            <input
              type="radio"
              name="wage"
              value={k}
              checked={wage === k}
              onChange={() => setWage(k)}
            />{" "}
            {v}
          </label>
        ))}
      </fieldset>
      {wage === "daily" && (
        <>
          <label>
            <input
              type="checkbox"
              name="inclusive"
              checked={inclusive}
              onChange={(e) => setInclusive(e.target.checked)}
            />{" "}
            일급에 예정된 연장·야간·휴일 가산 포함
          </label>
          <p className="hint">
            {inclusive
              ? "일급을 기본급과 예정된 연장·야간·휴일 가산으로 나눠 계약서에 표시합니다. 시간급은 일급 ÷ (8시간 + 연장 × 1.5 + 야간 × 0.5 …)로 환산해 최저임금을 확인하고, 예정보다 더 일한 시간은 별도로 지급합니다. 고정 야간수당은 쓰지 않습니다."
              : "일급은 소정근로시간(출퇴근 시각에서 무급 휴게 제외, 하루 8시간 이내)을 모두 근무할 때의 금액입니다. 시간급으로 환산해 최저임금을 확인하고, 조퇴·지각은 비례 차감, 초과·야간·휴일 가산은 시간급 기준으로 더합니다."}
          </p>
        </>
      )}
      <div className="two">
        {Object.entries({
          ...(wage === "daily" ? { daily: "일급" } : { hourly: "기준 시급" }),
          meal: "식대",
          transport: "교통비",
          allowance: "기타수당",
          ...(wage === "daily" && inclusive ? {} : { fixed: "고정 야간수당" }),
        }).map(([name, title]) => (
          <Field
            key={name}
            type="number"
            min={["hourly", "daily"].includes(name) ? 1 : 0}
            title={title + " (원)"}
            name={name}
            value={r[name] ?? 0}
          />
        ))}
      </div>
      <label>
        <input type="checkbox" defaultChecked={r.premium} name="premium" /> 일
        8시간 초과·야간 각 50% 가산
      </label>
    </>
  );
}
const asRates = (b) => ({
  ...b,
  wage: b.wage === "daily" ? "daily" : "hourly",
  hourly: b.wage === "daily" ? 0 : +b.hourly,
  daily: b.wage === "daily" ? +b.daily : 0,
  inclusive: b.wage === "daily" && !!b.inclusive,
  meal: +b.meal,
  transport: +b.transport,
  allowance: +b.allowance,
  holiday: !!b.holiday,
  fixed: +b.fixed || 0,
  premium: !!b.premium,
});
function RatePicker({ center, preset }) {
  const [index, select] = state(0);
  const options = [
    ...(preset ? [{ rate: preset, title: "양식 저장 단가" }] : []),
    { rate: center.rate, title: "현재 기본 단가" },
    ...(center.rateHistory || []),
  ];
  return (
    <>
      <label>
        단가표
        <select value={index} onChange={(e) => select(+e.target.value)}>
          {options.map(({ rate, at, title }, i) => (
            <option key={i} value={i}>
              {title || new Date(at).toLocaleString("ko-KR") + " 이전"} ·{" "}
              {wageLabel(rate)}
            </option>
          ))}
        </select>
      </label>
      <Rates key={index} r={options[index].rate} />
      <label>
        <input
          type="checkbox"
          name="holiday"
          defaultChecked={preset?.holiday}
        />
        휴일 근무조 · 가산 적용 시 8시간 이내 50%, 초과분 100%
      </label>
    </>
  );
}

// Who is on the shift, readable without opening a dialog.
function People({ s, person }) {
  const rank = { 확정: 0, 요청: 1 };
  const list = s.people
    .filter((a) => a.status in rank)
    .sort((a, b) => rank[a.status] - rank[b.status]);
  const refused = s.people.filter((a) => a.status === "거절").length;
  if (!list.length && !refused && !s.standby?.length)
    return <small>아직 요청한 사람이 없습니다.</small>;
  return (
    <div className="shift-people">
      {list.map((a) => (
        <span
          key={a.id}
          className={
            a.absent ? "absent" : a.status === "확정" ? "sure" : "asked"
          }
        >
          {person(a.id)?.name}
          <small>
            {a.absent
              ? "결근"
              : a.withdrawal
                ? "취소 요청"
                : a.status === "확정"
                  ? a.checkin
                    ? "출근 " + a.checkin
                    : "확정"
                  : "답변 대기"}
          </small>
        </span>
      ))}
      {(refused > 0 || s.standby?.length > 0) && (
        <small>
          {[
            refused > 0 && "거절 " + refused + "명",
            s.standby?.length > 0 && "예비 " + s.standby.length + "명",
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
      )}
    </div>
  );
}

function ShiftEditor({ c, date, run, registered, manage, formId }) {
  const [layout, setLayout] = state(null);
  const dirty = !!layout?.edited;
  const forms = c.contractForms || [];
  // No saved center defaults yet: start from the last registered shift.
  const saved = Object.values(c.contractDefaults?.fields || {}).some(Boolean);
  const [previous] = state(() => (saved ? null : lastTerms(c.shifts)));
  const defaults = previous
    ? { ...c.contractDefaults, fields: previous }
    : c.contractDefaults || {};
  const startForm =
    formId ||
    (forms.some((f) => f.id === defaults.defaultForm)
      ? defaults.defaultForm
      : "");
  const standard = c.contractTemplate?.auto
    ? c.contractTemplate
    : c.autoTemplate;
  // Contract terms stay folded when they come from a form or center defaults.
  const [expanded, expand] = state(
    !startForm && !Object.values(defaults.fields || {}).some(Boolean),
  );
  const [selected, selectForm] = state(startForm);
  const [preset, setPreset] = state(null);
  const [loaded, load] = state(null);
  const [name, rename] = state("");
  const [serial, remount] = state(0);
  function apply(initial = false) {
    const f = forms.find((x) => x.id === (initial ? startForm : selected));
    if (
      !f ||
      (!initial &&
        !confirm("근무일과 인원은 유지하고 나머지 입력값을 양식으로 바꿀까요?"))
    )
      return;
    const form = ref.current;
    for (const [k, v] of Object.entries({ ...f.fields, ...f.fields.clauses })) {
      const el = form.elements.namedItem(k);
      if (el && el.type !== "checkbox") el.value = v;
    }
    setPreset(f.fields);
    remount((n) => n + 1);
    load({ ...f });
    setLayout(f.layout || null);
    rename(f.name);
    approve(false);
  }
  async function saveForm(mode) {
    const remove = mode === "remove",
      fresh = mode === "new";
    if (busy || (!fresh && !loaded)) return;
    if (!remove && !name.trim()) return alert("양식 이름을 입력하세요.");
    if (!remove) {
      for (const el of ref.current.querySelectorAll(
        ".editor-fields input, .editor-fields textarea",
      )) {
        if (!["date", "count"].includes(el.name) && !el.reportValidity())
          return;
      }
    }
    if (
      !remove &&
      layout &&
      ["worker", "mark"].some((k) => !layout.slots.some((s) => s.kind === k))
    )
      return alert("근로자 성명과 손서명을 모두 배치하세요.");
    const fields = values(Object.fromEntries(new FormData(ref.current)));
    delete fields.layout;
    const message = remove
      ? "‘" + loaded.name + "’ 양식을 삭제할까요? 기존 계약은 유지됩니다."
      : (fresh ? "새 양식으로 등록" : "‘" + loaded.name + "’ 양식을 수정") +
        "할까요? 이 센터의 관리자가 사용할 수 있습니다.";
    if (!confirm(message)) return;
    lock(true);
    try {
      const result = await run(
        remove ? "removeForm" : "saveForm",
        {
          formId: fresh ? undefined : loaded.id,
          version: fresh ? 0 : loaded.version,
          approved: true,
          ...(remove
            ? {}
            : {
                name,
                fields,
                layout: layout
                  ? {
                      slots: layout.slots,
                      pages: layout.pages,
                      source: layout.id,
                    }
                  : undefined,
              }),
        },
        remove
          ? "양식을 삭제했습니다."
          : "양식만 저장했습니다. 근무조는 생성되지 않았습니다.",
      );
      if (result) {
        const key = remove ? "" : result.formId;
        selectForm(key);
        setLayout(result.layout || null);
        load(
          remove
            ? null
            : {
                id: key,
                version: fresh ? 1 : loaded.version + 1,
                name: name.trim(),
                layout: result.layout,
                fields,
              },
        );
        if (remove) rename("");
        approve(false);
      }
    } finally {
      lock(false);
    }
  }
  const [report, inspect] = state(null);
  const [preview, setPreview] = state(null);
  const [approval, approve] = state(false);
  const [busy, lock] = state(false);
  const [error, warn] = state("");
  function values(v) {
    const trimmed = Object.fromEntries(
      Object.entries(v).map(([key, val]) => [key, val.trim()]),
    );
    const t =
      standard &&
      standard.employer === trimmed.employer &&
      standard.signer === trimmed.signer
        ? standard
        : null;
    return {
      ...asRates(trimmed),
      ...(t ? { contractTemplate: t, templateVersion: t.version } : {}),
      layout: layout || undefined,
      formId: loaded?.id,
      formVersion: loaded?.version,
      operator: trimmed.operator || trimmed.employer,
      count: +v.count,
      clauses: Object.fromEntries(
        Object.keys(fullLabels).map((key) => [key, trimmed[key]]),
      ),
      conditions: trimmed.conditions || "별도 추가 조건 없음",
    };
  }
  const ref = React.useRef(null);
  function update() {
    const form = ref.current;
    if (!form) return;
    const s = values(Object.fromEntries(new FormData(form)));
    inspect(inspectContract(s));
    const empty = "작성 전";
    try {
      const sheet = sheetData({
        ...s,
        site: s.site || empty,
        employer: s.employer || empty,
        signer: s.signer || empty,
        clauses: Object.fromEntries(
          Object.entries(s.clauses).map(([k, v]) => [k, v || empty]),
        ),
      });
      setPreview(sheet);
      warn("");
    } catch (e) {
      warn(e.message);
      setPreview(null);
    }
  }
  effect(() => {
    approve(false);
    update();
  }, [layout, loaded]);
  effect(() => {
    if (startForm) apply(true);
    else {
      for (const [k, v] of Object.entries(defaults.fields || {})) {
        const el = ref.current.elements.namedItem(k);
        if (v && el && el.type !== "checkbox") el.value = v;
      }
      update();
    }
  }, []);
  return (
    <form
      className="shift-editor"
      ref={ref}
      onChange={(e) => {
        if (e.target.name === "approve") return;
        approve(false);
        requestAnimationFrame(update);
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (dirty) return alert("파일과 배치를 먼저 양식으로 저장하세요.");
        const s = values(Object.fromEntries(new FormData(e.currentTarget)));
        if (inspectContract(s).errors.length) {
          update();
          approve(false);
          return;
        }
        if (
          !approval ||
          !preview ||
          JSON.stringify(sheetData(s)) !== JSON.stringify(preview)
        ) {
          update();
          approve(false);
          alert("미리보기 내용을 확인한 후 다시 승인하세요.");
          return;
        }
        if (busy) return;
        lock(true);
        try {
          const r = await run("shift", s);
          if (r) registered(r.id, s.date);
        } finally {
          lock(false);
        }
      }}
    >
      <div className="editor-fields">
        <button
          type="button"
          className="ghost mobile-jump"
          onClick={() =>
            ref.current.querySelector(".editor-preview").scrollIntoView()
          }
        >
          계약서 미리보기로 이동 ↓
        </button>
        <div className="form-library">
          <strong>센터 계약 양식 · {forms.length}개</strong>
          {forms.length > 0 && (
            <>
              <label>
                등록 양식
                <select
                  value={selected}
                  onChange={(e) => selectForm(e.target.value)}
                >
                  <option value="">양식 선택</option>
                  {forms.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} · 제{f.version}판
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="ghost"
                type="button"
                disabled={!selected || busy}
                onClick={() => apply()}
              >
                선택한 양식 불러오기
              </button>
            </>
          )}
          {loaded && (
            <small>
              현재 편집 중 · {loaded.name} 제{loaded.version}판
            </small>
          )}
          {manage && (
            <details className="form-manage">
              <summary>양식 만들기·수정 (총괄)</summary>
              <small>
                아래 계약 내용을 입력한 뒤 양식으로 저장하세요.
                근무일·인원·서명·직인은 제외됩니다. 근로자 개인정보는 입력하지
                마세요.
              </small>
              <PaperEditor
                key={serial}
                layout={layout}
                busy={busy}
                lock={lock}
                change={(v) => setLayout(v ? { ...v, edited: true } : null)}
              />
              {dirty && (
                <small role="status">
                  파일 배치 후 양식 등록 또는 수정을 눌러 저장하세요.
                </small>
              )}
              <label>
                양식 이름
                <input
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                  maxLength={50}
                  placeholder="예) 동탄 야간 분류조"
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => saveForm("new")}
              >
                새 양식으로 등록
              </button>
              {loaded && (
                <div className="actions">
                  <button
                    className="ghost"
                    type="button"
                    disabled={busy}
                    onClick={() => saveForm("edit")}
                  >
                    편집 중인 양식 수정
                  </button>
                  <button
                    className="ghost"
                    type="button"
                    disabled={busy}
                    onClick={() => saveForm("remove")}
                  >
                    양식 삭제
                  </button>
                </div>
              )}
            </details>
          )}
          <small>
            1회 근무용입니다. 저장한 단가와 보험 적용 여부는 계약마다 다시
            확인하세요.
          </small>
        </div>
        <h3>1. 근무조</h3>
        <div className="two">
          <Field name="date" type="date" title="근무일" value={date} />
          <Field
            name="count"
            title="필요 인원"
            type="number"
            min="1"
            max="500"
            value={1}
          />
        </div>
        <Field
          name="site"
          title="현장 이름"
          placeholder="예) 동탄 물류센터 1동"
        />
        <Field
          name="operator"
          title="운영사 (생략 시 사업주)"
          list="clients"
          optional
        />
        <datalist id="clients">
          {c.clients?.map((x) => (
            <option key={x.id} value={x.name} />
          ))}
        </datalist>
        <Hours />
        <details
          className="contract-terms"
          open={expanded}
          onToggle={(e) => expand(e.currentTarget.open)}
        >
          <summary>
            2. 계약 조건 ·{" "}
            {loaded
              ? "‘" + loaded.name + "’ 양식 적용"
              : Object.values(defaults.fields || {}).some(Boolean)
                ? previous
                  ? "지난 근무조 내용 적용"
                  : "센터 기본 정보 적용"
                : "직접 입력"}{" "}
            · 펼쳐서 확인·수정
          </summary>
          <small>
            일용직은 근무일마다 근로계약을 새로 맺습니다. 아래 조건은 이
            근무조에 배정된 근로자의 계약서가 됩니다. 센터 설정의 계약 기본
            정보나 기본 양식이 자동으로 채워집니다.
          </small>
          <div className="two">
            <Field name="employer" title="실제 고용 사업주" />
            <Field name="signer" title="승인 권한자 성명" />
          </div>
          {["representative", "address", "contact"].map((key) => (
            <Field
              key={key}
              name={key}
              title={fullLabels[key]}
              maxLength={240}
            />
          ))}
          <Field
            name="place"
            title="근무 장소"
            maxLength={240}
            placeholder="주소와 집합 위치"
          />
          <Field
            name="task"
            title="담당 업무"
            maxLength={240}
            placeholder="예) 상품 분류 및 포장"
          />
          <h3>임금</h3>
          <RatePicker key={serial} center={c} preset={preset} />
          <Field
            name="bonus"
            title={fullLabels.bonus}
            maxLength={240}
            placeholder="없으면 ‘없음’ 입력 · 별도 지급분은 정산 시 확인"
          />
          <h3>지급 조건과 휴일</h3>
          <Field
            name="payday"
            title="임금 지급일"
            maxLength={240}
            placeholder="예) 근무일 다음 영업일"
          />
          <Field
            name="method"
            title="지급 방법"
            maxLength={240}
            placeholder="예) 본인 명의 계좌 입금"
          />
          <Field
            name="leave"
            title={fullLabels.leave}
            maxLength={240}
            placeholder="사업장 적용 기준 입력"
          />
          <label>
            연차 유급휴가
            <input
              name="annual"
              required
              maxLength={240}
              placeholder="예) 근로기준법에 따른 연차 유급휴가 부여"
            />
          </label>
          <h3>사회보험과 추가 조건</h3>
          <small>
            근로자별 가입 요건을 확인하고 적용 여부 또는 적용 기준을 적으세요.
          </small>
          <div className="two">
            {Object.entries(insuranceLabels).map(([key, title]) => (
              <Field
                key={key}
                name={key}
                title={title}
                maxLength={240}
                placeholder="적용 또는 미적용 사유"
              />
            ))}
          </div>
          <label>
            추가 조건 (선택)
            <textarea name="conditions" maxLength={1000} />
          </label>
        </details>
        {standard && (
          <p className="hint">
            사업주·승인 권한자가 ‘{standard.employer} · {standard.signer}’이면
            총괄이 등록한 표준 특약 제{standard.version}판이 자동으로 붙습니다.
          </p>
        )}
      </div>
      <div className="editor-preview">
        <strong>3. 계약서 미리보기</strong>
        <small>
          근로자 성명은 배정 후 표시됩니다. 저장해도 문자는 발송되지 않습니다.
        </small>
        <Inspection report={report} />
        <div className="preview-page">
          {preview ? (
            <ContractSheet sheet={preview} stage="작성 중 · 미서명" />
          ) : (
            <p role="alert">{error}</p>
          )}
        </div>
        <button
          type="button"
          className="ghost mobile-jump"
          onClick={() => ref.current.scrollIntoView()}
        >
          입력란으로 이동 ↑
        </button>
        <label>
          <input
            type="checkbox"
            name="approve"
            required
            checked={approval}
            onChange={(e) => approve(e.target.checked)}
          />
          권한자로서 계약 내용을 검토하고 승인합니다.
        </label>
        <button
          disabled={!preview || busy || !!report?.errors.length || dirty}
          onClick={() => {
            // Required terms may sit in the folded section.
            if (!ref.current.checkValidity()) expand(true);
          }}
        >
          {busy ? "저장 중…" : "근무조 등록하기"}
        </button>
      </div>
    </form>
  );
}

// 임금명세서 교부 기록: worker's own view counts first, then a staff
// download handed over in person.
function slipLabel(slip) {
  const date = (t) =>
    new Date(t + 32400000).toISOString().slice(5, 10).replace("-", ".");
  if (slip?.viewed) return "명세서 근로자 열람 " + date(slip.viewed);
  if (slip?.issued) return "명세서 출력 " + date(slip.issued.at);
  if (slip?.sent) return "명세서 문자 발송 " + date(slip.sent.at) + " · 미열람";
  return "명세서 미교부";
}

function PayButton({ path = "admin", params }) {
  return (
    <button
      className="ghost"
      onClick={async () => {
        try {
          const r = await fetch("/" + path + "/payslip", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(params),
          });
          if (!r.ok) throw Error((await r.json()).error);
          const a = document.createElement("a");
          a.href = URL.createObjectURL(await r.blob());
          a.download = "pay-" + params.shift.slice(-8) + ".pdf";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        } catch (e) {
          alert(e.message);
        }
      }}
    >
      <Download />
      임금명세서 PDF
    </button>
  );
}

function PayReview({ c, s, a, run }) {
  const week = weekInfo(c, s, a.id);
  const previous = a.review || {};
  const params = {
    shift: s.id,
    worker: a.id,
    revision: a.changes?.length || 0,
  };
  return (
    <>
      {a.actual && <PayInspection s={s} a={a} />}
      <pre>{breakdown(s, a)}</pre>
      <p>
        {week.start} 시작 주 · 배정 기준 {week.scheduled}분 · 실제 {week.actual}
        분 · 미입력 {week.missing}건
      </p>
      {a.needsReview && (
        <p role="alert">
          정산 검토 후 근태가 수정되었습니다. 다시 확인해 저장하세요.
        </p>
      )}
      {week.assigned ? (
        <strong>다른 근무에 주휴 반영됨</strong>
      ) : (
        <strong>
          {week.scheduled >= 900
            ? "주휴 우선 검토"
            : "주 평균 15시간 충족 여부 별도 확인"}
        </strong>
      )}
      {!a.closed && (
        <Form
          label="정산 수정 저장"
          submit={(v) =>
            run("adjust", {
              ...params,
              ...reviewData(v),
            })
          }
        >
          <small>
            주 5일제 기준 추정입니다. 같은 사업주의 다른 센터 근무와 근로관계
            지속 여부도 확인하세요.
          </small>
          <Field
            type="number"
            title="최근 4주 또는 근무기간의 주 평균 소정근로시간 (분)"
            name="average"
            min="0"
            max="10080"
            value={previous.average ?? 0}
          />
          <label>
            <input
              type="checkbox"
              name="eligible"
              disabled={week.assigned || !!week.missing}
              defaultChecked={previous.eligible}
            />
            개근 및 대상 요건 확인 후 주휴 반영
          </label>
          <div className="two">
            <Field
              name="adjustment"
              title="조정액 (±원)"
              type="number"
              value={previous.adjustment ?? 0}
            />
            <Field
              name="deduction"
              title="공제액 (원)"
              min="0"
              type="number"
              value={previous.deduction ?? 0}
            />
          </div>
          <Field
            title="공제 항목별 금액"
            name="detail"
            optional
            value={previous.detail || ""}
          />
          <Statutory a={a} s={s} />
          <Field title="수정 사유" name="reason" maxLength={100} />
        </Form>
      )}
      <h3>정산 이력</h3>
      {a.changes?.map((item, i) => (
        <p key={i}>
          {new Date(item.at).toLocaleString("ko-KR")} · {item.actor} ·{" "}
          {item.reason}
          {item.actual &&
            " · " +
              item.actual.start +
              "~" +
              item.actual.end +
              " 휴게 " +
              (item.actual.breaks || "없음")}
          <br />
          {won(item.before?.net ?? item.before?.total ?? 0)} →{" "}
          {won(item.after.net)}
        </p>
      ))}
      {a.closed && <PayButton params={{ center: c.id, ...params }} />}
      {a.paid && (
        <p>
          {a.paid.date} · {a.paid.actor} 지급 확인
        </p>
      )}
    </>
  );
}

function PdfButton({ doc, path, params, after }) {
  if (!doc.id) return <small>이전 버전의 서명 기록 · PDF 원본 없음</small>;
  return (
    <button
      className="ghost"
      onClick={async () => {
        try {
          const r = await fetch("/" + path + "/document", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...params, document: doc.id }),
          });
          if (!r.ok) throw Error((await r.json()).error);
          const file = await r.blob();
          const a = document.createElement("a");
          a.href = URL.createObjectURL(file);
          a.download = "contract-" + doc.id + ".pdf";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 60000);
          if (after) await after();
        } catch (err) {
          alert(err.message);
        }
      }}
    >
      <Download />제{doc.version}판 PDF 저장
    </button>
  );
}

function ContractRecord({ doc, paper, current = false, ...props }) {
  return (
    <article>
      <h3>서명본 · 제{doc.version || 1}판</h3>
      {doc.sheet ? (
        <>
          <ContractSheet
            sheet={doc.sheet}
            stage={"서명 완료 · 제" + doc.version + "판"}
            evidence={doc.evidence}
          />
          <small>손서명과 직인은 아래 PDF 원본에서 확인하세요.</small>
        </>
      ) : (
        <pre>{doc.text}</pre>
      )}
      {doc.pdfHash && (
        <details>
          <summary>검증 정보</summary>
          <pre>
            본문 SHA-256 {doc.digest}
            {"\n"}PDF SHA-256 {doc.pdfHash}
          </pre>
        </details>
      )}
      <PdfButton doc={doc} {...props} />
      {doc.paperRequested && (
        <p>
          종이 교부 요청일 ·{" "}
          {new Date(doc.paperRequested).toLocaleString("ko-KR")}
        </p>
      )}
      {doc.paperDelivered ? (
        <p>
          종이 교부 기록 ·{" "}
          {new Date(doc.paperDelivered).toLocaleString("ko-KR")}
        </p>
      ) : (
        doc.id &&
        (current || doc.paperRequested) &&
        paper &&
        (props.path === "admin" ? (
          <button
            className="ghost"
            onClick={() =>
              confirm(
                "제" +
                  doc.version +
                  "판 서명본을 인쇄해 근로자 본인에게 직접 전달했습니까? 담당자와 현재 시각이 기록됩니다.",
              ) && paper(doc)
            }
          >
            제{doc.version}판 종이 교부 기록
          </button>
        ) : (
          !doc.paperRequested && (
            <button
              className="ghost"
              onClick={() =>
                confirm(
                  "센터에 제" + doc.version + "판 종이 사본을 요청할까요?",
                ) && paper(doc)
              }
            >
              종이 사본 요청
            </button>
          )
        ))
      )}

      {doc.received && (
        <p>수령 확인 완료 · {new Date(doc.received).toLocaleString("ko-KR")}</p>
      )}
    </article>
  );
}
function Archive({ entry, ...props }) {
  return (
    <>
      <ContractRecord current doc={entry.contract} {...props} />
      {entry.previous?.map((doc) => (
        <details key={doc.digest}>
          <summary>이전 계약 · 제{doc.version || 1}판</summary>
          <ContractRecord doc={doc} {...props} />
        </details>
      ))}
    </>
  );
}

// Hyphenated display only. Stored numbers keep the 11-digit form.
const phoneLabel = (phone) =>
  typeof phone === "string" && /^010[0-9*]{8}$/.test(phone)
    ? phone.slice(0, 3) + "-" + phone.slice(3, 7) + "-" + phone.slice(7)
    : phone;
const workerFilters = {
  all: ["전체", () => true],
  identity: ["대면 본인확인 전", (w) => identityLabel(w) !== "대면 확인 완료"],
  eligibility: ["나이·국적 확인 전", (w) => !w.eligibility],
  available: [
    "선택일 출근 가능",
    (w, date) => !!w.days[date] && !["미정", "불가"].includes(w.days[date]),
  ],
  retention: ["보관기한 경과", (w) => !!w.retainUntil && w.retainUntil < day()],
};

// Shows the authenticator field only while the second factor is required.
function Login({ refresh }) {
  const [otp, setOtp] = state(true);
  effect(() => {
    fetch("/login/policy")
      .then((r) => r.json())
      .then((x) => setOtp(x.otp !== false))
      .catch(() => {});
  }, []);
  return (
    <Form
      submit={async (v) => {
        await call("login", v);
        await refresh();
      }}
      label="로그인"
    >
      <Field title="계정" name="name" autoComplete="username" />
      {otp && (
        <Field
          title="인증 앱 번호"
          name="code"
          inputMode="numeric"
          pattern="[0-9]{6}"
          autoComplete="one-time-code"
        />
      )}
      <Field
        title="관리자 비밀번호"
        name="password"
        type="password"
        autoComplete="current-password"
      />
    </Form>
  );
}

// Set by any click, key, touch or scroll; read by the admin auto refresh.
let touched = false;
for (const type of ["pointerdown", "keydown", "wheel", "touchstart", "scroll"])
  addEventListener(type, () => (touched = true), {
    passive: true,
    capture: true,
  });

function Admin() {
  const [monthly, monthMode] = state(false);
  const [help, setHelp] = state(false);
  const [data, set] = state(),
    [selected, go] = state(9),
    [menu, openMenu] = state(false),
    [center, choose] = state(""),
    [modal, open] = state(),
    [date, pick] = state(day()),
    [query, search] = state(""),
    [roster, filterRoster] = state("all"),
    [shown, showMore] = state({ key: "", count: 50 }),
    [todoOnly, onlyTodo] = state(false),
    [moneyOpen, openMoney] = state(null),
    [pin, show] = state("");
  async function refresh() {
    try {
      // Tell the server the person used the screen since the last refresh,
      // so reading and clicking around also keeps them signed in.
      const active = touched;
      touched = false;
      set(await call("admin/state" + (active ? "?active=1" : "")));
    } catch {
      open(null);
      show("");
      search("");
      choose("");
      go(9);
      set(null);
    }
  }
  effect(() => {
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, []);
  async function run(op, values = {}, message = "") {
    try {
      const r = await call("admin/" + op, { center: c?.id, ...values });
      if (trial && op === "logout") {
        location.replace("/");
        return;
      }
      if (r.key) {
        choose(r.key);
        show("");
      }
      if (r.code) show(r.code);
      if (op === "disconnect" || op === "block") show("");
      if (
        ![
          "standby",
          "verifyIdentity",
          "eligibility",
          "saveBank",
          "removeBank",
          "saveResident",
          "removeResident",
          "saveForm",
          "removeForm",
          "savePreset",
          "removePreset",
        ].includes(op)
      )
        open(null);
      await refresh();
      if (r.linked)
        alert(
          "다른 센터에 같은 이름·번호로 등록된 직원이 있어 새로 만들지 않고 이 센터에도 연결했습니다. 인사카드, 근로 적격, 급여 계좌 정보를 함께 씁니다." +
            (r.skipped
              ? "\n\n방금 입력한 주민등록번호와 계좌는 저장하지 않았습니다. 인사카드에서 확인하세요."
              : ""),
        );
      else if (message) alert(message);
      return ["saveForm", "shift", "copyShift", "createShifts"].includes(op)
        ? r
        : true;
    } catch (e) {
      alert(e.message);
    }
  }
  const c = data?.centers.find((i) => i.id === center) || data?.centers[0];
  const centerName = (id) =>
    data?.centers.find((x) => x.id === id)?.name || "다른 센터";
  // Owner only: the same person registered separately at another center
  // (before workers were shared). Same name and number, different record.
  const duplicates = (w) =>
    data?.owner
      ? data.centers
          .flatMap((x) =>
            x.workers
              .filter(
                (o) =>
                  o.id !== w.id && o.phone === w.phone && o.name === w.name,
              )
              .map((o) => ({ id: o.id, center: x.id })),
          )
          .filter((o, i, all) => all.findIndex((y) => y.id === o.id) === i)
      : [];
  const add = (
    <Form submit={(v) => run("center", v)} label="센터 만들기">
      <Field title="센터 이름" name="name" placeholder="예) 동탄 물류센터" />
    </Form>
  );
  if (data === undefined) return null;
  if (trial && !data)
    return (
      <main className="narrow">
        <section>
          관리자 세션이 만료되었습니다. 상단의 체험 초기화 버튼을 눌러 주세요.
        </section>
      </main>
    );
  if (!c && help)
    return <Manual role={data?.role} close={() => setHelp(false)} />;
  if (!c)
    return (
      <main className="narrow">
        <section>
          <Brand />
          <h1>{data ? "첫 센터 등록" : "관리자 로그인"}</h1>
          {data ? add : <Login refresh={refresh} />}
          {!data && <Registration call={call} Field={Field} Form={Form} />}
          <button className="ghost" onClick={() => setHelp(true)}>
            <BookOpen /> 사용 설명서
          </button>
        </section>
      </main>
    );
  const field = data.role === "field",
    payroll = data.role === "payroll",
    dispatch = data.role === "dispatch";
  const roleLabel = {
    field: "현장 담당",
    payroll: "급여 담당",
    dispatch: "배정 담당",
    manager: "센터장",
    owner: "총괄 관리자",
  }[data.role];
  const visible = data.owner
    ? [9, 5, 0, 1, 7, 2, 3, 4, 6, 8]
    : field
      ? [2, 8]
      : payroll
        ? [9, 2, 8]
        : dispatch
          ? [9, 0, 1, 3, 8]
          : [9, 0, 1, 7, 2, 3, 4, 8];
  const page = visible.includes(selected) ? selected : visible[0];
  // Phones show four menus and put the rest under 더보기.
  const mainNav =
    visible.length <= 5 ? visible : data.owner ? [9, 5, 0, 2] : [9, 0, 7, 2];
  const allCenters = page === 5 || page === 6 || (page === 9 && data.owner);
  function navigate(id, target, month = false) {
    choose(id);
    go(target);
    monthMode(month);
    search("");
    show("");
    open(null);
    openMenu(false);
    window.scrollTo(0, 0);
  }
  const title = (i) =>
    i === 2 && field
      ? "현장 근태"
      : i === 2 && payroll
        ? "급여 정산"
        : pages[i];
  const jobs = data.jobs.filter((j) => j.center === c.id);
  const { grace } = rulesOf(c);
  const needle = query.trim().toLowerCase().replace(/[- ]/g, "");
  const done = page === 1 ? experience(c.shifts) : new Map();
  const jobsFor = (w) => jobsOf(w, done.get(w.id));
  const matches =
    page === 1
      ? c.workers.filter((w) =>
          [w.name, w.phone, ...jobsFor(w).map((x) => x.job)].some((x) =>
            x?.toLowerCase().replace(/[- ]/g, "").includes(needle),
          ),
        )
      : [];
  const listed = matches.filter((w) =>
    (workerFilters[roster] || workerFilters.all)[1](w, date),
  );
  // Show the staff list 50 at a time; a new search, filter, date or center
  // starts from the top again.
  const listKey = [c?.id, query, roster, date].join("|"),
    pageSize = shown.key === listKey ? shown.count : 50;
  const pending = jobs.filter((j) => j.status === "queued");
  const period = monthly && !field && page === 2 ? date.slice(0, 7) : date;
  const shifts = c.shifts.filter((s) => s.date.startsWith(period));
  const totals = summary(shifts);
  const lookup = page === 2 && !field ? indexWeeks(c.shifts) : null;
  function weeklyLabel(s, a) {
    if (!lookup || !a.pay || a.closed) return;
    if (a.pay.weekly) return "주휴 반영";
    const info = lookup(s, a.id);
    return info.scheduled >= 900 && !info.assigned ? "주휴 검토" : null;
  }
  const total = shifts.reduce((n, s) => n + s.count, 0);
  const people = shifts.flatMap((s) => s.people);
  const confirmed = people.filter((a) => a.status === "확정" && !a.absent);
  const waiting = people.filter((a) => a.status === "요청").length;
  const online = Date.now() - c.seen < 30000;
  // 근태·정산 rows: what still needs a hand first, then the rest.
  const needsWork = (s, a) =>
    payroll
      ? !!a.pay && (!a.paid || a.needsReview)
      : !a.closed &&
        (a.needsReview || a.timeRequest || (!a.absent && !a.actual));
  const workAll = shifts.flatMap((s) =>
    s.people
      .filter((a) => a.status === "확정")
      .map((a) => ({ s, a, need: needsWork(s, a) })),
  );
  // Steps with two or more people waiting can be done in one go.
  const bulk =
    page === 2
      ? ["checkin", "attend", "close", "paid"]
          .filter((k) =>
            payroll
              ? k === "close" || k === "paid"
              : !field || k === "checkin" || k === "attend",
          )
          .map((k) => [
            k,
            bulkRows(workAll, k, data.now, (s) => bounds(s)[1]).map(
              ({ s, a }) => ({
                s,
                a,
                hold:
                  k === "close" && weeklyLabel(s, a) === "주휴 검토"
                    ? "주휴 검토 필요"
                    : "",
              }),
            ),
          ])
          .filter(([, items]) => items.length > 1)
      : [];
  const workTodo = workAll.filter((r) => r.need).length;
  const workRows = workAll
    .filter((r) => !todoOnly || r.need)
    .sort((x, y) => y.need - x.need);
  const w = c.workers.find((w) => w.id === modal?.worker);
  const s = c.shifts.find((s) => s.id === modal?.shift);
  const a = s?.people.find((a) => a.id === w?.id);
  const live = (s) => bounds(s)[1] > data.now;
  const person = (key) => c.workers.find((w) => w.id === key);
  const close = () => open(null);
  const action = (kind, props = {}) => open({ kind, ...props });
  // A new shift needs people next, so go straight to the candidates.
  const registered = (id, on) => {
    pick(on);
    go(0);
    action("출근 요청", { shift: id, fresh: true });
  };
  async function inspectWorker(worker, card = false) {
    try {
      await call("admin/inspect", { center: c.id, worker, card });
      action(card ? "인사카드" : "근무 정보", { worker });
    } catch (e) {
      alert(e.message);
    }
  }
  const line = (title, sub, buttons, key) => (
    <div className="line" key={key}>
      <div>
        <strong>{title}</strong>
        <small>{sub}</small>
      </div>
      <div className="actions">{buttons}</div>
    </div>
  );
  const newWorker = (
    <button onClick={() => action("직원 등록")}>
      <Plus />
      직원 등록
    </button>
  );
  // Step a day, or a month in the monthly view.
  const move = (n) => {
    const t = new Date(
      (period.length === 7 ? period + "-01" : date) + "T00:00:00Z",
    );
    if (period.length === 7) t.setUTCMonth(t.getUTCMonth() + n);
    else t.setUTCDate(t.getUTCDate() + n);
    pick(t.toISOString().slice(0, 10));
  };
  const unit = period.length === 7 ? "달" : "날";
  const dates = (
    <div className="actions date-nav">
      <button
        className="ghost"
        aria-label={"이전 " + unit}
        onClick={() => move(-1)}
      >
        <ChevronLeft />
      </button>
      <button
        className={date === day() ? "" : "ghost"}
        aria-pressed={date === day()}
        onClick={() => pick(day())}
      >
        오늘
      </button>
      <button
        className={date === day(1) ? "" : "ghost"}
        aria-pressed={date === day(1)}
        onClick={() => pick(day(1))}
      >
        내일
      </button>
      <button
        className="ghost"
        aria-label={"다음 " + unit}
        onClick={() => move(1)}
      >
        <ChevronRight />
      </button>
      <input
        aria-label="근무일"
        type="date"
        value={date}
        onChange={(e) => pick(e.target.value || day())}
      />
    </div>
  );
  const money = (
    <details
      className="money-summary"
      open={moneyOpen ?? payroll}
      onToggle={(e) => openMoney(e.currentTarget.open)}
    >
      <summary>
        <strong>금액 요약</strong>
        <span>
          세전 합계 {won(totals.gross)} · 지급 대기 {won(totals.unpaid)} · 지급
          완료 {won(totals.paid)}
        </span>
      </summary>
      <p>
        근무 시작일 기준입니다. 세전 합계는 세금·보험을 떼기 전, 나머지는 뗀 뒤
        실제로 줄 금액입니다. 주 연장과 주휴 자격은 별도 검토하세요. 확정 인원
        예상 합계 {won(confirmed.reduce((n, x) => n + (x.pay?.total || 0), 0))}
      </p>
      <div className="stats">
        {[
          ["세전 합계", totals.gross],
          ["마감 전", totals.draft],
          ["지급 대기", totals.unpaid],
          ["지급 완료", totals.paid],
        ].map(([key, value]) => (
          <div key={key}>
            {key}
            <h3>{won(value)}</h3>
          </div>
        ))}
      </div>
      {data.owner && (
        <Finance
          centers={data.centers}
          c={c}
          period={period}
          shifts={shifts}
          action={action}
          trial={trial}
        />
      )}
    </details>
  );
  function renderPage() {
    if (page === 8) return <Manual role={data.role} />;
    if (page === 9)
      return (
        <Today
          data={data}
          pages={visible}
          roleLabel={roleLabel}
          dateLabel={dateLabel}
          go={(t) => {
            navigate(t.center, t.page, !!t.monthly);
            if (t.date) pick(t.date);
            if (t.modal) action(t.modal.kind, { shift: t.modal.shift });
          }}
        />
      );
    if (page === 7)
      return (
        <Agreements
          key={c.id}
          c={c}
          owner={data.owner}
          Form={Form}
          Box={Box}
          action={action}
          run={run}
          trial={trial}
        />
      );
    if (page === 6 && data.owner)
      return (
        <Security
          refresh={refresh}
          data={data}
          call={call}
          Field={Field}
          Form={Form}
          Box={Box}
          trial={trial}
        />
      );
    if (page === 5 && data.owner)
      return (
        <Overview
          trial={trial}
          data={data}
          date={date}
          pick={pick}
          open={navigate}
          review={(id, shift) => {
            choose(id);
            show("");
            search("");
            action("출근 요청", { shift });
          }}
        />
      );
    return (
      <main key={c.id}>
        <header>
          <div>
            <small>
              {c.name} &nbsp; / &nbsp; {roleLabel}
            </small>
            <h1>{title(page)}</h1>
          </div>
          {page === 0 && !dispatch ? (
            <div className="actions">
              <button
                className="ghost"
                onClick={() => action("운영사 TO 엑셀")}
              >
                운영사 TO 엑셀
              </button>
              <button
                className={c.shifts.length ? "ghost" : ""}
                onClick={() => action("근무조 등록")}
              >
                <Plus />
                근무조 등록
              </button>
              {c.shifts.length > 0 && (
                <button onClick={() => action("2주 근무표")}>
                  <CalendarDays />
                  2주 근무표
                </button>
              )}
            </div>
          ) : page === 1 ? (
            <div className="actions">
              <button className="ghost" onClick={() => action("직원 엑셀")}>
                직원 엑셀
              </button>
              {newWorker}
            </div>
          ) : page === 2 && data.owner && !trial ? (
            <button onClick={() => action("엑셀 다운로드")}>
              <Download />
              엑셀
            </button>
          ) : page === 4 && data.owner ? (
            <button onClick={() => action("센터 추가")}>센터 추가</button>
          ) : null}
        </header>
        {(page === 0 || page === 2) && (
          <header>
            <h2>{period.length === 7 ? period : dateLabel(date)}</h2>
            {field ? (
              <div className="actions">
                <button className="ghost" onClick={() => pick(day(-1))}>
                  어제 야간
                </button>
                <button className="ghost" onClick={() => pick(day())}>
                  오늘
                </button>
              </div>
            ) : (
              dates
            )}
          </header>
        )}
        {page === 0 && (
          <>
            <div className="stats">
              {[
                ["필요 인원", total],
                ["출근 확정", confirmed.length],
                ["응답 대기", waiting],
                ["추가 요청 가능", staffing(shifts, data.now).open],
              ].map(([label, n]) => (
                <div key={label}>
                  {label}
                  <b>
                    {n}
                    <em>명</em>
                  </b>
                </div>
              ))}
            </div>
            <div className="roster-list">
              <div>
                <header>
                  <h3>
                    현장별 배정 <em>{shifts.length}</em>
                  </h3>
                </header>
                {shifts.length === 0 && (
                  <section className="empty">
                    <CalendarDays size={36} />
                    <h3>등록한 근무조가 없습니다</h3>
                    <p>현장과 인원을 입력하고 출근을 요청하세요.</p>
                    {dispatch ? (
                      <small>
                        센터장이 근무조를 등록하면 배정할 수 있습니다.
                      </small>
                    ) : (
                      <button
                        className="ghost"
                        onClick={() => action("근무조 등록")}
                      >
                        {c.shifts.length ? "새 근무조 등록" : "첫 근무조 등록"}
                      </button>
                    )}
                    {!dispatch && c.shifts.length > 0 && (
                      <button onClick={() => action("2주 근무표")}>
                        2주 근무표로 만들기
                      </button>
                    )}
                  </section>
                )}
                {shifts.map((s) => {
                  const n = s.people.filter(
                    (a) => a.status === "확정" && !a.absent,
                  ).length;
                  return (
                    <section key={s.id}>
                      <header>
                        <h2>
                          {s.operator && s.operator + " · "}
                          {s.site}
                        </h2>
                        <span>
                          {n} / {s.count}명 확정
                        </span>
                      </header>
                      <small>
                        {s.start} – {s.end}
                        {!dispatch && <> · {wageLabel(s)}</>}
                      </small>
                      <CriteriaSummary
                        c={c}
                        s={s}
                        action={action}
                        dispatch={dispatch}
                      />
                      <progress max={s.count || 1} value={n} />
                      <People s={s} person={person} />
                      {s.count === 0 && <small>전체 취소</small>}
                      <div className="actions">
                        <button
                          className={vacancies(s) > 0 && live(s) ? "" : "ghost"}
                          onClick={() => action("출근 요청", { shift: s.id })}
                        >
                          {vacancies(s) > 0 && live(s)
                            ? "후보자에게 요청 · " + vacancies(s) + "명 더"
                            : "후보자 및 응답 보기"}
                          <ChevronRight />
                        </button>
                        {!dispatch && (
                          <button
                            className="ghost"
                            onClick={() => action("배정 변경", { shift: s.id })}
                          >
                            배정 변경
                            {s.people.some((a) => a.withdrawal) &&
                              " · 취소 요청 " +
                                s.people.filter((a) => a.withdrawal).length +
                                "건"}
                          </button>
                        )}
                        {!dispatch && s.count > 0 && (
                          <button
                            className="ghost"
                            onClick={() =>
                              action("출근 알림 예약", {
                                shift: s.id,
                                previous: s.notifyAt ?? null,
                              })
                            }
                          >
                            {s.notifyAt
                              ? "알림 예약 · " +
                                kst(s.notifyAt).replace("T", " ")
                              : "출근 알림 예약"}
                          </button>
                        )}
                        {!dispatch && (
                          <button
                            className="ghost"
                            onClick={() => action("근무 복사", { from: s.id })}
                          >
                            다른 날에 복사
                          </button>
                        )}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          </>
        )}
        {page === 1 && (
          <section>
            <Schedule
              c={c}
              edit={(worker) => action("희망일 입력", { worker })}
            />
            <input
              type="search"
              aria-label="직원 검색"
              placeholder="이름, 전화번호, 직무 검색"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <div className="chips" role="group" aria-label="직원 상태">
              {Object.entries(workerFilters)
                .filter(([key]) => key !== "retention" || data.owner)
                .filter(([key]) => !dispatch || key === "all")
                .map(([key, [label, test]]) => (
                  <button
                    key={key}
                    className={roster === key ? "" : "ghost"}
                    aria-pressed={roster === key}
                    onClick={() => filterRoster(key)}
                  >
                    {label} {c.workers.filter((w) => test(w, date)).length}
                  </button>
                ))}
            </div>
            <p>
              등록 인원 {c.workers.length}명 · {dateLabel(date)} 희망 일정 기준
              {(query || roster !== "all") && (
                <>
                  {" "}
                  · <span role="status">표시 {listed.length}명</span>{" "}
                  <button
                    className="link"
                    onClick={() => {
                      search("");
                      filterRoster("all");
                    }}
                  >
                    조건 초기화
                  </button>
                </>
              )}
            </p>
            {data.owner && !trial && (
              <OtherCenterWorkers
                data={data}
                c={c}
                centerName={centerName}
                run={run}
              />
            )}
            {!listed.length && (
              <p className="empty-note">조건에 맞는 직원이 없습니다.</p>
            )}
            {listed.slice(0, pageSize).map((w) => {
              // Red only for what blocks work; a check simply not done yet
              // is a quiet note in the second line.
              const e = w.eligibility,
                identity = identityLabel(w),
                stay =
                  e?.nation === "foreign" &&
                  (!e.permit || !e.until || e.until < day()),
                pending = dispatch
                  ? []
                  : [
                      identity === "대면 미확인" && "대면 본인확인",
                      !e && !isMinor(w) && "나이·국적",
                    ].filter(Boolean);
              const flags = [
                !dispatch && identity === "대면 재확인 필요" && (
                  <em key="id" className="flag warn">
                    대면 재확인 필요 · 계약 링크 발급 불가
                  </em>
                ),
                !dispatch && !e && isMinor(w) && (
                  <em key="ok" className="flag warn">
                    연소자 · 나이·보호자 동의 확인 전 배정 불가
                  </em>
                ),
                !dispatch && stay && (
                  <em key="stay" className="flag warn">
                    외국인 · 체류자격·기간 확인 필요
                  </em>
                ),
                !dispatch &&
                  e &&
                  !stay &&
                  eligibilityLabel(w) !== "근로 적격 확인" && (
                    <em key="ok" className="flag">
                      {eligibilityLabel(w)}
                    </em>
                  ),
                w.profile?.hold && w.profile.hold.until >= day() && (
                  <em key="hold" className="flag warn">
                    배정 제한 ~{w.profile.hold.until}
                  </em>
                ),
                data.owner && w.retainUntil && w.retainUntil < day() && (
                  <em key="ret" className="flag warn">
                    보관기한 경과
                  </em>
                ),
                w.centers?.length > 1 && (
                  <em key="centers" className="flag">
                    {data.owner
                      ? "함께 등록 · " +
                        w.centers
                          .filter((id) => id !== c.id)
                          .map(centerName)
                          .join(", ")
                      : "다른 센터 " + (w.centers.length - 1) + "곳에도 등록"}
                  </em>
                ),
                duplicates(w).length > 0 && (
                  <em key="dup" className="flag warn">
                    다른 센터에 같은 사람 별도 등록 · 합치기 필요
                  </em>
                ),
              ].filter(Boolean);
              return (
                <div className="line worker-line" key={w.id}>
                  <div>
                    <strong>
                      {w.name}
                      <span className="day-chip">{w.days[date] || "미정"}</span>
                    </strong>
                    <small>
                      {[
                        phoneLabel(w.phone),
                        jobsFor(w).slice(0, 3).map(jobText).join(", "),
                        summaryLabel(w),
                        w.memo,
                        data.owner && w.retainUntil && "보관 " + w.retainUntil,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                    {pending.length > 0 && (
                      <small className="pending-check">
                        확인 전 · {pending.join(", ")}
                      </small>
                    )}
                    {flags.length > 0 && <div className="flags">{flags}</div>}
                  </div>
                  <div className="actions">
                    {dispatch ? (
                      <button
                        onClick={() => action("희망일 입력", { worker: w.id })}
                      >
                        희망일
                      </button>
                    ) : (
                      <button onClick={() => inspectWorker(w.id, true)}>
                        인사카드
                      </button>
                    )}
                    <details className="more">
                      <summary aria-label={w.name + " 추가 작업"}>
                        더보기
                      </summary>
                      <div
                        role="menu"
                        onClick={(e) =>
                          (e.currentTarget.parentElement.open = false)
                        }
                      >
                        {!dispatch && (
                          <button
                            role="menuitem"
                            className="ghost"
                            onClick={() =>
                              action("희망일 입력", { worker: w.id })
                            }
                          >
                            희망일 입력
                          </button>
                        )}
                        <button
                          role="menuitem"
                          className="ghost"
                          onClick={() =>
                            confirm(
                              w.name +
                                " 님에게 희망일 조사 문자를 보낼까요? 발송폰 대기열에 추가됩니다.",
                            ) &&
                            run(
                              "survey",
                              { worker: w.id },
                              "희망일 조사 문자를 대기열에 추가했습니다.",
                            )
                          }
                        >
                          희망일 조사 문자
                        </button>
                        {!dispatch && (
                          <>
                            <button
                              role="menuitem"
                              className="ghost"
                              onClick={() => inspectWorker(w.id)}
                            >
                              근무 정보
                            </button>
                            <button
                              role="menuitem"
                              className="ghost"
                              onClick={() =>
                                action("직원 수정", {
                                  worker: w.id,
                                  revision: w.revision || 0,
                                })
                              }
                            >
                              기본정보 수정
                            </button>
                            {data.owner && (
                              <button
                                role="menuitem"
                                className="ghost"
                                onClick={() =>
                                  action("개인정보 관리", {
                                    worker: w.id,
                                    revision: w.revision || 0,
                                  })
                                }
                              >
                                보관·파기
                              </button>
                            )}
                            {duplicates(w).map((x) => (
                              <button
                                key={x.id}
                                role="menuitem"
                                className="ghost"
                                onClick={() =>
                                  action("직원 합치기", {
                                    worker: w.id,
                                    other: x.id,
                                  })
                                }
                              >
                                {centerName(x.center)} 기록과 합치기
                              </button>
                            ))}
                            {w.centers?.length > 1 && (
                              <button
                                role="menuitem"
                                className="ghost"
                                onClick={() =>
                                  confirm(
                                    w.name +
                                      "님을 이 센터 명단에서만 제외합니다. 다른 센터 등록과 인사 정보는 그대로 남습니다. 이 센터의 배정 기록이 있으면 제외할 수 없습니다.",
                                  ) &&
                                  run(
                                    "unlinkWorker",
                                    { worker: w.id },
                                    "이 센터 명단에서 제외했습니다.",
                                  )
                                }
                              >
                                이 센터에서 제외
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </details>
                  </div>
                </div>
              );
            })}
            {listed.length > pageSize && (
              <div className="actions more">
                <span>
                  {pageSize}명 표시 / 전체 {listed.length}명
                </span>
                <button
                  className="ghost"
                  onClick={() =>
                    showMore({ key: listKey, count: pageSize + 50 })
                  }
                >
                  50명 더 보기
                </button>
                <button
                  className="ghost"
                  onClick={() =>
                    showMore({ key: listKey, count: listed.length })
                  }
                >
                  모두 보기
                </button>
              </div>
            )}
          </section>
        )}
        {page === 2 && (
          <>
            {!field && (
              <div className="actions">
                <button
                  className={monthly ? "ghost" : ""}
                  onClick={() => monthMode(false)}
                >
                  일별
                </button>
                <button
                  className={monthly ? "" : "ghost"}
                  onClick={() => monthMode(true)}
                >
                  월별
                </button>
              </div>
            )}
            {payroll && money}
            <section>
              <header className="work-head">
                <h2>
                  {payroll ? "급여" : "근태"} · 처리 필요 {workTodo}건
                  <small>
                    {field
                      ? `출근 ${confirmed.filter((a) => a.checkin).length} / 확정 ${confirmed.length}명`
                      : `전체 ${workAll.length}건`}
                  </small>
                </h2>
                {workTodo > 0 && workTodo < workAll.length && (
                  <div className="chips" role="group" aria-label="근태 보기">
                    <button
                      className={todoOnly ? "ghost" : ""}
                      aria-pressed={!todoOnly}
                      onClick={() => onlyTodo(false)}
                    >
                      전체 {workAll.length}
                    </button>
                    <button
                      className={todoOnly ? "" : "ghost"}
                      aria-pressed={todoOnly}
                      onClick={() => onlyTodo(true)}
                    >
                      처리 필요 {workTodo}
                    </button>
                  </div>
                )}
              </header>
              {!payroll && !monthly && (
                <Board
                  c={c}
                  shifts={shifts}
                  now={data.now}
                  person={person}
                  action={action}
                  run={run}
                  canInvite={visible.includes(0)}
                />
              )}
              {bulk.length > 0 && (
                <div className="bulk-actions">
                  {bulk.map(([step, items]) => (
                    <button
                      key={step}
                      className="ghost"
                      onClick={() => action(bulkKinds[step], { step, items })}
                    >
                      {bulkKinds[step]} · {items.length}명
                    </button>
                  ))}
                </div>
              )}
              <Checks
                shifts={shifts}
                person={person}
                now={data.now}
                field={field}
                brief={!payroll && !monthly}
              />
              {!people.some((x) => x.status === "확정") && (
                <p>확정된 근무자가 없습니다.</p>
              )}
              {workRows.map(({ s, a, need }) =>
                line(
                  (monthly && !field ? s.date + " · " : "") +
                    person(a.id).name +
                    " · " +
                    s.site,
                  [
                    need && "처리 필요",
                    !field &&
                      !payroll &&
                      (a.contract?.received
                        ? "수령 확인"
                        : a.contract
                          ? "서명 완료"
                          : lateUnsigned(s, a)
                            ? "근무 후 미서명 · 서면 계약 확인 필요"
                            : "계약 미서명"),
                    a.actual
                      ? a.actual.start + " ~ " + a.actual.end
                      : a.checkin
                        ? "출근 " +
                          a.checkin +
                          (a.checkout ? " · 퇴근 " + a.checkout : "")
                        : null,
                    statusText(s, a, grace),
                    a.timeRequest && "근로자 정정 요청",
                    a.absent && a.absenceLog?.at(-1)?.reason,
                    a.needsReview && "재검토 필요",
                    a.pay && "지급액 " + won(a.pay.net ?? a.pay.total),
                    weeklyLabel(s, a),
                    a.paid
                      ? "지급 완료"
                      : a.closed && (field ? "마감" : "마감 · 미지급"),
                    a.pay && a.closed && slipLabel(a.slip),
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  <>
                    {!field && !payroll && a.contract && (
                      <button
                        className="ghost"
                        onClick={() =>
                          action("계약 관리", {
                            worker: a.id,
                            shift: s.id,
                          })
                        }
                      >
                        {a.change ? "재서명 대기" : "계약 관리"}
                      </button>
                    )}
                    {!payroll && !a.checkin && !a.actual && !a.closed && (
                      <button
                        className="ghost"
                        onClick={() =>
                          action(a.absent ? "결근 취소" : "결근 기록", {
                            worker: a.id,
                            shift: s.id,
                          })
                        }
                      >
                        {a.absent ? "결근 취소" : "결근 기록"}
                      </button>
                    )}
                    {!payroll && !a.absent && !a.checkin && (
                      <button
                        onClick={() =>
                          action("출근 기록", {
                            worker: a.id,
                            shift: s.id,
                          })
                        }
                      >
                        출근
                      </button>
                    )}
                    {!a.absent && (!payroll || a.pay) && (
                      <button
                        className="ghost"
                        onClick={() =>
                          action("근태 입력", {
                            worker: a.id,
                            shift: s.id,
                            punchRevision: a.qrOut || a.qrIn || 0,
                          })
                        }
                      >
                        {a.closed || payroll ? "상세 보기" : "근태 입력"}
                      </button>
                    )}
                    {a.pay && (
                      <button
                        className="ghost"
                        onClick={() =>
                          action("급여 검토", {
                            worker: a.id,
                            shift: s.id,
                          })
                        }
                      >
                        급여 검토
                      </button>
                    )}
                    {a.pay && a.closed && !a.paid && (
                      <button
                        onClick={() =>
                          action("지급 확인", {
                            worker: a.id,
                            shift: s.id,
                          })
                        }
                      >
                        지급 확인
                      </button>
                    )}
                    {a.pay && !a.closed && !a.needsReview && !a.timeRequest && (
                      <button
                        onClick={() =>
                          confirm(
                            "정산을 마감하면 수정할 수 없습니다. 계속할까요?",
                          ) &&
                          run("close", {
                            worker: a.id,
                            shift: s.id,
                            revision: a.changes?.length || 0,
                          })
                        }
                      >
                        마감
                      </button>
                    )}
                  </>,
                  s.id + a.id,
                ),
              )}
              {!field && <History shifts={shifts} person={person} />}
              {!field && (
                <Statistics grace={grace} shifts={shifts} person={person} />
              )}
            </section>
            {!field && monthly && (
              <Timesheet
                c={c}
                shifts={shifts}
                month={period}
                person={person}
                workbook={workbook}
              />
            )}
            {!field && !payroll && money}
            {!field && !payroll && monthly && (
              <Trend c={c} date={date} open={pick} />
            )}
          </>
        )}
        {page === 3 && (
          <MessageCenter
            data={data}
            c={c}
            jobs={jobs}
            run={run}
            action={action}
            call={call}
            refresh={refresh}
            dispatch={dispatch}
            trial={trial}
            inspect={inspectWorker}
          />
        )}
        {page === 4 && data.owner && data.centers.length > 1 && (
          <section className="center-picker">
            <h2>설정할 센터 선택 · {data.centers.length}곳</h2>
            <small>
              센터를 누르면 아래 정보·단가·발송폰 설정이 그 센터로 바뀝니다.
            </small>
            <div role="list">
              {data.centers.map((x) => (
                <button
                  key={x.id}
                  role="listitem"
                  aria-current={x.id === c.id ? "true" : undefined}
                  className={x.id === c.id ? "on" : "ghost"}
                  onClick={() => navigate(x.id, 4)}
                >
                  <strong>{x.name}</strong>
                  <small>
                    직원 {x.workers.length}명 · {wageLabel(x.rate || {})}
                  </small>
                </button>
              ))}
            </div>
          </section>
        )}
        {page === 4 && (
          <div className="columns">
            {data.owner && !trial && (
              <section>
                <h2>센터 정보</h2>
                <Form
                  key={c.id + c.name}
                  label="이름 변경"
                  submit={(v) =>
                    run(
                      "renameCenter",
                      { name: v.name.trim() },
                      "변경했습니다.",
                    )
                  }
                >
                  <Field title="센터 이름" name="name" value={c.name} />
                </Form>
                {c.nameLog?.length > 0 && (
                  <small>
                    이전 이름 ·{" "}
                    {c.nameLog
                      .slice(0, 3)
                      .map((x) => x.name)
                      .join(", ")}
                  </small>
                )}
                <p>
                  센터를 삭제하려면 직원, 배정 기록이 있는 근무조, 청구서, 소속
                  관리자 계정이 모두 없어야 합니다. 근로계약·임금 기록은 3년
                  보존 대상입니다.
                </p>
                <button className="ghost" onClick={() => action("센터 삭제")}>
                  센터 삭제
                </button>
              </section>
            )}
            <section>
              <h2>센터 기본 단가</h2>
              <p>새로 등록하는 근무조부터 적용합니다.</p>
              <details>
                <summary>단가 변경 이력 ({c.rateHistory?.length || 0})</summary>
                {c.rateHistory?.map(({ actor, at, rate }, i) => (
                  <p key={i}>
                    {new Date(at).toLocaleString("ko-KR")} · {actor} 변경 전
                    <br />
                    {wageLabel(rate)} · 식대 {won(rate.meal)} · 교통비{" "}
                    {won(rate.transport || 0)} · 기타 {won(rate.allowance || 0)}{" "}
                    · 고정 야간 {won(rate.fixed)}
                  </p>
                ))}
              </details>
              <Form submit={(v) => run("rate", asRates(v), "저장했습니다.")}>
                <Rates r={c.rate} />
              </Form>
            </section>
            <AttendanceRules c={c} run={run} Form={Form} Field={Field} />
            <ContractDefaults c={c} run={run} />
            {data.owner && !trial && (
              <section>
                <h2>안드로이드 발송폰</h2>
                <p>
                  {online ? "연결됨" : "오프라인"} · 코드는 5분간 한 번 사용
                  가능합니다.
                </p>
                {c.fingerprint && (
                  <>
                    <p>
                      등록 키 · {c.fingerprint.slice(0, 16)}
                      <br />
                      만료 · {new Date(c.deviceUntil).toLocaleString("ko-KR")}
                    </p>
                    <button
                      className="ghost"
                      onClick={() =>
                        confirm(
                          "이 설치 키를 모든 센터에서 차단합니다. 현재 전송 중인 문자는 취소되지 않습니다. 진행할까요?",
                        ) && run("block", { fingerprint: c.fingerprint })
                      }
                    >
                      분실 기기 키 차단
                    </button>
                  </>
                )}
                {pin && <h2>{pin}</h2>}
                <div className="actions">
                  <button onClick={() => run("pair")}>연결 코드 생성</button>
                  <button className="ghost" onClick={() => run("disconnect")}>
                    연결 해제
                  </button>
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    );
  }
  return (
    <div className="layout">
      <aside>
        <Brand />
        <select
          aria-label="센터"
          value={allCenters ? "" : c.id}
          onChange={(e) =>
            e.target.value
              ? navigate(e.target.value, allCenters ? 0 : page, monthly)
              : navigate(c.id, 5)
          }
        >
          {data.owner && <option value="">전체 센터</option>}
          {data.centers.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
        <nav className={data.owner ? "owner-nav" : ""}>
          {visible.map((i) => {
            const p = title(i);
            const Icon = field && i !== 8 ? Clock3 : icons[i];
            return (
              <button
                key={p}
                className={
                  (page === i ? "on" : "") +
                  (mainNav.includes(i) ? "" : " extra")
                }
                aria-current={page === i ? "page" : undefined}
                onClick={() => navigate(c.id, i, i === 2 && monthly)}
              >
                <Icon />
                {p}
              </button>
            );
          })}
          {visible.length > mainNav.length && (
            <button
              className={
                "more-nav" + (menu || !mainNav.includes(page) ? " on" : "")
              }
              aria-expanded={menu}
              onClick={() => openMenu(!menu)}
            >
              <Ellipsis />
              더보기
            </button>
          )}
        </nav>
        {menu && (
          <div className="nav-sheet" role="menu">
            {visible
              .filter((i) => !mainNav.includes(i))
              .map((i) => {
                const Icon = icons[i];
                return (
                  <button
                    key={i}
                    role="menuitem"
                    className={page === i ? "on" : "ghost"}
                    onClick={() => navigate(c.id, i, i === 2 && monthly)}
                  >
                    <Icon />
                    {title(i)}
                  </button>
                );
              })}
            {!trial && (
              <button
                role="menuitem"
                className="ghost"
                onClick={() => {
                  openMenu(false);
                  action("비밀번호 변경");
                }}
              >
                <KeyRound />
                비밀번호 변경
              </button>
            )}
          </div>
        )}
        {!trial && (
          <button
            className="exit"
            aria-label="비밀번호 변경"
            onClick={() => action("비밀번호 변경")}
          >
            <KeyRound />
            비밀번호 변경
          </button>
        )}
        <button className="exit" onClick={() => run("logout")}>
          <LogOut />
          로그아웃
        </button>
      </aside>
      {renderPage()}
      {modal && (!modal.shift || s) && (!modal.worker || w) && (
        <Box
          title={
            modal.kind === "근무조 등록"
              ? "근무조 등록 · 계약서 작성"
              : modal.kind === "근태 입력" && (payroll || a?.closed)
                ? "근태 상세"
                : modal.kind
          }
          close={close}
        >
          {modal.kind === "비밀번호 변경" && (
            <ChangePassword call={call} Form={Form} Field={Field} />
          )}
          {modal.kind === "인사카드" &&
            (data.owner || data.role === "manager") && (
              <PersonnelCard
                manageBank={!trial}
                owner={data.owner}
                reveal={async (worker, password) =>
                  (
                    await call("admin/revealResident", {
                      center: c.id,
                      worker,
                      password,
                    })
                  ).resident
                }
                Form={Form}
                Field={Field}
                inspectWorker={inspectWorker}
                key={w.id}
                c={c}
                w={w}
                action={action}
                run={run}
                PayButton={PayButton}
                PdfButton={PdfButton}
              />
            )}
          {modal.kind === "근무 정보" && (
            <Profile c={c} w={w} run={run} Form={Form} Field={Field} />
          )}
          {modal.kind === "배정 요건" && (
            <Criteria c={c} s={s} run={run} Form={Form} Field={Field} />
          )}
          {modal.kind === "문자 문구 바꾸기" && (
            <Templates c={c} run={run} Form={Form} />
          )}
          {modal.kind === "새 문자" && <Compose c={c} run={run} Form={Form} />}
          {modal.kind === "희망일 조사 문자 보내기" && (
            <SurveyBatch c={c} jobs={jobs} run={run} Form={Form} />
          )}
          {modal.mode && (
            <Display call={call} center={c.id} shift={s} mode={modal.mode} />
          )}
          {modal.kind === "이체용 엑셀" && (
            <Transfer
              c={c}
              modal={modal}
              close={close}
              Form={Form}
              Field={Field}
            />
          )}
          {data.owner && (
            <SalesDialog
              c={c}
              modal={modal}
              run={run}
              Form={Form}
              Field={Field}
            />
          )}
          {modal.kind === "매출·비용 입력" && (
            <Form
              label="매출 저장"
              submit={(v) =>
                run("billing", {
                  shift: s.id,
                  revenue: +v.revenue,
                  auto: !!v.auto,
                  expenses: +v.expenses,
                  revision: modal.previous?.revision || 0,
                })
              }
            >
              <h3>
                {c.name} · {s.date} · {s.site} · {s.operator}
              </h3>
              {price(c, s) && (
                <label>
                  <input
                    type="checkbox"
                    name="auto"
                    defaultChecked={modal.previous?.revenue == null}
                  />{" "}
                  계약 단가 자동 계산 · 선택 시 아래 매출액은 무시됩니다.
                </label>
              )}
              <Field
                name="revenue"
                title="근무조 전체 매출 (부가세 제외)"
                type="number"
                min="0"
                max="1000000000"
                value={modal.estimate?.revenue ?? ""}
              />
              <Field
                name="expenses"
                title="추가 비용 (사업주 보험료 등, 급여 제외)"
                type="number"
                min="0"
                max="1000000000"
                value={modal.previous?.expenses ?? 0}
              />
            </Form>
          )}
          {modal.kind === "센터 추가" && add}
          {modal.kind === "직원 합치기" && w && (
            <Form
              label="합치기 확인"
              submit={(v) =>
                run(
                  "mergeWorker",
                  { worker: w.id, other: modal.other, confirm: v.confirm },
                  "합쳤습니다.",
                )
              }
            >
              <p>
                {w.name}님이 이 센터와{" "}
                {centerName(
                  duplicates(w).find((x) => x.id === modal.other)?.center,
                )}
                에 따로 등록되어 있습니다. 하나로 합치면 두 센터의
                배정·계약·급여 기록이 한 사람으로 이어지고, 비어 있는
                본인확인·근로 적격·급여 계좌 정보는 다른 기록에서 채웁니다.
                되돌릴 수 없습니다.
              </p>
              <p className="correction-note">
                가족이 같은 번호를 쓰는 등 다른 사람이면 합치지 말고 한쪽의
                연락처를 고치세요.
              </p>
              <Field
                title="합칠 직원 이름 입력"
                name="confirm"
                autoComplete="off"
              />
            </Form>
          )}
          {modal.kind === "센터 삭제" && (
            <Form
              label="센터 삭제 확인"
              submit={(v) =>
                run(
                  "removeCenter",
                  { confirm: v.confirm, password: v.password },
                  "삭제했습니다.",
                )
              }
            >
              <p className="correction-note">
                {c.name}의 설정, 단가, 계약 양식과 문자 이력이 함께 삭제되며
                되돌릴 수 없습니다. 감사 기록과 백업은 남습니다.
              </p>
              <Field
                title="삭제할 센터 이름 입력"
                name="confirm"
                autoComplete="off"
              />
              <Field
                title="내 비밀번호 재확인"
                name="password"
                type="password"
                autoComplete="current-password"
              />
            </Form>
          )}
          {modal.kind === "개인정보 관리" && (
            <>
              <h3>
                {w.name} · {w.phone}
              </h3>
              <p>
                수집 목적과 보존 의무를 확인해 마지막 보관일을 지정하세요. 다음
                날부터 파기를 검토할 수 있습니다.
              </p>
              {(() => {
                const worked = c.shifts.flatMap((x) =>
                  x.people
                    .filter(
                      (p) =>
                        p.id === w.id &&
                        (p.contract || p.actual || p.checkin || p.pay),
                    )
                    .map((p) => [x.date, p.paid?.date || ""]),
                );
                if (!worked.length)
                  return (
                    <p>
                      근무·계약 이력 없음 · 등록 목적(배정 연락)이 끝나면 바로
                      파기할 수 있습니다.
                    </p>
                  );
                const last = worked.flat().filter(Boolean).sort().at(-1);
                const until = Number(last.slice(0, 4)) + 3 + last.slice(4);
                return (
                  <p className="correction-note">
                    마지막 근무·지급일 {last} · 근로계약서와 임금대장 등은 이
                    날부터 3년, {until}까지 보존합니다(근로기준법 제42조).
                    근무·계약 이력이 있는 직원은 현재 이 화면에서 파기되지
                    않으므로 별도 절차로 처리하세요.
                  </p>
                );
              })()}
              <Form
                label="기한 저장"
                submit={(v) =>
                  run("retention", {
                    ...v,
                    worker: w.id,
                    revision: modal.revision,
                  })
                }
              >
                <Field
                  name="date"
                  title="보관기한"
                  type="date"
                  value={w.retainUntil}
                />
              </Form>
              {w.retainUntil < day() && (
                <>
                  <h3>기한 경과 · 영구 파기</h3>
                  <p>
                    이 센터의 직원 정보, 희망일, 만료·거절 이력과 해당 번호의
                    문자 내역을 삭제합니다. 감사 기록과 백업은 별도로
                    관리합니다.
                  </p>
                  <Form
                    label="파기 실행"
                    submit={(v) =>
                      confirm("복구할 수 없습니다. 파기하시겠습니까?") &&
                      run("purge", {
                        confirm: v.confirm,
                        approved: !!v.approved,
                        worker: w.id,
                        revision: modal.revision,
                      })
                    }
                  >
                    <Field name="confirm" title="직원 이름 입력" />
                    <label>
                      <input required type="checkbox" name="approved" />
                      보존 의무 종료를 확인했습니다.
                    </label>
                  </Form>
                </>
              )}
            </>
          )}
          {modal.kind === "출근 알림 예약" && (
            <>
              <p>
                {s.date} · {s.start} · {s.site}
              </p>
              <p>
                예약 시각 전까지 확정된 미출근자에게 한 번씩 발송을 요청합니다.
                발송폰이 오프라인이면 근무 시작 전까지만 대기합니다.
              </p>
              <Form
                label="예약 저장"
                submit={(v) =>
                  run("reminder", {
                    shift: s.id,
                    previous: modal.previous,
                    at: v.at,
                  })
                }
              >
                <Field
                  name="at"
                  type="datetime-local"
                  title="예약 시각 (한국 시간)"
                  value={modal.previous ? kst(modal.previous) : ""}
                />
              </Form>
              {modal.previous && (
                <button
                  className="ghost"
                  onClick={() =>
                    run("reminder", {
                      shift: s.id,
                      previous: modal.previous,
                      at: null,
                    })
                  }
                >
                  남은 알림 취소
                </button>
              )}
            </>
          )}
          {modal.kind === "급여 검토" && a?.pay && (
            <PayReview key={a.changes?.length} c={c} s={s} a={a} run={run} />
          )}
          {modal.kind === "지급 확인" && a?.closed && (
            <Form
              label="지급 완료 기록"
              submit={(v) =>
                run("paid", {
                  ...v,
                  notify: v.notify === "on",
                  amount: +v.amount,
                  worker: w.id,
                  shift: s.id,
                })
              }
            >
              <p>
                {w.name} · {s.date} · {won(a.pay.net ?? a.pay.total)} 실제
                지급을 마친 경우에만 등록하세요. 이체는 실행하지 않습니다.
              </p>
              <Field
                type="date"
                name="date"
                title="실제 지급일"
                max={day()}
                value={day()}
              />
              <Field
                type="number"
                name="amount"
                title="실제 지급액 (원)"
                min="0"
              />
              <label>
                <input type="checkbox" name="notify" defaultChecked />{" "}
                근로자에게 임금명세서 문자 보내기 (본인 인증 후 PDF 확인)
              </label>
            </Form>
          )}
          {modal.kind === "엑셀 다운로드" && (
            <Form
              label="재인증 후 다운로드"
              submit={async (v) => {
                const r = await fetch("/admin/export/" + c.id, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify(v),
                });
                if (!r.ok) throw Error("다운로드 권한과 암호를 확인하세요.");
                const a = document.createElement("a");
                a.href = URL.createObjectURL(await r.blob());
                a.download = "payroll.xlsx";
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 30000);
                close();
              }}
            >
              <p>다운로드 기록이 남습니다.</p>
              <label>
                근무 기간
                <select name="period" defaultValue={period}>
                  <option value={date}>{date}</option>
                  <option value={date.slice(0, 7)}>{date.slice(0, 7)}</option>
                  <option value="">전체</option>
                </select>
              </label>
              <Field
                title="관리자 비밀번호"
                name="password"
                type="password"
                autoComplete="current-password"
              />
            </Form>
          )}
          {["직원 엑셀", "운영사 TO 엑셀"].includes(modal.kind) && (
            <Bulk
              center={c}
              people={modal.kind === "직원 엑셀"}
              owner={data.owner}
              secrets={(data.owner || data.role === "manager") && !trial}
              card={data.owner || data.role === "manager"}
              call={call}
              run={run}
            />
          )}
          {["결근 기록", "결근 취소"].includes(modal.kind) && (
            <Form
              submit={(v) =>
                run("absence", {
                  ...v,
                  worker: w.id,
                  shift: s.id,
                  absent: modal.kind === "결근 기록",
                })
              }
            >
              <p>
                {w.name} · {s.date} · {s.site}
              </p>
              <Field title="사유" name="reason" />
            </Form>
          )}
          {["직원 등록", "직원 수정"].includes(modal.kind) && (
            <Form
              submit={(v) =>
                run(w ? "editWorker" : "worker", {
                  ...v,
                  worker: w?.id,
                  revision: modal.revision,
                  verified: !!v.verified,
                  phone: v.phone?.replace(/[- ]/g, ""),
                })
              }
            >
              <small>
                메모에는 주민등록번호나 계좌번호를 적지 마세요.
                {w &&
                  (data.owner || data.role === "manager") &&
                  " 두 정보는 인사카드의 기본정보에서 바꿉니다."}
                {dispatch &&
                  " 두 정보는 총괄 관리자나 센터장이 따로 등록합니다."}
              </small>
              <Field name="name" title="이름" value={w?.name} />
              {(!w || data.owner) && (
                <Field
                  name="phone"
                  type="tel"
                  title="휴대폰"
                  placeholder="01012345678"
                  value={w?.phone}
                />
              )}
              {w && data.owner && (
                <label>
                  <input type="checkbox" name="verified" /> 번호 변경 시 본인
                  확인 완료 · 기존 링크와 대기 문자가 취소됩니다. 변경 후
                  인사카드에서 대면 재확인을 기록하세요.
                </label>
              )}
              {!w && (data.owner || data.role === "manager") && !trial && (
                <fieldset className="private-fields">
                  <legend>급여·신고 정보 (나중에 입력해도 됩니다)</legend>
                  <Field
                    name="resident"
                    title="주민등록번호 (외국인등록번호)"
                    optional
                    inputMode="numeric"
                    pattern="[0-9]{6}-?[0-9]{7}"
                    placeholder="000000-0000000"
                    autoComplete="off"
                  />
                  <Field
                    name="bank"
                    title="은행"
                    optional
                    maxLength={30}
                    autoComplete="off"
                  />
                  <Field
                    name="account"
                    title="계좌번호 · 본인 명의만"
                    optional
                    inputMode="numeric"
                    pattern="[0-9 -]{6,30}"
                    autoComplete="off"
                  />
                </fieldset>
              )}
              <Field
                name="memo"
                title="희망 직무 · 메모"
                optional
                value={w?.memo}
              />
              <details>
                <summary>선택 정보 · 수집 근거 확인 후 입력</summary>
                <Field name="age" title="나이" optional value={w?.age} />
                <Field name="gender" title="성별" optional value={w?.gender} />
              </details>
            </Form>
          )}
          {modal.kind === "희망일 입력" && (
            <Days
              days={w.days}
              submit={(v) => run("availability", { ...v, worker: w.id })}
            />
          )}
          {modal.kind === "근무조 등록" && (
            <ShiftEditor
              key={c.id}
              formId={modal.formId}
              manage={data.owner && !trial}
              c={c}
              date={date}
              run={run}
              registered={registered}
            />
          )}
          {modal.kind === "2주 근무표" && (
            <ShiftPlan
              key={c.id}
              c={c}
              now={data.now}
              run={run}
              done={(r, dates) => {
                if (!dates.length) return;
                alert(
                  "근무조 " +
                    r.ids.length +
                    "개를 만들었습니다. 날짜마다 후보자에게 출근 요청을 보내세요.",
                );
                pick(dates[0]);
                go(0);
              }}
            />
          )}
          {modal.kind === "근무 복사" && (
            <RepeatShift
              key={c.id}
              c={c}
              first={modal.from}
              run={run}
              done={(r, dates) => {
                if (r.unattached)
                  alert(
                    "표준 특약은 자동 적용이 꺼져 있어 붙지 않았습니다. 필요하면 총괄이 전자계약에서 적용하세요.",
                  );
                if (dates.length > 1) {
                  alert(
                    dates.length +
                      "일치 근무조를 등록했습니다. 날짜마다 출근 요청을 보내세요.",
                  );
                  pick(dates[0]);
                  go(0);
                } else registered(r.ids[0], dates[0]);
              }}
            />
          )}
          {Object.values(bulkKinds).includes(modal.kind) && (
            <BulkWork
              grace={grace}
              kind={modal.step}
              items={modal.items}
              person={person}
              center={c.id}
              call={call}
              refresh={refresh}
            />
          )}
          {modal.kind === "배정 변경" && (
            <Revision
              s={s}
              c={c}
              run={run}
              jobs={jobs}
              archive={(id) => action("계약 관리", { shift: s.id, worker: id })}
            />
          )}
          {modal.kind === "출근 요청" && (
            <>
              {modal.fresh && (
                <p role="status" className="bulk-done">
                  근무조를 등록했습니다. 이어서 출근 요청을 보내세요. 나중에
                  하려면 창을 닫으면 됩니다.
                </p>
              )}
              <h3>
                {c.name} · {s.site}
              </h3>
              {dispatch ? (
                <pre>
                  {s.site + " · " + s.date + " " + s.start + " ~ " + s.end}
                </pre>
              ) : (
                <details>
                  <summary>발송 전 계약서 미리보기</summary>
                  <ContractSheet sheet={sheetData(s)} />
                </details>
              )}
              <Candidates
                c={c}
                s={s}
                call={call}
                run={run}
                dispatch={dispatch}
              />
            </>
          )}
          {modal.kind === "출근 기록" && (
            <Form
              submit={(v) =>
                run("checkin", { ...v, worker: w.id, shift: s.id })
              }
            >
              <Field
                title="실제 출근 시각"
                name="start"
                type="time"
                value={new Date(Date.now() + 32400000)
                  .toISOString()
                  .slice(11, 16)}
              />
            </Form>
          )}
          {modal.kind === "근태 입력" && (
            <>
              {(a.qrIn || a.qrOut) && (
                <p>
                  QR 원본 · 출근 {a.qrIn ? kst(a.qrIn).replace("T", " ") : "—"}{" "}
                  · 퇴근 {a.qrOut ? kst(a.qrOut).replace("T", " ") : "—"}
                </p>
              )}
              {field && a.closed && (
                <p>
                  {a.actual.start} ~ {a.actual.end} · 휴게{" "}
                  {a.actual.breaks || "없음"}
                </p>
              )}
              {!payroll && !a.closed && (
                <HoursForm
                  key={(a.changes?.length || 0) + (a.timeRequest?.id || "")}
                  c={c}
                  s={s}
                  a={a}
                  w={w}
                  field={field}
                  run={run}
                  revision={modal.punchRevision}
                />
              )}
              {a.pay && (
                <pre>
                  {a.actual.start} ~ {a.actual.end} · 휴게 {a.actual.breaks}
                  {"\n"}
                  {breakdown(s, a)}
                </pre>
              )}
            </>
          )}
          {modal.kind === "계약 관리" && a?.contract && (
            <>
              <h3>
                {w.name} · {s.site}
              </h3>
              <Archive
                entry={a}
                path="admin"
                paper={(doc) =>
                  run(
                    "deliverPaper",
                    {
                      worker: w.id,
                      shift: s.id,
                      document: doc.id,
                      digest: doc.digest,
                      confirmed: true,
                    },
                    "종이 교부를 기록했습니다.",
                  )
                }
                params={{ center: c.id, worker: w.id, shift: s.id }}
              />
              <p>
                재교부 시 이전 문자 링크와 인증 세션이 만료됩니다. 대기·발송
                중이거나 발송 후 10분 이내에는 같은 계약을 다시 요청할 수
                없습니다.
              </p>
              <button
                onClick={() =>
                  confirm("새 링크를 문자 대기열에 추가할까요?") &&
                  run(
                    "reissue",
                    { worker: w.id, shift: s.id, current: a.contract.digest },
                    "재교부 문자를 등록했습니다.",
                  )
                }
              >
                재교부 문자 요청
              </button>
              <h3>계약 이력</h3>
              {(a.events || []).map((event, i) => {
                const status = jobs.find((j) => j.id === event.job)?.status;
                return (
                  <p key={i}>
                    {new Date(event.at).toLocaleString("ko-KR")} · 제
                    {event.version}판 · {event.type} {event.actor}{" "}
                    {status &&
                      " / " +
                        {
                          sent: "발송 처리",
                          queued: "대기",
                          sending: "처리 중",
                          failed: "실패",
                          cancelled: "취소",
                          expired: "만료",
                          unknown: "결과 불명",
                        }[status]}
                  </p>
                );
              })}
              {a.change ? (
                <pre>
                  재서명 대기 · {a.change.reason}
                  {"\n"}
                  {a.change.conditions}
                </pre>
              ) : (
                a.status === "확정" &&
                (!s.contractTemplate || data.owner) &&
                !a.closed && (
                  <details>
                    <summary>변경계약 작성</summary>
                    <Form
                      label="변경 승인 및 재서명 요청"
                      submit={(v) =>
                        run(
                          "amend",
                          {
                            ...v,
                            approved: true,
                            worker: w.id,
                            shift: s.id,
                            current: a.contract.digest,
                          },
                          "변경계약 안내 문자를 등록했습니다.",
                        )
                      }
                    >
                      <p>
                        이 근로자의 조건 문구만 변경합니다. 단가, 근무일,
                        근무시간은 바뀌지 않습니다. 이전 링크는 만료됩니다.
                      </p>
                      <Field title="변경 사유" name="reason" maxLength={100} />
                      <label>
                        {s.clauses
                          ? "변경할 추가 조건 · 지급일과 지급 방법 등 기본 항목은 유지됩니다"
                          : "변경 후 조건 전문"}
                        <textarea
                          name="conditions"
                          required
                          maxLength={1000}
                          defaultValue={a.contract.conditions ?? s.conditions}
                        />
                      </label>
                      <label>
                        <input required type="checkbox" />
                        권한자로서 변경 조건을 승인합니다.
                      </label>
                    </Form>
                  </details>
                )
              )}
            </>
          )}
        </Box>
      )}
    </div>
  );
}
// Tells the worker the one thing to do now, in order: accept, sign, then check in.
function NextStep({ a, proposal, correction }) {
  const step =
    a.status === "요청"
      ? "근무 조건을 확인하고, 맨 아래에서 출근 여부를 눌러 주세요."
      : a.status !== "확정" || a.closed
        ? ""
        : correction
          ? "정정 요청을 검토 중입니다. 새 문자 링크를 기다려 주세요."
          : a.recheck && proposal
            ? "센터에서 본인 확인을 다시 받은 뒤 서명할 수 있습니다."
            : proposal
              ? "출근 전에 아래 계약서를 확인하고 맨 아래에서 전자서명해 주세요."
              : a.contract && !a.contract.received
                ? "서명본을 저장하고 수령 확인을 눌러 주세요. 근무 당일 현장 QR로 출퇴근을 기록합니다."
                : "근무 당일 현장 QR로 출퇴근을 기록합니다.";
  if (!step) return null;
  const order = ["출근 수락", "계약 서명", "출퇴근 기록"],
    at = a.status === "요청" ? 0 : proposal || correction ? 1 : 2;
  return (
    <div className="next-step" role="status">
      <ol>
        {order.map((label, i) => (
          <li
            key={label}
            className={i < at ? "done" : i === at ? "now" : ""}
            aria-current={i === at ? "step" : undefined}
          >
            {label}
          </li>
        ))}
      </ol>
      <p>{step}</p>
    </div>
  );
}

// Worker-facing words for an assignment state.
const workerStatus = {
  요청: "답변을 기다리는 근무",
  확정: "출근 확정",
  취소: "취소된 근무",
  결근: "결근 처리",
  거절: "거절한 근무",
};
// The four things a worker decides on, before the full contract.
function Brief({ brief, status }) {
  if (!brief || !["요청", "확정"].includes(status)) return null;
  return (
    <div className="brief">
      <strong className="brief-date">
        {dateLabel(brief.date + "T00:00:00+09:00")}
      </strong>
      <dl>
        <dt>시간</dt>
        <dd>
          {brief.start} ~ {brief.end}
        </dd>
        <dt>장소</dt>
        <dd>
          {brief.operator && brief.operator + " · "}
          {brief.site}
        </dd>
        {brief.total != null && (
          <>
            <dt>예상 일당</dt>
            <dd>
              <b>{won(brief.total)}</b>
              <small>세금 떼기 전 · 실제 근무시간으로 정산</small>
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}

// One tap answers the request. Declining ends it, so that one asks first.
function Answer({ submit }) {
  const [busy, lock] = state(false);
  const send = async (op) => {
    lock(true);
    try {
      await submit(op);
    } catch (e) {
      alert(e.message);
    } finally {
      lock(false);
    }
  };
  return (
    <div className="portal-answer">
      <small>먼저 수락한 순서로 확정됩니다. 정원이 차면 마감됩니다.</small>
      <div className="actions">
        <button disabled={busy} onClick={() => send("accept")}>
          출근할게요
        </button>
        <button
          disabled={busy}
          className="ghost"
          onClick={() =>
            confirm("이 근무는 어렵다고 답할까요?") && send("decline")
          }
        >
          이번엔 어려워요
        </button>
      </div>
    </div>
  );
}

function Portal() {
  const [session, auth] = state(""),
    [info, update] = state(),
    [ask, glance] = state(),
    [closed, close] = state(""),
    [sent, mark] = state(false);
  const link = location.hash.slice(1);
  // Before the phone check: what the text asked, and whether it is still open.
  const peek = () =>
    call("portal/peek", { link })
      .then((r) => {
        glance(r);
        close("");
      })
      .catch((e) => close(e.message));
  effect(() => {
    if (session) return;
    peek();
    window.addEventListener("focus", peek);
    return () => window.removeEventListener("focus", peek);
  }, [session]);
  effect(() => {
    if (!session) return;
    const reload = () =>
      call("portal/state", { link, session })
        .then(update)
        .catch(() => {
          auth("");
          update(null);
        });
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [session]);
  const visible = info?.shifts[0];
  const documentId = visible?.entry.contract?.id;
  effect(() => {
    if (session && documentId)
      call("portal/view", {
        link,
        session,
        shift: visible.id,
        document: documentId,
      }).catch(() =>
        alert("열람 기록을 저장하지 못했습니다. 링크를 다시 열어 주세요."),
      );
  }, [session, documentId]);
  async function act(op, b = {}) {
    if (op === "sign" && visible?.sheet?.layout) {
      if (!b.mark?.length) throw Error("회사 양식에 손서명해 주세요.");
      const pages = document.querySelectorAll(
        ".contract-sheet .paper-page img",
      );
      if (
        pages.length < visible.sheet.layout.count ||
        Array.from(pages).some((img) => !img.complete || !img.naturalWidth)
      )
        throw Error(
          "회사 양식이 모두 표시된 후 서명하세요. 이미지가 보이지 않으면 다시 접속하세요.",
        );
    }
    const result = await call("portal/" + op, { ...b, link, session });
    if (op === "otp") {
      mark(true);
      if (trial) window.dispatchEvent(new Event("trial-message"));
    } else if (op === "verify") {
      auth(result.session);
      update(await call("portal/state", { link, session: result.session }));
    } else {
      update(result);
      if (op === "availability") alert("저장했습니다.");
    }
  }
  return (
    <main className="narrow">
      <Brand />
      {!info && closed ? (
        <section role="status">
          <h2>안내</h2>
          <p>{closed}</p>
          <button className="ghost" onClick={peek}>
            다시 확인
          </button>
        </section>
      ) : !info && !ask ? (
        <p role="status">불러오는 중…</p>
      ) : !info && ask.status === "거절" ? (
        <section role="status">
          <h2>답변을 보냈습니다</h2>
          <p>
            이번 근무는 어렵다고 센터에 전했습니다. 마음이 바뀌면 센터에
            연락하세요.
          </p>
        </section>
      ) : !info && ask.status === "요청" ? (
        <section>
          <h2>
            {ask.center} · {ask.name}님
          </h2>
          <h3>이날 출근할 수 있나요?</h3>
          <Brief brief={ask.brief} status={ask.status} />
          <Answer
            submit={async (op) => {
              try {
                glance(await call("portal/" + op, { link, shift: ask.shift }));
              } catch (e) {
                await peek();
                throw e;
              }
            }}
          />
          <details>
            <summary>전체 근무 조건 보기</summary>
            <pre>{ask.text}</pre>
          </details>
          <small>
            계약서 서명은 출근이 확정된 뒤 휴대폰 인증을 하고 합니다.
          </small>
        </section>
      ) : !info ? (
        <section>
          {ask.status === "확정" && (
            <>
              <h2>
                {ask.center} · {ask.name}님
              </h2>
              <h3>출근이 확정되었습니다</h3>
              <Brief brief={ask.brief} status={ask.status} />
              <p>계약서 서명과 출퇴근 기록은 휴대폰 인증 후 할 수 있습니다.</p>
            </>
          )}
          <h2>휴대폰 인증</h2>
          <p>
            {trial
              ? "인증번호 받기를 누른 뒤 상단의 가상 문자에서 6자리 숫자를 확인하세요."
              : "등록된 휴대폰으로 인증번호를 받으세요. 인증번호는 5분간 유효합니다."}
          </p>
          <button onClick={() => act("otp").catch((e) => alert(e.message))}>
            {sent ? "다시 요청" : "인증번호 받기"}
          </button>
          {sent && (
            <Form submit={(v) => act("verify", v)} label="인증하기">
              <Field
                name="code"
                title="인증번호 6자리"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
              />
            </Form>
          )}
        </section>
      ) : (
        <>
          <h2>
            {info.center} · {info.name}님
          </h2>
          {info.shifts.map(
            ({
              id,
              text,
              sheet,
              proposal,
              correction,
              review,
              brief,
              entry: a,
            }) => (
              <section key={id}>
                <h3>근무 안내 · {workerStatus[a.status] || a.status}</h3>
                <Brief brief={brief} status={a.status} />
                <NextStep a={a} proposal={proposal} correction={correction} />
                {a.status === "취소" && (
                  <p>배정이 취소되었습니다. 계약과 정산은 센터에 문의하세요.</p>
                )}
                {a.withdrawal ? (
                  <p>취소 요청 검토 중 · 승인 전까지 배정은 유지됩니다.</p>
                ) : (
                  a.canWithdraw && (
                    <details>
                      <summary>배정 취소 요청</summary>
                      <Form
                        label="취소 요청 제출"
                        submit={(v) =>
                          act("withdraw", { shift: id, reason: v.reason })
                        }
                      >
                        <Field
                          title="취소 사유"
                          name="reason"
                          maxLength={100}
                          placeholder="민감한 개인정보는 제외하세요"
                        />
                      </Form>
                    </details>
                  )
                )}
                {a.status === "확정" && !proposal && (
                  <Scanner shift={id} act={act} a={a} />
                )}
                {a.status === "확정" && (
                  <MyTimes a={a} brief={brief} shift={id} act={act} />
                )}
                {a.closed && (
                  <PayButton
                    path="portal"
                    params={{ shift: id, session, link }}
                  />
                )}
                {review && (
                  <>
                    <h3>정정 검토 결과</h3>
                    <Differences items={review.differences} />
                    <p>담당자 답변 · {review.reply}</p>
                  </>
                )}
                {proposal?.reason && !review && (
                  <>
                    <h2>변경계약 · 제{proposal.version}판</h2>
                    <p>변경 사유 · {proposal.reason}</p>
                    <p>
                      아래에 기존 서명본이 있습니다. 변경에 동의하지 않으면 서명
                      전에 담당자에게 문의하세요.
                    </p>
                  </>
                )}
                {(!a.contract || proposal) &&
                  (sheet ? (
                    <ContractSheet
                      sheet={sheet}
                      stage={
                        proposal
                          ? "서명 전 · 제" + proposal.version + "판"
                          : "수락 전"
                      }
                    />
                  ) : (
                    <pre>{text}</pre>
                  ))}
                {a.status === "요청" && (
                  <Answer submit={(op) => act(op, { shift: id })} />
                )}
                {correction ? (
                  <div className="correction-note">
                    <strong>정정 검토 중</strong>
                    <p>{correction.reason}</p>검토가 끝나면 새 문자 링크에서
                    답변과 계약 내용을 확인하세요. 출근 확정은 유지됩니다.
                  </div>
                ) : (
                  proposal && (
                    <details>
                      <summary>서명 전 정정 요청</summary>
                      <Form
                        label="정정 요청 제출"
                        submit={(v) =>
                          act("requestCorrection", {
                            shift: id,
                            proposal: proposal.digest,
                            reason: v.reason,
                          })
                        }
                      >
                        <label>
                          확인이 필요한 내용
                          <textarea
                            required
                            maxLength={100}
                            name="reason"
                            placeholder="개인정보를 제외하고 잘못된 항목을 적어 주세요."
                          />
                        </label>
                        <small>
                          검토 중에는 서명할 수 없습니다. 출근 확정은
                          유지됩니다.
                        </small>
                      </Form>
                    </details>
                  )
                )}
                {proposal && a.recheck && (
                  <p role="alert" className="correction-note">
                    등록 정보 변경으로 서명 전 대면 재확인이 필요합니다. 센터
                    담당자에게 문의한 후 링크를 다시 여세요.
                  </p>
                )}
                {proposal && !correction && !a.recheck && (
                  <Form
                    submit={(v) =>
                      act("sign", {
                        shift: id,
                        name: v.name,
                        agree: true,
                        electronic: true,
                        proposal: proposal.digest,
                        mark: v.ink ? JSON.parse(v.ink) : undefined,
                      })
                    }
                    key={proposal.digest}
                    label={a.contract ? "변경계약 전자서명" : "전자서명"}
                  >
                    <Field name="name" title="본인 성명 입력" />
                    <Signature
                      label={sheet?.layout ? "근로자 손서명 (필수)" : undefined}
                    />
                    <label>
                      <input required type="checkbox" /> 위 근로조건과
                      전자서명에 동의합니다.
                    </label>
                    <label>
                      <input required type="checkbox" /> 전자문서로 받겠습니다.
                    </label>
                  </Form>
                )}
                {a.status === "확정" && proposal && (
                  <Scanner shift={id} act={act} a={a} />
                )}
                {a.contract && (
                  <>
                    <Archive
                      entry={a}
                      path="portal"
                      paper={(doc) =>
                        act("requestPaper", {
                          shift: id,
                          document: doc.id,
                        }).catch((e) => alert(e.message))
                      }
                      params={{ link, session, shift: id }}
                      after={() => act("state")}
                    />
                    {!a.contract.received && (
                      <>
                        <p>
                          서명본을 저장하고 내용을 확인한 뒤 수령을 확인하세요.
                        </p>
                        <button
                          disabled={!!a.contract.id && !a.contract.opened}
                          onClick={() =>
                            act("receive", {
                              shift: id,
                              document: a.contract.id,
                            }).catch((e) => alert(e.message))
                          }
                        >
                          계약서 수령 확인
                        </button>
                      </>
                    )}
                  </>
                )}
              </section>
            ),
          )}
          {info.days && (
            <section>
              <h2>2주간 희망일</h2>
              <Days
                key={info.version}
                preference={info.preference}
                version={info.version}
                days={info.days}
                submit={(v) => act("availability", v)}
              />
            </section>
          )}
          <details className="privacy-note">
            <summary>개인정보 처리 안내</summary>
            <p>
              {info.center}는 근무 배정, 근로계약 체결·교부, 출퇴근 기록과 임금
              지급을 위해 성명, 휴대폰 번호, 희망 일정, 출퇴근·휴게 기록,
              전자서명과 급여 지급 정보를 처리합니다(개인정보 보호법 제15조
              제1항 제4호).
            </p>
            <p>
              급여 계좌는 임금 이체에, 주민등록번호(외국인등록번호)는 법령에
              따른 임금 신고와 사회보험 신고에만 사용하며 암호화해 보관합니다.
            </p>
            <p>
              근로계약서와 임금 관련 서류는 근로관계가 끝난 날부터 3년간
              보존하고(근로기준법 제42조) 보존 기간이 지나면 파기합니다. 열람,
              정정, 처리 정지 요청은 센터 담당자에게 하세요. 문자 링크를 다른
              사람에게 전달하지 마세요.
            </p>
          </details>
        </>
      )}
    </main>
  );
}
window.onhashchange = () => location.reload();
createRoot(document.getElementById("app")).render(
  trial ? (
    <Trial call={call} portal={<Portal />} admin={<Admin />} />
  ) : location.hash ? (
    <Portal />
  ) : (
    <Admin />
  ),
);
