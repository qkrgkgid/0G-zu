import { createServer } from "node:http";
import { messageCounts, renderNote, batches } from "./messaging.js";
import { invoiceLines, sales, outstanding, balance } from "./sales.js";
import { dailyTax, margins, payouts } from "./finance.js";
import { transferBook } from "./transfer.js";
import { rosterVersion } from "./roster.js";
import { plan } from "./planning.js";
import { overview } from "./overview.js";
import { staffing, payError, bounds, punch } from "./onsite.js";
import { restore } from "./security.js";
import { ledger, months, purge } from "./operations.js";
import { stats } from "./staffing.js";
import { todayTasks } from "./today.js";
import { settle, summary, weekInfo } from "./payroll.js";
import { testPhone } from "./test-phone.js";
import { execFileSync } from "node:child_process";
import { sha256 } from "./contracts.js";
import { account, vault, totp } from "./security.js";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { pay, day, terms, sampleShift } from "./domain.js";
import { bulkRows } from "./repeat.js";
import { service } from "./server.js";
import Excel from "exceljs";
const s = {
  date: day(1),
  site: "1동",
  start: "15:00",
  end: "02:00",
  breaks: "19:00-20:00",
  hourly: 13000,
  meal: 10000,
  fixed: 0,
  premium: true,
  employer: "일터",
  signer: "대표",
  conditions: "매주 금요일 지급",
  count: 1,
};
test("자정 통과 및 연장·야간 중첩", () => {
  assert.deepEqual(pay(s, s), {
    base: 104000,
    extra: 39000,
    dark: 26000,
    holiday: 0,
    total: 179000,
    work: 600,
    overtime: 120,
    night: 240,
  });
  assert.equal(pay({ ...s, fixed: 15000 }, s).total, 179000);
  assert.equal(pay({ ...s, fixed: 30000 }, s).total, 183000);
});
test("일급제 · 시간급 환산, 비례 차감, 가산, 최저임금과 8시간 한도", async () => {
  const { inspectContract } = await import("./inspection.js");
  const { settle } = await import("./payroll.js");
  const { contractRows, wageLabel, hourlyOf } = await import("./domain.js");
  const daily = {
    ...sampleShift,
    date: "2026-03-02",
    start: "09:00",
    end: "18:00",
    breaks: "12:00-13:00",
    wage: "daily",
    daily: 100000,
    hourly: 0,
    meal: 0,
    fixed: 0,
    premium: true,
    holiday: false,
  };
  assert.equal(hourlyOf(daily), 12500);
  assert.equal(pay(daily, daily).base, 100000);
  assert.equal(pay(daily, daily).total, 100000);
  // 조퇴 2시간 → 시간급 기준 비례 차감
  assert.equal(pay(daily, { ...daily, end: "16:00" }).base, 75000);
  // 1시간 연장 → 시간급 × 1.5
  const late = pay(daily, { ...daily, end: "19:00" });
  assert.equal(late.extra, 18750);
  assert.equal(late.total, 118750);
  // 7시간 소정 근로: 8시간까지는 시간급 그대로, 이후 가산
  const seven = { ...daily, end: "17:00", daily: 91000 };
  assert.equal(hourlyOf(seven), 13000);
  assert.equal(pay(seven, { ...seven, end: "18:00" }).total, 104000);
  // 주휴수당도 시간급 기준
  assert.equal(
    settle(daily, daily, { eligible: true, average: 2400 }).weekly,
    100000,
  );
  assert.match(
    wageLabel(daily),
    /일급 100,000원 \(소정 8시간 · 시간급 12,500원\)/,
  );
  assert.match(
    new Map(contractRows(daily)).get("임금 구성"),
    /^일급 100,000원/,
  );
  // 최저임금: 2026년 10,320원 × 8시간 = 82,560원
  assert.ok(!inspectContract({ ...daily, daily: 82560 }).errors.length);
  assert.match(
    inspectContract({ ...daily, daily: 82559 }).errors.join(),
    /일급의 시간급 환산액이 2026년 최저시급 10,320원보다 1원 낮습니다/,
  );
  // 가산 포함을 고르지 않은 8시간 초과 일급은 받지 않는다
  assert.throws(
    () => pay({ ...daily, end: "19:00" }, daily),
    /연장·야간·휴일 가산 포함/,
  );
  assert.match(
    inspectContract({ ...daily, end: "19:00" }).errors.join(),
    /연장·야간·휴일 가산 포함/,
  );
  // 연장 포함 일급: 08~19시(휴게 1시간) 10시간, 일급 150,000원
  const { dailyBreakdown } = await import("./domain.js");
  const long = {
    ...daily,
    start: "08:00",
    end: "19:00",
    daily: 150000,
    inclusive: true,
  };
  // 150,000 ÷ (8 + 2 × 1.5)시간
  assert.ok(Math.abs(hourlyOf(long) - 150000 / 11) < 1e-9);
  assert.equal(
    dailyBreakdown(long),
    "기본급 8시간 109,091원 + 연장 120분 150% 40,909원 = 일급 150,000원",
  );
  assert.equal(pay(long, long).total, 150000);
  // 예정보다 1시간 더 → 시간급 × 1.5 별도 지급
  assert.equal(pay(long, { ...long, end: "20:00" }).total, 170455);
  // 8시간만 근무 → 포함된 연장분은 지급하지 않음
  assert.equal(pay(long, { ...long, end: "17:00" }).total, 109091);
  assert.match(
    new Map(contractRows(long)).get("임금 계산"),
    /가산 포함 일급제 · 기본급 8시간 109,091원 \+ 연장 120분 150% 40,909원 = 일급 150,000원.*별도 지급/,
  );
  assert.match(wageLabel(long), /연장·야간·휴일 가산 포함 · 소정 10시간/);
  // 야간 포함: 18~06시(휴게 1시간)에 150,000원이면 시간급 9,375원 → 최저임금 미달
  const night = {
    ...long,
    start: "18:00",
    end: "06:00",
    breaks: "00:00-01:00",
  };
  assert.equal(hourlyOf(night), 9375);
  assert.equal(pay(night, night).total, 150000);
  assert.match(
    inspectContract(night).errors.join(),
    /일급의 시간급 환산액이 2026년 최저시급/,
  );
  assert.ok(!inspectContract({ ...night, daily: 165120 }).errors.length);
  // 가산 포함 일급에 고정 야간수당을 함께 쓰지 않는다
  assert.throws(() => pay({ ...long, fixed: 10000 }, long), /고정 야간수당/);
  assert.throws(() => pay({ ...daily, daily: 0 }, daily), /일급을 입력/);
  // 기존 시급 근무조는 그대로
  assert.equal(wageLabel(s), "시급 13,000원");
});
test("중복 휴게와 근무 밖 시간 거부", () => {
  for (const breaks of [
    "12:00-13:00",
    "19:00-20:00,19:30-21:00",
    "01:30-02:30",
  ])
    assert.throws(() => pay(s, { ...s, breaks }));
});
test("센터 격리, 문자 선점, OTP, 정원, 서명과 정산 마감", async (t) => {
  const password = "only_for_unit_tests";
  const dbKey = randomBytes(32).toString("hex");
  const store = vault(":memory:", dbKey);
  const owner = account("admin", password);
  store.add(owner);
  const credentials = { name: owner.name, password, code: totp(owner.seed) };
  let clock = bounds(s)[0];
  const server = service(store, undefined, () => clock).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((r) => server.once("listening", r));
  const root = "http://127.0.0.1:" + server.address().port;
  let cookie = "",
    token = "",
    center,
    link,
    session;
  const envelope = testPhone();
  const api = async (path, data, status = 200) => {
    if (path.startsWith("phone/")) data = envelope(path.slice(6), data, token);
    const r = await fetch(root + "/" + path, {
      method: data ? "POST" : "GET",
      headers: {
        cookie,
        "content-type": "application/json",
        authorization: "Bearer " + token,
      },
      body: JSON.stringify(data),
    });
    if (r.headers.has("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    const b = await r.json();
    assert.equal(r.status, status, JSON.stringify(b));
    return b;
  };
  const admin = (op, b = {}, status) =>
    api("admin/" + op, { center, ...b }, status);
  const portal = (op, b = {}, status) =>
    api("portal/" + op, { link, session, ...b }, status);
  await api("admin/state", undefined, 401);
  await api("login", { password, name: "admin" }, 401);
  await api("login", credentials);
  await api("login", credentials, 401);
  center = (await admin("center", { name: "강남" })).key;
  const other = (await admin("center", { name: "동탄" })).key;
  const pair = await admin("pair");
  token = (await api("phone/pair", pair)).token;
  await api("phone/pair", pair, 400);
  for (const phone of ["01000000001", "01000000002"])
    await admin("worker", {
      name: "김일터",
      phone,
      memo: "",
      gender: "",
      age: "",
      license: "",
    });
  await admin("shift", { ...s, clauses: sampleShift.clauses });
  const current = async () => (await api("admin/state")).centers[0];
  const c = await current();
  const worker = c.workers[0].id,
    shift = c.shifts[0].id;
  await admin("survey", { center: other, worker }, 400);
  await admin("survey", { worker });
  const [j, k] = await Promise.all([
    api("phone/claim", {}),
    api("phone/claim", {}),
  ]);
  assert.ok(!j.id || !k.id);
  const job = j.id ? j : k;
  link = job.body.split("#")[1];
  await api("phone/report", {
    id: job.id,
    attempt: job.attempt,
    result: "sent",
  });
  await portal("state", {}, 400);
  await portal("otp");
  assert.equal((await api("admin/state")).jobs[0].body, "");
  const code = (await api("phone/claim", {})).body.match(/\d{6}/)[0];
  await portal("verify", { code: "000000" }, 400);
  session = (await portal("verify", { code })).session;
  await portal("verify", { code }, 400);
  const days = { [s.date]: "가능" };
  await portal("availability", { days });
  await admin("checkin", { worker, shift, start: "15:00" }, 400);
  await admin("availability", { worker: c.workers[1].id, days });
  await admin("invite", { worker, shift });
  await portal("accept", { shift }, 400);
  const invitation = (await api("phone/claim", {})).body;
  assert.match(invitation, /예상 일급 179,000원/);
  assert.ok(
    !invitation.includes(s.conditions) && !invitation.includes(s.signer),
  );
  link = invitation.split("#")[1];
  await portal("state", {}, 400);
  await portal("otp");
  session = (
    await portal("verify", {
      code: (await api("phone/claim", {})).body.match(/\d{6}/)[0],
    })
  ).session;
  await portal("availability", { days }, 400);
  const at = s.date + "T10:00";
  await admin(
    "reminder",
    { shift, previous: null, at: s.date + "T16:00" },
    400,
  );
  await admin("reminder", { shift, previous: null, at });
  await portal("accept", { shift });
  const reminder = (await api("admin/state")).jobs.find(
    (j) => j.kind === "출근 알림",
  );
  assert.equal(reminder.sendAt, Date.parse(at + ":00+09:00"));
  await admin("manual", { job: reminder.id }, 400);
  await admin("reminder", { shift, previous: null, at }, 400);

  await portal("decline", { shift }, 400);
  const proposal = (await portal("state")).shifts[0].proposal.digest;
  const sign = {
    shift,
    name: "김일터",
    agree: true,
    electronic: true,
    proposal,
  };
  await portal("sign", { ...sign, electronic: false }, 400);
  await portal("sign", { ...sign, proposal: "stale" }, 400);
  const first = (await portal("sign", sign)).shifts[0].entry.contract;
  await portal("sign", sign, 400);
  await portal("view", { shift, document: first.id });
  await portal("receive", { shift, document: first.id }, 400);
  async function download(doc, admin = false) {
    const path = admin ? "/admin/document" : "/portal/document";
    const r = await fetch(root + path, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        center,
        worker,
        shift,
        link,
        session,
        document: doc.id,
      }),
    });
    assert.equal(r.headers.get("content-type"), "application/pdf");
    const bytes = Buffer.from(await r.arrayBuffer());
    assert.equal(sha256(bytes), doc.pdfHash);
    return bytes;
  }
  const original = await download(first);
  const text = execFileSync("pdftotext", ["-", "-"], { input: original })
    .toString()
    .replace(/\s/g, "");
  assert.ok(
    text.includes("김일터") &&
      text.includes("일용근로계약서") &&
      text.includes("179,000원"),
  );
  assert.throws(() => store.document({ ...first, text: "changed" }));
  assert.throws(() => store.document({ ...first, pdfHash: "changed" }));
  await portal("receive", { shift, document: first.id });
  assert.deepEqual(await download(first, true), original);
  await api("phone/claim", {}); // previously queued acceptance notice
  async function renew() {
    await portal("state", {}, 400);
    link = (await api("phone/claim", {})).body.split("#")[1];
    await portal("otp");
    session = (
      await portal("verify", {
        code: (await api("phone/claim", {})).body.match(/\d{6}/)[0],
      })
    ).session;
    return (await portal("state")).shifts[0];
  }
  const request = { shift, document: first.id };
  await portal("requestPaper", { ...request, shift: "other" }, 400);
  await portal("requestPaper", request);
  await portal("requestPaper", request, 400);
  const args = { worker, shift, current: first.digest };
  await admin("reissue", args);
  const queued = store.read().jobs[0];
  await admin("reissue", args, 400);
  assert.equal(store.read().jobs[0].id, queued.id);
  assert.equal((await renew()).entry.contract.id, first.id);
  assert.deepEqual(await download(first), original);
  await admin("reissue", args, 400);
  assert.equal((await portal("state")).shifts[0].entry.contract.id, first.id);
  await admin("amend", {
    ...args,
    conditions: "변경된 집합 장소",
    reason: "현장 변경",
    approved: true,
  });
  const next = await renew();
  assert.equal(next.entry.contract.id, first.id);
  await portal("sign", sign, 400);
  const changed = (
    await portal("sign", { ...sign, proposal: next.proposal.digest })
  ).shifts[0].entry;
  assert.equal(changed.contract.version, 2);
  assert.equal(changed.contract.previous, first.digest);
  assert.ok(changed.previous[0].received);
  assert.ok(!changed.contract.received);
  assert.ok(changed.previous[0].paperRequested);
  assert.ok(!changed.contract.paperRequested);
  await portal("requestPaper", request, 400);
  const delivery = {
    ...request,
    worker,
    confirmed: true,
    digest: first.digest,
  };
  await admin(
    "deliverPaper",
    { ...delivery, digest: changed.contract.digest },
    400,
  );
  await admin("deliverPaper", { ...delivery, confirmed: false }, 400);
  await admin("deliverPaper", delivery);
  await admin("deliverPaper", delivery, 400);
  const paper = (await portal("state")).shifts[0].entry;
  assert.ok(paper.previous[0].paperDelivered);
  assert.ok(!paper.contract.paperDelivered && !paper.contract.received);
  assert.deepEqual(await download(first), original);
  await portal("view", { shift, document: first.id }, 400);
  await portal("view", { shift, document: changed.contract.id });
  await portal("receive", { shift, document: first.id }, 400);
  await download(changed.contract);
  await portal("receive", { shift, document: changed.contract.id });
  const snapshotFile = await store.snapshot(tmpdir());
  const restored = vault(await restore(snapshotFile, tmpdir(), dbKey), dbKey);
  assert.equal(restored.user("admin"), undefined);
  const recovered = restored.read();
  assert.ok(
    recovered.centers.every(
      (x) => x.paused && !x.gateway && x.workers.every((w) => !w.links),
    ),
  );
  assert.ok(
    recovered.jobs.every(
      (x) => !x.body && !["queued", "sending"].includes(x.status),
    ),
  );
  assert.ok(store.user("admin"));

  assert.deepEqual(restored.document(first), original);
  assert.equal(
    sha256(restored.document(changed.contract)),
    changed.contract.pdfHash,
  );
  restored.close();
  const events = (await current()).shifts[0].people[0].events;
  for (const type of [
    "근로자 화면 열람",
    "근로자 수령 확인",
    "근로자 PDF 제공",
    "계약서 재교부 문자 등록",
  ])
    assert.ok(events.some((e) => e.type === type));
  const issueQr = (mode) => admin("qr", { shift, mode });
  const scan = (mode, token, status = 200) =>
    portal("punch", { shift, mode, token, start: "01:23" }, status);
  const old = (await issueQr("in")).token;
  clock += 60000;
  await scan("in", old, 400);
  clock -= 60000;
  const fresh = (await issueQr("in")).token;
  await scan("in", old, 400);
  await scan("out", fresh, 400);
  await portal("punch", { shift: "other", mode: "in", token: fresh }, 400);
  await portal(
    "punch",
    { shift, mode: "in", token: fresh, session: "bad" },
    400,
  );
  assert.ok(!JSON.stringify(await current()).includes(fresh));
  const scanned = await scan("in", fresh);
  assert.equal(scanned.shifts[0].entry.checkin, "15:00");
  await scan("in", fresh, 400);
  clock = bounds(s)[1];
  const out = (await issueQr("out")).token;
  await scan("out", out);
  await scan("out", out, 400);
  assert.equal((await current()).shifts[0].people[0].checkout, "02:00");
  await admin("attend", { ...s, worker, shift }, 400);
  await admin(
    "attend",
    { ...s, worker, shift, punchRevision: clock, end: "01:20" },
    400,
  );
  await admin("attend", { ...s, worker, shift, punchRevision: clock });
  const corrupt = store.read();
  const line = corrupt.centers.find((x) => x.id === center).shifts[0].people[0];
  line.pay.net++;
  store.save(corrupt);
  await admin("close", { worker, shift, revision: 1 }, 400);
  line.pay.net--;
  store.save(corrupt);
  await admin("close", { worker, shift, revision: 1 });
  await admin("attend", { ...s, worker, shift }, 400);
  const book = new Excel.Workbook();
  await book.xlsx.load(
    await (
      await fetch(root + "/admin/export/" + center, {
        method: "POST",
        body: JSON.stringify({ password }),
        headers: { cookie, "content-type": "application/json" },
      })
    ).arrayBuffer(),
  );
  assert.equal(book.worksheets[0].getCell("N2").value, 179000);
  assert.equal(book.worksheets[1].getCell("C2").value, 179000);
  assert.equal(book.worksheets[2].getCell("F2").value, 179000);
  const ledger = book.getWorksheet("임금대장");
  const heads = ledger.getRow(1).values;
  const cell = (name) => ledger.getRow(2).getCell(heads.indexOf(name)).value;
  assert.equal(cell("성명"), "김일터");
  assert.equal(cell("근로일수"), 1);
  assert.equal(cell("임금 총액"), 179000);
  assert.equal(cell("실지급액"), 179000);
  assert.equal(cell("지급일"), "미지급");
  assert.equal(cell("명세서 교부"), "미교부 1건");
  await admin("adjust", { worker, shift }, 400);
  await admin("paid", { worker, shift, date: day(), amount: 179001 }, 400);
  const before = store.read().workers.find((x) => x.id === worker).links;
  await admin("paid", {
    worker,
    shift,
    date: day(),
    amount: 179000,
    notify: true,
  });
  await admin("paid", { worker, shift, date: day(), amount: 179000 }, 400);
  {
    // The payslip text carries a fresh personal link to the shift. Keep the
    // verified session of the old link so the portal call below stays short.
    const state = store.read();
    const job = state.jobs.find((j) => j.kind === "임금명세서");
    assert.match(job.body, /임금명세서 · 지급액 179,000원/);
    const entry = state.centers
      .find((x) => x.id === center)
      .shifts[0].people.find((x) => x.id === worker);
    assert.equal(entry.slip.sent.job, job.id);
    link = job.body.split("/#").at(-1);
    const w = state.workers.find((x) => x.id === worker);
    assert.notEqual(w.links[shift].digest, before[shift].digest);
    w.links[shift] = { ...before[shift], digest: w.links[shift].digest };
    store.save(state);
  }
  const pdf = await fetch(root + "/portal/payslip", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ link, session, shift }),
  });
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  const content = execFileSync("pdftotext", ["-", "-"], {
    input: Buffer.from(await pdf.arrayBuffer()),
  })
    .toString()
    .replace(/\s/g, "");
  assert.ok(
    content.includes("임금명세서") &&
      content.includes("근로기준법제48조제2항") &&
      !content.includes("내부정산용") &&
      content.includes("지급액179,000원") &&
      content.includes("김일터"),
  );
  const slip = store
    .read()
    .centers.find((x) => x.id === center)
    .shifts[0].people.find((x) => x.id === worker).slip;
  assert.ok(slip.viewed && slip.last && !slip.issued);
  await admin("retention", { worker, date: day(-1), revision: 0 });
  await admin(
    "purge",
    { worker, revision: 1, approved: true, confirm: "김일터" },
    400,
  );
  await admin("disconnect");
  await api("phone/claim", {}, 400);
  assert.ok(store.logs().some((e) => e.event === "export"));
  const limited = account("manager", password, center);
  store.add(limited);
  await api("login", {
    name: limited.name,
    password,
    code: totp(limited.seed),
  });
  const view = await api("admin/state");
  assert.deepEqual(
    view.centers.map((c) => c.id),
    [center],
  );
  assert.equal(view.centers[0].workers[0].phone, "010****0001");
  assert.ok(view.jobs.every((j) => !j.body));
  await admin("purge", {}, 403);
  await admin("retention", {}, 403);
  await admin("pair", {}, 403);
  await admin("shift", { ...s, center: other }, 403);
  await api("admin/export/" + center, { password }, 403);
  store.remove("manager");
  await api("admin/state", undefined, 401);
  store.close();
});

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";

test("RFC 6238 SHA1 6자리 값", () => {
  assert.equal(
    totp(Buffer.from("12345678901234567890").toString("hex"), 1),
    "287082",
  );
});
test("v1 이전, 백업 복구, 키 오류와 무결성 검사", async () => {
  const dir = mkdtempSync(tmpdir() + "/day-sec-"),
    file = dir + "/day.db";
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE state(k INTEGER PRIMARY KEY,body TEXT NOT NULL)");
  const sample = {
    centers: [
      {
        id: "abc",
        name: "테스트센터",
        workers: [{ name: "시험사용자", phone: "01012345678", link: "old" }],
        device: "device",
        shifts: [],
      },
    ],
    jobs: [{ body: "test-message", status: "queued" }],
  };
  old.prepare("INSERT INTO state VALUES(1,?)").run(JSON.stringify(sample));
  old.close();
  const key = randomBytes(32).toString("hex");
  assert.throws(() => vault(file, ""));
  const store = vault(file, key);
  assert.throws(() => store.read());
  store.migrate();
  const c = store.read().centers[0];
  assert.equal(c.workers[0].name, "시험사용자");
  assert.ok(!c.device && !c.workers[0].link);
  assert.equal(store.read().jobs[0].status, "cancelled");
  const u = account("admin", "example-test-password");
  store.add(u);
  const snapshot = await store.snapshot(dir);
  store.close();
  for (const path of [file, snapshot]) {
    const bytes = readFileSync(path);
    for (const text of [
      "시험사용자",
      "01012345678",
      "test-message",
      u.seed,
      u.password,
      "example-test-password",
    ])
      assert.ok(!bytes.includes(text));
  }
  const wrong = vault(file, randomBytes(32).toString("hex"));
  assert.throws(() => wrong.read());
  wrong.close();
  const restored = vault(snapshot, key);
  assert.equal(restored.user("admin").seed, u.seed);
  assert.deepEqual(restored.read().centers[0], c);
  restored.close();
  const tamper = new DatabaseSync(file);
  tamper.exec("UPDATE state SET body=substr(body,1,length(body)-8)");
  tamper.close();
  const corrupt = vault(file, key);
  assert.throws(() => corrupt.read());
  corrupt.close();
});

