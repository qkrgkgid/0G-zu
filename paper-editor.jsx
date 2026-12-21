import React, { useState } from "react";
import { PaperPage, slots, boxSize } from "./stationery.js";

// PNG for form layouts; JPEG for scanned paper contracts (photos stay small).
export async function convert(
  file,
  { max = 3, type = "image/png", budget = 1800000 } = {},
) {
  if (file.size > 8 * 1024 * 1024) throw Error("8MB 이하 파일을 선택하세요.");
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 1698;
  const ctx = canvas.getContext("2d", { alpha: false });
  const pages = [];
  function capture() {
    pages.push(canvas.toDataURL(type, 0.85).split(",")[1]);
    if (pages.join("").length > budget)
      throw Error("변환 용량 초과 · 사진이나 배경을 줄인 문서를 선택하세요.");
  }
  function fit(width, height) {
    const scale = Math.min(canvas.width / width, canvas.height / height);
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1200, 1698);
    return [scale, (1200 - width * scale) / 2, (1698 - height * scale) / 2];
  }
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    const path = "/pdf.min.mjs";
    const pdf = await import(path);
    pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const task = pdf.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      isEvalSupported: false,
      useWasm: false,
      enableXfa: false,
      maxImageSize: 16000000,
      stopAtErrors: true,
    });
    try {
      const doc = await task.promise;
      if (doc.numPages > max) throw Error(max + "쪽 이하의 PDF를 선택하세요.");
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const { width, height } = page.getViewport({ scale: 1 });
        const [scale, x, y] = fit(width, height);
        await page.render({
          canvasContext: ctx,
          viewport: page.getViewport({ scale }),
          transform: [1, 0, 0, 1, x, y],
        }).promise;
        capture();
      }
    } finally {
      await task.destroy();
    }
  } else {
    if (!["image/png", "image/jpeg"].includes(file.type))
      throw Error("PDF, PNG, JPG 파일을 선택하세요.");
    const image = await createImageBitmap(file);
    const [scale, x, y] = fit(image.width, image.height);
    ctx.drawImage(image, x, y, image.width * scale, image.height * scale);
    image.close();
    capture();
  }
  return { pages, count: pages.length, slots: [] };
}

export function PaperEditor({ layout, change, lock, busy }) {
  const [page, turn] = useState(0),
    [kind, choose] = useState("worker"),
    [active, select] = useState(-1),
    [reading, read] = useState(false);
  const current = layout?.slots[active];
  function replace(next) {
    change({ ...layout, slots: next });
  }
  function modify(patch) {
    const s = { ...current, ...patch },
      { w, h } = boxSize(s);
    s.x = Math.min(1000 - w, Math.max(0, s.x));
    s.y = Math.min(1415 - h, Math.max(0, s.y));
    replace(layout.slots.map((v, i) => (i === active ? s : v)));
  }
  function place(e) {
    if (busy) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.round((1000 * (e.clientX - r.left)) / r.width),
      y = Math.round((1415 * (e.clientY - r.top)) / r.height);
    if (current) return modify({ x, y });
    if (layout.slots.length >= 40) return alert("배치 항목은 최대 40개입니다.");
    const width = kind === "worker" ? 160 : 230;
    const slot = { kind, page, width, size: 20 };
    replace([
      ...layout.slots,
      {
        ...slot,
        x: Math.min(x, 1000 - width),
        y: Math.min(y, 1415 - boxSize(slot).h),
      },
    ]);
    select(layout.slots.length);
  }
  return (
    <fieldset className="paper-tools" disabled={busy}>
      <legend>회사 계약서 파일</legend>
      <small>
        빈 양식만 선택하세요. PDF 최대 3쪽 또는 PNG·JPG 한 장, 8MB 이하입니다.
        한글·Word는 PDF로 저장하세요.
      </small>
      <input
        type="file"
        aria-label="회사 양식 파일"
        accept=".pdf,.png,.jpg,.jpeg"
        onChange={async (e) => {
          const file = e.target.files[0];
          e.target.value = "";
          if (!file) return;
          if (layout && !confirm("현재 양식 파일과 배치 항목을 교체할까요?"))
            return;
          lock(true);
          read(true);
          try {
            const paper = await convert(file);
            change(paper);
            select(-1);
            turn(0);
          } catch (err) {
            alert(
              /^[가-힣0-9]/.test(err.message)
                ? err.message
                : "변환할 수 없습니다. 암호가 없는 PDF 또는 PNG·JPG를 확인하세요.",
            );
          } finally {
            lock(false);
            read(false);
          }
        }}
      />
      {reading && <small>문서를 변환하고 있습니다…</small>}
      {layout && (
        <>
          <small>
            항목을 선택하고 문서의 입력 시작점을 누르세요. 근로자 성명과
            손서명은 필수입니다. 선택한 항목은 다시 눌러 옮길 수 있습니다.
          </small>
          <div className="two">
            <label>
              쪽
              <select
                value={page}
                onChange={(e) => {
                  turn(+e.target.value);
                  select(-1);
                }}
              >
                {Array.from({ length: layout.count }, (_, i) => (
                  <option key={i} value={i}>
                    {i + 1}쪽
                  </option>
                ))}
              </select>
            </label>
            <label>
              추가 항목
              <select
                value={kind}
                onChange={(e) => {
                  choose(e.target.value);
                  select(-1);
                }}
              >
                {Object.entries(slots).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <PaperPage
            layout={layout}
            index={page}
            onClick={place}
            active={active}
          />
          <div className="actions">
            {layout.slots.map((s, i) => (
              <button
                type="button"
                key={i}
                className={i === active ? "" : "ghost"}
                onClick={() => {
                  select(i);
                  turn(s.page);
                }}
              >
                {s.page + 1}쪽 {slots[s.kind]}
              </button>
            ))}
          </div>
          {current && (
            <>
              <strong>{slots[current.kind]} 위치 수정</strong>
              <div className="two">
                {[
                  ["x", "가로 위치", 0, 1000],
                  ["y", "세로 위치", 0, 1415],
                  ["width", "너비", 80, 800],
                  ...(current.kind === "mark"
                    ? []
                    : [["size", "글자 크기", 12, 44]]),
                ].map(([k, title, min, max]) => (
                  <label key={k}>
                    {title} {current[k]}
                    <input
                      type="range"
                      min={min}
                      max={max}
                      value={current[k]}
                      onChange={(e) => modify({ [k]: +e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <div className="actions">
                <button type="button" onClick={() => select(-1)}>
                  배치 완료
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    replace(layout.slots.filter((_, i) => i !== active));
                    select(-1);
                  }}
                >
                  항목 삭제
                </button>
              </div>
            </>
          )}
          <small>
            오른쪽 또는 아래 미리보기에서 글자·위치와 근로조건을 대조하세요.
            기본 근로조건과 교부 기록이 뒤에 함께 출력됩니다.
          </small>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              if (confirm("이 작성 화면에서 회사 양식을 뺄까요?")) {
                change(null);
                select(-1);
              }
            }}
          >
            파일 제외
          </button>
        </>
      )}
    </fieldset>
  );
}
