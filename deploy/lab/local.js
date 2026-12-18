import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { localVault } from "./security.js";
import { service } from "./server.js";

process.umask(0o077);
const host = "127.0.0.1:18300";
const origin = "http://" + host;
if (!existsSync(join(process.env.DAY_DATA, "day.db")))
  throw Error("시험 DB를 찾을 수 없습니다.");
const store = localVault();
if (!store.accounts().some((u) => u.role === "owner" && !u.disabled))
  throw Error("총괄 계정이 없습니다.");
const app = service(store, origin, Date.now, process.env.DAY_BACKUP_DIR);
createServer((req, res) => {
  if (
    req.headers.host !== host ||
    (req.method === "POST" && req.headers.origin !== origin)
  ) {
    res.writeHead(403);
    res.end();
    return;
  }
  app(req, res);
}).listen(18300, "127.0.0.1");