import { roleOf, adminView } from "./access.js";
test("기존 계정 호환 및 잘못된 직무 거부", () => {
  assert.equal(roleOf({ center: null }), "owner");
  assert.equal(roleOf({ center: "A" }), "manager");
  for (const role of ["owner", "unknown", "__proto__", null])
    assert.throws(() => roleOf({ center: "A", role }));
  assert.throws(() => roleOf({ center: null, role: "field" }));
});
test("직무별 허용 업무, 데이터 제한, 직무 변경 시 세션 폐기", async (t) => {
  const db = vault(":memory:", randomBytes(32).toString("hex"));
  const password = "only-for-roles-test";
  const worker = {
    id: "w",
    name: "홍길동",
    phone: "01012345678",
    days: { [day()]: "가능" },
    links: { survey: { digest: "hidden" } },
    memo: "private",
    profileLog: [{ reason: "private" }],
    profile: { hold: { reason: "hidden" } },
    license: "면허",
  };
  const morning = {
    ...s,
    id: "today",
    date: day(),
    people: [{ id: "w", status: "확정", contract: { text: "private" } }],
  };
  db.save({
    centers: [
      {
        id: "A",
        name: "동탄",
        workers: [
          worker,
          { ...worker, id: "waiting", name: "예비", phone: "01000000000" },
        ],
        shifts: [
          morning,
          { ...morning, id: "late", date: day(-1) },
          {
            ...morning,
            id: "closed",
            start: "09:00",
            end: "18:00",
            date: day(-1),
          },
          { ...morning, id: "next", date: day(1) },
        ],
      },
      { id: "B", name: "다른 센터", workers: [], shifts: [] },
    ],
    jobs: [],
  });
  const server = service(db, undefined, () => bounds(morning)[0]).listen(
    0,
    "127.0.0.1",
  );
  await new Promise((r) => server.once("listening", r));
  t.after(() => {
    server.close();
    db.close();
  });
  const root = "http://127.0.0.1:" + server.address().port;
  const body = {
    center: "A",
    worker: "w",
    shift: "today",
    start: "15:00",
    end: "02:00",
    breaks: "19:00-20:00",
  };
  for (const role of ["dispatch", "field", "payroll"]) {
    const u = account(role, password, "A", role);
    db.add(u);
    const r = await fetch(root + "/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: role, password, code: totp(u.seed) }),
    });
    assert.equal(r.status, 200);
    const headers = {
      cookie: r.headers.get("set-cookie").split(";")[0],
      "Content-Type": "application/json",
    };
    async function api(op, expected = 200, values = {}) {
      const res = await fetch(root + "/admin/" + op, {
        headers,
        ...(op === "state"
          ? {}
          : { method: "POST", body: JSON.stringify({ ...body, ...values }) }),
      });
      assert.equal(res.status, expected, role + " " + op);
      return res.json();
    }
    const view = await api("state");
    assert.equal(view.role, role);
    assert.equal(view.centers.length, 1);
    const c = view.centers[0];
    assert.doesNotMatch(
      JSON.stringify(view),
      /01012345678|private|hidden|contract|history|signer|conditions/,
    );
    for (const op of [
      "surveyBatch",
      "cancelBatch",
      "template",
      "profile",
      "criteria",
      "billing",
      "client",
      "invoice",
      "invoicePdf",
      "receipt",
      "revise",
      "block",
      "pause",
      "resume",
      "retry",
      "document",
      "amend",
      "reissue",
      "center",
      "rate",
      "purge",
      "retention",
      "reminder",
      "importShifts",
      "editWorker",
      "pair",
      "shift",
      "manual",
      "export/A",
    ])
      await api(op, 403);
    if (role !== "dispatch") {
      assert.deepEqual(c.workers, [{ id: "w", name: "홍길동" }]);
      assert.deepEqual(view.jobs, []);
      await api("invite", 403);
      await api("candidates", 403);
      await api("standby", 403);
      await api("importWorkers", 403);
    }
    if (role !== "field") {
      await api("absence", 403);
      await api("qr", 403);
    }
    if (role !== "payroll") {
      assert.doesNotMatch(
        JSON.stringify(view),
        /"(pay|meal|hourly|fixed|premium)"/,
      );
      await api("close", 403);
      await api("adjust", 403);
      await api("paid", 403);
      await api("payslip", 403);
    }
    if (role === "dispatch") {
      assert.equal(c.workers[0].phone, "010****5678");
      await api("survey", 403, { center: "B" });
      await api("survey");
      await api("attend", 403);
    } else if (role === "field") {
      assert.deepEqual(
        c.shifts.map((s) => s.id),
        ["today", "late"],
      );
      await api("qr", 403, { center: "B", mode: "in" });
      await api("qr", 403, { shift: "next", mode: "in" });
      const live = await api("qr", 200, { mode: "in" });
      assert.equal(live.token.length, 48);
      assert.ok(!JSON.stringify(await api("state")).includes(live.token));
      await api("checkin", 403, { shift: "next" });
      await api("attend", 403, { shift: "closed" });
      await api("checkin", 403, { center: "B" });
      await api("checkin");
      await api("attend");
      assert.doesNotMatch(JSON.stringify(await api("state")), /"pay"/);
    } else {
      assert.equal(c.shifts[0].people[0].pay.total, 179000);
      await api("attend", 403);
      await api("close", 403, { center: "B" });
      const edit = {
        revision: 1,
        average: 1200,
        eligible: false,
        adjustment: 3000,
        deduction: 2000,
        detail: "소득세 2,000원",
        reason: "식대 정정",
      };
      await api("adjust", 400, { ...edit, detail: "" });
      await api("adjust", 200, edit);
      await api("adjust", 400, edit);
      await api("close", 400, { revision: 1 });
      await api("close", 200, { revision: 2 });
      const updated = (await api("state")).centers[0].shifts[0].people[0];
      assert.equal(updated.pay.net, 180000);
      assert.equal(updated.changes[1].before.total, 179000);
    }
    db.setRole(role, "manager");
    await api("state", 401);
  }
  assert.equal(db.logs().filter((x) => x.event === "role-changed").length, 3);
});

import { issue, quota } from "./phone.js";
test("발송 한도는 저장된 시각을 기준으로 재시도까지 합산", () => {
  const now = Date.now();
  const jobs = Array.from({ length: 15 }, (_, i) => ({
    phone: String(i),
    at: now - 1000,
  }));
  const j = {
    phone: "second",
    kind: "일반",
    body: "test",
    status: "queued",
    until: now + 2 * 86400000,
  };
  assert.throws(() => issue({}, jobs, j, now), /센터 문자/);
  assert.deepEqual(quota(jobs, now + 60000), { daily: 15, recent: 0 });
  const daily = [{ phone: "other", attempts: Array(200).fill(now - 60001) }];
  assert.throws(() => issue({}, daily, j, now), /센터 문자/);
  assert.throws(
    () =>
      issue(
        {},
        [{ phone: "second", attempts: Array(12).fill(now - 60001) }],
        j,
        now,
      ),
    /동일 번호/,
  );
  issue({}, daily, j, now + 86400000);
  assert.equal(j.status, "sending");
});
test("기기 서명 검증, 재사용 거부, 재시도와 발송 중지, 키 차단", async (t) => {
  const store = vault(":memory:", randomBytes(32).toString("hex"));
  const password = "test-password-only";
  const admin = account("admin", password);
  store.add(admin);
  const server = service(store).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => {
    server.close();
    store.close();
  });
  const root = "http://127.0.0.1:" + server.address().port;
  let cookie = "",
    token = "";
  async function post(path, data, status = 200) {
    const res = await fetch(root + path, {
      method: "POST",
      headers: {
        cookie,
        "Content-Type": "application/json",
        authorization: "Bearer " + token,
      },
      body: JSON.stringify(data),
    });
    if (res.headers.has("set-cookie"))
      cookie = res.headers.get("set-cookie").split(";")[0];
    assert.equal(res.status, status, path);
    return res.json();
  }
  await post("/login", { password, name: "admin", code: totp(admin.seed) });
  const center = (await post("/admin/center", { name: "테스트" })).key;
  const manage = (op, args = {}, status) =>
    post("/admin/" + op, { center, ...args }, status);
  const sign = testPhone(),
    second = testPhone();
  const pair = await manage("pair");
  const connected = await post("/phone/pair", sign("pair", pair));
  token = connected.token;
  const claim = (data = sign("claim", {}, token), status) =>
    post("/phone/claim", data, status);
  await claim({}, 400);
  await claim(second("claim", {}, token), 400);
  await claim(sign("claim", { time: Date.now() - 300000 }, token), 400);
  const signed = sign("claim", {}, token);
  await claim(signed);
  await claim(signed, 400);
  await manage("worker", {
    name: "시험",
    phone: "01000000000",
    age: "",
    gender: "",
    license: "",
    memo: "",
  });
  const worker = store.read().centers[0].workers[0].id;
  await manage("survey", { worker });
  const report = (j, result, status) =>
    post(
      "/phone/report",
      sign("report", { id: j.id, attempt: j.attempt, result }, token),
      status,
    );
  let previous;
  for (let i = 0; i < 3; i++) {
    const j = await claim();
    if (previous) await report(previous, "sent", 400);
    await report(j, "failed");
    await report(j, "failed");
    await report(j, "sent", 400);
    assert.equal(store.read().centers[0].failures, i + 1);
    if (i < 2) {
      await manage("retry", { job: j.id });
      await manage("retry", { job: j.id }, 400);
    }
    previous = j;
  }
  assert.ok((await claim()).stop);
  await manage("resume");
  await manage("retry", { job: previous.id }, 400);
  await manage("survey", { worker });
  const another = await claim();
  await report(another, "unknown");
  await manage("retry", { job: another.id }, 400);
  await manage("shift", { ...s, clauses: sampleShift.clauses });
  const d = store.read(),
    shift = d.centers[0].shifts[0].id;
  d.centers[0].shifts[0].people.push({ id: worker, status: "확정" });
  store.save(d);
  await manage("reminder", { shift, at: s.date + "T12:00", previous: null });
  const before = store.read().centers[0].shifts[0].notifyAt;
  assert.equal((await claim()).id, undefined);
  await manage("reminder", { shift, at: null, previous: before });
  assert.equal(store.read().jobs[0].status, "cancelled");
  await manage("reminder", { shift, at: s.date + "T11:00", previous: null });
  const due = store.read();
  due.jobs[0].sendAt = due.centers[0].shifts[0].notifyAt = Date.now() - 1000;
  store.save(due);
  const message = await claim();
  assert.match(message.body, /출근 예정/);
  assert.equal((await claim()).id, undefined);
  await report(message, "failed");
  await manage("retry", { job: message.id });
  const resent = await claim();
  assert.equal(resent.id, message.id);
  assert.notEqual(resent.attempt, message.attempt);
  await report(resent, "sent");
  await report(resent, "sent");
  assert.equal((await claim()).id, undefined);
  await manage(
    "reminder",
    { shift, at: s.date + "T13:00", previous: due.jobs[0].sendAt },
    400,
  );
  await manage("block", { fingerprint: connected.fingerprint });
  await claim(sign("claim", {}, token), 400);
  const fresh = await manage("pair");
  await post("/phone/pair", sign("pair", fresh), 400);
  assert.ok((await post("/phone/pair", second("pair", fresh))).token);
});

test("휴일 연장과 야간 중첩, 교통비 및 고정 수당", () => {
  const rate = { ...s, holiday: true, transport: 3000, allowance: 2000 };
  const p = settle(rate, s);
  assert.equal(p.holiday, 65000);
  assert.equal(p.extra, 39000);
  assert.equal(p.dark, 26000);
  assert.equal(p.total, 249000);
  assert.equal(settle({ ...rate, premium: false }, s).total, 145000);
  assert.throws(() => settle(rate, s, { deduction: 250000 }));
});
test("주휴 추정 상한, 주 경계 및 마감 상태별 집계", () => {
  const p = settle(s, s, {
    average: 1200,
    eligible: true,
    adjustment: 1000,
    deduction: 2000,
  });
  assert.equal(p.weekly, 52000);
  assert.equal(p.net, 230000);
  assert.equal(settle(s, s, { average: 899, eligible: true }).weekly, 0);
  assert.equal(settle(s, s, { average: 3000, eligible: true }).weekly, 104000);
  const entry = { id: "person", status: "확정", actual: s, pay: p };
  const shift = { ...s, id: "s1", date: "2026-08-10", people: [entry] };
  const other = {
    ...shift,
    id: "s2",
    date: "2026-08-16",
    people: [{ ...entry, closed: 1, pay: settle(s, s) }],
  };
  const third = {
    ...shift,
    id: "s3",
    date: "2026-08-17",
    people: [{ ...entry, closed: 1, paid: { date: "2026-08-20" } }],
  };
  const c = { shifts: [shift, other, third] };
  assert.deepEqual(weekInfo(c, other, "person"), {
    start: "2026-08-10",
    scheduled: 960,
    actual: 1200,
    missing: 0,
    assigned: true,
  });
  assert.equal(weekInfo(c, third, "person").assigned, false);
  assert.deepEqual(summary(c.shifts), {
    count: 3,
    gross: 643000,
    net: 639000,
    draft: 230000,
    unpaid: 179000,
    paid: 230000,
  });
});

async function adminFixture(t) {
  const store = vault(":memory:", randomBytes(32).toString("hex"));
  const password = "test-password-only";
  const admin = account("admin", password);
  store.add(admin);
  const server = service(store).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => {
    server.close();
    store.close();
  });
  const root = "http://127.0.0.1:" + server.address().port;
  let cookie = "",
    token = "";
  async function post(path, data, status = 200) {
    const res = await fetch(root + path, {
      method: "POST",
      headers: {
        cookie,
        "Content-Type": "application/json",
        authorization: "Bearer " + token,
      },
      body: JSON.stringify(data),
    });
    if (res.headers.has("set-cookie"))
      cookie = res.headers.get("set-cookie").split(";")[0];
    assert.equal(res.status, status, path);
    return res.json();
  }
  await post("/login", { password, name: "admin", code: totp(admin.seed) });
  const center = (await post("/admin/center", { name: "테스트" })).key;
  const manage = (op, args = {}, status) =>
    post("/admin/" + op, { center, ...args }, status);

  // Act as the paired sending phone for /phone/* calls.
  const useToken = (value) => (token = value);
  return { store, manage, post, center, useToken };
}

test("배정 취소 검토, 증감원, 서명 보존과 예비 인력 우선 추천", async (t) => {
  const { store, manage, post } = await adminFixture(t);
  const data = store.read(),
    c = data.centers[0],
    shift = "work";
  const link = randomBytes(24).toString("hex"),
    session = "portal",
    until = Date.now() + 600000;
  c.workers = [1, 2, 3, 4].map((i) => ({
    id: "w" + i,
    name: "근로자" + i,
    phone: "0100000000" + i,
    days: { [s.date]: "가능" },
  }));
  c.workers[0].links = {
    work: {
      digest: sha256(link),
      session: sha256(session),
      sessionEnd: until,
      expires: until,
    },
  };
  const contract = { digest: "old", conditions: s.conditions, version: 1 };
  c.shifts = [
    {
      ...s,
      id: shift,
      count: 2,
      people: [
        { id: "w1", status: "확정", contract },
        { id: "w2", status: "요청", until },
      ],
    },
  ];
  store.save(data);
  const current = () => store.read().centers[0].shifts[0];
  const change = () => ({
    shift,
    count: current().count,
    conditions: current().conditions,
    reason: "내부 사유",
    version: rosterVersion(current()),
    keep: [],
    cancelled: [],
    approved: true,
  });
  const stale = change();
  const request = { link, session, shift, reason: "일정 변경" };
  await post("/portal/withdraw", request);
  await post("/portal/withdraw", request, 400);
  assert.equal(current().people[0].status, "확정");
  await manage("revise", { ...stale, count: 3 }, 400);
  // Calling the whole shift off needs everybody picked, pending or not.
  await manage("revise", { ...change(), count: 0, cancelled: ["w1"] }, 400);
  await manage("revise", { ...change(), count: 3, keep: ["w1"] });
  assert.equal(current().people[0].withdrawal, undefined);
  assert.equal(current().count, 3);
  await manage("standby", { shift, worker: "w4", add: true });
  await manage("standby", { shift, worker: "w4", add: true }, 400);
  assert.equal((await manage("candidates", { shift })).candidates[0].id, "w4");
  const update = { ...change(), conditions: "정문에서 집합", count: 2 };
  await manage("revise", update);
  await manage("revise", update, 400);
  assert.equal(current().people[0].change.conditions, update.conditions);
  assert.deepEqual(current().people[0].contract, contract);
  assert.equal(
    store.read().jobs.filter((j) => j.status === "queued").length,
    2,
  );
  await post("/portal/state", request, 400);
  await manage("revise", { ...change(), cancelled: ["w1"] });
  assert.equal(current().people[0].status, "취소");
  assert.deepEqual(current().people[0].contract, contract);
  assert.equal(current().people[0].change, undefined);
  assert.equal(current().rosterLog.at(-1).actor, "admin");
  assert.ok(store.read().jobs.every((j) => !j.body.includes("내부 사유")));
  assert.deepEqual(
    store
      .read()
      .jobs.filter((j) => j.status === "queued")
      .map((j) => j.kind),
    ["배정 취소", "근무조건 변경"],
  );
  await manage("invite", { shift, worker: "w4" });
  assert.deepEqual(current().standby, []);
  const d = store.read();
  Object.assign(d.centers[0].shifts[0].people[2], {
    status: "확정",
    checkin: "15:00",
  });
  store.save(d);
  await manage(
    "revise",
    { ...change(), cancelled: ["w2", "w4"], count: 0 },
    400,
  );
  assert.equal(current().people[1].status, "요청");
});

test("일괄 등록 검증, 연락처 수정, 결원 보충 및 센터 간 중복 배정 차단", async (t) => {
  const { store, manage, center, post } = await adminFixture(t);
  const rows = ["01", "02", "03", "04"].map((n) => ({
    name: "테스트" + n,
    phone: "010-0000-00" + n,
    age: "",
    license: "",
    gender: "",
    memo: "",
  }));
  const repeated = await manage("importWorkers", { rows: [...rows, rows[0]] });
  assert.equal(repeated.errors[0].row, 6);
  await manage(
    "importWorkers",
    { rows: [...rows, rows[0]], commit: repeated.digest, approved: true },
    400,
  );
  assert.equal(store.read().centers[0].workers.length, 0);
  const preview = await manage("importWorkers", { rows });
  await manage("importWorkers", {
    rows,
    commit: preview.digest,
    approved: true,
  });
  await manage(
    "importWorkers",
    { rows, commit: preview.digest, approved: true },
    400,
  );
  const [first, second, third, fourth] = store.read().centers[0].workers;
  const edit = {
    ...first,
    worker: first.id,
    revision: 0,
    phone: "01000009999",
  };
  await manage("editWorker", edit, 400);
  await manage("editWorker", { ...edit, verified: true });
  await manage("editWorker", { ...edit, verified: true }, 400);
  const local = new Date(Date.now() + 9 * 3600000 - 60000).toISOString();
  const date = local.slice(0, 10);
  const end = new Date(Date.now() + 10 * 3600000).toISOString().slice(11, 16);
  const shifts = [
    {
      ...sampleShift.clauses,
      operator: "운영",
      site: "현장",
      start: local.slice(11, 16),
      end,
      breaks: "",
      holiday: "아니오",
      date,
      count: "2",
      employer: "고용",
      signer: "대표",
      conditions: "금요일 지급",
    },
  ];
  const result = await manage("importShifts", { rows: shifts });
  assert.deepEqual(result.errors, []);
  await manage("importShifts", {
    rows: shifts,
    approved: true,
    commit: result.digest,
  });
  const d = store.read(),
    c = d.centers[0],
    shift = c.shifts[0].id;
  assert.equal(c.shifts[0].hourly, c.rate.hourly);
  for (const w of c.workers) w.days[date] = "가능";
  c.shifts[0].people.push({
    id: first.id,
    status: "확정",
    contract: { digest: "saved" },
  });
  d.centers.push({
    id: "B",
    name: "다른 센터",
    workers: [fourth],
    shifts: [
      {
        ...c.shifts[0],
        id: "other",
        people: [{ id: fourth.id, status: "확정" }],
      },
    ],
  });
  store.save(d);
  const args = { shift, worker: first.id, absent: true, reason: "연락 확인" };
  await manage("absence", args);
  await manage("checkin", { shift, worker: first.id, start: "09:01" }, 400);
  assert.deepEqual(
    (await manage("candidates", { shift })).candidates.map((x) => x.id),
    [second.id, third.id],
  );
  await manage("invite", { shift, workers: [second.id, fourth.id] }, 400);
  assert.equal(store.read().jobs.length, 0);
  await manage("invite", { shift, workers: [second.id, third.id] });
  assert.equal(store.read().jobs.length, 2);
  const mark = (id, status) => {
    const data = store.read();
    data.centers[0].shifts[0].people.find((a) => a.id === id).status = status;
    store.save(data);
  };
  mark(second.id, "확정");
  mark(third.id, "확정");
  await manage("absence", { ...args, absent: false }, 400);
  // A pending request does not hold the seat: the person who is back takes it.
  mark(third.id, "요청");
  await manage("absence", { ...args, absent: false });
  assert.equal(
    store.read().centers[0].shifts[0].people.find((a) => a.id === third.id)
      .status,
    "만료",
  );
  assert.equal(
    store.read().centers[0].shifts[0].people[0].contract.digest,
    "saved",
  );
});

test("야간 지각과 조퇴 동시 판정 및 결근·미입력 구분", () => {
  const people = [
    { actual: { start: "00:10", end: "05:30" }, pay: { work: 320 } },
    { absent: true },
    {},
    { status: "거절" },
  ].map((a, i) => ({ status: "확정", id: String(i), ...a }));
  const { all } = stats([{ start: "23:50", end: "06:00", people }]);
  assert.deepEqual(all, {
    total: 3,
    present: 1,
    absent: 1,
    late: 1,
    early: 1,
    lateMinutes: 20,
    earlyMinutes: 30,
    minutes: 320,
  });
});

test("연도 경계 월별 인건비와 개인별 지급 이력", () => {
  const shifts = ["2025-12-31", "2026-01-01"].map((date, i) => ({
    date,
    people: [
      {
        id: "a",
        pay: { total: 120, net: 100 },
        paid: i ? { date, amount: 100 } : null,
        closed: true,
      },
    ],
  }));
  const series = months(shifts, "2026-01-23");
  assert.equal(series.length, 6);
  assert.equal(series[4].unpaid, 100);
  assert.equal(series[5].gross, 120);
  const row = ledger(shifts)[0];
  assert.equal(row.total, 200);
  assert.equal(row.paid, 100);
  assert.equal(row.items[0].paid, "2026-01-01");
});
test("파기 기한과 배정·발송 보호 및 다른 센터 보존", () => {
  const w = { id: "W", phone: "01000000000", retainUntil: day() };
  const a = { id: w.id, status: "확정" };
  const c = { id: "A", workers: [w], shifts: [{ people: [a] }] };
  const d = {
    centers: [c],
    jobs: ["A", "B"].map((center) => ({
      center,
      phone: w.phone,
      status: "sent",
      at: Date.now(),
    })),
  };
  assert.throws(() => purge(d, c, w), /기한/);
  w.retainUntil = day(-1);
  assert.throws(() => purge(d, c, w), /24시간/);
  d.jobs[0].at = 1;
  assert.throws(() => purge(d, c, w), /계약/);
  a.status = "거절";
  purge(d, c, w);
  assert.equal(c.workers.length, 0);
  assert.equal(c.shifts[0].people.length, 0);
  assert.deepEqual(
    d.jobs.map((j) => j.center),
    ["B"],
  );
});

test("출퇴근 허용 범위, 기록 누락과 결원 경보, 급여 불일치", () => {
  const [start, end] = bounds(s);
  const a = { id: "a", status: "확정" };
  const shift = { ...s, count: 3, people: [a, { id: "b", status: "요청" }] };
  assert.throws(() => punch(s, a, "in", start - 3600001));
  assert.throws(() => punch(s, a, "out", start));
  assert.equal(staffing([shift], start + 599999).missing, 0);
  const state = staffing([shift], start + 600000);
  assert.equal(state.missing, 1);
  assert.equal(state.open, 1);
  punch(s, a, "in", start);
  assert.equal(staffing([shift], end + 600000).lateOut, 1);
  assert.throws(() => punch(s, a, "out", end + 14400000));
  punch(s, a, "out", end);
  assert.equal(staffing([shift], end + 600000).lateOut, 0);
  assert.throws(() => punch(s, { ...a, absent: true }, "in", start));
  const paid = {
    ...a,
    actual: s,
    pay: settle(s, s),
    closed: 1,
    paid: { amount: 1 },
  };
  assert.match(payError(s, paid), /지급/);
  paid.paid.amount = paid.pay.net;
  assert.equal(payError(s, paid), "");
  paid.pay.night++;
  assert.match(payError(s, paid), /재계산/);
});

