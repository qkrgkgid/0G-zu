import { day } from "./domain.js";
import { levels, wishes } from "./suitability.js";

// Columns of the staff workbook, in order. Name and phone are the key; every
// other cell may stay blank. `secret` columns need the
// right to register accounts, `card` columns
// need the right to edit personnel cards.
export const columns = {
  name: { label: "이름", required: true },
  phone: { label: "연락처", required: true },
  resident: { label: "주민등록번호", secret: true, width: 20 },
  bank: { label: "은행", secret: true, width: 14 },
  account: { label: "계좌번호", secret: true },
  holder: { label: "예금주", secret: true, width: 14 },
  license: { label: "자격증", width: 34 },
  memo: { label: "메모", width: 28 },
  age: { label: "나이", width: 8 },
  gender: { label: "성별", width: 8, list: ["남", "여"] },
  nation: { label: "국적", card: true, width: 10, list: ["내국인", "외국인"] },
  permit: { label: "취업자격 확인", card: true, width: 14, list: ["예"] },
  until: { label: "체류기간 만료일", card: true, width: 16 },
  guardian: { label: "보호자 동의 확인", card: true, width: 16, list: ["예"] },
  skill: { label: "숙련도", card: true, width: 10, list: levels },
  preference: { label: "근무 희망", card: true, width: 10, list: wishes },
};
export const workerColumns = (secrets, card) =>
  Object.fromEntries(
    Object.entries(columns).filter(
      ([, x]) => (secrets || !x.secret) && (card || !x.card),
    ),
  );

export const guide = [
  ["이름 · 연락처", "필수. 나머지 칸은 비워 둘 수 있습니다."],
  [
    "이미 등록된 직원",
    "이름과 연락처가 같으면 적은 칸만 바뀝니다. 빈 칸은 기존 내용을 그대로 둡니다. 등록된 주민등록번호와 계좌는 총괄 관리자만 바꿀 수 있습니다.",
  ],
  [
    "주민등록번호",
    "13자리. 외국인은 외국인등록번호. 나이와 성별 칸이 비어 있으면 자동으로 채웁니다.",
  ],
  [
    "은행 · 계좌번호",
    "본인 명의 계좌만. 함께 적습니다. 계좌번호는 앞자리 0이 사라지지 않게 텍스트로 붙여 넣으세요.",
  ],
  [
    "예금주",
    "비우면 직원 이름으로 등록합니다. 이름과 다르면 등록되지 않습니다.",
  ],
  [
    "자격증",
    "증빙을 확인한 자격증만. 여러 개는 쉼표로, 만료일은 괄호로 적습니다. 예) 지게차운전기능사(2030-12-31), 안전교육",
  ],
  [
    "국적",
    "내국인 또는 외국인. 신분증을 직접 확인한 경우에만 적습니다. 주민등록번호나 나이가 함께 있어야 합니다.",
  ],
  [
    "취업자격 확인 · 체류기간 만료일",
    "외국인은 둘 다 필요합니다. 예 / 2030-12-31",
  ],
  ["보호자 동의 확인", "18세 미만은 친권자 동의서를 받은 뒤 '예'로 적습니다."],
  ["숙련도 · 근무 희망", levels.join(", ") + " / " + wishes.join(", ")],
];

const fail = (message) => {
  throw Error(message);
};
const real = (date) =>
  !Number.isNaN(Date.parse(date)) &&
  new Date(date).toISOString().slice(0, 10) === date;

// Resident or foreigner registration number. The old check digit is not
// tested: numbers issued since October 2020 no longer carry one.
export function residentInfo(value, today = day()) {
  const number = String(value).replace(/[\s-]/g, "");
  if (!/^[0-9]{6}[1-8][0-9]{6}$/.test(number))
    fail("주민등록번호 13자리를 확인하세요.");
  const code = Number(number[6]);
  const birth =
    ([1, 2, 5, 6].includes(code) ? "19" : "20") +
    number.slice(0, 2) +
    "-" +
    number.slice(2, 4) +
    "-" +
    number.slice(4, 6);
  if (!real(birth) || birth > today)
    fail("주민등록번호의 생년월일을 확인하세요.");
  const age =
    Number(today.slice(0, 4)) -
    Number(birth.slice(0, 4)) -
    (today.slice(5) < birth.slice(5) ? 1 : 0);
  return {
    number,
    shown: number.slice(0, 6) + "-" + number[6] + "******",
    age,
    gender: code % 2 ? "남" : "여",
    foreign: code >= 5,
  };
}

export const ageGroup = (age) =>
  age >= 18 ? "adult" : age >= 15 ? "minor" : "child";

export function certificates(text) {
  const rows = text
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const [, name, until = ""] = x.match(/^(.*?)\s*(?:\(([^()]*)\))?$/);
      if (!name) fail("자격증 이름을 확인하세요.");
      // Parentheses that hold no date belong to the name.
      if (!/^\d{4}/.test(until)) return { name: x, until: "" };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || !real(until))
        fail("자격증 만료일은 (2030-12-31)처럼 적으세요.");
      return { name, until };
    });
  if (new Set(rows.map((x) => x.name)).size !== rows.length)
    fail("중복된 자격증입니다.");
  return rows;
}

// Reads the optional cells of one row. A blank cell is left out entirely.
export function extras(row, known) {
  const cell = (k) => (row[k] ?? "").trim();
  for (const [k, x] of Object.entries(columns))
    if (x.list && k !== "gender" && cell(k) && !x.list.includes(cell(k)))
      fail(x.label + "은(는) " + x.list.join(", ") + " 중에서 적으세요.");
  const out = {};
  if (cell("resident")) out.resident = residentInfo(cell("resident"));
  if (cell("bank") || cell("account") || cell("holder")) {
    if (!cell("bank") || !cell("account"))
      fail("은행과 계좌번호를 함께 적으세요.");
    out.bank = {
      bank: cell("bank"),
      account: cell("account").replace(/[\s-]/g, ""),
      holder: cell("holder") || cell("name"),
    };
  }
  const nation = cell("nation");
  if (nation) {
    const age = out.resident?.age ?? (cell("age") || known?.age);
    if (age === undefined || age === "")
      fail("국적을 등록하려면 주민등록번호나 나이를 함께 적으세요.");
    if (out.resident && out.resident.foreign !== (nation === "외국인"))
      fail("국적과 주민등록번호 뒷자리 첫 숫자가 맞지 않습니다.");
    out.eligibility = {
      age: ageGroup(Number(age)),
      nation: nation === "외국인" ? "foreign" : "local",
      guardian: cell("guardian") === "예",
      permit: cell("permit") === "예",
      until: cell("until"),
    };
  } else if (cell("permit") || cell("until") || cell("guardian"))
    fail("국적을 함께 적으세요.");
  if (cell("skill")) out.skill = levels.indexOf(cell("skill"));
  if (cell("preference")) out.preference = cell("preference");
  if (cell("license")) out.certificates = certificates(cell("license"));
  return out;
}
