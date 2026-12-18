import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html = readFileSync(
  new URL("../docs/cost.html", import.meta.url),
  "utf8",
);
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  for (const width of [375, 1280]) {
    const p = await browser.newPage({
      viewport: { width, height: 840 },
      offline: true,
    });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.setContent(html);
    for (const [name, expected] of [
      ["1센터 시험", "3,840원"],
      ["3센터 운영", "3,899원"],
      ["5센터 운영", "5,461원"],
    ]) {
      await p.getByText(name, { exact: true }).click();
      const out = await p.locator("#summary").innerText();
      console.log(width, out.slice(0, 65));
      assert.ok(out.includes(expected));
      if (name.startsWith("5")) assert.ok(out.includes("한도 초과"));
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await p.getByText("초기화").click();
    await p.locator("[name=line]").fill("11000");
    await p.locator("[name=device]").fill("100000");
    assert.ok((await p.locator("#summary").innerText()).includes("278,080원"));
    await p.locator("[name=days]").fill("0");
    assert.ok((await p.locator("#summary").innerText()).includes("범위"));
    assert.deepEqual(errors, []);
  }
} finally {
  await browser.close();
}