test("총괄 화면의 근무일·정산월 구분, 중복 연락처와 발송 오류", () => {
  const date = "2026-01-01",
    now = Date.parse(date + "T10:00:00+09:00");
  const shift = {
    date,
    start: "09:00",
    end: "18:00",
    count: 4,
    people: [
      {
        id: "1",
        status: "확정",
        checkin: "09:00",
        pay: { total: 100, net: 90 },
        closed: 1,
      },
      { id: "2", status: "확정", absent: true },
      { id: "3", status: "요청" },
      { id: "4", status: "확정" },
    ],
  };
  const centers = [
    {
      id: "a",
      seen: now - 2000,
      workers: [{ phone: "01" }],
      shifts: [
        shift,
        { ...shift, date: "2025-12-31" },
        {
          ...shift,
          date: "2026-01-02",
          people: [{ pay: { total: 50 }, paid: { amount: 50 } }],
        },
      ],
    },
    { id: "b", workers: [{ phone: "01" }, { phone: "02" }], shifts: [] },
  ];
  const jobs = [
    { center: "a", created: now, status: "unknown" },
    { center: "a", created: now - 86400001, status: "failed" },
    { center: "b", status: "queued" },
  ];
  const { total, rows } = overview({ centers, jobs, now }, date);
  assert.deepEqual(total, {
    registrations: 3,
    contacts: 2,
    required: 4,
    confirmed: 2,
    waiting: 1,
    open: 1,
    missing: 1,
    lateOut: 0,
    present: 1,
    absent: 1,
    gross: 150,
    paid: 50,
    unpaid: 90,
    draft: 0,
    queued: 1,
    failed: 1,
    offline: 1,
  });
  assert.equal(rows[1].open, 0);
  assert.equal(rows[1].attention, true);
  assert.equal(
    overview({ centers, jobs: [], now }, "2026-02-01").rows[0].attention,
    false,
  );
});

test("2주 계획표는 전날 야간·다른 센터의 예약과 희망 시간대를 반영한다", () => {
  const date = "2027-01-01";
  const worker = (id, phone, choice = "가능") => ({
    id,
    phone,
    days: { [date]: choice },
  });
  const shift = (id, start, end, people = []) => ({
    id,
    start,
    end,
    date,
    count: 4,
    people,
  });
  const early = shift("early", "04:00", "08:00", [
    { id: "a", status: "만료" },
    { id: "b", status: "거절" },
    { id: "c", status: "확정" },
    { id: "d", status: "요청" },
  ]);
  const previous = {
    ...shift("prev", "20:00", "05:00", [{ id: "z", status: "요청" }]),
    date: "2026-12-31",
  };
  const centers = [
    {
      id: "A",
      workers: [
        worker("a", "1", "야간"),
        worker("b", "2"),
        worker("c", "3"),
        worker("d", "4"),
        worker("e", "5"),
        worker("f", "6", "주간"),
      ],
      shifts: [early],
    },
    { id: "B", workers: [worker("z", "5")], shifts: [previous] },
  ];
  const run = () => plan(centers, date, Date.parse("2026-12-31T00:00:00Z"));
  const days = run();
  assert.equal(days.length, 14);
  assert.equal(days.at(-1).date, "2027-01-14");
  assert.equal(days[0].open, 2);
  assert.equal(days[0].waiting, 1);
  assert.equal(days[0].rows[0].candidates, 1);
  assert.equal(days[0].short, 1);
  previous.end = "04:00";
  assert.equal(run()[0].rows[0].candidates, 2);
  assert.equal(
    plan(centers, date, Date.parse("2027-01-01T08:00:00+09:00"))[0].open,
    0,
  );
});
test("겹치는 후보는 한 조에서 한 번만 경고하며 연락처는 결과에 표시하지 않는다", () => {
  const date = "2028-02-29";
  const centers = ["A", "B", "C", "D"].map((id, i) => ({
    id,
    name: id,
    workers: [{ id, phone: "01000000001", days: { [date]: "가능" } }],
    shifts: [
      {
        id,
        date,
        start: i === 3 ? "18:00" : "09:00",
        end: i === 3 ? "22:00" : "18:00",
        people: [],
        count: 1,
      },
    ],
  }));
  const days = plan(centers, date, 0);
  assert.equal(days[1].date, "2028-03-01");
  assert.deepEqual(
    days[0].rows.map((r) => r.shared),
    [1, 1, 1, 0],
  );
  assert.ok(!JSON.stringify(days).includes("01000000001"));
  centers[0].shifts[0].people.push({ id: "A", status: "요청" });
  const next = plan(centers, date, 0)[0];
  assert.equal(next.short, 2);
  assert.equal(next.rows.find((r) => r.id === "D").candidates, 1);
});

test("일급 세액 경계, 보험료 검증, 실수령과 마감 검산", () => {
  assert.deepEqual(dailyTax(150000), { income: 0, local: 0 });
  assert.deepEqual(dailyTax(187037), { income: 0, local: 0 });
  assert.deepEqual(dailyTax(187038), { income: 1000, local: 100 });
  assert.deepEqual(dailyTax(210000, 10000), { income: 1350, local: 130 });
  assert.throws(() => dailyTax(1000, 1001));
  const zero = { applies: false, amount: 0 };
  const statutory = {
    mode: "daily",
    exempt: 0,
    pension: zero,
    health: zero,
    employment: { applies: true, amount: 1800 },
    injury: { applies: true, amount: 0 },
  };
  const review = { statutory, adjustment: 21000, deduction: 120 };
  const result = settle(s, s, review);
  assert.equal(result.net, 196600);
  const entry = { pay: result, review, actual: s, status: "확정" };
  assert.equal(payError(s, entry), "");
  result.income++;
  assert.ok(payError(s, entry));
  assert.throws(() =>
    settle(s, s, {
      ...review,
      statutory: { ...statutory, injury: { applies: true, amount: 100 } },
    }),
  );
  assert.throws(() =>
    settle(s, s, {
      ...review,
      statutory: { ...statutory, pension: { applies: false, amount: 100 } },
    }),
  );
});

test("운영사별 공제 전 인건비와 미등록 매출 구분, 이체 파일 재검증", async () => {
  const worker = "worker",
    a = {
      id: worker,
      status: "확정",
      pay: settle(s, s, { deduction: 2000 }),
      actual: s,
      review: { deduction: 2000 },
      closed: 1,
    };
  const shifts = [
    { ...s, id: "one", operator: "A", people: [a] },
    {
      ...s,
      id: "two",
      operator: "B",
      people: [{ ...a, paid: { amount: a.pay.net } }],
    },
  ];
  const c = {
    id: "c",
    workers: [{ id: worker, name: "김일터" }],
    shifts,
    billing: { one: { revenue: 210000, expenses: 10000 } },
  };
  const rows = margins([c], s.date);
  assert.equal(rows[0].margin, 21000);
  assert.equal(rows[1].margin, null);
  const [row] = payouts(shifts);
  assert.equal(row.amount, 177000);
  const v = { ...row, bank: "은행", account: "0011223344", holder: "김일터" };
  const book = transferBook(c, shifts, [v]);
  assert.equal(book.worksheets[0].getCell("B2").value, v.account);
  assert.throws(() => transferBook(c, shifts, [{ ...v, amount: 1 }]));
  assert.throws(() => transferBook(c, shifts, [{ ...v, holder: "타인" }]));
  assert.throws(() => transferBook(c, shifts, [{ ...v, items: ["two"] }]));
  a.paid = { amount: a.pay.net };
  assert.throws(() => transferBook(c, shifts, [v]));
});

test("정산 API는 공제와 매출을 검증하고 이체 계좌를 저장하지 않는다", async (t) => {
  const { store, manage, post, center } = await adminFixture(t);
  const d = store.read(),
    c = d.centers[0],
    worker = "w",
    shift = "s";
  c.shifts = [
    {
      ...s,
      id: shift,
      people: [{ id: worker, status: "확정", actual: s, pay: settle(s, s) }],
    },
  ];
  c.workers = [{ id: worker, name: "테스트", phone: "01000000001", days: {} }];
  store.save(d);
  const fee = { applies: false, amount: 0 };
  const args = {
    worker,
    shift,
    average: 0,
    eligible: false,
    adjustment: 21000,
    deduction: 0,
    detail: "",
    reason: "세금 검토",
    revision: 0,
    statutory: {
      mode: "daily",
      exempt: 0,
      income: 1,
      local: 1,
      pension: fee,
      health: fee,
      employment: fee,
      injury: fee,
    },
  };
  const duplicate = store.read();
  duplicate.centers.push({
    ...duplicate.centers[0],
    id: "other",
    shifts: [{ ...duplicate.centers[0].shifts[0], id: "another" }],
  });
  store.save(duplicate);
  await manage("adjust", args, 400);
  store.save(d);
  await manage("adjust", args);
  const a = store.read().centers[0].shifts[0].people[0];
  assert.equal(a.pay.net, 198520);
  await manage("close", { worker, shift, revision: 1 });
  const billing = { shift, revision: 0, revenue: 350000, expenses: 10000 };
  await manage("billing", billing);
  await manage("billing", billing, 400);
  const payload = {
    period: s.date,
    confirmed: true,
    password: "test-password-only",
    transfer: [
      {
        worker,
        items: [shift],
        amount: 1,
        bank: "은행",
        account: "001234567890",
        holder: "테스트",
      },
    ],
  };
  await post("/admin/export/" + center, payload, 400);
  await post("/admin/export/" + center, { ...payload, password: "wrong" }, 403);
  assert.ok(!JSON.stringify(store.read()).includes("001234567890"));
});

test("센터별 계약 단가와 실출근 매출, 청구 잠금 및 분할 입금", async (t) => {
  const { store, manage } = await adminFixture(t);
  const d = store.read(),
    c = d.centers[0];
  const actual = { start: s.start, end: s.end, breaks: s.breaks };
  const a = {
    id: "w",
    status: "확정",
    actual,
    pay: settle(s, actual),
    closed: 1,
  };
  c.shifts = [
    {
      ...s,
      date: day(-2),
      id: "work",
      operator: "운영",
      people: [
        a,
        { id: "x", status: "확정", absent: true },
        { id: "z", status: "취소" },
      ],
    },
  ];
  c.workers = [{ id: "w", name: "가상", phone: "01000000000" }];
  store.save(d);
  const current = () => store.read().centers[0];
  const params = { operator: "운영", from: day(-4), amount: 200000 };
  const client = (await manage("client", params)).id;
  await manage("client", params, 400);
  const lines = () => invoiceLines(current(), "운영", day(-2));
  assert.equal(lines()[0].revenue, 200000);
  assert.equal(lines()[0].count, 1);
  const bill = () => ({
    version: JSON.stringify(lines()),
    client,
    due: day(),
    period: day(-2),
  });
  const stale = bill();
  await manage("client", {
    ...params,
    client,
    revision: 1,
    amount: 220000,
    from: day(-3),
  });
  await manage("invoice", stale, 400);
  assert.equal(lines()[0].revenue, 220000);
  const data = bill();
  const invoice = (await manage("invoice", data)).id;
  assert.deepEqual(lines(), []);
  await manage("invoice", data, 400);
  await manage(
    "billing",
    { shift: "work", revision: 1, expenses: 0, revenue: 1 },
    400,
  );
  await manage("client", {
    ...params,
    client,
    revision: 2,
    from: day(-2),
    amount: 260000,
  });
  assert.equal(sales(current(), c.shifts[0]).revenue, 220000);
  const receipt = { invoice, revision: 0, date: day(), amount: 70000 };
  await manage("receipt", { ...receipt, date: day(1) }, 400);
  await manage("receipt", receipt);
  await manage("receipt", receipt, 400);
  assert.deepEqual(outstanding([current()], day(1)), {
    due: 150000,
    late: 150000,
  });
  await manage("receipt", { ...receipt, revision: 1, amount: 150001 }, 400);
  await manage("receipt", { ...receipt, revision: 1, amount: 150000 });
  assert.equal(balance(current().invoices[0]), 0);
  assert.equal(
    invoiceLines(
      {
        ...c,
        clients: current().clients,
        shifts: [{ ...c.shifts[0], people: [{ ...a, closed: null }] }],
      },
      "운영",
      day(-2),
    ).length,
    0,
  );
});

test("근로자 의사, 연소자 위험업무, 배정 제한을 계획·예비·일괄 요청에 동일 적용", async (t) => {
  const { store, manage, post } = await adminFixture(t);
  const d = store.read(),
    c = d.centers[0],
    shift = "work";
  // Kept from an earlier version: stored, but no longer decides anything.
  const old = { skill: 0, certificates: [{ name: "지게차", until: "" }] };
  c.shifts = [
    {
      ...s,
      id: shift,
      count: 4,
      people: [],
      criteria: { certificate: "없는 자격", version: 0 },
    },
  ];
  const link = randomBytes(24).toString("hex"),
    session = "personal";
  c.workers = ["a", "b", "c", "d", "e"].map((id, i) => ({
    id,
    name: id,
    phone: "0100000000" + i,
    days: { [s.date]: "가능" },
  }));
  c.workers[0].profile = { ...old, hold: null };
  c.workers[2].eligibility = { age: "minor", nation: "local", guardian: true };
  c.workers[0].links = {
    survey: {
      digest: sha256(link),
      session: sha256(session),
      sessionEnd: Date.now() + 600000,
      expires: Date.now() + 600000,
    },
  };
  store.save(d);
  const conditions = { shift, version: 0, hazard: true };
  await manage("criteria", conditions);
  await manage("criteria", conditions, 400);
  const profile = (worker, hold = null, preference = "미확인") => ({
    worker,
    version: 0,
    preference,
    reason: "교육 확인",
    profile: { hold },
  });
  const hold = { from: day(2), until: day(3), reason: "검토중" };
  await manage("profile", profile("a"));
  await manage("profile", profile("b", null, "비희망"));
  await manage("profile", profile("d", hold));
  await manage("profile", profile("e"));
  assert.deepEqual(store.read().centers[0].workers[0].profile, {
    ...old,
    hold: null,
  });
  await manage("profile", profile("a"), 400);
  const candidates = async () =>
    (await manage("candidates", { shift })).candidates.map((x) => x.id);
  assert.deepEqual(await candidates(), ["a", "e"]);
  const why = Object.fromEntries(
    (await manage("candidates", { shift })).excluded.map((x) => [
      x.id,
      x.reason,
    ]),
  );
  assert.equal(why.b, "재근무 비희망");
  assert.match(why.c, /위험·유해/);
  assert.match(why.d, /^배정 보류 기간/);
  assert.ok(!why.a && !why.e);
  assert.equal(
    plan(store.read().centers, s.date, Date.now())[0].rows[0].candidates,
    2,
  );
  await manage("standby", { shift, worker: "b", add: true }, 400);
  await manage("standby", { shift, worker: "e", add: true });
  assert.deepEqual(await candidates(), ["e", "a"]);
  await manage("invite", { shift, workers: ["e", "b"] }, 400);
  assert.equal(store.read().jobs.length, 0);
  await manage("invite", { shift, workers: ["e", "a"] });
  await manage("criteria", { ...conditions, version: 1 }, 400);
  const res = await post("/portal/availability", {
    link,
    session,
    version: 1,
    preference: "비희망",
    days: { [s.date]: "가능" },
  });
  assert.equal(res.preference, "비희망");
  assert.doesNotMatch(JSON.stringify(res), /교육 확인|지게차|검토중/);
  const latest = store.read();
  assert.equal(
    latest.centers[0].shifts[0].people.find((x) => x.id === "a").status,
    "만료",
  );
  assert.equal(latest.centers[0].workers[0].links.work, undefined);
  assert.equal(latest.jobs.filter((j) => j.status === "queued").length, 1);
  assert.deepEqual(await candidates(), []);
  await manage("profile", {
    ...profile("d"),
    version: 1,
    reason: "교육 완료",
  });
  assert.deepEqual(await candidates(), ["d"]);
  await manage("profile", { ...profile("e", hold), version: 1 });
  assert.equal(
    store.read().jobs.filter((j) => j.status === "queued").length,
    0,
  );
});

test("센터 문구·예약 묶음과 취소, 중복 차단 및 인계 시점 링크 교체", async (t) => {
  const { store, manage } = await adminFixture(t);
  const d = store.read();
  const c = d.centers[0];
  c.workers = ["a", "b", "c"].map((id, i) => ({
    id,
    name: id,
    phone: "0100000000" + i,
    links: { survey: { digest: "before" } },
    days: {},
    preference: i === 2 ? "비희망" : "희망",
  }));
  store.save(d);
  const template = { kind: "희망일", version: 0, value: "{센터} 일정 확인" };
  await manage("template", { ...template, kind: "인증" }, 400);
  await manage("template", { ...template, value: "{현장}" }, 400);
  await manage("template", { ...template, value: "https://example.org" }, 400);
  await manage("template", template);
  await manage("template", template, 400);
  const request = {
    version: 1,
    revisions: [0, 0],
    workers: ["a", "b"],
    at: day(1) + "T09:00",
  };
  for (const bad of [
    { revisions: [0, 1] },
    { at: false },
    { workers: ["a", "a"] },
    { workers: ["a", "c"] },
    { version: 0 },
    { at: day(-1) + "T09:00" },
    { at: day(8) + "T09:00" },
  ])
    await manage("surveyBatch", { ...request, ...bad }, 400);
  assert.equal(store.read().jobs.length, 0);
  const batch = await manage("surveyBatch", request);
  const jobs = store.read().jobs;
  assert.equal(batches(jobs, Date.now())[0].pending, 2);
  assert.equal(messageCounts(jobs, Date.now()).scheduled, 2);
  assert.equal(jobs[0].sendAt, Date.parse(day(1) + "T09:00:00+09:00"));
  assert.match(jobs[0].body, /테스트 일정 확인/);
  await manage("manual", { job: jobs[0].id }, 400);
  await manage("survey", { worker: "a" }, 400);
  await manage("surveyBatch", request, 400);
  await manage("cancelBatch", { batch: batch.id });
  assert.ok(
    store.read().jobs.every((j) => !j.body && j.status === "cancelled"),
  );
  assert.equal(
    store.read().centers[0].workers[0].links.survey.digest,
    "before",
  );
  const now = await manage("surveyBatch", { ...request, at: null });
  const job = store
    .read()
    .jobs.find((j) => j.worker === "a" && j.batch === now.id);
  const sms = await manage("manual", { job: job.id });
  assert.equal(
    store.read().centers[0].workers[0].links[
      "survey:" + store.read().centers[0].id
    ].digest,
    sha256(sms.body.split("/#").at(-1)),
  );
  await manage("cancelBatch", { batch: now.id });
  assert.equal(
    store.read().jobs.find((j) => j.id === job.id).status,
    "unknown",
  );
  await manage("surveyBatch", { ...request, at: null }, 400);
  await manage("retry", { job: job.id }, 400);
  assert.equal(
    renderNote("출근 요청", "{센터} {현장} {근무일} {시작}", c.name, s),
    c.name + " " + s.site + " " + s.date + " " + s.start + "\n",
  );
});

