import { crc32, inflateSync } from "node:zlib";

// Accept only fixed-size RGB/RGBA canvas output. Discard metadata and reject animation.
export function paperImage(page) {
  const fail = () => {
    throw Error("변환한 양식 이미지를 확인하세요.");
  };
  const bytes = Buffer.from(page, "base64");
  if (
    bytes.toString("base64") !== page ||
    bytes.length < 45 ||
    bytes.subarray(0, 16).toString("hex") !==
      "89504e470d0a1a0a0000000d49484452" ||
    bytes.readUInt32BE(16) !== 1200 ||
    bytes.readUInt32BE(20) !== 1698 ||
    bytes[24] !== 8 ||
    ![2, 6].includes(bytes[25]) ||
    bytes[26] ||
    bytes[27] ||
    bytes[28]
  )
    fail();
  const data = [],
    chunks = [bytes.subarray(0, 8)];
  for (let i = 8; i + 12 <= bytes.length;) {
    const end = i + 8 + bytes.readUInt32BE(i);
    if (
      end + 4 > bytes.length ||
      crc32(bytes.subarray(i + 4, end)) !== bytes.readUInt32BE(end)
    )
      fail();
    const kind = bytes.toString("latin1", i + 4, i + 8);
    if (kind === "IDAT") data.push(bytes.subarray(i + 8, end));
    else if (kind === "IEND") {
      if (end !== i + 8 || end + 4 !== bytes.length) fail();
      const stride = 1 + 1200 * (bytes[25] === 2 ? 3 : 4);
      const size = stride * 1698;
      let pixels;
      try {
        pixels = inflateSync(Buffer.concat(data), { maxOutputLength: size });
      } catch {
        fail();
      }
      if (pixels.length !== size) fail();
      for (let offset = 0; offset < size; offset += stride)
        if (pixels[offset] > 4) fail();
      return Buffer.concat([...chunks, bytes.subarray(i)]).toString("base64");
    } else if (i !== 8) {
      if (!/^[a-z]/.test(kind) || kind === "acTL") fail();
      i = end + 4;
      continue;
    }
    chunks.push(bytes.subarray(i, end + 4));
    i = end + 4;
  }
  fail();
}

// A scanned page of a paper contract: the browser redraws the photo or PDF
// page onto a fixed 1200x1698 canvas and sends it as baseline/progressive JPEG.
export function scanImage(page) {
  const fail = () => {
    throw Error("스캔 이미지를 확인하세요.");
  };
  if (typeof page !== "string" || page.length > 2000000) fail();
  const bytes = Buffer.from(page, "base64");
  if (
    bytes.toString("base64") !== page ||
    bytes.length < 200 ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes.at(-2) !== 0xff ||
    bytes.at(-1) !== 0xd9
  )
    fail();
  for (let i = 2; i + 4 <= bytes.length;) {
    if (bytes[i] !== 0xff) fail();
    const marker = bytes[i + 1],
      size = bytes.readUInt16BE(i + 2);
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (
        i + 9 > bytes.length ||
        bytes.readUInt16BE(i + 5) !== 1698 ||
        bytes.readUInt16BE(i + 7) !== 1200
      )
        fail();
      return page;
    }
    if (marker === 0xda) break;
    i += 2 + size;
  }
  fail();
}
