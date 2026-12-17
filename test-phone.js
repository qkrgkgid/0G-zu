import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
export function testPhone() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const key = publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");
  return (op, data, token = "") => {
    const payload = JSON.stringify({
      time: Date.now(),
      nonce: randomUUID(),
      ...data,
      ...(op === "pair" ? { key } : {}),
    });
    const bytes = Buffer.from(
      "daycenter-v1\n" +
        op +
        "\n" +
        (op === "pair" ? "" : token) +
        "\n" +
        payload,
    );
    return {
      payload,
      signature: sign("sha256", bytes, privateKey).toString("base64"),
    };
  };
}