async function securityFixture(t) {
  const parent = mkdtempSync(tmpdir() + "/day-control-");
  const key = randomBytes(32).toString("hex");
  const store = vault(":memory:", key);
  const password = "example-secret-12345";
  const owner = account("root_admin", password);
  store.add(owner);
  store.save({
    centers: ["A", "B"].map((id) => ({
      id,
      name: id,
      shifts: [],
      workers: [],
    })),
    jobs: [],
  });
  const server = service(store, undefined, Date.now, parent).listen(
    0,
    "127.0.0.1",
  );
  await new Promise((r) => server.once("listening", r));
  t.after(() => {
    server.close();
    store.close();
  });
  function client() {
    let cookie = "";
    return async (path, data, status = 200) => {
      const r = await fetch(
        "http://127.0.0.1:" + server.address().port + path,
        {
          method: data ? "POST" : "GET",
          headers: { cookie, "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
      );
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      assert.equal(r.status, status, path);
      return r.json();
    };
  }
  const admin = client();
  await admin("/login", { name: owner.name, password, code: totp(owner.seed) });
  const control = (data, status) =>
    admin("/admin/control", { password, ...data }, status);
  return { admin, control, client, parent, key, store, password, owner };
}

test("일회용 초대, 계정 권한 격리, 변경과 중지 즉시 세션 폐기", async (t) => {
  const { admin, control, client, store, password, owner } =
    await securityFixture(t);
  const name = "staff",
    invite = { name, action: "invite", role: "dispatch", center: "A" };
  await control({ ...invite, role: "owner" }, 400);
  await control({ ...invite, password: "bad" }, 403);
  const { code } = await control(invite);
  const staff = client();
  const start = await staff("/register/start", { token: code });
  await staff("/register/start", { token: code }, 400);
  const bits = [...start.secret]
    .map((x) =>
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        .indexOf(x)
        .toString(2)
        .padStart(5, "0"),
    )
    .join("");
  const seed = Buffer.from(
    bits.match(/.{8}/g).map((x) => parseInt(x, 2)),
  ).toString("hex");
  const next = "new-secret-for-staff";
  const finish = { token: start.token, code: totp(seed), next };
  await staff("/register/finish", finish);
  await staff("/register/finish", finish, 400);
  const user = store.user(name);
  assert.equal(user.seed, seed);
  const auth = { name, password: next, code: totp(seed, user.last + 1) };
  await staff("/login", auth);
  assert.deepEqual(
    (await staff("/admin/state")).centers.map((c) => c.id),
    ["A"],
  );
  await staff("/admin/security", undefined, 403);
  assert.equal((await staff("/admin/state")).security, undefined);
  await staff("/admin/control", invite, 403);
  const board = await admin("/admin/security");
  assert.ok(board.accounts.find((x) => x.name === name).until);
  assert.ok(board.events.some((x) => x.alert && x.event === "denied"));
  for (const value of [
    owner.seed,
    owner.password,
    user.password,
    seed,
    start.secret,
    start.token,
    code,
  ])
    assert.ok(!JSON.stringify(board).includes(value));
  await control({
    name,
    action: "assign",
    center: "B",
    role: "manager",
    revision: 0,
  });
  await staff("/admin/state", undefined, 401);
  assert.equal(store.user(name).center, "B");
  await control({ name, action: "disable", revision: 1 });
  await staff("/login", auth, 401);
  await control({ name, action: "enable", revision: 2 });
  assert.equal(store.user(name).disabled, false);
  await control({ name: owner.name, action: "disable", revision: 0 }, 400);
});
test("웹에서 총괄 초대·재설정·삭제·중지, 마지막 총괄 보호", async (t) => {
  const { admin, control, client, store, password, owner } =
    await securityFixture(t);
  const seedOf = (secret) => {
    const bits = [...secret]
      .map((x) =>
        "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
          .indexOf(x)
          .toString(2)
          .padStart(5, "0"),
      )
      .join("");
    return Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2))).toString(
      "hex",
    );
  };
  async function enroll(code, next) {
    const c = client();
    const start = await c("/register/start", { token: code });
    const seed = seedOf(start.secret);
    await c("/register/finish", {
      token: start.token,
      code: totp(seed),
      next,
    });
    return { start, seed };
  }
  // 마지막 총괄은 자기 자신을 지울 수 없고, 다른 총괄이 없으면 보호된다.
  const invite = { name: "second_owner", action: "invite", role: "owner" };
  await control({ ...invite, center: "A" }, 400);
  const { code } = await control(invite);
  const first = await enroll(code, "second-owner-secret");
  assert.equal(first.start.reset, false);
  const second = store.user("second_owner");
  assert.equal(roleOf(second), "owner");
  assert.equal(second.center, null);
  const peer = client();
  const login = {
    name: "second_owner",
    password: "second-owner-secret",
    code: totp(first.seed, second.last + 1),
  };
  await peer("/login", login);
  assert.ok((await peer("/admin/security")).accounts.length >= 2);

  // 재설정: 기존 세션은 끝나고 새 비밀번호·인증 앱으로만 로그인
  const reset = await control({
    name: "second_owner",
    action: "reset",
    revision: second.revision || 0,
  });
  assert.equal(reset.reset, true);
  await peer("/admin/state");
  const again = await enroll(reset.code, "second-owner-renewed");
  assert.equal(again.start.reset, true);
  assert.notEqual(again.seed, first.seed);
  await peer("/admin/state", undefined, 401);
  const renewed = store.user("second_owner");
  await peer(
    "/login",
    { ...login, code: totp(first.seed, renewed.last + 1) },
    401,
  );
  await peer("/login", {
    ...login,
    password: "second-owner-renewed",
    code: totp(again.seed, renewed.last + 1),
  });

  // 다른 총괄이 있으면 중지·삭제 가능, 이름 확인 필요
  await control({
    name: "second_owner",
    action: "disable",
    revision: renewed.revision,
  });
  await peer("/admin/state", undefined, 401);
  let target = store.user("second_owner");
  assert.equal(target.disabled, true);
  await control({
    name: "second_owner",
    action: "enable",
    revision: target.revision,
  });
  target = store.user("second_owner");
  await control(
    { name: "second_owner", action: "remove", revision: target.revision },
    400,
  );
  await control({
    name: "second_owner",
    action: "remove",
    revision: target.revision,
    confirm: "second_owner",
  });
  assert.equal(store.user("second_owner"), undefined);
  assert.ok(
    (await admin("/admin/security")).events.some(
      (e) => e.event === "account-removed",
    ),
  );

  // 남은 총괄 하나: 본인 대상 작업은 거부
  await control(
    {
      name: owner.name,
      action: "remove",
      revision: 0,
      confirm: owner.name,
    },
    400,
  );
});
test("센터 이름 변경과 빈 센터 삭제 · 기록이 남은 센터는 보호", async (t) => {
  const { admin, store, password, client } = await securityFixture(t);
  const op = (name, body, status) => admin("/admin/" + name, body, status);
  await op("renameCenter", { center: "A", name: "B" }, 400);
  await op("renameCenter", { center: "A", name: "동탄 1센터" });
  const a = store.read().centers.find((c) => c.id === "A");
  assert.equal(a.name, "동탄 1센터");
  assert.equal(a.nameLog[0].name, "A");

  // 센터장은 이름을 바꾸거나 삭제할 수 없다.
  const lead = account("lead_a", password, "A", "manager");
  store.add(lead);
  const m = client();
  await m("/login", { name: "lead_a", password, code: totp(lead.seed) });
  await m("/admin/renameCenter", { center: "A", name: "x센터" }, 403);
  await m(
    "/admin/removeCenter",
    { center: "A", confirm: "동탄 1센터", password },
    403,
  );

  // 직원·소속 계정이 남아 있으면 삭제할 수 없다.
  const d = store.read();
  d.centers[0].workers.push({
    id: "w1",
    name: "김일터",
    phone: "01000000000",
    days: {},
  });
  store.save(d);
  await op(
    "removeCenter",
    { center: "A", confirm: "동탄 1센터", password: "wrong-password-xx" },
    403,
  );
  await op("removeCenter", { center: "A", confirm: "A", password }, 400);
  const blocked = await op(
    "removeCenter",
    { center: "A", confirm: "동탄 1센터", password },
    400,
  );
  assert.match(blocked.error, /직원 1명.*관리자 계정 1개/);

  // 비어 있는 센터 B는 삭제된다. 아무도 배정되지 않은 근무조는 함께 지워진다.
  const e = store.read();
  e.centers[1].shifts.push({ id: "s1", date: "2026-03-02", people: [] });
  store.save(e);
  await op("removeCenter", { center: "B", confirm: "B", password });
  assert.deepEqual(
    store.read().centers.map((c) => c.id),
    ["A"],
  );
});
test("직원은 회사 전체 한 명 · 센터 연결, 다른 이름 거부, 제외, 병합과 기존 자료 변환", async (t) => {
  const { admin, store, client } = await securityFixture(t);
  const op = (name, body, status) => admin("/admin/" + name, body, status);
  const blank = { memo: "", age: "", gender: "", license: "" };
  await op("worker", {
    center: "A",
    name: "김일터",
    phone: "01011112222",
    ...blank,
  });
  const first = store.read().workers[0];
  // 같은 이름·번호를 B센터에 등록하면 새 기록 대신 같은 사람을 연결한다.
  const linked = await op("worker", {
    center: "B",
    name: "김일터",
    phone: "01011112222",
    ...blank,
  });
  assert.equal(linked.linked, first.id);
  let d = store.read();
  assert.equal(d.workers.length, 1);
  assert.deepEqual(d.workers[0].centers, ["A", "B"]);
  assert.equal(d.centers[1].workers[0], d.centers[0].workers[0]);
  // 한 센터에서 고친 정보가 다른 센터에도 보인다.
  await op("eligibility", {
    center: "B",
    worker: first.id,
    revision: 0,
    eligibility: {
      age: "adult",
      nation: "local",
      guardian: false,
      permit: false,
      until: "",
    },
  });
  assert.equal(store.read().centers[0].workers[0].eligibility.age, "adult");
  // 상태 화면에 소속 센터가 보인다.
  const state = await admin("/admin/state");
  assert.deepEqual(state.centers[0].workers[0].centers, ["A", "B"]);
  // B센터에서 제외하면 A센터 기록은 남는다. 마지막 센터는 제외할 수 없다.
  await op("unlinkWorker", { center: "B", worker: first.id });
  d = store.read();
  assert.deepEqual(d.workers[0].centers, ["A"]);
  assert.equal(d.centers[1].workers.length, 0);
  await op("unlinkWorker", { center: "A", worker: first.id }, 400);
  // 같은 번호, 다른 이름은 거부
  const other = await op(
    "worker",
    { center: "B", name: "이일터", phone: "01011112222", ...blank },
    400,
  );
  assert.match(other.error, /다른 이름/);
  await op("linkWorker", { center: "B", worker: first.id });
  assert.deepEqual(store.read().workers[0].centers, ["A", "B"]);
  // 두 센터가 각각 보낸 조사 링크가 서로 덮어쓰지 않고 각 센터로 열린다.
  const tokens = [];
  for (const center of ["A", "B"]) {
    await op("survey", { center, worker: first.id });
    const job = store
      .read()
      .jobs.find((j) => j.center === center && j.kind === "희망일");
    const sms = await op("manual", { center, job: job.id });
    tokens.push(sms.body.split("/#").at(-1));
  }
  assert.deepEqual(Object.keys(store.read().workers[0].links).sort(), [
    "survey:A",
    "survey:B",
  ]);
  for (const link of tokens) {
    const r = await client()("/portal/otp", { link }, 400);
    assert.match(r.error, /발송폰이 오프라인/);
  }

  // 예전 방식(센터마다 따로 저장)의 자료는 읽을 때 변환되고, 같은 사람이
  // 따로 등록된 기록은 총괄이 합칠 수 있다.
  const legacy = store.read();
  delete legacy.workers;
  legacy.centers[0].workers = [
    {
      id: "x1",
      name: "박일터",
      phone: "01033334444",
      days: { "2026-03-02": "주간" },
    },
  ];
  legacy.centers[1].workers = [
    {
      id: "x2",
      name: "박일터",
      phone: "01033334444",
      days: {},
      eligibility: { age: "adult" },
    },
  ];
  legacy.centers[1].shifts.push({
    id: "s9",
    date: "2026-03-02",
    people: [{ id: "x2", status: "만료" }],
  });
  store.save(legacy);
  d = store.read();
  assert.deepEqual(
    d.workers.map((w) => [w.id, w.centers]),
    [
      ["x1", ["A"]],
      ["x2", ["B"]],
    ],
  );
  await op(
    "mergeWorker",
    { center: "A", worker: "x1", other: "x2", confirm: "다른이름" },
    400,
  );
  await op("mergeWorker", {
    center: "A",
    worker: "x1",
    other: "x2",
    confirm: "박일터",
  });
  d = store.read();
  assert.deepEqual(
    d.workers.map((w) => [w.id, w.centers]),
    [["x1", ["A", "B"]]],
  );
  assert.equal(d.workers[0].eligibility.age, "adult");
  assert.equal(d.centers[1].shifts.at(-1).people[0].id, "x1");
});
test("계정 삭제는 대기 중인 재설정 코드도 무효화", async (t) => {
  const { control, client, store, password } = await securityFixture(t);
  const field = account("field_user", password, "A", "field");
  store.add(field);
  const pending = await control({
    name: "field_user",
    action: "reset",
    revision: 0,
  });
  await control({
    name: "field_user",
    action: "remove",
    revision: 0,
    confirm: "field_user",
  });
  await client()("/register/start", { token: pending.code }, 400);
});
test("강제 종료, 본인 비밀번호 변경과 초대 취소", async (t) => {
  const { admin, control, store, password, client } = await securityFixture(t);
  const u = account("field_user", password, "A", "field");
  store.add(u);
  const other = client();
  await other("/login", { name: u.name, password, code: totp(u.seed) });
  await control({ name: u.name, action: "revoke", revision: 0 });
  await other("/admin/state", undefined, 401);
  const invite = await control({
    name: "test_new",
    action: "invite",
    role: "field",
    center: "A",
  });
  await control({
    action: "withdraw",
    name: "test_new",
    expires: invite.expires,
  });
  await other("/register/start", { token: invite.code }, 400);
  await admin("/admin/password", { password, next: password }, 400);
  const next = "replacement-password";
  await admin("/admin/password", { password, next });
  await admin("/admin/state", undefined, 401);
  const owner = store.user("root_admin");
  const login = {
    name: owner.name,
    password,
    code: totp(owner.seed, owner.last + 1),
  };
  await admin("/login", login, 401);
  await admin("/login", { ...login, password: next });
});
test("웹 백업은 지정 경로만 허용하고 격리 복구 후 운영 계정을 보존", async (t) => {
  const { admin, control, store, key, parent } = await securityFixture(t);
  const { output: id } = await control({ action: "snapshot" });
  assert.equal((await admin("/admin/security")).files[0].id, id);
  await control({ action: "verify", id: "../unsafe" }, 400);
  await control({ action: "verify", id });
  const recovered = await control({ action: "recover", id });
  const db = vault(parent + "/" + recovered.output + "/day.db", key);
  assert.equal(db.user("root_admin"), undefined);
  assert.ok(db.read().centers.every((c) => c.paused));
  assert.equal(store.read().centers[0].paused, undefined);
  assert.ok(store.user("root_admin"));
  db.close();
});

test("총괄 보안 요약은 검토한 기록만 제외하고 이후 알림과 감사 이력을 보존", async (t) => {
  const { admin, control, store, owner } = await securityFixture(t);
  const summary = async () => (await admin("/admin/state")).security;
  store.audit("unknown", "login-failed");
  store.audit("staff", "denied", "A");
  assert.deepEqual(await summary(), {
    pending: 2,
    failures: 1,
    backup: "stale",
    otp: true,
  });
  const events = (await admin("/admin/security")).events;
  const ids = events.filter((x) => x.alert).map((x) => x.id);
  const action = "review-alerts";
  await control({ action, ids: [events.find((x) => !x.alert).id] }, 400);
  await control({ action, ids: [ids[0], ids[0]] }, 400);
  store.audit("unknown", "login-failed");
  await control({ action, ids });
  assert.equal((await summary()).pending, 1);
  await control({ action, ids }, 400);
  const after = (await admin("/admin/security")).events;
  for (const id of ids)
    assert.equal(after.find((x) => x.id === id).reviewed.actor, owner.name);
  assert.equal(after.filter((x) => x.event === "review-alerts").length, 1);
  await control({ action: "snapshot" });
  assert.equal((await summary()).backup, "recent");
});

test("역할별 연락처와 발송 대기 데이터 보호, 구형 번호 형식은 비공개", () => {
  const workers = ["01012345678", "010-9876-7654", "이전 연락처", null].map(
    (phone, i) => ({
      id: String(i),
      name: "가명",
      phone,
      links: { survey: { digest: "secret" } },
    }),
  );
  const data = {
    centers: [
      { id: "A", workers, shifts: [] },
      { id: "B", name: "타센터", workers: [], shifts: [] },
    ],
    jobs: workers.map((w) => ({
      id: w.id,
      phone: w.phone,
      kind: "희망일",
      center: "A",
      status: "queued",
      body: "secret",
    })),
  };
  for (const role of ["manager", "dispatch", "field", "payroll"]) {
    const view = adminView(data, { center: "A", role });
    assert.doesNotMatch(
      JSON.stringify(view),
      /secret|타센터|9876|이전 연락처|01012345678/,
    );
    if (role === "manager" || role === "dispatch") {
      assert.equal(view.centers[0].workers[0].phone, "010****5678");
      assert.equal(view.jobs[1].phone, "번호 비공개");
    } else assert.equal(view.jobs.length, 0);
  }
});
test("근로조건의 수당 안내와 자정 경계의 분 단위 일급 검산", () => {
  const rate = {
    ...s,
    hourly: 12000,
    meal: 6000,
    holiday: true,
    transport: 3000,
    allowance: 2000,
    fixed: 10000,
    start: "21:59",
    end: "06:01",
    breaks: "23:59-00:01",
  };
  const p = settle(rate, rate);
  assert.deepEqual(
    [p.work, p.night, p.overtime, p.base, p.dark, p.holiday, p.total],
    [480, 478, 0, 96000, 47800, 48000, 202800],
  );
  const text = terms(rate);
  for (const part of [
    "교통비 3,000원",
    "기타수당 2,000원",
    "휴일 근무",
    "50% 추가",
    "예상 일급 202,800원",
  ])
    assert.ok(text.includes(part));
  const extra = settle({ ...rate, fixed: 50000 }, { ...rate, end: "06:02" });
  assert.equal(extra.extra, 300);
  assert.equal(extra.total, 205400);
  assert.equal(settle({ ...rate, premium: false }, rate).total, 117000);
});
test("문자 인계는 유효한 대기 건만 한 번 허용하고 만료·결과 불명은 거절", () => {
  const now = Date.now(),
    j = {
      id: "one",
      phone: "01012345678",
      kind: "일반",
      status: "queued",
      body: "test",
      until: now + 1,
    };
  const jobs = [j];
  assert.throws(() => issue({}, jobs, j, now + 1));
  const first = issue({}, jobs, j, now);
  for (const status of [
    "sending",
    "sent",
    "unknown",
    "cancelled",
    "failed",
    "expired",
  ]) {
    j.status = status;
    assert.throws(() => issue({}, jobs, j, now));
    assert.equal(j.attempt, first.attempt);
    assert.deepEqual(j.attempts, [now]);
  }
});

test("표준 특약은 재인증 후 배정 전에만 적용하며 원본 서명 경로는 관리자 응답에서 제외", async (t) => {
  const { adminView, permitted } = await import("./access.js");
  const { store, manage, center } = await adminFixture(t);
  const manager = { role: "manager", center };
  for (const op of ["saveTemplate", "applyTemplate", "contractZip"])
    assert.equal(permitted(manager, op, center), false);
  assert.equal(permitted(manager, "remindSign", "other"), false);
  const password = "test-password-only";
  const template = {
    password,
    version: 0,
    approved: true,
    signer: s.signer,
    employer: s.employer,
    body: "안전화 지급",
    seal: "일터",
    mark: [
      [
        [5, 6],
        [90, 90],
      ],
    ],
  };
  await manage("shift", { ...s, clauses: sampleShift.clauses });
  const shift = store.read().centers[0].shifts[0];
  await manage("saveTemplate", { ...template, password: "wrong" }, 403);
  await manage(
    "saveTemplate",
    {
      ...template,
      mark: [
        [
          [1, 1],
          [500, 7],
        ],
      ],
    },
    400,
  );
  await manage("saveTemplate", template);
  const apply = {
    password,
    shift: shift.id,
    current: rosterVersion(shift),
    version: 1,
    approved: true,
  };
  await manage("applyTemplate", apply);
  const data = store.read(),
    c = data.centers[0];
  assert.equal(
    c.shifts[0].contractTemplate.markHash,
    sha256(JSON.stringify(template.mark)),
  );
  for (const user of [manager, { role: "owner", center: null }]) {
    const v = adminView(data, user).centers[0];
    assert.equal(v.contractTemplate?.mark, undefined);
    assert.equal(v.shifts[0].contractTemplate.mark, undefined);
    assert.equal(terms(v.shifts[0]), terms(c.shifts[0]));
  }
  c.shifts[0].people.push({
    id: "test",
    status: "요청",
    until: Date.now() + 10000,
  });
  store.save(data);
  await manage("saveTemplate", { ...template, version: 1, body: "변경" });
  await manage(
    "applyTemplate",
    { ...apply, current: rosterVersion(c.shifts[0]), version: 2 },
    400,
  );
  assert.equal(
    store.read().centers[0].shifts[0].contractTemplate.body,
    template.body,
  );
});
test("미서명 재요청은 기존 세션을 폐기하고 중복 등록과 서명 완료 후 발송 차단", async (t) => {
  const { store, manage } = await adminFixture(t);
  const data = store.read(),
    c = data.centers[0];
  c.shifts = [{ ...s, id: "work", people: [{ id: "worker", status: "확정" }] }];
  c.workers = [
    {
      id: "worker",
      phone: "01000000000",
      links: { work: { digest: "old", session: "old" } },
    },
  ];
  store.save(data);
  const args = { shift: "work", worker: "worker" };
  await manage("remindSign", args);
  await manage("remindSign", args, 400);
  const result = store.read();
  assert.equal(result.jobs.length, 1);
  assert.equal(result.centers[0].workers[0].links.work.session, undefined);
  assert.equal(
    result.centers[0].workers[0].links.work.digest,
    sha256(result.jobs[0].body.split("/#")[1]),
  );
  result.centers[0].shifts[0].people[0].contract = { digest: "done" };
  result.jobs = [];
  store.save(result);
  await manage("remindSign", args, 400);
  await manage(
    "contractZip",
    { ids: ["other"], password: "test-password-only" },
    400,
  );
});

test("희망 시간은 근무 전체를 포함해야 하며 자정 경계와 유효한 시각을 검사한다", async (t) => {
  const { available } = await import("./staffing.js");
  const { store, manage } = await adminFixture(t);
  const data = store.read();
  data.centers[0].workers = [{ id: "w", days: {}, phone: "01000000000" }];
  store.save(data);
  const save = (value, status) =>
    manage("availability", { worker: "w", days: { [s.date]: value } }, status);
  for (const value of ["09:00-09:00", "24:00-10:00", "22:60-05:00", "09:00-"])
    await save(value, 400);
  for (const [value, match] of [
    ["15:00-02:00", true],
    ["14:30-01:59", false],
    ["15:01-03:00", false],
    ["14:30-03:00", true],
    ["주간", true],
    ["야간", false],
  ]) {
    await save(value);
    assert.equal(available(store.read().centers[0].workers[0], s), match);
  }
});

test("계약 정정 검토 중 서명 차단, 기존 조건 유지 때도 이전 인증과 서명안 폐기", async (t) => {
  const { store, manage, post, center } = await adminFixture(t);
  const { adminView, permitted } = await import("./access.js");
  const data = store.read(),
    c = data.centers[0],
    shift = "work",
    worker = "w1";
  const session = "session",
    link = randomBytes(24).toString("hex"),
    until = Date.now() + 600000;
  c.workers = [
    {
      id: worker,
      name: "가상",
      phone: "01000000000",
      days: {},
      links: {
        work: {
          digest: sha256(link),
          verified: Date.now(),
          session: sha256(session),
          sessionEnd: until,
          expires: until,
        },
      },
    },
  ];
  c.shifts = [{ ...s, id: shift, people: [{ id: worker, status: "확정" }] }];
  store.save(data);
  const portal = (op, b = {}, status) =>
    post("/portal/" + op, { link, session, shift, ...b }, status);
  const proposal = (await portal("state")).shifts[0].proposal.digest;
  const request = { proposal, reason: "지급일 확인 요청" };
  await portal("requestCorrection", { ...request, shift: "other" }, 400);
  await portal("requestCorrection", { ...request, proposal: "old" }, 400);
  await portal("requestCorrection", request);
  await portal("requestCorrection", request, 400);
  await portal(
    "sign",
    { proposal, name: "가상", agree: true, electronic: true },
    400,
  );
  await manage("remindSign", { worker, shift }, 400);
  const pending = store.read(),
    a = pending.centers[0].shifts[0].people[0];
  for (const role of ["dispatch", "field", "payroll"]) {
    const user = { role, center };
    assert.equal(permitted(user, "reviewCorrection", center), false);
    assert.ok(
      !JSON.stringify(adminView(pending, user)).includes(request.reason),
    );
  }
  const review = {
    shift,
    worker,
    request: a.correction.id,
    approved: true,
    decision: "keep",
    conditions: s.conditions,
    reply: "금요일 지급 유지",
  };
  await manage("reviewCorrection", { ...review, approved: false }, 400);
  await manage("reviewCorrection", { ...review, request: "wrong" }, 400);
  await manage("reviewCorrection", { ...review, decision: "edit" }, 400);
  await manage("reviewCorrection", review);
  await manage("reviewCorrection", review, 400);
  await portal("state", {}, 400);
  const changed = store.read(),
    row = changed.centers[0].shifts[0];
  const { draft } = await import("./contracts.js");
  assert.notEqual(draft(row, row.people[0]).digest, proposal);
  assert.equal(row.people[0].corrections[0].by, "admin");
  assert.equal(changed.jobs.length, 1);
  assert.ok(
    !changed.jobs[0].body.includes(request.reason) &&
      !changed.jobs[0].body.includes(review.reply),
  );
});

test("인사카드는 센터 권한을 지키며 이름·번호 변경 후 대면 재확인을 기록한다", async (t) => {
  const { store, manage, center } = await adminFixture(t);
  const { permitted, adminView } = await import("./access.js");
  const worker = {
    name: "카드 시험",
    phone: "01000000001",
    age: "",
    gender: "",
    memo: "",
    license: "",
  };
  await manage("worker", worker);
  const id = store.read().centers[0].workers[0].id;
  const verify = (revision) => ({ worker: id, revision, confirmed: true });
  await manage("inspect", { worker: id, card: true });
  await manage("verifyIdentity", { ...verify(0), confirmed: false }, 400);
  await manage("verifyIdentity", verify(0));
  await manage("verifyIdentity", verify(0), 400);
  await manage("verifyIdentity", verify(1), 400);
  await manage("editWorker", {
    ...worker,
    worker: id,
    revision: 1,
    memo: "변경",
  });
  const manager = { center, role: "manager" };
  assert.ok(permitted(manager, "verifyIdentity", center));
  assert.ok(!permitted(manager, "verifyIdentity", "other"));
  const view = (user) => adminView(store.read(), user).centers[0].workers[0];
  assert.equal(view(manager).phone, "010****0001");
  assert.equal(view(manager).identityLog.at(-1).type, "verified");
  for (const role of ["dispatch", "payroll", "field"]) {
    const user = { role, center };
    assert.ok(!permitted(user, "inspect", center));
    assert.ok(!permitted(user, "verifyIdentity", center));
    assert.equal(view(user)?.identityLog, undefined);
  }
  await manage("editWorker", {
    ...worker,
    worker: id,
    revision: 2,
    name: "이름 수정",
  });
  assert.equal(view(manager).identityLog.at(-1).type, "name");
  await manage("verifyIdentity", verify(3));
  await manage("editWorker", {
    ...worker,
    name: "이름 수정",
    worker: id,
    revision: 4,
    phone: "01000000002",
    verified: true,
  });
  const data = store.read();
  data.centers[0].shifts.push({
    ...s,
    id: "work",
    people: [{ id, status: "확정", contract: { digest: "saved", version: 1 } }],
  });
  store.save(data);
  const issue = { shift: "work", worker: id, current: "saved" };
  await manage("reissue", issue, 400);
  await manage("verifyIdentity", verify(4), 400);
  await manage("verifyIdentity", verify(5));
  await manage("reissue", issue);
  const log = view(manager).identityLog;
  assert.deepEqual(
    log.map((e) => e.type),
    ["verified", "name", "verified", "phone", "verified"],
  );
  assert.ok(log.every((e) => e.actor === "admin" && e.at && !e.phone));
});

