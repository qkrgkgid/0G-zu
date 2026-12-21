import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { ContractSheet, sheetData } from "./contract-sheet.js";
const sheetCSS = readFileSync(
  new URL("./contract-sheet.css", import.meta.url),
  "utf8",
);
import { chromium } from "playwright-core";
import { createHash, randomUUID } from "node:crypto";
import { terms, contractFields } from "./domain.js";

export const sha256 = (value) =>
  createHash("sha256").update(value).digest("hex");
export function draft(s, a) {
  const version = (a.previous?.length || 0) + (a.contract ? 2 : 1);
  const { conditions, clauses } = contractFields(s, a);
  const text = terms({ ...s, conditions, clauses });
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
      ...(approval?.requestId ? [approval.requestId] : []),
    ]),
  );
  return { version, conditions, text, reason, digest, previous };
}

export function signedDocument(s, a, w, access, mark) {
  const proposal = draft(s, a);
  const signed = Date.now(),
    id = randomUUID();
  const approval = a.change || s.approval;
  const evidence = [
    "문서 번호 " + id + "  ·  제" + proposal.version + "판",
    proposal.previous && "직전 서명본 SHA-256  " + proposal.previous,
    proposal.reason && "변경 사유  " + proposal.reason,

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
  const text = proposal.text + "\n" + evidence;
  return {
    sheet: sheetData({ ...s, ...contractFields(s, a) }, w.name),
    clauses: contractFields(s, a).clauses,
    evidence,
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
    const body = doc.scans
      ? renderToStaticMarkup(
          createElement(
            "main",
            null,
            createElement("h1", null, title),
            createElement("pre", null, doc.text),
            createElement("footer", null, "본문 SHA-256 · " + doc.digest),
            ...doc.scans.map((scan, i) =>
              createElement("img", {
                key: i,
                className: "scan",
                alt: "스캔 " + (i + 1) + "쪽",
                src: "data:image/jpeg;base64," + scan,
              }),
            ),
          ),
        )
      : doc.sheet
        ? renderToStaticMarkup(
            createElement(ContractSheet, {
              sheet: doc.sheet,
              stage: doc.signed
                ? "전자서명 완료 · 제" + doc.version + "판"
                : "모의 계약 · 연습용",
              evidence: doc.evidence,
              digest: doc.digest,
              workerMark: doc.workerMark,
              employerMark: doc.employerMark,
              seal: doc.seal,
            }),
          )
        : renderToStaticMarkup(
            createElement(
              "main",
              null,
              createElement("h1", null, title),
              createElement("pre", null, doc.text),
              createElement("footer", null, "본문 SHA-256 · " + doc.digest),
            ),
          );
    await page.setContent(`<!doctype html><html lang="ko"><meta charset="utf-8">
    <style>@page{size:A4;margin:15mm}body{margin:0;font:11pt/1.8 "Noto Sans CJK KR",sans-serif;color:#152b43}
    h1{border-top:5px solid #007d6c;padding-top:16px;font-size:22pt}
    pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}
    footer{border-top:1px solid #ccd6de;padding-top:10px;overflow-wrap:anywhere;font-size:9pt}
    img.scan{display:block;break-before:page;width:100%;height:265mm;object-fit:contain}
    ${sheetCSS}</style><body>${body}</body></html>`);
    await page.evaluate(async () => {
      await Promise.all([...document.images].map((img) => img.decode()));
    });
    return await page.pdf({ preferCSSPageSize: true, printBackground: true });
  } catch {
    throw Error("PDF 생성 실패 · 서버 설정을 확인하세요.");
  } finally {
    await browser?.close();
  }
}
