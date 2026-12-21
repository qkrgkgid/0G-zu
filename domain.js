export function minutes(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
export function interval(start, end) {
  const a = minutes(start),
    b = minutes(end);
  if (a === b) throw Error("시작과 종료 시간을 다르게 입력하세요.");
  return [a, b + (a > b ? 1440 : 0)];
}
export function workIntervals(actual) {
  const [start, end] = interval(actual.start, actual.end);
  const pauses = actual.breaks.trim()
    ? actual.breaks
        .split(",")
        .map((pair) => {
          if (
            !/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(
              pair.trim(),
            )
          )
            throw Error("휴게시간 형식을 확인하세요. 예시 12:00-13:00");
          const [a, b] = interval(...pair.trim().split("-"));
          return a < start ? [a + 1440, b + 1440] : [a, b];
        })
        .sort((a, b) => a[0] - b[0])
    : [];
  let prev = start;
  for (const [a, b] of pauses) {
    if (a < prev || b > end) throw Error("휴게시간 중복 또는 근무 범위 초과");
    prev = b;
  }
  return { start, end, pauses };
}
// Worked, night (22-06) and overtime (over 8 hours) minutes of a shift record.
export function minutesOf(actual) {
  const { start, end, pauses } = workIntervals(actual);
  let work = 0,
    night = 0;
  for (let t = start; t < end; t++) {
    if (pauses.some(([a, b]) => a <= t && t < b)) continue;
    work++;
    if (t % 1440 >= 1320 || t % 1440 < 360) night++;
  }
  return { work, night, overtime: Math.max(0, work - 480) };
}
// Contracted work minutes of a planned shift (breaks excluded).
export const scheduledMinutes = (s) => minutesOf(s).work;
// Wage parts at an hourly rate, before allowances. Shared by pay() and the
// decomposition of an inclusive daily wage so both always agree.
function parts(rate, hourly, m) {
  return {
    base: Math.round((hourly * Math.min(m.work, 480)) / 60),
    extra: Math.round((hourly * m.overtime * (rate.premium ? 1.5 : 1)) / 60),
    dark: rate.premium ? Math.round((hourly * m.night) / 120) : 0,
    // The overtime component already includes 50% after 8 hours.
    holiday:
      rate.premium && rate.holiday ? Math.round((hourly * m.work) / 120) : 0,
  };
}
const inclusive = (s) => s.wage === "daily" && !!s.inclusive;
// The hourly rate every calculation uses. A daily wage is converted to its
// ordinary hourly rate. A plain daily wage covers only the contracted minutes
// (at most 8 hours). An inclusive one also covers the planned overtime, night
// and holiday premiums, so it is divided by those weighted hours.
export function hourlyOf(s) {
  if (s.wage !== "daily") {
    if (!(Number.isInteger(s.hourly) && s.hourly > 0))
      throw Error("기준 시급을 입력하세요.");
    return s.hourly;
  }
  if (!(Number.isInteger(s.daily) && s.daily > 0))
    throw Error("일급을 입력하세요.");
  const m = minutesOf(s);
  if (!m.work) throw Error("실근무 시간이 없습니다.");
  if (!inclusive(s)) {
    if (m.work > 480)
      throw Error(
        "소정근로가 8시간을 넘는 일급은 '연장·야간·휴일 가산 포함'을 선택하거나 시급으로 입력하세요.",
      );
    return (s.daily * 60) / m.work;
  }
  if (s.fixed)
    throw Error(
      "가산 포함 일급에는 고정 야간수당을 함께 쓰지 않습니다. 야간 가산은 일급 안에서 계산합니다.",
    );
  const weighted =
    Math.min(m.work, 480) +
    m.overtime * (s.premium ? 1.5 : 1) +
    (s.premium ? m.night / 2 : 0) +
    (s.premium && s.holiday ? m.work / 2 : 0);
  return (s.daily * 60) / weighted;
}
// How the planned daily wage splits into base and premiums (for the contract).
export function dailyParts(s) {
  const h = hourlyOf(s);
  const m = minutesOf(s);
  const p = parts(s, h, m);
  // Rounding is absorbed by the base so the parts add up to the daily wage.
  const covered = inclusive(s) ? p.extra + p.dark + p.holiday : 0;
  return { ...m, ...p, base: s.daily - covered, hourly: h };
}
const hm = (n) =>
  Math.floor(n / 60) + "시간" + (n % 60 ? " " + (n % 60) + "분" : "");
// "시급 13,000원" or "일급 100,000원 (소정 8시간 · 시간급 12,500원)"
export function wageLabel(s) {
  if (s.wage !== "daily") return "시급 " + won(s.hourly || 0);
  let detail = "";
  try {
    const h = hourlyOf(s);
    detail =
      " (" +
      (inclusive(s) ? "연장·야간·휴일 가산 포함 · " : "") +
      "소정 " +
      hm(scheduledMinutes(s)) +
      " · 시간급 " +
      (Number.isInteger(h) ? "" : "약 ") +
      won(Math.floor(h)) +
      ")";
  } catch {}
  return "일급 " + won(s.daily || 0) + detail;
}
// Contract sentence listing what an inclusive daily wage already contains.
export function dailyBreakdown(s) {
  const d = dailyParts(s);
  const items = ["기본급 " + hm(Math.min(d.work, 480)) + " " + won(d.base)];
  if (d.extra)
    items.push(
      "연장 " + d.overtime + "분 " + (s.premium ? "150% " : "") + won(d.extra),
    );
  if (d.dark) items.push("야간 가산 " + d.night + "분 " + won(d.dark));
  if (d.holiday) items.push("휴일 가산 " + won(d.holiday));
  return items.join(" + ") + " = 일급 " + won(s.daily);
}
export function pay(rate, actual) {
  const hourly = hourlyOf(rate);
  const m = minutesOf(actual);
  const { work, night, overtime } = m;
  if (!work) throw Error("실근무 시간이 없습니다.");
  const p = parts(rate, hourly, m);
  if (rate.wage === "daily") {
    // Working at least the planned minutes earns exactly the agreed daily wage
    // for the part it covers; rounding differences go to the base.
    const plan = minutesOf(rate);
    if (work >= plan.work) {
      const q = parts(rate, hourly, plan);
      const covered = inclusive(rate)
        ? q.base + q.extra + q.dark + q.holiday
        : q.base;
      p.base += rate.daily - covered;
    }
  }
  const { base, extra, dark, holiday } = p;
  const total =
    base +
    rate.meal +
    extra +
    Math.max(rate.fixed, dark) +
    holiday +
    (rate.transport || 0) +
    (rate.allowance || 0);
  return { work, night, overtime, base, extra, dark, holiday, total };
}
export const day = (offset = 0) =>
  new Date(Date.now() + 32400000 + offset * 86400000)
    .toISOString()
    .slice(0, 10);
export const won = (n) => n.toLocaleString("ko-KR") + "원";
export const sampleShift = {
  date: day(1),
  site: "가상 물류센터",
  employer: "예시물류",
  signer: "김예시",
  start: "09:00",
  end: "18:00",
  breaks: "12:00-13:00",
  hourly: 13000,
  meal: 10000,
  fixed: 0,
  premium: true,
  clauses: {
    place: "가상 물류센터 1동",
    task: "입고 상품 검수 및 분류",
    payday: "근무일 다음 영업일",
    method: "근로자 본인 명의 계좌로 이체",
    leave: "주휴일은 요건 충족 시 일요일, 그 외 법정 휴일은 관계 법령에 따름",
    address: "서울시 가상구 예시로 1",
    contact: "02-000-0000",
    representative: "김예시",
    annual: "근로기준법에 따른 연차 유급휴가 부여",
    bonus: "없음",
    employment: "적용",
    accident: "적용",
    health: "미적용 (예시)",
    pension: "미적용 (예시)",
  },
  conditions: "근무 시작 전 1동 안내 데스크에서 담당자와 만납니다.",
};
export const clauseLabels = {
  place: "근무 장소",
  task: "담당 업무",
  payday: "임금 지급일",
  method: "지급 방법",
  leave: "휴일·휴가",
};
export const insuranceLabels = {
  employment: "고용보험",
  accident: "산재보험",
  health: "건강보험",
  pension: "국민연금",
};
export const fullLabels = {
  ...clauseLabels,
  leave: "휴일·주휴일",
  annual: "연차 유급휴가",
  bonus: "상여금·지급 조건",
  ...insuranceLabels,
  address: "사업체 소재지",
  contact: "사업체 연락처",
  representative: "대표자 성명",
};
export const labelsFor = (clauses) =>
  clauses?.address ? fullLabels : clauseLabels;
export function contractRows(s) {
  const f = s.clauses?.address ? s.clauses : null;
  const overnight = s.end < s.start;
  const last =
    f && overnight && s.date
      ? new Date(Date.parse(s.date) + 86400000).toISOString().slice(0, 10)
      : s.date;
  const p = pay(s, s),
    t = s.contractTemplate;
  return [
    ["사업주", s.employer + "  ·  승인 권한자 " + s.signer],
    ...(f
      ? [
          [
            "사업체 정보",
            "대표자 " + f.representative + " · " + f.contact + "\n" + f.address,
          ],
          [
            "근로계약 기간",
            (s.date || "작성 전") +
              " ~ " +
              (last || "작성 전") +
              " (해당 근무조 종료까지)",
          ],
          [
            "소정근로일",
            (s.date || "작성 전") + " 출근 · 1회 근무 · " + s.site,
          ],
        ]
      : [["근로일", s.date + "  ·  " + s.site]]),
    ...(s.clauses
      ? [
          ["근무 장소", s.clauses.place],
          ["담당 업무", s.clauses.task],
        ]
      : []),
    [
      "근로시간",
      s.start +
        " ~ " +
        (s.end < s.start ? "다음 날 " : "") +
        s.end +
        "  ·  실근무 예정 " +
        Math.floor(p.work / 60) +
        "시간 " +
        (p.work % 60) +
        "분",
    ],
    ["무급 휴게", s.breaks || "없음"],
    ...(f
      ? [
          [
            "소정근로시간",
            Math.min(p.work, 480) +
              "분 · 예정 연장 " +
              p.overtime +
              "분 (일 8시간 기준)",
          ],
          ["상여금·지급 조건", f.bonus],
          [
            "임금 계산",
            s.wage === "daily" && s.inclusive
              ? "가산 포함 일급제 · " +
                dailyBreakdown(s) +
                ". 일급에는 위에 적은 시간만큼의 연장·야간·휴일 근로 대가만 포함되며, 이를 넘는 연장·야간·휴일 근로는 시간급 기준으로 별도 지급합니다. 조퇴·지각 등 미근로 시간은 시간급 기준으로 비례 차감합니다."
              : s.wage === "daily"
                ? "일급제 · 소정근로시간을 모두 근무하면 일급 전액을 지급합니다. 시간급(일급 ÷ 소정근로시간)으로 조퇴·지각 등 미근로 시간은 비례 차감하고, 소정근로 초과분과 가산액을 더해 약정 수당과 합산합니다."
                : "실근로 분수 × 시급 ÷ 60에 약정 수당 및 해당 가산액을 합산합니다.",
          ],
        ]
      : []),
    [
      "임금 구성",
      wageLabel(s) +
        "  ·  기본급 " +
        won(p.base) +
        "  ·  식대 " +
        won(s.meal) +
        "\n교통비 " +
        won(s.transport || 0) +
        "  ·  기타수당 " +
        won(s.allowance || 0) +
        "  ·  고정 야간수당 " +
        won(s.fixed),
    ],
    [
      "가산 기준",
      (s.premium
        ? "일 8시간 초과 50% 가산 · 야간(22~06시) 50%와 고정 야간수당 중 큰 금액 지급"
        : "추가 가산 없음") +
        (s.holiday
          ? s.premium
            ? "\n휴일 근무 · 실근무 전체 50% 추가 가산"
            : "\n휴일 근무 · 가산 미적용"
          : ""),
    ],
    ["예상 일급", won(p.total) + "  ·  공제 전, 실제 근태에 따라 정산"],
    ...(s.clauses
      ? Object.entries(labelsFor(s.clauses))
          .slice(2, 5)
          .map(([k, label]) => [label, s.clauses[k]])
      : []),
    ...(f
      ? [
          ["연차 유급휴가", f.annual],
          [
            "사회보험 적용",
            Object.entries(insuranceLabels)
              .map(([k, label]) => label + " · " + f[k])
              .join("\n"),
          ],
          [
            "계약서 교부",
            "사업주는 계약 체결 시 근로자의 요구와 관계없이 계약서 사본을 교부합니다. 전자 교부에 동의한 경우 서명본을 저장할 수 있으며 종이 사본도 요청할 수 있습니다.",
          ],
          [
            "성실 이행",
            "사업주와 근로자는 근로계약, 취업규칙 및 적용되는 단체협약을 성실히 이행합니다.",
          ],
          [
            "기타",
            "이 계약에 정하지 않은 사항은 근로기준법 등 관계 법령에 따릅니다.",
          ],
        ]
      : []),
    [s.clauses ? "추가 조건" : "근로조건", s.conditions],
    ...(s.layout?.id ? [["회사 양식 SHA-256", s.layout.id]] : []),
    ...(t
      ? [
          ["센터 특약", "제" + t.version + "판 · " + t.body],
          ...(t.seal ? [["전자직인 문구", t.seal]] : []),
          ...(t.markHash ? [["사업주 손서명 SHA-256", t.markHash]] : []),
        ]
      : []),
  ];
}
export const terms = (s) =>
  contractRows(s)
    .map((row) => row.join(" "))
    .join("\n");

// Individual terms survive subsequent amendments without changing the shift or other workers.
export function contractFields(s, a) {
  return {
    clauses: a?.change?.clauses ?? a?.contract?.clauses ?? s.clauses,
    conditions: a?.change?.conditions ?? s.conditions,
  };
}
export function correctionDiff(before, after) {
  const labels = before.clauses ? labelsFor(before.clauses) : {};
  return [
    ...Object.entries(labels).map(([k, label]) => [
      label,
      before.clauses[k],
      after.clauses[k],
    ]),
    [
      before.clauses ? "추가 조건" : "근로조건",
      before.conditions,
      after.conditions,
    ],
  ].filter(([, old, next]) => old !== next);
}