test("센터 계약 양식은 권한과 버전을 검사하며 기존 계약에 소급하지 않는다", async (t) => {
  const { adminView, permitted } = await import("./access.js");
  const { store, manage, center } = await adminFixture(t);
  const fields = {
    ...s,
    clauses: sampleShift.clauses,
    people: ["비공개"],
    contractTemplate: { seal: "복제 금지" },
  };
  const input = { fields, name: "야간조", version: 0, approved: true };
  await manage("shift", s, 400);
  await manage(
    "saveForm",
    {
      ...input,
      fields: { ...fields, clauses: { ...fields.clauses, pension: " " } },
    },
    400,
  );
  const { formId } = await manage("saveForm", input);
  await manage("saveForm", input, 400);
  const d = store.read(),
    f = d.centers[0].contractForms[0];
  for (const key of ["people", "contractTemplate", "date", "count"])
    assert.ok(!(key in f.fields));
  for (const role of ["manager", "dispatch", "field", "payroll"]) {
    const user = { role, center };
    for (const op of ["saveForm", "removeForm"])
      assert.equal(permitted(user, op, center), false);
    assert.equal(
      !!adminView(d, user).centers[0].contractForms,
      role === "manager",
    );
  }
  await manage("shift", { ...f.fields, count: 1, date: "2028-02-29" });
  const text = terms(store.read().centers[0].shifts[0]);
  for (const word of [
    "2028-03-01",
    "고용보험",
    "건강보험",
    "국민연금",
    "산재보험",
    "연차 유급휴가",
    "계약서 교부",
    "성실 이행",
    "상여금",
  ])
    assert.ok(text.includes(word), word);
  await manage("saveForm", {
    ...input,
    formId,
    version: 1,
    fields: { ...fields, meal: 0 },
  });
  await manage("removeForm", { formId, version: 1, approved: true }, 400);
  await manage("removeForm", { formId, version: 2, approved: true });
  const c = store.read().centers[0];
  assert.equal(c.contractForms.length, 0);
  assert.equal(text, terms(c.shifts[0]));
});

test("회사 양식의 원본과 배치는 센터별로 보존하고 변조 및 오래된 양식을 거절한다", async (t) => {
  const { crc32, deflateSync } = await import("node:zlib");
  const { permitted } = await import("./access.js");
  const { store, manage, center } = await adminFixture(t);
  function chunk(name, data) {
    const bytes = Buffer.alloc(data.length + 12);
    bytes.writeUInt32BE(data.length);
    bytes.write(name, 4);
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  }
  const image = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.from("000004b0000006a20802000000", "hex")),
    chunk("IDAT", deflateSync(Buffer.alloc(3601 * 1698, 0))),
    chunk("IEND", Buffer.alloc(0)),
  ]).toString("base64");
  const slots = ["worker", "mark"].map((kind, i) => ({
    kind,
    page: 0,
    x: 30,
    y: 30 + 100 * i,
    width: 200,
    size: 20,
  }));
  const fields = { ...s, clauses: sampleShift.clauses };
  const input = {
    name: "회사 양식",
    approved: true,
    version: 0,
    fields,
    layout: { pages: [image], slots },
  };
  for (const layout of [
    { pages: ["bad"], slots },
    { pages: [image], slots: [slots[0], slots[0]] },
    { pages: [image], slots: [slots[0], { ...slots[1], x: 999 }] },
  ])
    await manage("saveForm", { ...input, layout }, 400);
  const { formId, layout } = await manage("saveForm", input);
  assert.deepEqual(store.paper(layout), [image]);
  assert.throws(() => store.paper({ ...layout, center: "another" }));
  assert.throws(() => store.paper({ ...layout, slots: [] }));
  for (const role of ["dispatch", "payroll", "field"])
    assert.equal(permitted({ role, center }, "formPage", center), false);
  assert.equal(
    permitted({ role: "manager", center }, "formPage", "other"),
    false,
  );
  const shift = { ...fields, layout, formVersion: 1, formId };
  await manage("shift", shift);
  const next = await manage("saveForm", {
    ...input,
    formId,
    version: 1,
    layout: { source: layout.id, slots: [slots[0], { ...slots[1], x: 200 }] },
  });
  assert.notEqual(layout.id, next.layout.id);
  await manage("shift", shift, 400);
  await manage("removeForm", { formId, version: 2, approved: true });
  const saved = store.read().centers[0].shifts[0];
  assert.deepEqual(store.paper(saved.layout), [image]);
  assert.ok(terms(saved).includes(layout.id));
});

test("계약 사전검사 · 기준 연도, 4·8시간 경계, 자정과 근무 전후 휴게", async () => {
  const { inspectContract } = await import("./inspection.js");
  const check = (input) =>
    inspectContract({
      ...sampleShift,
      date: "2026-05-11",
      hourly: 10320,
      ...input,
    });
  assert.deepEqual(check({}).errors, []);
  assert.match(check({ hourly: 10319 }).errors[0], /1원 낮습니다/);
  assert.deepEqual(check({ date: "2025-01-01", hourly: 10030 }).errors, []);
  assert.match(
    check({ date: "2099-01-01" }).warnings.join(),
    /최저임금 미등록/,
  );
  assert.deepEqual(check({ date: "2027-01-04", hourly: 10700 }).errors, []);
  assert.match(
    check({ date: "2027-01-04", hourly: 10699 }).errors[0],
    /2027년 최저시급 10,700원보다 1원 낮습니다/,
  );
  const yearEnd = {
    start: "20:00",
    end: "05:00",
    breaks: "23:30-00:30",
  };
  assert.match(
    check({ ...yearEnd, date: "2026-12-31" }).errors.join(),
    /자정 이후 2027년 최저시급/,
  );
  assert.deepEqual(
    check({ ...yearEnd, date: "2026-12-31", hourly: 10700 }).errors,
    [],
  );
  assert.match(
    check({ ...yearEnd, date: "2027-12-31", hourly: 10700 }).warnings.join(),
    /연도 변경/,
  );
  for (const [end, breaks, work, rest, required] of [
    ["12:59", "", 239, 0, 0],
    ["13:00", "", 240, 0, 30],
    ["13:30", "11:00-11:30", 240, 30, 30],
    ["17:30", "12:00-12:30", 480, 30, 60],
    ["18:00", "11:00-11:30,15:00-15:30", 480, 60, 60],
    ["18:00", "09:00-09:15,09:15-09:30,17:30-18:00", 480, 0, 60],
    ["22:00", "12:00-13:00", 720, 60, 90],
  ]) {
    const result = check({ end, breaks });
    assert.deepEqual(
      [result.time.p.work, result.time.rest, result.time.required],
      [work, rest, required],
    );
    assert.equal(!!result.errors.length, rest < required);
  }
  const overnight = check({
    start: "21:00",
    end: "06:00",
    breaks: "23:30-00:30",
    premium: false,
  });
  assert.equal(overnight.time.rest, 60);
  assert.equal(overnight.time.p.night, 420);
  assert.match(overnight.warnings.join(), /가산 미적용/);
  assert.match(
    check({ clauses: { ...sampleShift.clauses, payday: " " } }).errors.join(),
    /임금 지급일/,
  );
});

test("계약 사전검사 · 등록, 엑셀, 출근 요청, 재요청과 직접 서명 차단", async (t) => {
  const { store, manage, post } = await adminFixture(t);
  const fields = { ...sampleShift, date: "2026-03-10", count: 1 };
  await manage("shift", { ...fields, hourly: 10319 }, 400);
  await manage("shift", { ...fields, breaks: "" }, 400);
  const row = {
    ...sampleShift.clauses,
    site: "현장",
    date: fields.date,
    operator: "운영사",
    count: "1",
    start: "09:00",
    end: "18:00",
    breaks: "",
    holiday: "아니오",
    employer: "사업주",
    signer: "대표",
    conditions: "없음",
  };
  const result = await manage("importShifts", {
    rows: [row, { ...row, payday: "" }],
  });
  assert.match(result.errors[0].message, /60분 부족/);
  assert.match(result.errors[1].message, /임금 지급일/);
  assert.equal(result.count, 0);
  const d = store.read(),
    c = d.centers[0],
    worker = "w",
    shift = "work",
    link = randomBytes(24).toString("hex"),
    session = "session",
    until = Date.now() + 600000;
  const x = { ...fields, date: day(1), id: shift, breaks: "", people: [] };
  c.shifts = [x];
  c.workers = [
    {
      id: worker,
      name: "가상",
      phone: "01000000000",
      days: { [x.date]: "가능" },
      links: {
        work: {
          digest: sha256(link),
          verified: Date.now(),
          session: sha256(session),
          sessionEnd: until,
          expires: until,
        },
      },
    },
  ];
  store.save(d);
  assert.match((await manage("invite", { worker, shift }, 400)).error, /휴게/);
  x.people.push({ id: worker, status: "확정" });
  store.save(d);
  assert.match(
    (await manage("remindSign", { worker, shift }, 400)).error,
    /휴게/,
  );
  assert.match(
    (await post("/portal/sign", { shift, link, session }, 400)).error,
    /휴게/,
  );
  assert.equal(store.read().jobs.length, 0);
});

test("계약 사전검사 · 실제 근태 차이는 허용하고 서명 당시 단가 변경은 정산 차단", async (t) => {
  const { sheetData } = await import("./contract-sheet.js");
  const { store, manage } = await adminFixture(t);
  const d = store.read(),
    c = d.centers[0];
  const x = { ...sampleShift, id: "work", count: 1, people: [] },
    actual = { start: "09:00", end: "17:00", breaks: "12:00-13:00" };
  const a = {
    id: "w",
    status: "확정",
    contract: { sheet: sheetData(x, "김일터") },
    actual,
    pay: settle(x, actual),
  };
  assert.equal(payError(x, a), "");
  x.hourly += 1000;
  a.pay = settle(x, actual);
  assert.match(payError(x, a), /서명본/);
  x.people.push(a);
  c.shifts.push(x);
  store.save(d);
  assert.match(
    (await manage("close", { worker: "w", shift: "work", revision: 0 }, 400))
      .error,
    /서명본/,
  );
  assert.ok(!store.read().centers[0].shifts[0].people[0].closed);
});

test("급여 계좌는 총괄 재인증 후 저장하고 이체 시 변경과 사용 중지를 다시 검사한다", async (t) => {
  const { store, manage, center } = await adminFixture(t);
  const { permitted, adminView } = await import("./access.js");
  const profile = {
    name: "테스트",
    phone: "01000000001",
    memo: "",
    age: "",
    gender: "",
    license: "",
  };
  await manage("worker", profile);
  const view = () => store.read().centers[0];
  const worker = view().workers[0].id;
  const account = "001234567891";
  const save = {
    worker,
    revision: 0,
    password: "test-password-only",
    confirmed: true,
    bank: "가상은행",
    holder: profile.name,
    account,
    repeat: account,
  };
  await manage("saveBank", { ...save, password: "wrong" }, 403);
  await manage("saveBank", { ...save, repeat: "12" }, 400);
  await manage("saveBank", { ...save, holder: "다른 사람" }, 400);
  await manage("saveBank", save);
  await manage("saveBank", save, 400);
  const w = view().workers[0];
  // 등록한 센터에 묶여 암호화되므로 다른 센터 이름으로 바꾸면 열리지 않는다.
  assert.equal(w.payAccount.center, center);
  assert.ok(store.openBank("other", w));
  assert.throws(() =>
    store.openBank(center, {
      ...w,
      payAccount: { ...w.payAccount, center: "other" },
    }),
  );
  assert.throws(() => store.openBank(center, { ...w, id: "other" }));
  const state = store.read();
  const owner = adminView(state, { role: "owner", center: null });
  const shown = owner.centers[0].workers[0].payAccount;
  assert.equal(shown.last, "7891");
  assert.equal(shown.cipher, undefined);
  for (const role of ["manager", "dispatch", "field", "payroll"]) {
    const user = { role, center };
    const manager = role === "manager";
    assert.equal(permitted(user, "saveBank", center), manager);
    assert.equal(permitted(user, "removeBank", center), false);
    const seen = JSON.stringify(adminView(state, user));
    assert.equal(seen.includes("payAccount"), manager);
    assert.ok(!seen.includes(shown.id) && !seen.includes("cipher"));
  }
  assert.ok(!JSON.stringify([state, owner, store.logs()]).includes(account));
  const shifts = [
    {
      ...s,
      id: "shift",
      people: [
        { id: worker, status: "확정", actual: s, pay: settle(s, s), closed: 1 },
      ],
    },
  ];
  const row = { ...payouts(shifts)[0], accountId: shown.id };
  const book = (r) => transferBook(view(), shifts, [r], store.openBank);
  assert.equal(book(row).worksheets[0].getCell("B2").value, account);
  const next = "001234567892";
  await manage("saveBank", {
    ...save,
    revision: 1,
    account: next,
    repeat: next,
  });
  assert.throws(() => book(row), /변경/);
  const updated = { ...row, accountId: view().workers[0].payAccount.id };
  assert.equal(book(updated).worksheets[0].getCell("B2").value, next);
  await manage("editWorker", {
    ...profile,
    worker,
    phone: "01000000002",
    revision: 2,
    verified: true,
  });
  assert.ok(view().workers[0].payAccount.disabled);
  assert.throws(() => book(updated), /재확인/);
  await manage("saveBank", { ...save, revision: 3 }, 400);
  await manage("removeBank", {
    worker,
    revision: 3,
    password: save.password,
    confirmed: true,
  });
  assert.equal(view().workers[0].payAccount, undefined);
  assert.throws(() => book(updated), /변경/);
  assert.equal(
    book({
      ...row,
      accountId: undefined,
      bank: save.bank,
      account,
      holder: profile.name,
    }).worksheets[0].getCell("B2").value,
    account,
  );
  assert.ok(!JSON.stringify(store.logs()).includes(next));
});

test("근로 적격 · 연소자와 외국인 체류기간을 배정 전에 검사한다", async (t) => {
  const { restriction, eligible } = await import("./suitability.js");
  const { store, manage, center } = await adminFixture(t);
  const { permitted, adminView } = await import("./access.js");
  const shift = {
    date: day(1),
    start: "09:00",
    end: "15:00",
    breaks: "12:00-12:30",
    hourly: 13000,
    meal: 0,
    fixed: 0,
    premium: true,
  };
  const minor = {
    eligibility: { age: "minor", nation: "local", guardian: true },
  };
  assert.equal(restriction(minor, shift), "");
  assert.match(restriction(minor, { ...shift, end: "18:00" }), /7시간/);
  assert.match(
    restriction(minor, { ...shift, start: "17:00", end: "23:00", breaks: "" }),
    /야간/,
  );
  assert.match(restriction(minor, { ...shift, holiday: true }), /휴일/);
  assert.match(
    restriction(minor, { ...shift, criteria: { hazard: true } }),
    /위험·유해/,
  );
  assert.equal(
    restriction(
      { eligibility: { age: "adult" } },
      {
        ...shift,
        criteria: { hazard: true },
      },
    ),
    "",
  );
  {
    const { minorWeek } = await import("./suitability.js");
    const { monday } = await import("./payroll.js");
    // Five 5.5-hour shifts (27.5h) Monday-Friday, then a sixth: 33h ok,
    // a seventh would be 38.5h and is refused. Adults are never limited.
    const start = monday(day(14));
    const date = (n) =>
      new Date(Date.parse(start) + n * 86400000).toISOString().slice(0, 10);
    const person = { ...minor, id: "m" };
    const week = [0, 1, 2, 3, 4, 5].map((n) => ({
      ...shift,
      id: "x" + n,
      date: date(n),
      people: [{ id: "m", status: n === 5 ? "요청" : "확정" }],
    }));
    const next = { ...shift, id: "new", date: date(6), people: [] };
    assert.equal(minorWeek(person, next, week.slice(0, 5)), "");
    assert.match(minorWeek(person, next, week), /주 35시간 초과/);
    week[5].people[0].absent = true;
    assert.equal(minorWeek(person, next, week), "");
    assert.equal(minorWeek({ id: "m" }, next, week.concat(week)), "");
  }
  assert.match(
    restriction({ eligibility: { age: "minor", guardian: false } }, shift),
    /친권자/,
  );
  assert.match(restriction({ age: "16" }, shift), /친권자/);
  assert.match(
    restriction({ eligibility: { age: "child", guardian: true } }, shift),
    /15세 미만/,
  );
  const foreign = (until) => ({
    eligibility: { age: "adult", nation: "foreign", permit: true, until },
  });
  assert.equal(restriction(foreign(day(1)), shift), "");
  assert.match(restriction(foreign(day(0)), shift), /체류/);
  assert.match(
    restriction(foreign(day(1)), { ...shift, start: "22:00", end: "06:00" }),
    /체류/,
  );
  assert.ok(!eligible({ ...foreign(day(0)), profile: {} }, shift));

  await manage("worker", {
    name: "적격 시험",
    phone: "01000000031",
    age: "",
    gender: "",
    memo: "",
    license: "",
  });
  const id = store.read().centers[0].workers[0].id;
  const save = (eligibility, revision = 0, status) =>
    manage(
      "eligibility",
      {
        worker: id,
        revision,
        eligibility: {
          age: "adult",
          nation: "local",
          guardian: false,
          permit: false,
          until: "",
          ...eligibility,
        },
      },
      status,
    );
  await save({ nation: "foreign", permit: true }, 0, 400);
  await save({ nation: "foreign", permit: true, until: day(-1) }, 0, 400);
  await save({ age: "minor" }, 0, 400);
  await save({ age: "minor", guardian: true, registration: "x" }, 0, 400);
  await save({ nation: "foreign", permit: true, until: day(30) });
  await save({ age: "minor", guardian: true }, 0, 400);
  await save({ age: "minor", guardian: true }, 1);
  const w = store.read().centers[0].workers[0];
  assert.equal(w.eligibility.age, "minor");
  assert.equal(w.eligibility.until, "");
  assert.equal(w.eligibilityLog.length, 1);
  assert.equal(w.eligibilityLog[0].until, day(30));
  assert.ok(permitted({ center, role: "manager" }, "eligibility", center));
  assert.ok(!permitted({ center, role: "dispatch" }, "eligibility", center));
  const view = adminView(store.read(), { center, role: "manager" });
  assert.equal(view.centers[0].workers[0].eligibility.actor, "admin");
});

test("관리자 2단계 인증은 총괄이 비밀번호와 현재 번호로만 끄고 다시 켤 수 있다", async (t) => {
  const password = "only_for_unit_tests";
  const store = vault(":memory:", randomBytes(32).toString("hex"));
  const owner = account("admin", password);
  store.add(owner);
  const server = service(store).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((r) => server.once("listening", r));
  const root = "http://127.0.0.1:" + server.address().port;
  const step = () => Math.floor(Date.now() / 30000);
  const client = () => {
    let cookie = "";
    return async (path, data, status = 200) => {
      const r = await fetch(root + path, {
        method: data ? "POST" : "GET",
        headers: { cookie, "content-type": "application/json" },
        body: data && JSON.stringify(data),
      });
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const b = await r.json();
      assert.equal(r.status, status, path + " " + JSON.stringify(b));
      return b;
    };
  };
  const a = client();
  assert.deepEqual(await a("/login/policy"), { otp: true });
  await a("/login", { name: "admin", password }, 401);
  await a("/login", { name: "admin", password, code: totp(owner.seed) });
  const center = (await a("/admin/center", { name: "인증" })).key;
  const control = (b, status) =>
    a("/admin/control", { action: "login-policy", ...b }, status);
  await control({ otp: false, password: "wrong_password_x" }, 403);
  await control({ otp: false, password, code: "000000" }, 400);
  await control({ otp: true, password }, 400);
  await control({ otp: false, password, code: totp(owner.seed, step() + 1) });
  assert.deepEqual(await a("/login/policy"), { otp: false });
  assert.equal((await a("/admin/security")).otp, false);
  assert.equal((await a("/admin/state")).security.otp, false);
  // A business save must not restore the old setting.
  store.save(store.read());
  assert.deepEqual(await a("/login/policy"), { otp: false });

  const manager = account("lead", password, center, "manager");
  store.add(manager);
  const b = client();
  await b("/login", { name: "lead", password: "wrong_password_x" }, 401);
  await b("/login", { name: "lead", password });
  await b(
    "/admin/control",
    { action: "login-policy", otp: true, password, center },
    403,
  );
  store.change(store.user("lead"), { disabled: true }, "admin", "disabled");
  await client()("/login", { name: "lead", password }, 401);

  // 꺼진 동안의 초대는 인증 앱 없이 비밀번호만 등록한다.
  const { code: invite } = await a("/admin/control", {
    action: "invite",
    name: "boss2",
    role: "owner",
    password,
  });
  const c = client();
  const start = await c("/register/start", { token: invite });
  assert.equal(start.otp, false);
  assert.equal(start.secret, undefined);
  await c("/register/finish", { token: start.token, next: password });
  assert.equal(store.user("boss2").noOtp, true);
  await c("/login", { name: "boss2", password });
  assert.equal(
    (await c("/admin/security")).accounts.find((x) => x.name === "boss2").otp,
    false,
  );

  // 켤 때는 현재 번호가 필요하고, 인증 앱이 없는 총괄은 이 자리에서 등록한다.
  const turnOn = (b, status) =>
    c(
      "/admin/control",
      { action: "login-policy", otp: true, password, ...b },
      status,
    );
  await turnOn({}, 400);
  const seed = randomBytes(20).toString("hex");
  await turnOn({ seed, code: "000000" }, 400);
  await turnOn({ seed, code: totp(seed) });
  assert.deepEqual(await a("/login/policy"), { otp: true });
  assert.equal((await c("/admin/security")).otp, true);
  const boss = store.user("boss2");
  assert.equal(boss.noOtp, false);
  assert.equal(boss.seed, seed);
  await client()("/login", { name: "admin", password }, 401);
  await client()("/login", {
    name: "boss2",
    password,
    code: totp(seed, boss.last + 1),
  });
  const events = store.logs(50).map((x) => x.event);
  assert.ok(events.includes("otp-disabled") && events.includes("otp-enabled"));
  assert.ok(events.includes("otp-enrolled"));
});

test("종이 계약 등록 · 스캔본 검사, 현재 조건 확인, 서명본처럼 보관과 교부 기록", async (t) => {
  const { chromium } = await import("playwright-core");
  const { scanImage } = await import("./paper-image.js");
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/chromium",
  });
  const page = await browser.newPage();
  const scan = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 1698;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1200, 1698);
    ctx.fillStyle = "black";
    ctx.fillText("signed", 100, 100);
    return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
  });
  await browser.close();
  assert.equal(scanImage(scan), scan);
  assert.throws(() => scanImage(scan.slice(0, -8)));
  const { store, manage } = await adminFixture(t);
  const d = store.read(),
    c = d.centers[0];
  c.workers.push({ id: "w", name: "김종이", phone: "01000000077", days: {} });
  c.shifts.push({
    ...sampleShift,
    id: "work",
    count: 1,
    people: [{ id: "w", status: "확정" }],
  });
  store.save(d);
  const args = {
    shift: "work",
    worker: "w",
    signedOn: day(),
    pages: [scan],
    confirmed: true,
    copy: true,
  };
  await manage("paperContract", { ...args, confirmed: false }, 400);
  await manage("paperContract", { ...args, signedOn: day(1) }, 400);
  await manage("paperContract", { ...args, pages: ["iVBORw0KGgo="] }, 400);
  await manage("paperContract", { ...args, pages: [] }, 400);
  const { id } = await manage("paperContract", args);
  const a = store.read().centers[0].shifts[0].people[0];
  assert.equal(a.contract.id, id);
  assert.equal(a.contract.paper.signedOn, day());
  assert.equal(a.contract.paper.pages, 1);
  assert.ok(a.contract.paperDelivered);
  assert.deepEqual(
    a.events.map((e) => e.type),
    ["종이 계약 등록", "종이 교부 기록"],
  );
  const bytes = store.document(a.contract);
  assert.equal(sha256(bytes), a.contract.pdfHash);
  const content = execFileSync("pdftotext", ["-", "-"], { input: bytes })
    .toString()
    .replace(/\s/g, "");
  assert.ok(content.includes("종이근로계약서등록본"));
  assert.ok(content.includes("근로자서명일" + day()));
  // Already contracted: a second registration is refused.
  await manage("paperContract", args, 400);
  assert.ok(store.logs().some((e) => e.event === "paper-contract"));
});

