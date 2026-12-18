import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hostname } from "./setup.js";

// Only the configured subdomain and token are sent. DuckDNS detects the public IPv4.
export async function update(domain, token, send = fetch) {
  if (
    !/^[a-z0-9-]+\.duckdns\.org$/.test(domain) ||
    hostname("https://" + domain) !== domain ||
    !/^[a-f0-9-]{32,64}$/i.test(token)
  )
    throw Error("DDNS 설정 오류");
  const url = new URL("https://www.duckdns.org/update");
  url.search = new URLSearchParams({
    domains: domain.split(".")[0],
    token,
    ip: "",
  });
  const response = await send(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok || (await response.text()).trim() !== "OK")
    throw Error("DDNS 갱신 실패");
}
if (import.meta.main) {
  try {
    const token = readFileSync(
      join(process.env.CREDENTIALS_DIRECTORY, "token"),
      "utf8",
    ).trim();
    await update(process.env.DAY_DOMAIN, token);
    console.log("DDNS 갱신 완료");
  } catch {
    // Fetch errors can contain the token-bearing URL.
    console.error("DDNS 갱신 실패. 도메인, 토큰과 인터넷 연결을 확인하세요.");
    process.exitCode = 1;
  }
}
