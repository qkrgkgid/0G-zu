import { day } from "./domain.js";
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
  const menus = ["직원", "전자계약", "문자함", "센터 설정", "보안 관리"];
  const button = async (name) => {
    const target = page.getByRole("button", { name, exact: true });
    // On phones these menus sit under 더보기.
    if (menus.includes(name))
      await target.or(page.locator(".more-nav:visible")).first().waitFor();
    if (menus.includes(name) && !(await target.count())) {
      await page.locator(".more-nav").click();
      return page.getByRole("menuitem", { name, exact: true }).click();
    }
    return target.click();
  };
  await page.goto(root);
  await button("체험 시작");
  await page.locator("h1", { hasText: "오늘 할 일" }).waitFor();
  await page.getByText(/처리할 일 \d+건/).waitFor();
  await button("전체 총괄");
  await page.locator("h1", { hasText: "전체 총괄" }).waitFor();
  await page.getByText(/미확인 보안 알림 1건 · 로그인 실패 1건/).waitFor();
  await button("보안 현황 보기");
  await page.getByText("확인할 보안 기록").waitFor();
  await button("전체 총괄");
  await page.getByText("필요 10건 중 확정 7건").waitFor();
  await page.getByLabel("센터 검색").fill("솔빛");
  assert.equal(await page.locator(".center-row").count(), 1);
  await page.getByLabel("센터 검색").fill("");
  await button("내일");
  await page.getByText("필요 8건 중 확정 0건").waitFor();
  await button("2주 인력 계획");
  assert.equal(await page.locator(".plan-calendar button").count(), 14);
  await button("다음 2주");
  assert.equal(await page.getByLabel("총괄 기준일").inputValue(), day(15));
  await button("이전 2주");
  await page.getByLabel("계획표 센터").selectOption({ label: "솔빛 유통센터" });
  await button("빈자리만");
  await page.getByText("후보 5명", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await button("후보 확인");
  const dialog = page.getByRole("dialog");
  await dialog.getByText("솔빛 유통센터 · 상품 분류").waitFor();
  await dialog.getByText("요청할 수 있는 직원 5명").waitFor();
  await button(/^추천순/);
  page.on("dialog", (d) => d.accept());
  await button("선택 3명에게 출근 요청");
  await dialog.waitFor({ state: "detached" });
  await page.getByText("조건에 맞는 근무조가 없습니다.").waitFor();
  await button("빈자리만");
  await page.getByText("응답 대기 4 · 추가 요청 가능 0").waitFor();
  await button("센터 배정표");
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
  await page.getByText("이날 출근할 수 있나요?").waitFor();
  await page.locator(".brief").getByText("예상 일당").waitFor();
  await button("출근할게요");
  await page.getByText("출근이 확정되었습니다").waitFor();
  await button("인증번호 받기");
  const pin = await page.locator(".trial-pin b").innerText();
  await page.locator("input[name=code]").fill(pin);
  await button("인증하기");
  await page.getByText("한강 물류센터 · 김일터님").waitFor();
  await page.getByText("근무 안내 · 출근 확정").waitFor();
  await page.getByText(/맨 아래에서 전자서명/).waitFor();
  await page.getByText("개인정보 처리 안내").waitFor();
  await page.getByText("배정 취소 요청", { exact: true }).click();
  await page.locator("input[name=reason]").fill("개인 일정");
  await button("취소 요청 제출");
  await page.getByText(/취소 요청 검토 중/).waitFor();
  assert.equal(
    (await state(page)).centers[0].shifts[1].people[0].status,
    "확정",
  );
  assert.equal(
    (await state(other)).centers[0].shifts[1].people[0].status,
    "요청",
  );
  await page.getByRole("link", { name: "관리자" }).click();
  await page.locator("h1", { hasText: "오늘 할 일" }).waitFor();
  await page.getByText(/배정 취소 요청 1건/).waitFor();
  await button("전체 총괄");
  await button("내일");
  await page.getByText("취소 요청 1건", { exact: true }).waitFor();
  await button("한강 물류센터 근무 배정");
  await page
    .getByRole("button", { name: /^(출근 요청 보내기|더 요청하기)$/ })
    .click();
  await dialog.getByRole("checkbox").first().check();
  await button("예비로 넣기");
  await dialog.getByText("예비 명단 1명").waitFor();
  await button("닫기");
  await button("승인·반려");
  await dialog.locator("select").first().selectOption("cancel");
  await dialog.locator("input[name=reason]").fill("본인 요청 확인");
  await dialog.getByRole("checkbox").check();
  await button("변경 승인");
  await dialog.waitFor({ state: "detached" });
  assert.equal(
    (await state(page)).centers[0].shifts[1].people[0].status,
    "취소",
  );
  await page
    .getByRole("button", { name: /^(출근 요청 보내기|더 요청하기)$/ })
    .click();
  await dialog
    .getByRole("button", { name: /^(전체 선택|추천순)/ })
    .first()
    .waitFor();
  await button("닫기");
  // Names and answers are readable on the card itself.
  await page
    .locator(".shift-card")
    .getByText(/^예비 1명 · /)
    .waitFor();
  // The same shift again on two other days.
  await page.locator(".shift-more > summary").first().click();
  await button("다른 날에 복사");
  await dialog.getByRole("button", { name: day(1) + " 이미 등록됨" }).waitFor();
  await dialog.getByRole("button", { name: day(3), exact: true }).click();
  await dialog.getByRole("button", { name: day(4), exact: true }).click();
  await dialog.getByLabel(/권한자로서/).check();
  await dialog.getByRole("button", { name: "2일 근무조 등록" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(
    (await state(page)).centers[0].shifts.filter((s) =>
      [day(3), day(4)].includes(s.date),
    ).length,
    2,
  );
  // Several arrivals at once.
  await button("근태·정산");
  await button("오늘");
  const absent = (await state(page)).centers[0].shifts
    .filter((s) => s.date === day())
    .flatMap((s) => s.people)
    .filter((a) => a.status === "확정" && !a.absent && !a.checkin && !a.actual);
  const together = page.getByRole("button", { name: /출근 한꺼번에 기록/ });
  if (await together.count()) {
    await together.click();
    await dialog.getByRole("button", { name: "전체 선택" }).click();
    await dialog.getByLabel(/실제 출근을 확인/).check();
    await dialog
      .getByRole("button", { name: absent.length + "명 처리" })
      .click();
    await dialog.getByText(absent.length + "명 처리했습니다.").waitFor();
    await button("닫기");
  }
  // Payments start unchecked: only transfers actually made are recorded.
  await button("월별");
  const due = (await state(page)).centers[0].shifts
    .filter((s) => s.date.startsWith(day().slice(0, 7)))
    .flatMap((s) => s.people)
    .filter((a) => a.closed && a.pay && !a.paid).length;
  if (due > 1) {
    await page.getByRole("button", { name: /한꺼번에 지급 확인/ }).click();
    assert.equal(await dialog.locator("li input:checked").count(), 0);
    await dialog.getByRole("button", { name: "전체 선택" }).click();
    await dialog.getByLabel(/실제로 이체했습니다/).check();
    await dialog.getByRole("button", { name: due + "명 처리" }).click();
    await dialog.getByText(due + "명 처리했습니다.").waitFor();
    await button("닫기");
  }
  await button("직원");
  await page.getByText(/등록 인원 8명/).waitFor();
  await button("나이·국적 확인 전 8");
  await page.getByText("표시 8명").waitFor();
  await page.getByRole("button", { name: "인사카드" }).first().click();
  await dialog.getByRole("button", { name: "근로 적격 기록" }).click();
  await dialog.getByLabel("연령 구분").selectOption("minor");
  await dialog.getByText(/1일 7시간 이내로만 배정/).waitFor();
  await dialog.getByLabel(/친권자/).check();
  await dialog.getByRole("button", { name: "확인 결과 저장" }).click();
  await dialog.getByText(/만 15세 이상 18세 미만 · /).waitFor();
  await button("닫기");
  await page.getByText("표시 7명").waitFor();
  await button("조건 초기화");
  await button("문자함");
  await page.locator("details.sms-advanced > summary").click();
  await button("문자 문구 바꾸기");
  await dialog
    .getByLabel("추가 안내 문구")
    .fill("{센터}에서 일정을 확인합니다.");
  await button("문구 저장");
  await button("희망일 조사");
  await dialog.getByLabel("이름 또는 연락처 끝 4자리로 찾기").fill("최가온");
  await dialog.getByRole("button", { name: /찾은 사람 선택/ }).click();
  await dialog.getByRole("button", { name: "직접 정하기" }).click();
  await dialog.locator('input[type="datetime-local"]').fill(day(1) + "T12:00");
  await dialog.getByRole("button", { name: "예약하기 (1명)" }).click();
  await button("남은 문자 취소");
  // The survey shows in that person's conversation; reply from there.
  await page.getByLabel("이름 또는 번호 끝 4자리로 찾기").fill("최가온");
  await page.locator(".sms-person", { hasText: "최가온" }).click();
  await page.locator(".bubble.out", { hasText: "희망일 조사" }).waitFor();
  await page.getByText("보내지 않기로 함").waitFor();
  await page.getByLabel("보낼 문자").fill("일정 다시 안내드릴게요.");
  await button("보내기");
  await page
    .locator(".bubble.out.sent", { hasText: "일정 다시 안내드릴게요." })
    .waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await button("보안 관리");
  await page.getByText("계정 및 세션").waitFor();
  assert.equal(
    await page.getByRole("button", { name: "관리자 계정 초대" }).isDisabled(),
    true,
  );
  for (const route of ["control", "password"])
    assert.equal(
      (
        await page.request.post(root + "/admin/" + route, { data: {} })
      ).status(),
      403,
    );
  await button("로그아웃");
  await page.getByRole("button", { name: "체험 시작" }).waitFor();
  assert.equal((await page.request.get(root + "/admin/state")).status(), 401);
  assert.deepEqual(errors, []);
  console.log(
    "시범판 격리·발송 차단·모바일 인증·출근 수락·취소 승인·예비 명단·대체 추천·종료 통과",
  );
} finally {
  await browser.close();
  server.close();
  app.locals.cleanup();
}