test("센터 계약 기본 정보·기본 양식 저장과 표준 특약 자동 적용", async (t) => {
  const { adminView, permitted } = await import("./access.js");
  const { store, manage, center } = await adminFixture(t);
  const manager = { role: "manager", center };
  assert.ok(permitted(manager, "contractDefaults", center));
  const password = "test-password-only";
  const fields = { employer: s.employer, signer: s.signer, payday: "익일" };
  await manage("contractDefaults", { version: 1, fields }, 400);
  await manage(
    "contractDefaults",
    { version: 0, fields, defaultForm: "x" },
    400,
  );
  await manage(
    "contractDefaults",
    { version: 0, fields: { ...fields, task: "가".repeat(241) } },
    400,
  );
  await manage("contractDefaults", { version: 0, fields });
  let c = store.read().centers[0];
  assert.equal(c.contractDefaults.fields.payday, "익일");
  assert.equal(c.contractDefaults.fields.address, "");
  assert.equal(
    adminView(store.read(), manager).centers[0].contractDefaults.version,
    1,
  );
  // A default form that is later removed is cleared from the defaults.
  const { contractTemplate, ...form } = { ...s, clauses: sampleShift.clauses };
  const { formId } = await manage("saveForm", {
    version: 0,
    approved: true,
    name: "기본",
    fields: (({ date, count, ...rest }) => rest)(form),
  });
  await manage("contractDefaults", { version: 1, fields, defaultForm: formId });
  await manage("removeForm", { formId, version: 1, approved: true });
  assert.equal(store.read().centers[0].contractDefaults.defaultForm, "");
  // Standard clauses: applied to new shifts only when the owner allowed it.
  const template = {
    password,
    version: 0,
    approved: true,
    signer: s.signer,
    employer: s.employer,
    body: "안전화 지급",
    seal: "",
  };
  await manage("saveTemplate", template);
  await manage("shift", { ...s, clauses: sampleShift.clauses });
  assert.equal(store.read().centers[0].shifts[0].contractTemplate, undefined);
  assert.equal(
    adminView(store.read(), manager).centers[0].autoTemplate,
    undefined,
  );
  await manage("saveTemplate", { ...template, version: 1, auto: true });
  assert.equal(
    adminView(store.read(), manager).centers[0].autoTemplate.version,
    2,
  );
  const shift = { ...s, clauses: sampleShift.clauses };
  await manage("shift", { ...shift, templateVersion: 1 }, 400);
  await manage("shift", { ...shift, templateVersion: 2 });
  c = store.read().centers[0];
  assert.equal(c.shifts[0].contractTemplate.version, 2);
  assert.ok(terms(c.shifts[0]).includes("안전화 지급"));
  assert.equal(c.shifts[0].rosterLog[0].auto, true);
  // Another employer: no standard clauses.
  await manage("shift", { ...shift, employer: "다른 사업주" });
  assert.equal(store.read().centers[0].shifts[0].contractTemplate, undefined);
});

test("오늘 할 일 · 역할별로 처리할 일만 급한 순서로 모은다", () => {
  const now = Date.parse("2026-12-22T10:00:00+09:00");
  const person = (id, extra = {}) => ({ id, status: "확정", ...extra });
  const centers = [
    {
      id: "A",
      name: "한강",
      seen: 0,
      workers: [],
      shifts: [
        // Today, started 09:00: 1 unchecked, 1 unsigned, gap of 1.
        {
          id: "s1",
          date: "2026-12-22",
          start: "09:00",
          end: "18:00",
          site: "입고",
          count: 3,
          people: [person("w1", { contract: { id: "c" } }), person("w2")],
        },
        // Tomorrow: unsigned before work, a cancellation request.
        {
          id: "s2",
          date: "2026-12-23",
          start: "09:00",
          end: "18:00",
          site: "출고",
          count: 1,
          people: [person("w3", { withdrawal: { reason: "x" } })],
        },
        // Last week: hours missing, pay waiting.
        {
          id: "s3",
          date: "2026-12-15",
          start: "09:00",
          end: "18:00",
          site: "입고",
          count: 2,
          people: [
            person("w4", { contract: { id: "d" } }),
            person("w5", {
              contract: { id: "e" },
              actual: {},
              pay: {},
              closed: true,
            }),
          ],
        },
      ],
    },
  ];
  const jobs = [
    { center: "A", status: "queued", created: now },
    { center: "A", status: "failed", created: now - 1000 },
  ];
  const keys = (pages, role) =>
    todayTasks(centers, jobs, now, { pages, role }).map((t) => t.key);
  const manager = todayTasks(centers, jobs, now, {
    pages: [9, 0, 1, 7, 2, 3, 4, 8],
    role: "manager",
  });
  assert.deepEqual(manager.map((t) => t.key).sort(), [
    "checkinA",
    "gaps1",
    "hoursA",
    "lateA",
    "payA",
    "phoneA",
    "signA",
    "smsA",
    "withdraws2",
  ]);
  assert.ok(manager.findIndex((t) => t.tone !== "urgent") >= 5);
  assert.match(manager.find((t) => t.key === "checkinA").title, /2명/);
  assert.match(manager.find((t) => t.key === "signA").title, /1명/);
  assert.match(manager.find((t) => t.key === "lateA").title, /1건/);
  assert.equal(manager.find((t) => t.key === "phoneA").page, 4);
  // 배정 담당: staffing and messages only, no cancellation approval.
  assert.deepEqual(keys([9, 0, 1, 3, 8], "dispatch").sort(), [
    "gaps1",
    "phoneA",
    "smsA",
  ]);
  assert.equal(
    todayTasks(centers, jobs, now, {
      pages: [9, 0, 1, 3, 8],
      role: "dispatch",
    }).find((t) => t.key === "phoneA").page,
    3,
  );
  // 급여 담당: money only. 현장 담당: today's check-ins only.
  assert.deepEqual(keys([9, 2, 8], "payroll"), ["payA"]);
  assert.deepEqual(keys([2, 8], "field"), ["checkinA"]);
});

test("자동 로그아웃 · 관리자와 근로자 모두 8시간 동안 활동이 없을 때만", async (t) => {
  const { store, post } = await adminFixture(t);
  const real = Date.now,
    start = real(),
    hour = 3600000;
  let shift = 0;
  t.after(() => (Date.now = real));
  // Admin: log in again on a raw connection to read the cookie.
  const root = "http://127.0.0.1:";
  const server = service(store).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => server.close());
  const base = root + server.address().port;
  const user = account("idle_owner", "idle-owner-password");
  store.add(user);
  const login = await fetch(base + "/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "idle_owner",
      password: "idle-owner-password",
      code: totp(user.seed),
    }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  assert.match(login.headers.get("set-cookie"), /Max-Age=28800/);
  Date.now = () => start + shift;
  const view = async (active) =>
    (
      await fetch(base + "/admin/state" + (active ? "?active=1" : ""), {
        headers: { cookie },
      })
    ).status;
  shift = 7 * hour;
  assert.equal(await view(false), 200); // auto refresh only
  shift = 7.5 * hour;
  assert.equal(await view(true), 200); // the person clicked
  shift = 15 * hour; // past the old 8-hour cap, still active 7.5h ago
  assert.equal(await view(false), 200);
  shift = 15.6 * hour; // 8h06m after the last activity
  assert.equal(await view(false), 401);

  // Worker link: each use keeps the session for another 8 hours.
  shift = 0;
  const data = store.read(),
    c = data.centers[0],
    link = randomBytes(24).toString("hex");
  c.workers = [{ id: "w1", name: "근로자", phone: "01000000001", days: {} }];
  c.workers[0].links = {
    survey: {
      digest: sha256(link),
      session: sha256("worker"),
      sessionEnd: start + 8 * hour,
      expires: start + 30 * 24 * hour,
    },
  };
  store.save(data);
  const request = { link, session: "worker" };
  shift = 7 * hour;
  await post("/portal/state", request);
  shift = 14 * hour;
  await post("/portal/state", request);
  shift = 22.1 * hour;
  await post("/portal/state", request, 400);
});

test("받은 문자 · 등록된 직원의 답장만 보관하고 확인·파기", async (t) => {
  const { store, manage, post, useToken } = await adminFixture(t);
  await manage("worker", {
    name: "김답장",
    phone: "01055550001",
    memo: "",
    gender: "",
    age: "",
    license: "",
  });
  const sign = testPhone();
  const { token } = await post(
    "/phone/pair",
    sign("pair", await manage("pair")),
  );
  const inbound = (data, status) => {
    useToken(token);
    return post("/phone/inbound", sign("inbound", data, token), status).finally(
      () => useToken(""),
    );
  };
  const text = {
    sms: "41",
    from: "+82 10-5555-0001",
    text: "네 내일 갈게요",
    at: Date.now(),
  };
  assert.equal((await inbound(text)).kept, true);
  assert.equal((await inbound(text)).kept, true); // same text again: one copy
  // A stranger, a non-mobile sender and a bad payload.
  assert.equal(
    (await inbound({ ...text, sms: "42", from: "01099998888" })).kept,
    false,
  );
  assert.equal(
    (await inbound({ ...text, sms: "43", from: "1588-0000" })).kept,
    false,
  );
  await inbound({ ...text, sms: "x" }, 400);
  await inbound({ ...text, sms: "44", text: "가".repeat(1001) }, 400);
  let c = store.read().centers[0];
  assert.equal(c.inbox.length, 1);
  assert.equal(c.inbox[0].phone, "01055550001");
  assert.equal(c.inbox[0].text, "네 내일 갈게요");
  assert.ok(!JSON.stringify(c).includes("01099998888"));
  // Marked read once, by whom.
  await manage("readInbox", { ids: [c.inbox[0].id] });
  await manage("readInbox", { ids: [c.inbox[0].id] }, 400);
  c = store.read().centers[0];
  assert.equal(c.inbox[0].read.by, "admin");
  // Older than 90 days: gone at the next request.
  const data = store.read();
  data.centers[0].inbox[0].received = Date.now() - 91 * 86400000;
  store.save(data);
  await inbound({ ...text, sms: "45", text: "두번째" });
  c = store.read().centers[0];
  assert.deepEqual(
    c.inbox.map((x) => x.text),
    ["두번째"],
  );
});

