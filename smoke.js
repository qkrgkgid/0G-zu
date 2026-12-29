import { execFileSync } from "node:child_process";
import { day } from "./domain.js";
import Excel from "exceljs";
import { testPhone } from "./test-phone.js";
import { account, vault, totp } from "./security.js";
import { randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import { service } from "./server.js";
import assert from "node:assert/strict";
const password = "only_for_browser_tests";
const store = vault(":memory:", randomBytes(32).toString("hex"));
const owner = account("admin", password);
store.add(owner);
const credentials = { name: owner.name, password, code: totp(owner.seed) };
let clock = Date.parse(day() + "T15:00:00+09:00");
const server = service(store, undefined, () => clock).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const admin = await browser.newPage();
  const mobile = await browser.newPage({
    viewport: { width: 375, height: 820 },
  });
  const errors = [];
  const imported = Promise.withResolvers();
  for (const p of [admin, mobile]) {
    p.setDefaultTimeout(10000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", async (d) => {
      console.log(d.message());
      await d.accept();
      if (p === admin && d.message() === "1건 등록 완료") imported.resolve();
    });
  }
  const menus = ["직원", "전자계약", "문자함", "센터 설정", "보안 관리"];
  const click = async (p, name) => {
    const target = p.getByRole("button", { name, exact: true });
    // On phones these menus sit under 더보기.
    if (menus.includes(name))
      await target.or(p.locator(".more-nav:visible")).first().waitFor();
    if (menus.includes(name) && !(await target.count())) {
      await p.locator(".more-nav").click();
      return p.getByRole("menuitem", { name, exact: true }).click();
    }
    return target.first().click();
  };
  const fill = async (p, values) => {
    for (const [name, value] of Object.entries(values))
      await p.locator("[name=" + name + "]").fill(value);
  };
  const button = async (name) => {
    try {
      await click(admin, name);
    } catch (e) {
      console.log(await admin.locator("body").innerText(), errors);
      throw e;
    }
  };
  await admin.goto(base);
  await fill(admin, credentials);
  await button("로그인");
  await admin.getByText("첫 센터 등록").waitFor();
  await fill(admin, { name: "동탄 물류센터" });
  await button("센터 만들기");
  async function draw(page) {
    const pad = page.locator(".ink svg");
    await pad.scrollIntoViewIfNeeded();
    const { x, y } = await pad.boundingBox();
    await page.mouse.move(x + 20, y + 20);
    await page.mouse.down();
    await page.mouse.move(x + 130, y + 50, { steps: 15 });
    await page.mouse.up();
    await pad.locator("polyline").waitFor({ state: "attached" });
  }
  await button("전자계약");
  await admin.setViewportSize({ width: 375, height: 820 });
  await button("계약서 작성");
  await admin.locator(".editor-preview .contract-sheet").waitFor();
  assert.ok(
    await admin
      .locator(".veil section")
      .evaluate((e) => e.scrollWidth <= e.clientWidth),
  );
  await button("닫기");
  await admin.setViewportSize({ width: 1280, height: 850 });
  await button("모의 계약");
  await draw(admin);
  const practice = admin.waitForEvent("download");
  await button("연습용 PDF 저장");
  assert.equal(await (await practice).failure(), null);
  assert.equal(store.read().jobs.length, 0);
  await button("닫기");
  await button("표준 특약 및 직인");
  await fill(admin.getByRole("dialog"), {
    employer: "일터",
    signer: "테스트",
    body: "보호장구 제공",
    seal: "일터",
    password,
  });
  await draw(admin);
  await admin
    .getByRole("dialog")
    .locator("input[type=checkbox][required]")
    .check();
  await button("새 버전 저장");
  await button("직원");
  await button("직원 등록");
  await fill(admin, {
    name: "김일터",
    phone: "01000000000",
    resident: "900101-1234567",
  });
  await click(admin.getByRole("dialog"), "저장");
  await button("인사카드");
  const card = admin.getByRole("dialog");
  await card.getByText("대면 미확인", { exact: true }).waitFor();
  await click(card, "대면 확인 기록");
  await card.getByText("대면 확인 완료", { exact: true }).first().waitFor();
  await card.getByText("900101-1******").waitFor();
  await click(card, "전체 보기");
  await fill(card, { password });
  await click(card, "전체 번호 보기");
  await card.getByText("900101-1234567").waitFor();
  await click(card, "번호 가리기");
  await card.getByText("900101-1******").waitFor();
  await click(card, "급여 계좌 등록");
  await fill(card, {
    bank: "가상은행",
    holder: "김일터",
    account: "001234567890",
    repeat: "001234567890",
    password,
  });
  await card.getByRole("checkbox").check();
  await click(card, "재인증 후 계좌 저장");
  await card.getByText(/가상은행 · .*7890/).waitFor();
  assert.ok(!(await card.innerText()).includes("001234567890"));
  await click(card, "기본정보");
  await click(card, "근무 정보 관리");
  const profileBox = admin.getByRole("dialog");
  await profileBox.locator("select[name=preference]").selectOption("희망");
  await profileBox.locator("select[name=skill]").selectOption("1");
  await button("다른 직무 추가");
  await profileBox.getByLabel("현장·직무").fill("포장");
  await profileBox.getByLabel("포장 등급").selectOption("3");
  await fill(profileBox, { reason: "본인 확인" });
  await button("근무 정보 저장");
  await admin
    .getByText(/재근무 희망/)
    .first()
    .waitFor();
  await admin.locator(".worker-line summary").first().click();
  await admin
    .getByRole("menuitem", { name: "희망일 조사 문자", exact: true })
    .first()
    .click();
  await button("센터 설정");
  await admin.getByRole("heading", { name: "문자 보내는 휴대폰" }).waitFor();
  const { code } = await admin.evaluate(async () => {
    const send = (url, body) =>
      fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).then((r) => r.json());
    const { centers } = await fetch("/admin/state").then((r) => r.json());
    return send("/admin/pair", { center: centers[0].id });
  });
  const envelope = testPhone();
  let token = "";
  const phone = async (op, body = {}) =>
    (
      await admin.request.post(base + "/phone/" + op, {
        data: envelope(op, body, token),
        headers: { authorization: "Bearer " + token },
      })
    ).json();
  token = (await phone("pair", { code })).token;
  const job = await phone("claim");
  await phone("report", { id: job.id, attempt: job.attempt, result: "sent" });
  await admin.reload();
  await button("문자함");
  await admin.locator("details.sms-advanced > summary").click();
  await admin.getByText(/1분에 1\/15건/).waitFor();
  await button("발송 긴급 중지");
  await admin.getByText(/관리자 긴급 중지/).waitFor();
  assert.ok((await phone("claim")).stop);
  await button("발송 중지 해제");
  await admin.getByRole("button", { name: "발송 긴급 중지" }).waitFor();
  await phone("claim");
  await mobile.goto(base + "/#" + job.body.split("#")[1]);
  await click(mobile, "인증번호 받기");
  await mobile.locator("[name=code]").waitFor();
  await fill(mobile, { code: (await phone("claim")).body.match(/\d{6}/)[0] });
  await click(mobile, "인증하기");
  await mobile.locator("select").first().selectOption({ label: "시간 지정" });
  const times = mobile.locator(".time-choice input");
  await times.first().fill("14:30");
  await times.last().fill("02:00");
  await click(mobile, "미정일에 복사");
  assert.equal(await mobile.locator(".time-choice").count(), 14);
  assert.ok(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await mobile.locator("select[name=preference]").selectOption("희망");
  await click(mobile, "희망일 저장");
  await button("근무 배정");
  await button("근무조 등록");
  await fill(admin, {
    site: "분류 1동",
    employer: "일터",
    signer: "테스트",
    conditions: "안전화 착용",
    place: "1동 정문",
    task: "상품 분류",
    payday: "금요일 지급",
    method: "계좌 이체",
    leave: "취업규칙에 따름",
    address: "가상구 예시로 3",
    contact: "02-000-0000",
    representative: "김대표",
    annual: "법령에 따라 부여",
    bonus: "없음",
    employment: "적용",
    accident: "적용",
    health: "미적용",
    pension: "미적용",
    start: "15:00",
    end: "02:00",
    breaks: "19:00-20:00",
  });
  const checks = admin.locator(".editor-preview .inspection");
  await fill(admin, { hourly: "9000", breaks: "19:00-19:30" });
  await checks.getByText(/30분 부족/).waitFor();
  assert.ok(
    await admin.getByRole("button", { name: "근무조 등록하기" }).isDisabled(),
  );
  await fill(admin, { hourly: "13000", breaks: "19:00-20:00" });
  await admin.locator(".editor-preview .inspection:not(.stop)").waitFor();
  await admin.locator("details.form-manage > summary").click();
  await admin.getByPlaceholder("예) 동탄 야간 분류조").fill("동탄 야간조");
  const blank = await browser.newPage();
  await blank.setContent(
    '<html lang="ko"><body style="padding:60px"><h1>물류센터 근무 확인</h1><p>근로자 성명</p><hr style="margin-top:80px"><p>손서명</p></body></html>',
  );
  const blankPdf = await blank.pdf({ format: "A4" });
  await blank.close();
  await admin.getByLabel("회사 양식 파일").setInputFiles({
    name: "blank.pdf",
    mimeType: "application/pdf",
    buffer: blankPdf,
  });
  const canvas = admin.locator(".paper-page.placing");
  await canvas.click({ position: { x: 65, y: 78 } });
  await admin.getByLabel("추가 항목").selectOption("mark");
  await canvas.click({ position: { x: 65, y: 130 } });
  await button("배치 완료");
  await button("새 양식으로 등록");
  await admin.getByText("현재 편집 중 · 동탄 야간조 제1판").waitFor();
  await button("닫기");
  await button("전자계약");
  await button("계약 양식 · 1개");
  await button("이 양식으로 작성");
  await admin.locator(".editor-preview").getByText("금요일 지급").waitFor();
  await admin
    .locator(".editor-preview .paper-page img")
    .evaluate((el) => el.decode());
  // Terms loaded from a form start folded; open them to edit.
  await admin.locator("details.contract-terms > summary").click();
  await fill(admin, { payday: "변경", hourly: "11000" });
  await button("선택한 양식 불러오기");
  await admin.locator(".editor-preview").getByText("금요일 지급").waitFor();
  assert.equal(await admin.locator("[name=hourly]").inputValue(), "13000");
  await admin
    .getByRole("dialog")
    .locator("input[type=checkbox]")
    .last()
    .check();
  await click(admin.getByRole("dialog"), "근무조 등록하기");
  // Registration leads straight to the candidates.
  await admin.getByText(/이어서 출근 요청을 보내세요/).waitFor();
  await button("닫기");
  await button("전자계약");
  await admin.getByText("계약서 보기 · 변경 이력").click();
  await admin.getByText("표준 특약 제1판 적용").click();
  await admin.locator("main input[type=checkbox]").check();
  await fill(admin.locator("main"), { password });
  await button("이 근무조에 적용");
  await admin
    .getByText(/보호장구 제공/)
    .first()
    .waitFor();
  await button("근무 배정");
  await admin.getByRole("button", { name: "2주 근무표" }).first().click();
  const planBox = admin.getByRole("dialog");
  await click(planBox, "고정 근무로 저장");
  await planBox.getByRole("button", { name: /근무조 \d+개 만들기/ }).waitFor();
  await planBox.locator(".plan-days .on button").first().waitFor();
  await admin.setViewportSize({ width: 375, height: 820 });
  assert.ok(await planBox.evaluate((e) => e.scrollWidth <= e.clientWidth));
  await admin.setViewportSize({ width: 1280, height: 850 });
  await click(planBox, "설정");
  await click(planBox, "고정 근무 삭제");
  await planBox.locator(".plan-days").waitFor({ state: "detached" });
  await click(planBox, "닫기");
  await admin.locator(".shift-more > summary").first().click();
  await button("배정 요건");
  await profileBox.locator("select[name=minimum]").selectOption("1");
  await button("배정 요건 저장");
  await admin.getByRole("button", { name: "출근 요청 보내기" }).click();
  await profileBox
    .getByText(/기초 · 재근무 희망/)
    .first()
    .waitFor();
  await profileBox.getByRole("checkbox").first().check();
  await button("선택 1명에게 출근 요청");
  const invitation = await phone("claim");
  await mobile.goto(base + "/#" + invitation.body.split("#")[1]);
  await click(mobile, "출근할게요");
  await mobile.getByText("출근이 확정되었습니다").waitFor();
  assert.match((await phone("claim")).body, /출근 확정/);
  await click(mobile, "인증번호 받기");
  await mobile.locator("[name=code]").waitFor();
  await fill(mobile, { code: (await phone("claim")).body.match(/\d{6}/)[0] });
  await click(mobile, "인증하기");
  const sheet = mobile.locator(".contract-sheet");
  for (const value of [
    "금요일 지급",
    "1동 정문",
    "상품 분류",
    "계좌 이체",
    "김일터",
    "다음 날 02:00",
    "179,000원",
  ])
    assert.ok((await sheet.innerText()).includes(value), value);
  await sheet.locator(".paper-page img").evaluate((el) => el.decode());
  await sheet.locator(".paper-page").getByText("김일터").waitFor();
  await mobile.getByText("서명 전 정정 요청", { exact: true }).click();
  await mobile.locator("textarea[name=reason]").fill("근무 장소 확인 요청");
  await click(mobile, "정정 요청 제출");
  await mobile.getByText("정정 검토 중", { exact: true }).waitFor();
  assert.equal(
    await mobile.getByRole("button", { name: "전자서명", exact: true }).count(),
    0,
  );
  await admin.reload();
  await button("전자계약");
  await button("정정 검토");
  const review = admin.getByRole("dialog");
  await fill(review, {
    place: "1동 후문",
    reply: "집합 장소를 후문으로 수정합니다.",
  });
  await review
    .locator(".contract-diff")
    .getByText("1동 후문", { exact: true })
    .waitFor();
  await review.locator("input[type=checkbox]").check();
  await button("수정안 승인 및 문자 요청");
  await review.waitFor({ state: "hidden" });
  const revised = await phone("claim");
  assert.match(revised.body, /계약 정정 검토 완료/);
  await mobile.goto("about:blank");
  await mobile.goto(base + "/#" + revised.body.split("#")[1]);
  await click(mobile, "인증번호 받기");
  await mobile.locator("[name=code]").waitFor();
  await fill(mobile, { code: (await phone("claim")).body.match(/\d{6}/)[0] });
  await click(mobile, "인증하기");
  await mobile.getByText("정정 검토 결과").waitFor();
  await sheet.getByText("1동 후문", { exact: true }).waitFor();
  await fill(mobile, { name: "김일터" });
  for (const el of await mobile.locator("input[type=checkbox]").all())
    await el.check();
  await click(mobile, "전자서명");
  assert.ok(!store.read().centers[0].shifts[0].people[0].contract);
  await draw(mobile);
  await click(mobile, "전자서명");
  const downloaded = mobile.waitForEvent("download");
  await click(mobile, "제1판 PDF 저장");
  assert.equal(await (await downloaded).failure(), null);
  await click(mobile, "종이 사본 요청");
  await mobile.getByText(/종이 교부 요청일/).waitFor();
  await click(mobile, "계약서 수령 확인");
  await mobile.getByText("수령 확인 완료", { exact: false }).first().waitFor();
  await admin.reload();
  await button("전자계약");
  await admin.getByText("수령 확인", { exact: true }).first().waitFor();
  await admin.getByRole("tab", { name: /전체 기록/ }).click();
  await admin
    .locator('select[aria-label="계약 상태"]')
    .selectOption("종이 교부 대기");
  await button("계약 관리");
  await button("제1판 종이 교부 기록");
  await admin.locator('select[aria-label="계약 상태"]').selectOption("");
  await admin.getByText("종이 교부 기록 완료").waitFor();
  const doc = store.read().centers[0].shifts[0].people[0].contract;
  const pdfText = execFileSync("pdftotext", ["-", "-"], {
    input: store.document(doc),
  })
    .toString()
    .replace(/\s/g, "");
  for (const value of [
    "금요일지급",
    "가상구예시로3",
    "사회보험적용",
    "연차유급휴가",
    "계약서교부",
    "1동후문",
    "상품분류",
    "계좌이체",
    "김일터",
    "다음날02:00",
    "179,000원",
    "보호장구제공",
  ])
    assert.ok(pdfText.includes(value), value);
  assert.match(doc.text, /사업주 손서명 SHA-256/);
  const firstPage = execFileSync(
    "pdftotext",
    ["-f", "1", "-l", "1", "-", "-"],
    { input: store.document(doc) },
  )
    .toString()
    .replace(/\s/g, "");
  assert.ok(firstPage.includes("김일터") && !firstPage.includes("서명란"));
  assert.match(doc.text, /회사 양식 SHA-256/);
  assert.equal(doc.sheet.layout.pages, undefined);
  assert.match(doc.text, /근로자 손서명 SHA-256/);
  await button("서명본 ZIP · 1건 / 최대 20건");
  await fill(admin.getByRole("dialog"), { password });
  const archive = admin.waitForEvent("download");
  await button("ZIP 저장");
  const zip = await archive;
  assert.deepEqual(
    execFileSync("unzip", ["-p", await zip.path(), "contract-01.pdf"]),
    store.document(doc),
  );
  await button("근태·정산");
  await button("계약 관리");
  await admin.getByText(/근로자 PDF 제공/).waitFor();
  await button("닫기");
  async function simulateCamera(label, expected) {
    await button(label + " QR");
    const canvas = admin.locator("canvas");
    await canvas.waitFor();
    const pixels = await canvas.evaluate((c) => c.toDataURL());
    await mobile.evaluate(async (url) => {
      const bytes = Uint8Array.from(atob(url.split(",")[1]), (c) =>
        c.charCodeAt(0),
      );
      const image = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = image.width;
      const context = canvas.getContext("2d");
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(10);
        const timer = setInterval(() => {
          if (stream.active) context.drawImage(image, 0, 0);
          else clearInterval(timer);
        }, 100);
        return stream;
      };
    }, pixels);
    await click(mobile, label + " QR 스캔");
    await mobile.getByText(expected, { exact: true }).waitFor();
    await button("닫기");
  }
  await simulateCamera("출근", "출근 15:00 · 퇴근 —");
  clock += 11 * 3600000;
  await simulateCamera("퇴근", "출근 15:00 · 퇴근 02:00");
  await mobile.getByText("담당자 확인 전").waitFor();
  await click(mobile, "시각이 달라요 · 정정 요청");
  await fill(mobile, { reason: "시각 확인 요청" });
  await click(mobile, "요청 보내기");
  await mobile.getByText(/정정 요청 확인 중 · 15:00 ~ 02:00/).waitFor();
  await admin.reload();
  await button("근태·정산");
  await button("근태 입력");
  await admin.getByText(/근로자 정정 요청 · 15:00 ~ 02:00/).waitFor();
  await button("요청 시각 넣기");
  await admin.getByRole("dialog").locator("input[type=checkbox]").check();
  await button("근태 저장 및 계산");
  await admin.locator(".money-summary > summary").click();
  await admin.getByText(/예상 합계 179,000원/).waitFor();
  await button("근무 배정");
  await admin.setViewportSize({ width: 375, height: 820 });
  for (const p of [admin, mobile])
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  const center = store.read().centers[0].id;
  for (const [role, heading] of [
    ["dispatch", "근무 배정"],
    ["field", "현장 근태"],
    ["payroll", "급여 정산"],
  ]) {
    const user = account(role, password, center, role);
    store.add(user);
    const page = await browser.newPage({
      viewport: { width: 375, height: 820 },
    });
    page.setDefaultTimeout(4000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base);
    await fill(page, { name: role, password, code: totp(user.seed) });
    await click(page, "로그인");
    if (role !== "field") {
      await page.locator("h1", { hasText: "오늘 할 일" }).waitFor();
      await click(page, heading);
    }
    await page.locator("h1", { hasText: heading }).waitFor();
    assert.equal(await page.getByText("전체 총괄").count(), 0);
    assert.equal(await page.getByText("센터 설정").count(), 0);
    if (role === "dispatch") {
      // Names are on the card; scheduling staff see no attendance.
      await page
        .locator(".shift-group.sure")
        .getByText("김일터", { exact: true })
        .waitFor();
    } else {
      assert.equal(await page.getByText("직원").count(), 0);
      if (role === "field") {
        await click(page, "근태 입력");
        await page
          .getByRole("button", { name: "근태 저장", exact: true })
          .waitFor();
      } else {
        await click(page, "상세 보기");
        await page
          .getByText(/합계 179,000원/)
          .first()
          .waitFor();
        assert.equal(await page.locator("form").count(), 0);
      }
    }
    if (role !== "payroll")
      assert.doesNotMatch(
        await page.locator("body").innerText(),
        /179,000|13,000|원짜리|시급|마감/,
      );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.close();
  }
  await button("근태·정산");
  await button("월별");
  await button("급여 검토");
  await fill(admin, {
    average: "1200",
    adjustment: "1000",
    deduction: "2000",
    detail: "소득세 2000원",
    reason: "추가 작업",
  });
  await admin.getByRole("dialog").locator("input[name=eligible]").check();
  await admin.locator("select[name=mode]").selectOption("daily");
  for (const name of ["pension", "health", "employment", "injury"])
    await admin.locator("select[name=" + name + "]").selectOption("no");
  await button("실수령액 미리 계산");
  await admin.getByText(/실수령 227,570원/).waitFor();
  await admin.locator("select[name=mode]").selectOption("manual");
  await fill(admin, { income: "2000", local: "0", deduction: "0", detail: "" });
  await admin
    .getByRole("dialog")
    .locator("input[type=checkbox]")
    .last()
    .check();
  await button("정산 수정 저장");
  await admin.getByText("예상 합계 232,000원").waitFor();
  await button("마감");
  await admin.getByText(/센터·운영사별 수익 분석/).click();
  await button("매출 입력");
  await fill(admin, { revenue: "300000", expenses: "8000" });
  await button("매출 저장");
  await admin.getByText("예상 손익 60,000원").waitFor();
  await admin.getByText(/운영사·청구 관리/).click();
  await button("거래처 등록");
  await fill(admin, { operator: "일터", amount: "140000" });
  await button("계약 단가 저장");
  await button("청구서 생성 · 1건");
  await admin.getByRole("dialog").getByRole("checkbox").check();
  await button("청구 확정");
  const invoice = admin.waitForEvent("download");
  await button("청구서 PDF");
  assert.equal(await (await invoice).failure(), null);
  await button("입금 기록");
  await fill(admin.getByRole("dialog"), { amount: "120000" });
  await admin.getByRole("dialog").getByRole("checkbox").check();
  await button("입금 저장");
  await admin.getByText(/운영사·청구 관리 · 미수 180,000원/).waitFor();
  await button("이체용 엑셀");
  await admin.getByText(/등록 계좌 · 가상은행 .*7890/).waitFor();
  assert.equal(await admin.locator("[name=account0]").count(), 0);
  await fill(admin, { password });
  await admin.getByRole("dialog").getByRole("checkbox").check();
  const transfer = admin.waitForEvent("download");
  await button("재인증 후 이체 파일 생성");
  const file = new Excel.Workbook();
  await file.xlsx.readFile(await (await transfer).path());
  assert.equal(file.worksheets[0].getCell("B2").value, "001234567890");
  assert.equal(file.worksheets[0].getCell("D2").value, 230000);
  assert.ok(!JSON.stringify(store.read()).includes("001234567890"));
  await button("지급 확인");
  await fill(admin, { amount: "230000" });
  await button("지급 완료 기록");
  await admin.getByText(/230,000원 · 지급 완료/).waitFor();
  await button("급여 검토");
  const payslip = admin.waitForEvent("download");
  await button("임금명세서 PDF");
  assert.equal(await (await payslip).failure(), null);
  await button("닫기");
  await admin.getByText(/근로자별 급여 이력/).click();
  await admin.getByText(/지급 230,000원 \/ 230,000원/).waitFor();
  await button("월별");
  await admin.setViewportSize({ width: 375, height: 820 });
  await admin.locator(".bars button").last().waitFor();
  assert.equal(
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await admin.locator(".bars button").last().click();
  await admin.getByText(/근로자별 급여 이력/).waitFor();
  await button("직원");
  await button("인사카드");
  await card.getByText(/포장 숙련/).waitFor();
  await click(card, "희망 일정");
  await card.getByText(/가능 14일/).waitFor();
  await click(card, "근태 이력");
  await card.getByLabel("근무월").selectOption(day().slice(0, 7));
  await card.getByText(/실제 15:00/).waitFor();
  await click(card, "전자계약");
  await card.getByText(/수령 확인/).waitFor();
  const cardPdf = admin.waitForEvent("download");
  await click(card, "제1판 PDF 저장");
  assert.equal(await (await cardPdf).failure(), null);
  await click(card, "급여 지급");
  assert.equal(await card.getByLabel("근무월").inputValue(), day().slice(0, 7));
  await card.getByText(/230,000원 · 지급 완료/).waitFor();
  await card.getByRole("button", { name: "계좌 변경" }).waitFor();
  assert.ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await click(card, "닫기");
  await button("직원 엑셀");
  const save = admin.waitForEvent("download");
  await button("엑셀 양식 받기");
  const book = new Excel.Workbook();
  await book.xlsx.readFile(await (await save).path());
  const heads = book.worksheets[0].getRow(1).values.slice(1);
  assert.equal(heads.length, 16);
  // A template downloaded before this column was dropped still loads.
  heads.push("자격증");
  book.worksheets[0].getRow(1).values = heads;
  assert.equal(book.worksheets[1].name, "작성 안내");
  const full = {
    이름: "엑셀등록",
    연락처: "01012349998",
    // Typed as a number, so Excel has dropped the leading zeros.
    주민등록번호: 1013234567,
    은행: "가상은행",
    계좌번호: "009988776655",
    자격증: "지게차(2090-12-31)",
    국적: "내국인",
    숙련도: "숙련",
  };
  book.worksheets[0].addRow(heads.map((k) => full[k] ?? ""));
  await admin.locator("input[type=file]").setInputFiles({
    name: "workers.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(await book.xlsx.writeBuffer()),
  });
  await admin.getByText("등록 가능 1건 · 오류 0건").waitFor();
  const table = await admin.getByRole("dialog").innerText();
  assert.ok(!table.includes("3234567") && !table.includes("009988776655"));
  await admin.getByRole("dialog").locator("input[type=checkbox]").check();
  await button("일괄 등록");
  const timeout = setTimeout(
    () => imported.reject(Error("등록 완료 알림 대기 시간 초과")),
    10000,
  );
  await imported.promise.finally(() => clearTimeout(timeout));
  await admin.locator("strong", { hasText: "엑셀등록" }).first().waitFor();
  const line = admin.locator(".line").filter({ hasText: "엑셀등록" });
  await line.getByRole("button", { name: "인사카드" }).click();
  await card.getByText("000101-3******").waitFor();
  await card.getByText(/가상은행 · \*\*\*\* 6655/).waitFor();
  assert.equal(await card.getByText(/지게차/).count(), 0);
  await card.screenshot({ path: process.env.SHOT || "/dev/null", type: "png" });
  await click(card, "닫기");
  const menu = async (name) => {
    await line.locator("summary", { hasText: "더보기" }).click();
    await line.getByRole("menuitem", { name, exact: true }).click();
  };
  await menu("보관·파기");
  await fill(admin.getByRole("dialog"), { date: "2020-01-01" });
  await button("기한 저장");
  await line
    .getByText(/기한 경과/)
    .first()
    .waitFor();
  await menu("보관·파기");
  await fill(admin.getByRole("dialog"), { confirm: "엑셀등록" });
  await admin.getByRole("dialog").locator("input[type=checkbox]").check();
  await button("파기 실행");
  await line.waitFor({ state: "detached" });
  store.audit("unknown", "login-failed");
  await button("보안 관리");
  await button("알림 확인 처리");
  await fill(admin.getByRole("dialog"), { password });
  await button("검토 완료");
  await admin.getByText("확인할 보안 기록").waitFor({ state: "detached" });
  await button("전체 총괄");
  await admin.getByText("미확인 보안 알림 0건").waitFor();
  await button("보안 현황 보기");
  await admin.getByText("계정 및 세션").waitFor();
  await admin.getByLabel("기록 필터").selectOption("personal");
  await admin
    .getByText(/근무 정보 열람/)
    .first()
    .waitFor();
  await admin
    .getByText(/인사카드 열람/)
    .first()
    .waitFor();
  await admin
    .getByText(/대면 본인확인/)
    .first()
    .waitFor();
  await button("관리자 계정 초대");
  const adminBox = admin.getByRole("dialog");
  await fill(adminBox, { name: "new_staff", password });
  await adminBox
    .locator("select[name=center]")
    .selectOption({ label: "동탄 물류센터" });
  await adminBox.locator("select[name=role]").selectOption("field");
  await button("관리자 계정 초대 확인");
  await adminBox.getByText("일회용 초대 코드").waitFor();
  assert.equal((await adminBox.locator("pre").innerText()).length, 48);
  await button("닫기");
  await button("초대 취소");
  await fill(adminBox, { password });
  await button("초대 취소 확인");
  await adminBox.waitFor({ state: "detached" });
  assert.equal(
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  assert.deepEqual(errors, []);
  console.log("관리자·모바일 통합 시나리오 통과");
} finally {
  await browser.close();
  server.close();
}
