import { chromium } from "playwright-core";
import { createHash, randomUUID } from "node:crypto";
import { terms } from "./domain.js";

export const sha256 = (value) =>
  createHash("sha256").update(value).digest("hex");
export function draft(s, a) {
  const version = (a.previous?.length || 0) + (a.contract ? 2 : 1);
  const conditions = a.change?.conditions ?? s.conditions;
  const text = terms({ ...s, conditions });
  const reason = a.change?.reason;
  const approval = a.change || s.approval;
  const previous = a.contract?.digest;
  const digest = sha256(
    JSON.stringify([
      s.id,
      a.id,
      version,
      text,
      reason,
      approval?.by,
      approval?.at,
      previous,
    ]),
  );
  return { version, conditions, text, reason, digest, previous };
}

export function signedDocument(s, a, w, access, mark) {
  const proposal = draft(s, a);
  const signed = Date.now(),
    id = randomUUID();
  const approval = a.change || s.approval;
  const text = [
    "문서 번호 " + id + "  ·  제" + proposal.version + "판",
    proposal.previous && "직전 서명본 SHA-256  " + proposal.previous,
    proposal.reason && "변경 사유  " + proposal.reason,
    proposal.text,
    approval
      ? "사업주 측 승인 계정  " +
        approval.by +
        "  ·  " +
        new Date(approval.at).toISOString()
      : "기존 등록 건 · 승인 시각 기록 없음",
    "인증 수단  휴대폰 문자 인증 · " + new Date(access.verified).toISOString(),
    "근로조건, 전자서명 및 전자문서 교부 동의",
    mark && "근로자 손서명 SHA-256 · " + sha256(JSON.stringify(mark)),
    "근로자 전자서명  " + w.name + "  ·  " + new Date(signed).toISOString(),
  ]
    .filter(Boolean)
    .join("\n");
  return {
    id,
    version: proposal.version,
    conditions: proposal.conditions,
    text,
    signed,
    digest: sha256(text),
    previous: proposal.previous,
  };
}

// Insert the contract only as text. The renderer never navigates to a user URL.
export async function renderPdf(doc, title = "일용 근로계약서") {
  let browser;
  try {
    browser = await chromium.launch({
      // The PDF process does not need the database key or application credentials.
      env: Object.fromEntries(
        ["PATH", "LANG", "LC_ALL", "TZ", "TMPDIR", "FONTCONFIG_PATH"]
          .filter((key) => process.env[key])
          .map((key) => [key, process.env[key]]),
      ),
      executablePath: process.env.CHROME || "/usr/bin/chromium",
    });
    const page = await browser.newPage({ offline: true });
    await page.setContent(`<!doctype html><html lang="ko"><meta charset="utf-8">
 <style>
 @page{size:A4;margin:20mm}
 body{font:11pt/1.8 "Noto Sans CJK KR",sans-serif;color:#152b43}
 h1{border-top:5px solid #007d6c;padding-top:16px;font-size:22pt}
 pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}
 footer{border-top:1px solid #ccd6de;padding-top:10px;overflow-wrap:anywhere;font-size:9pt}
 </style><h1>일용 근로계약서</h1><pre></pre><footer></footer></html>`);
    await page.evaluate(
      ({ text, digest, title, workerMark, employerMark, seal }) => {
        document.querySelector("h1").textContent = title;
        document.querySelector("pre").textContent = text;
        const footer = document.querySelector("footer");
        for (const [label, paths] of [
          ["사업주", employerMark],
          ["근로자", workerMark],
        ]) {
          if (!paths && !(label === "사업주" && seal)) continue;
          const canvas = document.createElement("canvas");
          canvas.width = 640;
          canvas.height = 120;
          canvas.style.width = "320px";
          canvas.style.display = "block";
          const ctx = canvas.getContext("2d");
          ctx.font = "22px sans-serif";
          ctx.fillText(label, 0, 65);
          ctx.lineWidth = 3;
          ctx.lineCap = "round";
          for (const path of paths || []) {
            ctx.beginPath();
            for (const [x, y] of path) ctx.lineTo(x + 90, y + 4);
            ctx.stroke();
          }
          if (label === "사업주" && seal) {
            ctx.strokeStyle = ctx.fillStyle = "#af2525";
            ctx.strokeRect(500, 8, 130, 104);
            ctx.fillText("전자직인", 523, 46);
            ctx.fillText(seal, 508, 85, 114);
          }
          footer.before(canvas);
        }
        document.querySelector("footer").textContent =
          "본문 SHA-256 · " + digest + "\n";
      },
      { ...doc, title },
    );
    return await page.pdf({ preferCSSPageSize: true, printBackground: true });
  } catch {
    throw Error("PDF 생성 실패 · 서버 설정을 확인하세요.");
  } finally {
    await browser?.close();
  }
}