test("문자함 · 직접 보내기와 보낸 내용 보관(개인 링크 가림)", async (t) => {
  const { store, manage } = await adminFixture(t);
  await manage("worker", {
    name: "김문자",
    phone: "01055550002",
    memo: "",
    gender: "",
    age: "",
    license: "",
  });
  const w = store.read().centers[0].workers[0];
  assert.equal(
    (
      await manage("message", {
        workers: [w.id],
        text: " 내일 8시까지 와 주세요 ",
      })
    ).count,
    1,
  );
  let job = store.read().jobs[0];
  assert.equal(job.kind, "문자");
  assert.equal(job.phone, "01055550002");
  assert.equal(job.body, "[테스트] 내일 8시까지 와 주세요");
  assert.equal(job.preview, job.body);
  // No links, no empty text, only registered staff, no duplicates.
  await manage(
    "message",
    { workers: [w.id], text: "https://a.kr 보세요" },
    400,
  );
  await manage("message", { workers: [w.id], text: "www.a.kr" }, 400);
  await manage("message", { workers: [w.id], text: "   " }, 400);
  await manage("message", { workers: [w.id], text: "가".repeat(301) }, 400);
  await manage("message", { workers: ["nobody"], text: "안녕하세요" }, 400);
  await manage("message", { workers: [w.id, w.id], text: "안녕하세요" }, 400);
  // A survey carries a personal link: the stored preview hides it.
  await manage("survey", { worker: w.id });
  job = store.read().jobs[0];
  assert.equal(job.kind, "희망일");
  assert.match(job.body, /https?:\/\//);
  assert.doesNotMatch(job.preview, /https?:\/\//);
  assert.match(job.preview, /\[개인 링크\]$/);
  // Previews are dropped after 90 days.
  const data = store.read();
  data.jobs.forEach((j) => (j.created = Date.now() - 91 * 86400000));
  store.save(data);
  await manage("message", { workers: [w.id], text: "새 문자" });
  const jobs = store.read().jobs;
  assert.equal(jobs[0].preview, "[테스트] 새 문자");
  assert.ok(jobs.slice(1).every((j) => !j.preview));
});

test("근무 복사 · 조건만 옮기고 중복·지난 날짜·미승인을 막는다", async (t) => {
  const { store, manage } = await adminFixture(t);
  await manage("shift", {
    ...sampleShift,
    transport: 3000,
    count: 2,
    date: day(1),
  });
  const src = store.read().centers[0].shifts[0];
  const args = {
    shift: src.id,
    version: rosterVersion(src),
    templateVersion: 0,
    dates: [day(3), day(2)],
    count: 5,
    holiday: false,
    approved: true,
  };
  await manage("copyShift", { ...args, approved: false }, 400);
  await manage("copyShift", { ...args, version: "old" }, 400);
  await manage("copyShift", { ...args, dates: [day(2), day(2)] }, 400);
  await manage("copyShift", { ...args, dates: [day(-1)] }, 400);
  await manage("copyShift", { ...args, dates: [day(15)] }, 400);
  // One taken day refuses the whole request: nothing is half-registered.
  await manage("copyShift", { ...args, dates: [day(2), day(1)] }, 400);
  assert.equal(store.read().centers[0].shifts.length, 1);
  assert.equal((await manage("copyShift", args)).ids.length, 2);
  const shifts = store.read().centers[0].shifts;
  assert.deepEqual(
    shifts.map((s) => s.date),
    [day(3), day(2), day(1)],
  );
  for (const s of shifts.slice(0, 2)) {
    assert.deepEqual(s.clauses, src.clauses);
    assert.equal(s.hourly, src.hourly);
    assert.equal(s.transport, 3000);
    assert.equal(s.count, 5);
    assert.deepEqual(s.people, []);
    assert.equal(s.approval.by, "admin");
  }
  assert.equal(store.read().jobs.length, 0);
  await manage("copyShift", args, 400);
});

test("한꺼번에 처리 · 단계별로 처리할 수 있는 사람만 고른다", () => {
  const s = { id: "s", date: "2026-12-22", start: "09:00", end: "18:00" };
  const end = () => Date.parse("2026-12-22T18:00:00+09:00");
  const row = (id, a = {}) => ({ s, a: { id, status: "확정", ...a } });
  const rows = [
    row("none"),
    row("in", { checkin: "09:00" }),
    row("absent", { absent: true }),
    row("asked", { status: "요청" }),
    row("pay", { actual: {}, checkin: "09:00", pay: { total: 1 } }),
    row("review", { actual: {}, pay: { total: 1 }, needsReview: true }),
    row("closed", { actual: {}, pay: { total: 1 }, closed: 1 }),
    row("paid", { actual: {}, pay: { total: 1 }, closed: 1, paid: {} }),
  ];
  const ids = (kind, time) =>
    bulkRows(rows, kind, Date.parse("2026-12-22T" + time + ":00+09:00"), end)
      .map((r) => r.a.id)
      .join();
  assert.equal(ids("checkin", "08:00"), "");
  assert.equal(ids("checkin", "10:00"), "none");
  assert.equal(ids("attend", "10:00"), "");
  assert.equal(ids("attend", "19:00"), "none,in");
  assert.equal(ids("close", "19:00"), "pay");
  assert.equal(ids("paid", "19:00"), "closed");
});

test("오늘 할 일 · 지난달에 남은 마감은 그 달을 연다", () => {
  const people = [{ id: "w", status: "확정", actual: {}, pay: { total: 1 } }];
  const at = { start: "09:00", end: "18:00", site: "입고", count: 1, people };
  const [task] = todayTasks(
    [
      {
        id: "A",
        name: "한강",
        shifts: [
          { id: "2", date: "2026-12-30", ...at },
          { id: "1", date: "2026-11-30", ...at },
        ],
      },
    ],
    [],
    Date.parse("2027-01-04T10:00:00+09:00"),
    { pages: [2], role: "payroll" },
  );
  assert.equal(task.date, "2026-11-30");
  assert.match(task.title, /2건/);
});

test("주민등록번호 형식과 선택 칸을 검사한다", async () => {
  const { residentInfo, extras } = await import("./registry.js");
  const info = residentInfo("900101-1234567", "2026-12-28");
  assert.equal(info.shown, "900101-1******");
  assert.deepEqual([info.age, info.gender, info.foreign], [36, "남", false]);
  assert.equal(residentInfo("0812294000000", "2026-12-28").age, 17);
  assert.equal(residentInfo("0812284000000", "2026-12-28").age, 18);
  assert.equal(residentInfo("9001016000000").foreign, true);
  for (const bad of [
    "900101123456",
    "9002301234567",
    "9001019234567",
    "9912313000000",
  ])
    assert.throws(() => residentInfo(bad), /주민등록번호/);
  assert.throws(() => extras({ name: "가", bank: "은행" }), /함께/);
  assert.throws(() => extras({ name: "가", nation: "내국인" }), /나이/);
  assert.throws(
    () => extras({ name: "가", nation: "외국인", resident: "9001011234567" }),
    /맞지 않습니다/,
  );
});

test("직원 엑셀로 전체 정보를 등록하고 기존 직원은 재인증 후 적은 칸만 바꾼다", async (t) => {
  const { store, manage, center, post } = await adminFixture(t);
  const { adminView, permitted } = await import("./access.js");
  const password = "test-password-only";
  const list = () => store.read().centers[0].workers;
  const upload = async (rows, extra = {}, status) => {
    const preview = await manage("importWorkers", { rows });
    assert.deepEqual(preview.errors, []);
    await manage(
      "importWorkers",
      { rows, commit: preview.digest, approved: true, ...extra },
      status,
    );
    return preview;
  };
  const number = "9001016234567",
    account = "001234567891";
  const row = {
    name: "전체정보",
    phone: "010-0000-0001",
    resident: "900101-6234567",
    bank: "가상은행",
    account: "0012-3456-7891",
    nation: "외국인",
    permit: "예",
    until: "2090-12-31",
    skill: "기초",
    skills: "상품 분류:숙련, 입고검수:일반",
    preference: "희망",
    memo: "오전 가능",
  };
  const first = await upload([row, { name: "이름만", phone: "01000000002" }]);
  assert.equal(first.secret, false);
  let [w, plain] = list();
  assert.deepEqual([w.age !== "", w.gender], [true, "여"]);
  assert.equal(w.eligibility.nation, "foreign");
  assert.equal(w.preference, "희망");
  assert.deepEqual(
    [w.profile.skill, w.profile.skills.map((x) => x.level)],
    [1, [3, 2]],
  );
  assert.equal(store.openResident(w), number);
  assert.equal(store.openBank(center, w).account, account);
  assert.throws(() => store.openResident({ ...w, id: "other" }));
  assert.equal(plain.profile, undefined);

  // Nothing readable outside the seal, and nothing at all for other roles.
  const view = adminView(store.read(), { role: "owner", center: null });
  assert.equal(view.centers[0].workers[0].resident, "900101-6******");
  const text = JSON.stringify([store.read(), view, store.logs()]);
  for (const secret of [number, "234567", account])
    assert.ok(!text.includes(secret));
  for (const role of ["manager", "dispatch", "field", "payroll"]) {
    const user = { role, center };
    const manager = role === "manager";
    assert.equal(permitted(user, "saveResident", center), manager);
    for (const op of ["removeResident", "revealResident"])
      assert.equal(permitted(user, op, center), false);
    const seen = JSON.stringify(adminView(store.read(), user));
    assert.equal(seen.includes("900101-6******"), manager);
    assert.ok(!seen.includes("234567") && !seen.includes("cipher"));
  }

  // Re-uploading the same row changes nothing; blanks keep what is stored.
  const same = await manage("importWorkers", { rows: [row] });
  assert.match(same.errors[0].message, /바뀐 내용/);
  await upload([{ name: "전체정보", phone: "01000000001", memo: "야간 가능" }]);
  assert.equal(list()[0].memo, "야간 가능");
  assert.equal(list()[0].payAccount.last, "7891");

  // Someone already on file: a password before the stored values change.
  const change = [
    {
      name: "전체정보",
      phone: "01000000001",
      bank: "가상은행",
      account: "999999",
    },
    { name: "이름만", phone: "01000000002", resident: "0001013234567" },
  ];
  assert.equal((await manage("importWorkers", { rows: change })).secret, true);
  await upload(change, {}, 403);
  await upload(change, { password: "wrong" }, 403);
  assert.equal(list()[0].payAccount.last, "7891");
  assert.equal(list()[1].resident, undefined);
  await upload(change, { password });
  assert.equal(list()[0].payAccount.last, "9999");
  assert.equal(store.openResident(list()[1]), "0001013234567");

  const errors = async (x) =>
    (await manage("importWorkers", { rows: [x] })).errors[0]?.message;
  const fresh = { name: "새사람", phone: "01000000003" };
  assert.match(await errors({ ...fresh, resident: number }), /다른 직원/);
  assert.match(
    await errors({ ...fresh, holder: "남", bank: "가상은행", account }),
    /예금주/,
  );
  assert.match(
    await errors({ ...fresh, name: "다름", phone: "01000000001" }),
    /다른 이름/,
  );
  assert.match(await errors({ ...fresh, age: "30", nation: "외국인" }), /체류/);
  assert.equal(list().length, 2);

  // Card: view, change and delete.
  w = list()[0];
  const args = { worker: w.id, password };
  await manage("revealResident", { ...args, password: "wrong" }, 403);
  assert.equal(
    (await manage("revealResident", args)).resident,
    "900101-6234567",
  );
  assert.equal(store.logs()[0].event, "revealResident");
  await manage(
    "saveResident",
    { ...args, confirmed: true, revision: -1, resident: number },
    400,
  );
  await manage("removeResident", {
    ...args,
    confirmed: true,
    revision: w.revision,
  });
  assert.equal(list()[0].resident, undefined);

  // Registration form, then merging a duplicate keeps both values readable.
  const other = (await post("/admin/center", { name: "둘째" })).key;
  const d = store.read();
  d.centers[1].workers.push({
    ...plain,
    id: "copy",
    phone: "01000000009",
    days: {},
  });
  store.save(d);
  await manage("worker", {
    name: "이름만",
    phone: "01000000008",
    memo: "",
    age: "",
    gender: "",
    license: "",
    resident: "9001012234567",
    bank: "가상은행",
    account,
  });
  const e = store.read();
  e.centers[1].workers.find((x) => x.id === "copy").phone = "01000000008";
  store.save(e);
  await post("/admin/mergeWorker", {
    center: other,
    worker: "copy",
    other: list().at(-1).id,
    confirm: "이름만",
  });
  const kept = store.read().centers[1].workers[0];
  assert.equal(kept.id, "copy");
  assert.equal(store.openResident(kept), "9001012234567");
  assert.equal(store.openBank(other, kept).account, account);
});

test("센터장은 비어 있는 주민등록번호와 계좌만 등록하고 변경·열람은 총괄이 한다", async (t) => {
  const { store, manage, center, post } = await adminFixture(t);
  const password = "manager-password";
  const boss = account("boss", password, center, "manager");
  const helper = account("helper", password, center, "dispatch");
  store.add(boss);
  store.add(helper);
  const base = { memo: "", age: "", gender: "", license: "" };
  await manage("worker", { ...base, name: "가나다", phone: "01000000001" });
  const w = () => store.read().centers[0].workers[0];
  await post("/login", { name: "boss", password, code: totp(boss.seed) });
  const args = () => ({
    worker: w().id,
    revision: w().revision || 0,
    confirmed: true,
    password,
  });
  const bank = {
    bank: "가상은행",
    holder: "가나다",
    account: "0012345678",
    repeat: "0012345678",
  };
  const number = "9001011234567";
  await manage(
    "saveBank",
    { ...args(), ...bank, password: "test-password-only" },
    403,
  );
  await manage("saveBank", { ...args(), ...bank });
  await manage("saveResident", { ...args(), resident: number });
  const saved = JSON.stringify(w());
  await manage("saveBank", { ...args(), ...bank }, 400);
  await manage("saveResident", { ...args(), resident: "9001012234567" }, 400);
  for (const op of ["revealResident", "removeResident", "removeBank"])
    await manage(op, args(), 403);
  const row = {
    name: "가나다",
    phone: "01000000001",
    bank: "가상은행",
    account: "999999",
  };
  const refused = await manage("importWorkers", { rows: [row] });
  assert.match(refused.errors[0].message, /총괄 관리자만 바꿀/);
  assert.equal(JSON.stringify(w()), saved);
  const rows = [
    {
      name: "라마바",
      phone: "01000000002",
      resident: "9001012234567",
      bank: "가상은행",
      account: "123456",
    },
  ];
  const preview = await manage("importWorkers", { rows });
  assert.deepEqual(preview.errors, []);
  await manage("importWorkers", {
    rows,
    commit: preview.digest,
    approved: true,
  });
  assert.equal(store.read().centers[0].workers[1].payAccount.last, "3456");

  await post("/login", { name: "helper", password, code: totp(helper.seed) });
  const denied = await manage("importWorkers", {
    rows: [{ ...rows[0], phone: "01000000003" }],
  });
  assert.match(denied.errors[0].message, /이 계정으로/);
  await manage(
    "worker",
    { ...base, name: "사아자", phone: "01000000004", resident: number },
    400,
  );
});

test("인정 시각은 예정이 기본이고 지각·조퇴만 줄이며 추가 근무는 확인해야 더한다", async () => {
  const {
    recognized,
    beyond,
    needsReason,
    withOut,
    plainBreaks,
    statusText,
    board,
    timesheet,
    toNudge,
  } = await import("./attendance.js");
  const plan = (checkin, checkout, grace) => {
    const r = recognized(s, { checkin, checkout }, grace);
    return [r.start, r.end, r.breaks, r.early, r.late, r.over, r.leave].join();
  };
  const s = { ...sampleShift, date: "2026-12-01", id: "x", people: [] };
  assert.equal(plan("08:47", "18:09"), "09:00,18:00,12:00-13:00,13,0,9,0");
  assert.equal(plan("09:07", "18:00"), "09:07,18:00,12:00-13:00,0,7,0,0");
  assert.equal(plan("09:07", "18:00", 10), "09:00,18:00,12:00-13:00,0,7,0,0");
  assert.equal(plan("09:11", "18:00", 10), "09:11,18:00,12:00-13:00,0,11,0,0");
  // Leaving before lunch must not leave a break outside the shift.
  assert.equal(plan("09:00", "11:30"), "09:00,11:30,,0,0,0,390");
  assert.equal(plan(undefined, undefined), "09:00,18:00,12:00-13:00,0,0,0,0");
  const night = { ...s, start: "22:00", end: "06:00", breaks: "02:00-03:00" };
  const r = recognized(night, { checkin: "21:50", checkout: "06:20" });
  assert.deepEqual(
    [r.start, r.end, r.breaks, r.early, r.over],
    ["22:00", "06:00", "02:00-03:00", 10, 20],
  );
  assert.equal(recognized(night, { checkin: "00:10" }).late, 130);
  assert.deepEqual(beyond(night, { start: "21:50", end: "06:20" }), {
    early: 10,
    over: 20,
  });
  assert.deepEqual(beyond(s, { start: "10:00", end: "17:00" }), {
    early: 0,
    over: 0,
  });

  const scanned = { qrIn: 1, qrOut: 2, checkin: "08:47", checkout: "18:09" };
  for (const [start, end, reason] of [
    ["09:00", "18:00", false],
    ["08:47", "18:09", false],
    ["08:47", "18:00", false],
    ["08:55", "18:00", true],
    ["09:00", "18:05", true],
  ])
    assert.equal(needsReason(s, scanned, { start, end }), reason);
  assert.equal(
    needsReason(
      s,
      { ...scanned, qrOut: undefined },
      { start: "09:00", end: "18:00" },
    ),
    true,
  );

  const out = withOut({
    start: "09:00",
    end: "18:00",
    breaks: "12:00-13:00",
    out: "15:00-15:30",
  });
  assert.equal(settle(s, out).work, 450);
  assert.equal(plainBreaks(out), "12:00-13:00");
  assert.throws(
    () => withOut({ ...out, breaks: "12:00-13:00", out: "12:30-13:30" }),
    /중복/,
  );
  assert.equal(
    statusText(s, { actual: { ...out, start: "09:25", end: "17:00" } }),
    "지각 25분 · 조퇴 1시간 · 외출 30분",
  );
  assert.equal(statusText(s, { checkin: "09:05" }, 5), "출근");

  const at = (t) => Date.parse(s.date + "T" + t + ":00+09:00");
  const person = (id, more = {}) => ({ id, status: "확정", ...more });
  s.people = [
    person("a", { checkin: "09:05" }),
    person("b"),
    person("c", { absent: true }),
    { id: "d", status: "요청" },
  ];
  let b = board(s, at("09:20"));
  assert.deepEqual(
    [b.phase, b.total, b.late, b.missing[0].minutes, b.absent.length],
    ["on", 2, 1, 20, 1],
  );
  assert.equal(board(s, at("08:00")).missing.length, 0);
  b = board(s, at("18:10"));
  assert.deepEqual([b.phase, b.noOut.length], ["after", 1]);

  const c = { shifts: [s] };
  const due = (t) =>
    toNudge(c, at(t))
      .map((x) => x.a.id)
      .join();
  assert.deepEqual(
    [due("09:09"), due("09:10"), due("09:59"), due("10:00")],
    ["", "b", "b", ""],
  );
  s.people[1].nudgedAt = 1;
  assert.equal(due("09:10"), "");
  delete s.people[1].nudgedAt;
  delete s.people[0].checkin;
  assert.equal(due("09:10"), "");
  s.people[0].checkin = "09:00";
  c.attendanceRules = { nudge: false };
  assert.equal(due("09:10"), "");

  s.people[0].actual = { ...out, start: "09:25" };
  const sheet = timesheet(
    [s, { ...s, id: "y", date: "2026-11-30" }],
    "2026-12",
  );
  assert.equal(sheet.days, 31);
  const [first, second, third] = sheet.rows;
  assert.deepEqual(
    [
      first.days,
      first.work,
      first.late,
      first.lateMinutes,
      first.cells[0].marks.join(),
    ],
    [1, 425, 1, 25, "지,외"],
  );
  assert.deepEqual([second.open, third.absent], [1, 1]);
});

test("근태 저장은 추가 인정을 확인받고 근로자 정정 요청이 남으면 마감을 막는다", async (t) => {
  const { store, manage, center } = await adminFixture(t);
  const seed = store.read();
  const work = {
    ...sampleShift,
    id: "work",
    date: day(-1),
    count: 3,
    people: [
      {
        id: "w",
        status: "확정",
        checkin: "08:47",
        checkout: "18:09",
        qrIn: 1,
        qrOut: 2,
      },
      { id: "v", status: "확정" },
    ],
  };
  seed.centers[0].shifts = [
    work,
    {
      ...work,
      id: "live",
      date: day(),
      start: "00:00",
      end: "23:59",
      people: [
        { id: "v", status: "확정" },
        { id: "w", status: "확정", checkin: "00:00" },
      ],
    },
  ];
  seed.centers[0].workers = ["w", "v"].map((id, i) => ({
    id,
    name: "가상" + id,
    phone: "0100000000" + i,
    days: {},
  }));
  store.save(seed);
  const entry = (shift = 0, i = 0) =>
    store.read().centers[0].shifts[shift].people[i];
  const send = (body, status, op = "attend") =>
    manage(
      op,
      {
        shift: "work",
        worker: "w",
        punchRevision: 2,
        breaks: work.breaks,
        ...body,
      },
      status,
    );
  const raw = { start: "08:47", end: "18:09" };
  assert.match((await send(raw, 400)).error, /22분/);
  await send({ start: "09:00", end: "18:00" });
  assert.equal(entry().pay.work, 480);
  assert.deepEqual([entry().checkin, entry().checkout], ["08:47", "18:09"]);
  assert.equal(entry().changes[0].reason, "예정 시각 기준 인정");
  await send({ ...raw, extra: true }, 400);
  await send({ ...raw, extra: true, reason: "상차 준비" });
  assert.deepEqual([entry().pay.work, entry().changes[1].extra], [502, 22]);

  const d = store.read();
  d.centers[0].shifts[0].people[0].timeRequest = {
    id: "ask",
    at: 1,
    start: "09:00",
    end: "18:30",
    reason: "정리",
  };
  store.save(d);
  assert.match((await send({ revision: 2 }, 400, "close")).error, /상태/);
  await send({ start: "09:00", end: "18:00", reason: "확인" }, 400);
  await send({ request: "other", reply: "아님" }, 400, "rejectTime");
  await send({ request: "ask", reply: "기록 확인" }, undefined, "rejectTime");
  assert.equal(entry().timeRequest, undefined);
  assert.equal(entry().timeRequests[0].result, "반려");
  assert.match(store.read().jobs[0].body, /기록 확인/);
  await send({ revision: 2 }, undefined, "close");

  await manage("nudge", { shift: "work", worker: "v" }, 400);
  await manage("nudge", { shift: "live", worker: "w" }, 400);
  await manage("nudge", { shift: "live", worker: "v" });
  await manage("nudge", { shift: "live", worker: "v" }, 400);
  assert.equal(store.read().jobs[0].kind, "출근 확인");
  await manage("checkin", { shift: "live", worker: "v", start: "00:01" });
  await manage("attendanceRules", {
    grace: 5,
    after: 15,
    nudge: true,
    version: 0,
  });
  await manage(
    "attendanceRules",
    { grace: 5, after: 15, nudge: true, version: 0 },
    400,
  );
  await manage(
    "attendanceRules",
    { grace: 99, after: 15, nudge: true, version: 1 },
    400,
  );
  // Checked in before the phone picked it up: the text is no longer sent.
  assert.equal(
    store.read().jobs.find((j) => j.kind === "출근 확인").status,
    "cancelled",
  );
  assert.equal(store.read().centers[0].id, center);
});

test("발송폰이 문자를 가져갈 때 미출근자에게 확인 문자를 한 번만 등록한다", async (t) => {
  const { store, manage, post, useToken } = await adminFixture(t);
  const phone = testPhone();
  const { code } = await manage("pair");
  const { token } = await post("/phone/pair", phone("pair", { code }));
  useToken(token);
  const local = new Date(Date.now() + 9 * 3600000 - 20 * 60000).toISOString();
  const d = store.read(),
    c = d.centers[0];
  c.workers = ["a", "b", "c"].map((id, i) => ({
    id,
    name: "가상" + id,
    phone: "0100000000" + i,
    days: {},
  }));
  c.shifts = [
    {
      ...sampleShift,
      id: "now",
      date: local.slice(0, 10),
      start: local.slice(11, 16),
      end: new Date(Date.now() + 12 * 3600000).toISOString().slice(11, 16),
      breaks: "",
      count: 3,
      people: [
        { id: "a", status: "확정", checkin: local.slice(11, 16) },
        { id: "b", status: "확정" },
        { id: "c", status: "확정", absent: true },
      ],
    },
  ];
  store.save(d);
  const sent = await post("/phone/claim", phone("claim", {}, token));
  assert.match(sent.body, /가상b님.*출근 기록이 없습니다/);
  await post("/phone/claim", phone("claim", {}, token));
  assert.equal(
    store.read().jobs.filter((j) => j.kind === "출근 확인").length,
    1,
  );
  assert.ok(store.read().centers[0].shifts[0].people[1].nudgedAt);
});

test("직무별 경험과 숙련도로 후보를 정렬하고 최소 숙련도를 그 직무로 판정한다", async (t) => {
  const { experience, jobsOf, jobText, levelFor, parseSkills } =
    await import("./skills.js");
  const { store, manage } = await adminFixture(t);
  const d = store.read(),
    c = d.centers[0];
  const ids = ["new", "often", "unrated", "expert", "general"];
  c.workers = ids.map((id, i) => ({
    id,
    name: id,
    phone: "0100000000" + i,
    days: { [day(1)]: "가능" },
  }));
  const work = (offset, site, people) => ({
    ...sampleShift,
    id: site + offset,
    site,
    date: day(offset),
    people: people.map((id) => ({
      id,
      status: "확정",
      actual: { start: "09:00", end: "18:00", breaks: "12:00-13:00" },
      pay: { work: 480 },
    })),
  });
  c.shifts = [
    work(-3, "상품 분류", ["often", "unrated"]),
    work(-2, "상품분류", ["often", "unrated"]),
    work(-1, "상품 분류", ["often"]),
    work(-1, "입고 검수", ["new"]),
    { ...sampleShift, id: "job", site: "상품 분류", count: 5, people: [] },
  ];
  // Absent and unrecorded work is no experience.
  c.shifts[2].people.push(
    { id: "new", status: "확정", absent: true },
    { id: "expert", status: "확정" },
  );
  store.save(d);
  const done = experience(c.shifts);
  assert.equal(done.get("expert"), undefined);
  assert.deepEqual(jobsOf({}, done.get("often")).map(jobText), [
    "상품 분류 3회 24시간",
  ]);
  const save = (worker, version, skill, skills, status) =>
    manage(
      "profile",
      {
        worker,
        version,
        preference: "미확인",
        reason: "평가",
        profile: { skill, skills, hold: null },
      },
      status,
    );
  await save("often", 0, 0, [{ job: "상품분류", level: 1 }]);
  await save("expert", 0, 0, [{ job: "상품 분류", level: 3 }]);
  await save("general", 0, 2, [{ job: "입고 검수", level: 1 }]);
  await save("new", 0, 0, [{ job: "입고 검수", level: 3 }]);
  await save(
    "new",
    1,
    0,
    [
      { job: "분류", level: 1 },
      { job: "분 류", level: 2 },
    ],
    400,
  );
  await save("new", 1, 0, [{ job: "분류", level: 4 }], 400);
  const view = () => manage("candidates", { shift: "job" });
  let { candidates } = await view();
  assert.deepEqual(
    candidates.map((x) => x.id),
    ["expert", "general", "often", "unrated", "new"],
  );
  assert.deepEqual([candidates[2].count, candidates[2].minutes], [3, 1440]);
  const worker = (id) =>
    store.read().centers[0].workers.find((w) => w.id === id);
  assert.deepEqual(
    [
      levelFor(worker("general"), "입고검수"),
      levelFor(worker("general"), "포장"),
    ],
    [1, 2],
  );

  await manage("criteria", {
    shift: "job",
    version: 0,
    minimum: 2,
    hazard: false,
  });
  const { excluded, ...rest } = await view();
  assert.deepEqual(
    rest.candidates.map((x) => x.id),
    ["expert", "general"],
  );
  // Skilled at another job does not count here.
  assert.equal(
    excluded.find((x) => x.id === "new").reason,
    "숙련도 부족 (상품 분류 미평가)",
  );
  await manage("invite", { shift: "job", workers: ["often"] }, 400);

  assert.deepEqual(parseSkills("상품 분류:숙련, 검수: 기초"), [
    { job: "상품 분류", level: 3 },
    { job: "검수", level: 1 },
  ]);
  for (const bad of [
    "상품 분류",
    "분류:최고",
    ":숙련",
    "분류:숙련, 분 류:기초",
  ])
    assert.throws(() => parseSkills(bad), /직무별 숙련도/);
});

test("고정 근무로 2주 근무조를 한 번에 만들고 뺀 날과 취소한 날은 다시 묻지 않는다", async (t) => {
  const { dueDates, weekdayOf, window } = await import("./presets.js");
  const { adminView, permitted } = await import("./access.js");
  const { store, manage, center } = await adminFixture(t);
  await manage("shift", {
    ...sampleShift,
    start: "00:30",
    end: "23:30",
    breaks: "12:00-15:00",
    transport: 3000,
    count: 2,
    date: day(1),
  });
  const state = () => store.read().centers[0];
  const src = state().shifts[0];
  const save = (args, status) =>
    manage(
      "savePreset",
      {
        version: 0,
        shift: src.id,
        shiftVersion: rosterVersion(src),
        days: [0, 1, 2, 3, 4, 5, 6],
        count: 4,
        ...args,
      },
      status,
    );
  await save({ days: [1, 1] }, 400);
  await save({ shift: undefined }, 400);
  await save({ shiftVersion: "old" }, 400);
  await save({});
  await save({}, 400);
  let p = state().presets[0];
  assert.equal(p.terms.transport, 3000);
  assert.ok(
    !("people" in p.terms) && !("date" in p.terms) && !("approval" in p.terms),
  );

  const due = () => dueDates(state(), state().presets[0], window(), Date.now());
  assert.ok(
    !due().includes(day(1)) &&
      due().includes(day(2)) &&
      due().includes(day(13)),
  );
  const plan = () =>
    todayTasks(store.read().centers, [], Date.now(), {
      pages: [0],
      role: "owner",
    }).filter((x) => x.key.startsWith("plan"));
  assert.match(plan()[0].title, /6건/);
  assert.equal(
    todayTasks(store.read().centers, [], Date.now(), {
      pages: [0],
      role: "dispatch",
    }).some((x) => x.key.startsWith("plan")),
    false,
  );

  const item = (n, more = {}) => ({
    preset: p.id,
    date: day(n),
    count: 4,
    holiday: false,
    ...more,
  });
  const create = (items, more = {}, status) =>
    manage(
      "createShifts",
      {
        presets: [{ id: p.id, version: p.version }],
        templateVersion: 0,
        items,
        approved: true,
        ...more,
      },
      status,
    );
  await create([item(2)], { approved: false }, 400);
  await create([item(2)], { templateVersion: 3 }, 400);
  await create([item(2)], { presets: [{ id: p.id, version: 9 }] }, 400);
  for (const bad of [
    [item(2), item(1)],
    [item(2), item(2)],
    [item(14)],
    [item(-1)],
    [item(2, { count: 0 })],
    [item(2, { preset: "none" })],
  ])
    await create(bad, {}, 400);
  assert.equal(state().shifts.length, 1);
  await create([item(5, { count: 7, holiday: true }), item(2)]);
  const made = state().shifts;
  assert.deepEqual(
    made.map((s) => [s.date, s.count, s.holiday]),
    [
      [day(5), 7, true],
      [day(2), 4, false],
      [day(1), 2, false],
    ],
  );
  assert.deepEqual(made[0].clauses, src.clauses);
  assert.deepEqual(
    [made[0].people, made[0].approval.by, store.read().jobs.length],
    [[], "admin", 0],
  );
  // Today is proposed only until the shift begins.
  const at = (h) => Date.parse(day() + "T" + h + ":00+09:00");
  assert.deepEqual(
    ["00:10", "00:40"].map(
      (h) => dueDates(state(), { ...p, reviewed: "" }, [day()], at(h)).length,
    ),
    [1, 0],
  );
  // The rest of the window was left out on purpose.
  assert.deepEqual([due(), plan()], [[], []]);
  // A week later the following days come up.
  const later = Date.now() + 9 * 86400000;
  assert.ok(
    todayTasks(store.read().centers, [], later, {
      pages: [0],
      role: "manager",
    }).some((x) => x.key.startsWith("plan")),
  );

  // Same weekdays keep what was decided; other weekdays are looked at again.
  await manage("savePreset", {
    preset: p.id,
    version: 1,
    days: [6, 5, 4, 3, 2, 1, 0],
    count: 3,
  });
  assert.equal(due().length, 0);
  const only = weekdayOf(day(3));
  await manage("savePreset", {
    preset: p.id,
    version: 2,
    days: [only],
    count: 3,
  });
  assert.deepEqual(due(), [day(3), day(10)]);
  // Cancelled entirely: free again, but not proposed.
  const d = store.read();
  d.centers[0].shifts.push({ ...src, id: "gone", date: day(3), count: 0 });
  store.save(d);
  assert.deepEqual(due(), [day(10)]);
  p = state().presets[0];
  await create([item(3)]);

  for (const role of ["manager", "dispatch", "field", "payroll"]) {
    const user = { role, center };
    assert.equal(permitted(user, "createShifts", center), role === "manager");
    assert.equal(
      !!adminView(store.read(), user).centers[0].presets,
      role === "manager",
    );
  }
  await manage("removePreset", { preset: p.id, version: 1 }, 400);
  await manage("removePreset", { preset: p.id, version: p.version });
  assert.equal(state().presets.length, 0);
  assert.equal(state().shifts.length, 5);
});

test("희망일 미제출이나 불가로 답한 직원에게도 출근을 요청하고 수락받는다", async (t) => {
  const { eligible } = await import("./suitability.js");
  const { store, manage, post } = await adminFixture(t);
  await manage("shift", { ...sampleShift, date: day(1), count: 5 });
  const d = store.read(),
    c = d.centers[0],
    s = c.shifts[0];
  const answers = {
    yes: "가능",
    none: undefined,
    unset: "미정",
    no: "불가",
    night: "야간",
  };
  c.workers = Object.entries(answers).map(([id, v], i) => ({
    id,
    name: "가상" + id,
    phone: "0100000000" + i,
    days: v ? { [day(1)]: v } : {},
    // More experienced, still after the one who said yes.
    ...(id === "none" ? { profile: { skill: 3, hold: null } } : {}),
  }));
  store.save(d);
  const view = await manage("candidates", { shift: s.id });
  assert.deepEqual(
    view.candidates.map((x) => [x.id, x.tier]),
    [
      ["yes", 0],
      ["none", 1],
      ["unset", 1],
      ["no", 2],
      ["night", 2],
    ],
  );
  assert.deepEqual(
    view.candidates.slice(3).map((x) => x.answer),
    ["불가로 답함", "야간만 가능하다고 답함"],
  );
  assert.deepEqual(view.excluded, []);
  const row = plan(store.read().centers, day(1), Date.now())[0].rows[0];
  assert.deepEqual([row.candidates, row.unanswered, row.short], [1, 2, 4]);
  await manage("standby", { shift: s.id, worker: "unset", add: true });
  await manage("invite", { shift: s.id, workers: ["no", "unset"] });
  assert.equal(
    store.read().jobs.filter((j) => j.kind === "출근 요청").length,
    2,
  );

  // The other limits still hold for somebody who has not answered.
  const w = c.workers[3];
  assert.equal(eligible({ ...w, preference: "비희망" }, s), false);
  assert.equal(
    eligible({ ...w, eligibility: { age: "child", nation: "local" } }, s),
    false,
  );

  const link = store
    .read()
    .jobs.find((j) => j.kind === "출근 요청" && j.phone === w.phone)
    .body.split("/#")
    .at(-1);
  const session = "personal";
  const next = store.read();
  Object.assign(next.centers[0].workers[3].links[s.id], {
    session: sha256(session),
    sessionEnd: Date.now() + 600000,
  });
  store.save(next);
  await post("/portal/accept", { link, session, shift: s.id });
  assert.equal(
    store.read().centers[0].shifts[0].people.find((a) => a.id === "no").status,
    "확정",
  );
});

test("빈자리보다 많이 요청하고 먼저 수락한 순서로 확정한 뒤 나머지를 마감한다", async (t) => {
  const { store, manage, post } = await adminFixture(t);
  await manage("shift", { ...sampleShift, date: day(1), count: 2 });
  let d = store.read();
  const s = d.centers[0].shifts[0];
  const ids = ["a", "b", "c", "e", "f"];
  d.centers[0].workers = ids.map((id, i) => ({
    id,
    name: "가상" + id,
    phone: "0100000000" + i,
    days: {},
  }));
  store.save(d);
  await manage("invite", { shift: s.id, workers: ids.slice(0, 4) });
  // Asking more is fine while a seat is open, even with everybody pending.
  await manage("invite", { shift: s.id, workers: ["f"] });
  const session = "personal",
    links = {};
  d = store.read();
  for (const w of d.centers[0].workers) {
    const job = d.jobs.find((j) => j.phone === w.phone);
    assert.match(job.body, /먼저 수락한 순서/);
    links[w.id] = job.body.split("/#").at(-1);
    Object.assign(w.links[s.id], {
      session: sha256(session),
      sessionEnd: Date.now() + 600000,
    });
  }
  store.save(d);
  const act = (id, op, status) =>
    post("/portal/" + op, { link: links[id], session, shift: s.id }, status);
  const people = () =>
    Object.fromEntries(
      store.read().centers[0].shifts[0].people.map((a) => [a.id, a.status]),
    );
  await act("c", "accept");
  assert.deepEqual(people(), {
    a: "요청",
    b: "요청",
    c: "확정",
    e: "요청",
    f: "요청",
  });
  await act("b", "decline");
  await act("a", "accept");
  assert.deepEqual(people(), {
    a: "확정",
    b: "거절",
    c: "확정",
    e: "만료",
    f: "만료",
  });
  // Texts not handed to the phone yet are not sent any more.
  const asked = store.read().jobs.filter((j) => j.kind === "출근 요청");
  assert.equal(asked.length, 5);
  assert.ok(asked.every((j) => j.status === "cancelled"));
  assert.match((await act("e", "state", 400)).error, /정원이 모두 차서/);
  assert.match((await act("e", "accept", 400)).error, /정원이 모두 차서/);
  await manage("invite", { shift: s.id, workers: ["e"] }, 400);

  // A seat opens again: the same people can be asked once more, and lowering
  // the headcount ends the open requests without choosing them one by one.
  const revise = (args, status) => {
    const now = store.read().centers[0].shifts[0];
    return manage(
      "revise",
      {
        shift: s.id,
        version: rosterVersion(now),
        reason: "물량",
        conditions: now.conditions,
        cancelled: [],
        keep: [],
        approved: true,
        ...args,
      },
      status,
    );
  };
  await revise({ count: 3 });
  await manage("invite", { shift: s.id, workers: ["e", "f"] });
  await revise({ count: 1 }, 400);
  await revise({ count: 0, cancelled: ["a", "c"] }, 400);
  await revise({ count: 2 });
  assert.deepEqual(people(), {
    a: "확정",
    b: "거절",
    c: "확정",
    e: "만료",
    f: "만료",
  });
});

test("출근 여부는 인증 없이 답하고 계약과 기록은 인증 뒤에만 연다", async (t) => {
  const { store, manage, post } = await adminFixture(t);
  await manage("shift", { ...sampleShift, date: day(1), count: 1 });
  let d = store.read();
  const s = d.centers[0].shifts[0];
  const ids = ["a", "b", "c"];
  d.centers[0].workers = ids.map((id, i) => ({
    id,
    name: "가상인" + id,
    phone: "0100000000" + i,
    days: {},
  }));
  store.save(d);
  await manage("invite", { shift: s.id, workers: ids });
  const links = Object.fromEntries(
    store.read().centers[0].workers.map((w) => [
      w.id,
      store
        .read()
        .jobs.find((j) => j.phone === w.phone)
        .body.split("/#")
        .at(-1),
    ]),
  );
  const act = (id, op, status, more) =>
    post("/portal/" + op, { link: links[id], shift: s.id, ...more }, status);
  const entry = (id) =>
    store.read().centers[0].shifts[0].people.find((a) => a.id === id);

  // The glance hides the full name and changes nothing.
  const view = await act("a", "peek");
  assert.equal(view.status, "요청");
  assert.equal(view.name, "가○○○");
  assert.equal(view.brief.date, s.date);
  assert.ok(!JSON.stringify(view).includes("가상인a"));
  assert.equal(entry("a").status, "요청");
  // Only the answer skips the phone check.
  for (const op of [
    "state",
    "sign",
    "withdraw",
    "punch",
    "requestTime",
    "receive",
    "document",
  ])
    await act("a", op, 400);
  await act("a", "accept", 400, { session: "wrong" });
  await act("a", "accept", 400, { shift: "other" });
  assert.equal(entry("a").status, "요청");

  assert.equal((await act("b", "decline")).status, "거절");
  await act("b", "accept", 400);
  const done = await act("a", "accept");
  assert.equal(done.status, "확정");
  assert.equal(done.text, undefined);
  assert.equal(entry("a").answered.verified, false);
  assert.equal((await act("a", "peek")).status, "확정");
  await act("a", "accept", 400);
  await act("a", "decline", 400);
  await act("a", "state", 400);
  assert.match((await act("c", "peek", 400)).error, /정원이 모두 차서/);
  assert.match((await act("c", "accept", 400)).error, /정원이 모두 차서/);

  // The answer opens no session; the contract still needs the code.
  const access = store.read().centers[0].workers[0].links[s.id];
  assert.equal(access.session, undefined);
  assert.equal(access.verified, undefined);
});

// Stands in for the SMSGate cloud: keeps what it was asked and answers like it.
async function fakeGate(t) {
  const state = { sent: [], hooks: [], states: {}, fail: null, posts: 0 };
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const x of req) body += x;
    const reply = (code, data) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(data === undefined ? "" : JSON.stringify(data));
    };
    const [user, pass] = Buffer.from(
      req.headers.authorization.slice(6),
      "base64",
    )
      .toString()
      .split(":");
    if (pass !== "secret") return reply(401, {});
    const [, kind, key] = req.url.split("/");
    if (kind === "devices")
      return reply(200, [
        { name: "업무폰", lastSeen: new Date().toISOString() },
      ]);
    if (kind === "webhooks") {
      if (req.method === "GET") return reply(200, state.hooks);
      if (req.method === "DELETE") {
        state.hooks = state.hooks.filter((x) => x.id !== key);
        return reply(204);
      }
      state.hooks.push(JSON.parse(body));
      return reply(201, {});
    }
    if (req.method === "DELETE") {
      if (state.states[key]) state.states[key].state = "Cancelled";
      return reply(202, {});
    }
    if (req.method === "GET")
      return state.states[key]
        ? reply(200, { id: key, ...state.states[key] })
        : reply(404, {});
    state.posts++;
    const m = { ...JSON.parse(body), user };
    if (state.fail === "lost") {
      // Accepted, but the answer never arrives.
      state.fail = null;
      state.sent.push(m);
      state.states[m.id] = { state: "Pending" };
      return req.socket.destroy();
    }
    if (state.fail) return reply(state.fail, {});
    if (state.states[m.id]) return reply(409, {});
    state.states[m.id] = { state: "Pending" };
    state.sent.push(m);
    reply(202, { id: m.id, state: "Pending" });
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  process.env.DAY_SMSGATE_URL = "http://127.0.0.1:" + server.address().port;
  t.after(() => {
    delete process.env.DAY_SMSGATE_URL;
    server.closeAllConnections();
    server.close();
  });
  return state;
}
const until = async (check) => {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail("기다린 결과가 나오지 않았습니다.");
};

