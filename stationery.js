import { createElement as h } from "react";
import { won, pay, wageLabel } from "./domain.js";
export const slots = {
  worker: "근로자 성명",
  mark: "근로자 손서명",
  employer: "사업체명",
  signer: "승인자",
  date: "근무일",
  place: "근무 장소",
  task: "업무",
  hours: "근무시간",
  breaks: "휴게시간",
  hourly: "임금(시급·일급)",
  total: "예상 일급",
  payday: "지급일",
};
export function entries(s) {
  return {
    employer: s.employer,
    signer: s.signer,
    date: s.date,
    place: s.clauses.place,
    task: s.clauses.task,
    hours: s.start + " ~ " + (s.end < s.start ? "익일 " : "") + s.end,
    breaks: s.breaks || "없음",
    hourly: wageLabel(s),
    total: won(pay(s, s).total),
    payday: s.clauses.payday,
  };
}
export const boxSize = (slot) => ({
  w: slot.width,
  h: slot.kind === "mark" ? Math.ceil(slot.width * 0.28) : slot.size + 8,
});
export function pageSource(layout, i) {
  return layout.pages
    ? "data:image/png;base64," + layout.pages[i]
    : "/admin/formPage/" + layout.center + "/" + layout.id + "/" + i;
}
export function PaperPage({
  layout,
  index,
  values,
  worker,
  mark,
  onClick,
  active,
}) {
  const editing = !!onClick;
  return h(
    "div",
    { className: "paper-page" + (editing ? " placing" : ""), onClick },
    h("img", {
      alt: "회사 계약 양식 " + (index + 1) + "쪽",
      src: pageSource(layout, index),
      draggable: false,
    }),
    h(
      "svg",
      { viewBox: "0 0 1000 1415" },
      layout.slots.map((slot, i) => {
        if (slot.page !== index) return null;
        const { x, y, kind, size } = slot,
          { w, h: height } = boxSize(slot);
        const label = editing
          ? slots[kind]
          : kind === "mark"
            ? "서명란"
            : kind === "worker"
              ? worker || "근로자 성명"
              : values[kind];
        return h(
          "g",
          { key: i, transform: "translate(" + x + " " + y + ")" },
          editing &&
            h("rect", {
              width: w,
              height,
              fill: i === active ? "#fce0ab" : "#ccfcf0",
              fillOpacity: 0.8,
              stroke: "#00766a",
              strokeWidth: 2,
            }),
          kind === "mark" && mark && !editing
            ? h(
                "g",
                { transform: "scale(" + w / 400 + ")" },
                mark.map((points, j) =>
                  h("polyline", {
                    key: j,
                    points: points.join(" "),
                    stroke: "#142948",
                    strokeWidth: 4,
                    fill: "none",
                  }),
                ),
              )
            : h(
                "text",
                {
                  x: 0,
                  y: height / 2,
                  dominantBaseline: "central",
                  fill: editing ? "#00564c" : "#10243d",
                  fontSize: size,
                  ...(Array.from(label).length * size > w
                    ? { textLength: w, lengthAdjust: "spacingAndGlyphs" }
                    : {}),
                },
                label,
              ),
        );
      }),
    ),
  );
}
