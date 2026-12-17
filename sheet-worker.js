import Excel from "exceljs/dist/exceljs.min.js";

self.onmessage = async ({ data: { file, fields } }) => {
  try {
    const book = new Excel.Workbook();
    const labels = Object.values(fields);
    if (!file) {
      const template = book.addWorksheet("등록");
      template.columns = labels.map((header, i) => ({
        header,
        key: String(i),
        width: 22,
        style: { numFmt: "@" },
      }));
      template.getRow(1).font = { bold: true };
      self.postMessage({ bytes: await book.xlsx.writeBuffer() });
      return;
    }
    if (file.size > 1024 * 1024) throw Error("파일 크기는 1MB까지 허용합니다.");
    await book.xlsx.load(await file.arrayBuffer());
    const sheet = book.worksheets[0];
    if (
      !sheet ||
      sheet.columnCount !== labels.length ||
      labels.some((label, i) => sheet.getCell(1, i + 1).value !== label)
    )
      throw Error("양식의 첫 행과 열 순서를 확인하세요.");
    if (sheet.rowCount < 2 || sheet.rowCount > 201)
      throw Error("빈 행 없이 1~200건을 입력하세요.");
    const rows = [];
    for (let i = 2; i <= sheet.rowCount; i++) {
      const row = {};
      Object.keys(fields).forEach((key, col) => {
        let value = sheet.getCell(i, col + 1).value ?? "";
        if (value instanceof Date) {
          const iso = value.toISOString();
          value = key === "date" ? iso.slice(0, 10) : iso.slice(11, 16);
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
        row[key] = String(value).trim();
      });
      rows.push(row);
    }
    self.postMessage({ rows });
  } catch (err) {
    self.postMessage({ error: err.message });
  }
};