test("SMSGate로 문자를 바로 넘기고 결과와 답장을 받는다", async (t) => {
  const cloud = await fakeGate(t);
  const { store, manage, post, center } = await adminFixture(t);
  const d = store.read();
  d.centers[0].workers = ["a", "b"].map((id, i) => ({
    id,
    name: "가상" + id,
    phone: "0100000000" + i,
    days: {},
  }));
  store.save(d);
  const login = {
    user: "user",
    pass: "secret",
    passphrase: "Pass-word_1",
    plain: false,
  };
  await manage("smsConnect", { ...login, pass: "wrong" }, 400);
  await manage("smsConnect", { ...login, passphrase: "한글문구입니다요" }, 400);
  assert.equal(store.read().centers[0].sms, undefined);
  await manage("smsConnect", login);
  const { token } = store.read().centers[0].sms;
  const { decrypt } = await import("./smsgate.js");
  const open = (v) => decrypt(v, "Pass-word_1");
  const jobs = () => store.read().jobs;

  // Sent right after the click, sealed, and only the phone can read it.
  await manage("message", { workers: ["a"], text: "내일 뵙겠습니다" });
  await until(() => jobs()[0].accepted);
  const [m] = cloud.sent;
  assert.ok(!JSON.stringify(m).includes("내일"));
  assert.match(open(m.textMessage.text), /내일 뵙겠습니다/);
  assert.deepEqual(m.phoneNumbers.map(open), ["+821000000000"]);
  assert.equal(m.isEncrypted, true);
  assert.ok(m.ttl > 60);
  assert.equal(m.id, jobs()[0].attempt);

  const hook = (event, payload, status = 200, key = token) =>
    post("/sms/hook/" + key, { event, payload }, status);
  await hook("sms:sent", { messageId: m.id }, 401, "0".repeat(48));
  assert.equal(jobs()[0].status, "sending");
  await hook("sms:sent", { messageId: m.id });
  assert.equal(jobs()[0].status, "sent");
  await hook("sms:delivered", { messageId: m.id });
  await hook("sms:failed", { messageId: m.id, reason: "late" });
  assert.equal(jobs()[0].status, "sent");
  assert.ok(jobs()[0].delivered);

  // Replies: kept once, with the time they reached the phone.
  const inbox = () => store.read().centers[0].inbox;
  const at = new Date(Date.now() - 60000);
  const reply = {
    messageId: "1",
    sender: "+821000000001",
    message: "갈게요",
    receivedAt: at.toISOString(),
  };
  await hook("sms:received", reply);
  await hook("sms:received", reply);
  await hook("sms:received", { ...reply, messageId: "2" });
  assert.equal(inbox().length, 1);
  assert.equal(inbox()[0].at, at.getTime());
  assert.equal(inbox()[0].read, undefined);
  assert.equal(
    (
      await hook("sms:received", {
        ...reply,
        messageId: "3",
        sender: "+821099999999",
      })
    ).result,
    "unlisted",
  );
  // Old texts sent again after a reinstall do not ring as new ones.
  await hook("sms:received", {
    ...reply,
    messageId: "4",
    message: "지난주",
    receivedAt: new Date(Date.now() - 7 * 86400000).toISOString(),
  });
  assert.equal(inbox()[0].read, true);
  // A long text arrives in two steps, the second without a number.
  await hook("mms:received", { ...reply, messageId: "9" });
  assert.match(inbox()[0].text, /받는 중/);
  await hook("mms:downloaded", {
    messageId: "9",
    sender: "",
    body: "길게 쓴 답장",
    attachments: [{ contentType: "image/jpeg", data: "x".repeat(200000) }],
    receivedAt: at.toISOString(),
  });
  assert.equal(inbox()[0].text, "길게 쓴 답장\n[첨부 1개 · 휴대폰에서 확인]");
  assert.equal(inbox().length, 3);
  assert.ok(
    !JSON.stringify(store.read().centers[0].sms.log).includes("답장을"),
  );

  // The answer got lost: ask, and do not send twice.
  cloud.fail = "lost";
  await manage("message", { workers: ["b"], text: "한 번만" });
  await until(() => jobs()[0].accepted);
  assert.equal(
    cloud.sent.filter((x) => open(x.textMessage.text).includes("한 번만"))
      .length,
    1,
  );
  await hook("sms:failed", {
    messageId: jobs()[0].attempt,
    reason: "RESULT_ERROR_LIMIT_EXCEEDED",
  });
  assert.equal(jobs()[0].status, "failed");
  assert.match(jobs()[0].reason, /대량 발송 제한/);

  // Refused login: the text waits and does not count as a failed attempt.
  cloud.fail = 401;
  await manage("message", { workers: ["b"], text: "기다림" });
  await until(() => cloud.posts === 3 && jobs()[0].status === "queued");
  assert.equal(jobs()[0].attempts, undefined);
  assert.match(jobs()[0].body, /기다림/);
  cloud.fail = null;
  await manage("smsConnect", { ...login, pass: "", passphrase: "" });
  await until(() => jobs()[0].accepted);

  // Nothing secret reaches the browser, and the limits are the owner's.
  await manage("smsLimits", { minute: 1, day: 2 });
  await manage("message", { workers: ["a"], text: "한도" });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(jobs()[0].status, "queued");
  const { adminView } = await import("./access.js");
  const view = JSON.stringify(
    adminView(store.read(), { name: "o", center: null, role: "owner" }),
  );
  for (const secret of ["secret", "Pass-word_1", token])
    assert.ok(!view.includes(secret));
  await manage("disconnect");
  assert.equal(store.read().centers[0].sms, undefined);
  await hook("sms:received", reply, 401);
  assert.ok(center);
});

test("결과가 오지 않은 문자는 SMSGate에 물어 확인하고 답장 주소를 등록한다", async (t) => {
  const cloud = await fakeGate(t);
  const gate = await import("./smsgate.js");
  const base = process.env.DAY_SMSGATE_URL,
    sms = { user: "user", pass: "secret", token: "a".repeat(48) },
    c = "c";
  assert.equal(await gate.register(base, c, sms, "https://a.example"), true);
  assert.equal(cloud.hooks.length, 7);
  assert.equal(await gate.register(base, c, sms, "https://a.example"), false);
  assert.equal(await gate.register(base, c, sms, "https://b.example"), true);
  assert.equal(cloud.hooks.length, 7);
  assert.ok(
    cloud.hooks.every(
      (x) =>
        x.url.startsWith("https://b.example/sms/hook/") && x.id.length <= 36,
    ),
  );
  await gate.unregister(base, c, sms);
  assert.equal(cloud.hooks.length, 0);

  const store = vault(":memory:", randomBytes(32).toString("hex"));
  const past = Date.now() - 120000,
    job = (id, more) => ({
      id,
      center: "c",
      phone: "01000000000",
      kind: "문자",
      body: "내용",
      until: past + 3600000,
      created: past,
      at: past,
      attempts: [past],
      attempt: id.repeat(32),
      via: "smsgate",
      status: "sending",
      ...more,
    });
  store.save({
    centers: [
      {
        id: "c",
        name: "가상",
        workers: [],
        shifts: [],
        rate: {},
        sms: { ...sms, limits: gate.defaultLimits },
      },
    ],
    jobs: [
      job("1", { accepted: past }),
      job("2", { accepted: past }),
      job("3"),
      job("4", { status: "unknown" }),
    ],
  });
  cloud.states = {
    ["1".repeat(32)]: { state: "Delivered" },
    ["2".repeat(32)]: {
      state: "Failed",
      recipients: [{ error: "RESULT_ERROR_NO_SERVICE" }],
    },
  };
  const server = service(store).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => {
    server.close();
    store.close();
  });
  await fetch("http://127.0.0.1:" + server.address().port + "/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const get = (id) => store.read().jobs.find((j) => j.id === id);
  await until(() => get("3").accepted);
  assert.equal(get("1").status, "sent");
  assert.equal(get("2").status, "failed");
  assert.match(get("2").reason, /통신 신호/);
  // Never reached the service: sent again. Unknown ones are left to a person.
  assert.equal(cloud.sent.length, 1);
  assert.equal(get("4").status, "unknown");
});

test("공통 휴대폰은 모든 센터가 쓰고 전용 휴대폰을 등록한 센터만 그 번호를 쓴다", async (t) => {
  const cloud = await fakeGate(t);
  const { store, manage, post, center: A } = await adminFixture(t);
  const B = (await post("/admin/center", { name: "나센터" })).key,
    C = (await post("/admin/center", { name: "다센터" })).key;
  const d = store.read();
  // The same person works for A and B.
  for (const [i, c] of d.centers.entries())
    c.workers = [
      { id: "w" + i, name: "가상", phone: "01000000009", days: {} },
      { id: "o" + i, name: "혼자" + i, phone: "0100000001" + i, days: {} },
    ];
  store.save(d);
  const login = (user) => ({
    user,
    pass: "secret",
    passphrase: "",
    plain: true,
  });
  const say = (center, who, text) =>
    manage("message", { center, workers: [who], text });
  const via = async (text) => {
    await until(() =>
      cloud.sent.some((m) => m.textMessage.text.includes(text)),
    );
    return cloud.sent.find((m) => m.textMessage.text.includes(text)).user;
  };
  const center = (id) => store.read().centers.find((c) => c.id === id);
  const { adminView } = await import("./access.js");
  const view = (user) => adminView(store.read(), user);

  // Registered center by center, then turned into one phone for everyone.
  await manage("smsConnect", login("one"));
  await manage("smsConnect", { ...login("one"), center: B }, 400);
  await manage("smsShare");
  assert.equal(center(A).sms, undefined);
  assert.equal(store.read().sms.user, "one");
  await say(A, "w0", "가에서");
  await say(B, "w1", "나에서");
  assert.equal(await via("가에서"), "one");
  assert.equal(await via("나에서"), "one");

  // C gets its own number; the shared phone cannot be registered twice.
  await manage("smsConnect", { ...login("one"), center: C }, 400);
  await manage("smsConnect", { ...login("two"), center: C });
  await say(C, "o2", "다에서");
  assert.equal(await via("다에서"), "two");

  // Replies: to the shared phone, the center that wrote last; to C's phone, C.
  const hook = (sms, id, sender, message) =>
    post("/sms/hook/" + sms.token, {
      event: "sms:received",
      payload: {
        messageId: id,
        sender,
        message,
        receivedAt: new Date().toISOString(),
      },
    });
  await hook(store.read().sms, "1", "+821000000009", "나에게");
  assert.equal(center(B).inbox[0].text, "나에게");
  await say(A, "w0", "다시 가에서");
  await via("다시 가에서");
  await hook(store.read().sms, "2", "+821000000009", "가에게");
  assert.equal(center(A).inbox[0].text, "가에게");
  // Sent again by the phone: stays where it was.
  assert.equal(
    (await hook(store.read().sms, "1", "+821000000009", "나에게")).result,
    "duplicate",
  );
  assert.equal(center(A).inbox.length, 1);
  await hook(store.read().sms, "3", "+821000000011", "처음 보냄");
  assert.equal(center(B).inbox[0].text, "처음 보냄");
  await hook(center(C).sms, "4", "+821000000009", "다에게");
  assert.equal(center(C).inbox[0].text, "다에게");
  assert.equal(
    (await hook(center(C).sms, "5", "+821000000011", "남")).result,
    "unlisted",
  );

  // Limits count per phone over all its centers.
  const owner = { name: "o", center: null, role: "owner" };
  const [a, b, c] = view(owner).centers;
  assert.deepEqual([a.quota.daily, b.quota.daily, c.quota.daily], [3, 3, 1]);
  assert.deepEqual([a.sms.shared, c.sms.shared], [true, false]);
  assert.equal(view(owner).sms.user, "one");
  const manager = JSON.stringify(
    view({ name: "m", center: A, role: "manager" }),
  );
  for (const hidden of ["one", "two", store.read().sms.token])
    assert.ok(!manager.includes('"' + hidden + '"'));
  await manage("smsLimits", { shared: true, minute: 60, day: 4 });
  // A stopped center does not hold up the others.
  await manage("pause");
  await say(A, "o0", "멈춘 센터");
  await say(B, "o1", "계속 보냄");
  assert.equal(await via("계속 보냄"), "one");
  await say(B, "o1", "한도 넘음");
  await until(() => /한도 4건/.test(center(B).warning?.message));
  assert.ok(
    !cloud.sent.some((m) => /멈춘 센터|한도 넘음/.test(m.textMessage.text)),
  );

  // Without its own phone C goes back to the shared one.
  await manage("smsLimits", { shared: true, minute: 60, day: 500 });
  await manage("disconnect", { center: C });
  await say(C, "o2", "공통으로");
  assert.equal(await via("공통으로"), "one");
  // Registering a center's phone as the shared one folds that center in.
  await manage("smsConnect", { ...login("two"), center: C });
  await manage("smsConnect", { ...login("two"), shared: true });
  assert.equal(center(C).sms, undefined);
  await say(B, "o1", "바뀐 공통");
  assert.equal(await via("바뀐 공통"), "two");
  await manage("disconnect", { shared: true });
  assert.equal(store.read().sms, undefined);
  assert.equal(view(owner).centers[1].sms, undefined);
});

test("근무조 카드는 한 사람을 한 번만, 지금 상태 아래에 보여준다", async (t) => {
  const { progress } = await import("./attendance.js");
  const at = (time) => Date.parse("2026-03-02T" + time + ":00+09:00");
  const s = {
    date: "2026-03-02",
    start: "09:00",
    end: "18:00",
    breaks: "",
    count: 5,
    people: [
      { id: "late", status: "확정" },
      { id: "in", status: "확정", checkin: "09:00" },
      { id: "out", status: "확정", checkin: "09:00", checkout: "18:00" },
      { id: "quit", status: "확정", withdrawal: { at: 1 } },
      { id: "off", status: "확정", absent: true },
      { id: "ask", status: "요청" },
      { id: "no", status: "거절" },
      { id: "mute", status: "만료" },
      { id: "full", status: "만료", full: true },
    ],
  };
  const read = (now, plain) => {
    const p = progress(s, at(now), 0, plain);
    const seen = p.groups.flatMap((g) => g.rows.map((r) => r.a.id));
    assert.equal(new Set(seen).size, seen.length);
    assert.equal(seen.length, 8);
    assert.equal(p.closed, 1);
    return Object.fromEntries(
      p.groups.map((g) => [g.key, g.rows.map((r) => r.a.id).join()]),
    );
  };
  assert.equal(read("07:00").sure, "late");
  assert.equal(read("07:00").withdraw, "quit");
  const on = read("10:00");
  assert.deepEqual(
    [on.missing, on.here, on.left, on.absent, on.asked, on.refused, on.silent],
    ["late", "in", "out", "off", "ask", "no", "mute"],
  );
  assert.equal(read("19:00").noOut, "in");
  // Scheduling staff see who is coming, not attendance.
  assert.equal(read("10:00", true).sure, "late,in,out");
  assert.equal(progress(s, at("07:59")).soon, false);
  assert.equal(progress(s, at("08:00")).soon, true);

  // Somebody who said no can be asked again.
  const { store, manage } = await adminFixture(t);
  const d = store.read(),
    c = d.centers[0];
  c.workers = [{ id: "w", name: "가상", phone: "01000000001", days: {} }];
  c.shifts = [
    {
      ...sampleShift,
      id: "s",
      count: 1,
      people: [{ id: "w", status: "거절" }],
    },
  ];
  store.save(d);
  await manage("invite", { shift: "s", workers: ["w"] });
  assert.equal(store.read().centers[0].shifts[0].people.length, 1);
  assert.equal(store.read().centers[0].shifts[0].people[0].status, "요청");
  await manage("invite", { shift: "s", workers: ["w"] }, 400);
});

test("전화나 구두로 받은 답을 담당자가 대신 기록해 배정한다", async (t) => {
  const { store, manage } = await adminFixture(t);
  const d = store.read(),
    c = d.centers[0];
  c.workers = ["a", "b", "c", "d"].map((id, i) => ({
    id,
    name: "가상" + id,
    phone: "0100000000" + i,
    days: {},
  }));
  c.shifts = [
    { ...sampleShift, id: "s", count: 2, people: [], standby: ["a"] },
    { ...sampleShift, id: "t", count: 2, people: [] },
  ];
  store.save(d);
  const shift = () => store.read().centers[0].shifts[0];
  const status = (id) => shift().people.find((a) => a.id === id)?.status;
  const jobs = (kind, i) =>
    store.read().jobs.filter((j) => j.kind === kind && j.phone.endsWith(i));

  // Never asked by text: confirmed at once, with the contract link.
  await manage("answer", { shift: "s", workers: ["a"], coming: true });
  assert.equal(status("a"), "확정");
  assert.equal(shift().people[0].answered.by, "admin");
  assert.deepEqual(shift().standby, []);
  assert.match(jobs("출근 확정", 0)[0].body, /\/#[a-f0-9]{48}$/);
  assert.equal(jobs("출근 요청", 0).length, 0);
  assert.match(shift().rosterLog.at(-1).type, /전화·구두/);

  // Asked by text, answered by phone: the waiting request is withdrawn.
  await manage("invite", { shift: "s", workers: ["b", "c", "d"] });
  await manage("answer", { shift: "s", workers: ["b"], coming: false });
  assert.equal(status("b"), "거절");
  assert.equal(jobs("출근 요청", 1)[0].status, "cancelled");
  await manage(
    "answer",
    { shift: "s", workers: ["b", "c"], coming: true },
    400,
  );
  await manage("answer", { shift: "s", workers: ["b"], coming: true });
  assert.equal(status("b"), "확정");
  // That filled the shift, so the others are closed as usual.
  assert.equal(status("c"), "만료");
  await manage("answer", { shift: "s", workers: ["c"], coming: true }, 400);
  // The usual clash check still applies, and a confirmed person stays.
  await manage("answer", { shift: "t", workers: ["a"], coming: true }, 400);
  await manage("answer", { shift: "s", workers: ["a"], coming: false }, 400);
  assert.equal(status("a"), "확정");
  assert.equal(shift().people.length, 4);
});
