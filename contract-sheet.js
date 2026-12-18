import { createElement as h } from "react";
import { PaperPage, entries } from "./stationery.js";
import { contractRows } from "./domain.js";

export function sheetData(s, worker) {
  return {
    ...(s.layout ? { layout: s.layout, values: entries(s) } : {}),
    rows: contractRows(s),
    worker,
    signer: s.signer,
  };
}

function signature(label, name, paths, seal) {
  return h(
    "div",
    { className: "sheet-sign" },
    h("span", null, label),
    h("strong", null, name),
    paths &&
      h(
        "svg",
        { viewBox: "0 0 400 112", "aria-label": label + " 손서명" },
        paths.map((line, i) =>
          h("polyline", {
            key: i,
            points: line.join(" "),
            fill: "none",
            stroke: "#173656",
            strokeWidth: 3,
            strokeLinecap: "round",
          }),
        ),
      ),
    seal && h("em", null, seal),
  );
}

// The same element tree is rendered in React and in the offline PDF process.
export function ContractSheet({
  sheet,
  stage = "미리보기",
  evidence,
  workerMark,
  employerMark,
  seal,
  digest,
}) {
  const { rows, worker, signer } = sheet;
  return h(
    "div",
    { className: "contract-sheet" },
    sheet.layout &&
      Array.from({ length: sheet.layout.count }, (_, index) =>
        h(PaperPage, {
          key: index,
          index,
          layout: sheet.layout,
          values: sheet.values,
          worker,
          mark: workerMark,
        }),
      ),
    h(
      "div",
      { className: "sheet-top" },
      h("span", null, "일터  /  근로계약"),
      h("span", null, stage),
    ),
    h(
      "div",
      { className: "sheet-title", role: "heading", "aria-level": 2 },
      "일용 근로계약서",
    ),
    h("p", null, "사업주와 근로자는 다음과 같이 근로계약을 체결합니다."),
    h(
      "dl",
      null,
      [
        rows[0],
        ["근로자", worker || "배정 후 성명 표시"],
        ...rows.slice(1),
      ].map(([label, value]) =>
        h(
          "div",
          { key: label, className: label === "예상 일급" ? "sheet-total" : "" },
          h("dt", null, label),
          h("dd", null, value),
        ),
      ),
    ),
    h(
      "div",
      { className: "sheet-sigs" },
      signature("사업주 측", signer, employerMark, seal),
      signature("근로자", worker || "서명 전", workerMark),
    ),
    evidence && h("div", { className: "sheet-evidence" }, evidence),
    digest &&
      h("div", { className: "sheet-evidence" }, "본문 SHA-256 · " + digest),
  );
}
