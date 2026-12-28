import Excel from "exceljs/dist/exceljs.min.js";

// A column of earlier templates that is no longer kept: skipped, not refused.
const retired = ["자격증"];

// `columns`: key → {label, required, width, list}. Uploads are matched by
// header name, so column order is free and optional columns may be missing.
self.onmessage = async ({ data: { file, columns, guide, fill, table } }) => {
  try {
    const book = new Excel.Workbook();
    if (table) {
      const sheet = book.addWorksheet(table.name, {
        views: [{ state: "frozen", xSplit: 1, ySplit: 1 }],
        pageSetup: {
          orientation: "landscape",
          fitToPage: true,
          fitToHeight: 0,
        },
      });
      for (const row of table.rows) sheet.addRow(row);
      table.widths.forEach((w, i) => (sheet.getColumn(i + 1).width = w));
      sheet.getRow(1).font = { bold: true };
      self.postMessage({ bytes: await book.xlsx.writeBuffer() });
      return;
    }
    const keys = Object.keys(columns);
    if (!file) {
      const template = book.addWorksheet("등록", {
        views: [{ state: "frozen", xSplit: guide ? 2 : 0, ySplit: 1 }],
      });
      template.columns = keys.map((key) => ({
        header: columns[key].label,
        key,
        width: columns[key].width || 22,
        style: { numFmt: "@" },
      }));
      template.getRow(1).font = { bold: true };
      keys.forEach((key, i) => {
        const { list } = columns[key];
        if (!list) return;
        const col = template.getColumn(i + 1).letter;
        template.dataValidations.add(col + "2:" + col + "201", {
          type: "list",
          allowBlank: true,
          formulae: ['"' + list.join(",") + '"'],
        });
      });
      for (const row of fill || []) template.addRow(row);
      if (guide) {
        const help = book.addWorksheet("작성 안내");
        help.columns = [{ width: 34 }, { width: 100 }];
        for (const row of guide) help.addRow(row);
        help.getColumn(1).font = { bold: true };
        help.getColumn(2).alignment = { wrapText: true };
      }
      self.postMessage({ bytes: await book.xlsx.writeBuffer() });
      return;
    }
    if (file.size > 1024 * 1024) throw Error("파일 크기는 1MB까지 허용합니다.");
    await book.xlsx.load(await file.arrayBuffer());
    const sheet = book.worksheets[0];
    if (!sheet) throw Error("첫 시트를 확인하세요.");
    const where = {},
      notes = [];
    for (let col = 1; col <= sheet.columnCount; col++) {
      const label = String(sheet.getCell(1, col).value ?? "").trim();
      if (!label) continue;
      const key = keys.find((k) => columns[k].label === label);
      if (!key && retired.includes(label)) {
        notes.push({
          row: 1,
          message: "'" + label + "' 열은 더 이상 쓰지 않아 건너뜁니다.",
        });
        continue;
      }
      if (!key)
        throw Error(
          "'" + label + "' 열은 등록할 수 없습니다. 양식의 첫 행을 확인하세요.",
        );
      if (where[key]) throw Error("'" + label + "' 열이 두 번 있습니다.");
      where[key] = col;
    }
    const missing = keys.filter((k) => columns[k].required && !where[k]);
    if (missing.length)
      throw Error(
        "첫 행에 " +
          missing.map((k) => columns[k].label).join(", ") +
          " 열이 필요합니다.",
      );
    const rows = [];
    for (let i = 2; i <= Math.min(sheet.rowCount, 1000); i++) {
      const row = {};
      for (const key of keys) {
        let value = where[key]
          ? (sheet.getCell(i, where[key]).value ?? "")
          : "";
        if (value instanceof Date) {
          const iso = value.toISOString();
          value = ["date", "until"].includes(key)
            ? iso.slice(0, 10)
            : iso.slice(11, 16);
        }
        if (
          typeof value === "number" &&
          ["start", "end"].includes(key) &&
          value >= 0 &&
          value < 1
        )
          value = new Date(Math.round(value * 1440) * 60000)
            .toISOString()
            .slice(11, 16);
        if (!["string", "number"].includes(typeof value))
          throw Error(i + "행 · 수식 없이 텍스트나 숫자를 입력하세요.");
        // Excel drops leading zeros from numeric cells.
        if (typeof value === "number" && key === "resident")
          value = String(value).padStart(13, "0");
        if (typeof value === "number" && key === "account")
          notes.push({
            row: i,
            message:
              "계좌번호가 숫자 형식입니다. 맨 앞자리 0이 빠지지 않았는지 확인하세요.",
          });
        row[key] = String(value).trim();
      }
      rows.push(row);
    }
    // Formatted but empty rows at the end are not data.
    while (rows.length && !Object.values(rows.at(-1)).some(Boolean)) rows.pop();
    if (!rows.length || rows.length > 200)
      throw Error("빈 행 없이 1~200건을 입력하세요.");
    self.postMessage({ rows, notes });
  } catch (err) {
    self.postMessage({ error: err.message });
  }
};
