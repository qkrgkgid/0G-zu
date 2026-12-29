import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { localVault } from "./security.js";
import { service } from "./server.js";

process.umask(0o077);
const host = "127.0.0.1:18300";
const local = "http://" + host;
if (!existsSync(join(process.env.DAY_DATA, "day.db")))
  throw Error("시험 DB를 찾을 수 없습니다.");

// Optional external address. public.sh writes LAB_ORIGIN=https://name for a
// loopback HTTPS proxy such as Tailscale Funnel. The port stays on 127.0.0.1.
const file = join(process.env.DAY_DATA, "..", "public.env");
const value = existsSync(file)
  ? readFileSync(file, "utf8")
      .match(/^LAB_ORIGIN=(.*)$/m)?.[1]
      ?.trim()
  : "";
let external = "";
if (value) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.origin !== value ||
    !/^[a-z0-9.-]+$/.test(url.hostname)
  )
    throw Error("public.env의 LAB_ORIGIN은 https://호스트 형식이어야 합니다.");
  external = url.origin;
  // The proxy connects from loopback and replaces X-Forwarded-For with the client.
  process.env.DAY_PROXY = "loopback";
}
const origin = external || local;
const publicHost = external && new URL(external).host;

const store = localVault();
if (!store.accounts().some((u) => u.role === "owner" && !u.disabled))
  throw Error("총괄 계정이 없습니다.");
const app = service(store, origin, Date.now, process.env.DAY_BACKUP_DIR);
const read = (req) => ["GET", "HEAD"].includes(req.method);
createServer((req, res) => {
  const viaProxy = !!publicHost && req.headers.host === publicHost;
  const direct = req.headers.host === host;
  const allowed = viaProxy
    ? read(req) ||
      req.headers.origin === external ||
      // The phone app reports from outside a browser, so it has no Origin.
      // The random token in the path is checked by the server.
      (!req.headers.origin && /^\/sms\/hook\/[a-f0-9]{48}$/.test(req.url))
    : direct &&
      // With an external address, sessions and links belong to that address.
      // The loopback port keeps read-only health checks for update.sh.
      (external
        ? read(req)
        : !(req.method === "POST" && req.headers.origin !== local));
  if (external && direct && req.method === "GET" && req.url === "/") {
    // The old SSH tunnel address opens the public address instead.
    res.writeHead(302, { location: external + "/" });
    res.end();
    return;
  }
  if (!allowed) {
    res.writeHead(403, { "content-type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify(
        external && direct
          ? { error: "외부 주소 사용 중 · " + external + " 로 접속하세요." }
          : {},
      ),
    );
    return;
  }
  app(req, res);
}).listen(18300, "127.0.0.1");
console.log("일터 시험 서버 · " + origin);
