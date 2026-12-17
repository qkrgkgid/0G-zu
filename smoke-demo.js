import { demo } from "./demo.js";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { once } from "node:events";

const app = demo();
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const root = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 820 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(11000);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto(root);
  await button("체험 시작");
  await page.locator("h1", { hasText: "전체 총괄" }).waitFor();
  await page.getByText("필요 10건 중 확정 7건").waitFor();
  await page.getByLabel("센터 검색").fill("솔빛");
  assert.equal(await page.locator(".center-row").count(), 1);
  await page.getByLabel("센터 검색").fill("");
  await button("내일");
  await page.getByText("필요 8건 중 확정 0건").waitFor();
  await button("솔빛 유통센터 근무 배정");
  await page.locator("h1", { hasText: "근무 배정" }).waitFor();
  await button("전체 총괄");
  await page.getByText("필요 8건 중 확정 0건").waitFor();
  await button("오늘");
  await button("한강 물류센터 월별 정산");
  await page.getByText(/근로자별 급여 이력/).waitFor();
  await button("전체 총괄");
  await page.locator(".overview").waitFor();
  const state = async (p) =>
    await (await p.request.get(root + "/admin/state")).json();
  const first = await state(page);
  assert.equal(first.centers.length, 2);
  assert.equal(first.centers.flatMap((c) => c.workers).length, 14);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  for (const path of [
    "phone/pair",
    "phone/claim",
    "admin/pair",
    "admin/manual",
    "admin/MANUAL",
    "admin/export/A",
  ]) {
    assert.equal(
      (await page.request.post(root + "/" + path, { data: {} })).status(),
      403,
    );
  }
  const other = await browser.newPage();
  assert.equal((await other.request.get(root + "/admin/state")).status(), 401);
  await other.request.post(root + "/demo/start", { data: {} });
  assert.notEqual((await state(other)).centers[0].id, first.centers[0].id);
  await button("가상 수신함");
  await page
    .locator(".inbox .line")
    .filter({ hasText: "내일 출근 요청" })
    .getByRole("link")
    .click();
  await button("인증번호 받기");
  const pin = await page.locator(".trial-pin b").innerText();
  await page.locator("input[name=code]").fill(pin);
  await button("인증하기");
  await button("출근 수락");
  await page.getByText("근무 안내 · 확정").waitFor();
  assert.equal(
    (await state(page)).centers[0].shifts[1].people[0].status,
    "확정",
  );
  assert.equal(
    (await state(other)).centers[0].shifts[1].people[0].status,
    "요청",
  );
  await page.getByRole("link", { name: "관리자" }).click();
  await button("구직자");
  await page.getByText(/등록 인원 8명/).waitFor();
  await button("로그아웃");
  await page.getByRole("button", { name: "체험 시작" }).waitFor();
  assert.equal((await page.request.get(root + "/admin/state")).status(), 401);
  assert.deepEqual(errors, []);
  console.log("시범판 격리·발송 차단·모바일 인증·출근 수락·종료 통과");
} finally {
  await browser.close();
  server.close();
  app.locals.cleanup();
}
