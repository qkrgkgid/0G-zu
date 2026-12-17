import { account, vault, totp } from "./security.js";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { pay, day } from "./domain.js";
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
    total: 179000,
    work: 600,
    overtime: 120,
    night: 240,
  });
  assert.equal(pay({ ...s, fixed: 15000 }, s).total, 179000);
  assert.equal(pay({ ...s, fixed: 30000 }, s).total, 183000);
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
  const store = vault(":memory:", randomBytes(32).toString("hex"));
  const owner = account("admin", password);
  store.add(owner);
  const credentials = { name: owner.name, password, code: totp(owner.seed) };
  const server = service(store).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((r) => server.once("listening", r));
  const root = "http://127.0.0.1:" + server.address().port;
  let cookie = "",
    token = "",
    center,
    link,
    session;
  const api = async (path, data, status = 200) => {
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
  await admin("shift", s);
  const current = async () => (await api("admin/state")).centers[0];
  const c = await current();
  const worker = c.workers[0].id,
    shift = c.shifts[0].id;
  await admin("survey", { center: other, worker }, 400);
  await admin("invite", { worker, shift }, 400);
  await admin("survey", { worker });
  const [j, k] = await Promise.all([
    api("phone/claim", {}),
    api("phone/claim", {}),
  ]);
  assert.ok(!j.id || !k.id);
  const job = j.id ? j : k;
  link = job.body.split("#")[1];
  await api("phone/report", { id: job.id, result: "sent" });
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
  await admin("invite", { worker: c.workers[1].id, shift }, 400);
  await portal("accept", { shift }, 400);
  link = (await api("phone/claim", {})).body.split("#")[1];
  await portal("state", {}, 400);
  await portal("otp");
  session = (
    await portal("verify", {
      code: (await api("phone/claim", {})).body.match(/\d{6}/)[0],
    })
  ).session;
  await portal("availability", { days }, 400);
  await portal("accept", { shift });
  await portal("decline", { shift }, 400);
  const sign = { shift, name: "김일터", agree: true };
  await portal("sign", sign);
  await portal("sign", sign, 400);
  await portal("receive", { shift });
  await admin("attend", { ...s, worker, shift });
  await admin("close", { worker, shift });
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
