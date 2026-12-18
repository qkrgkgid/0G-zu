// Isolated production-server rehearsal. No external DNS, SMS or live database.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  chmodSync,
} from "node:fs";
import { request } from "node:https";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseEnv } from "node:util";
import { initialize, preflight } from "./setup.js";
import { vault, account, totp } from "../security.js";
import { testPhone } from "../test-phone.js";

process.umask(0o077);
const root = mkdtempSync(join(tmpdir(), "day-rehearse-"));
const path = (name) => join(root, name);
const origin = "https://daycenter-example.duckdns.org";
const children = [];
function start(name, args, env) {
  const child = spawn(name, args, {
    env,
    stdio: ["ignore", "pipe", "inherit"],
  });
  child.on("error", (e) => console.error(e.code));
  children.push(child);
  return child;
}
async function port() {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const n = socket.address().port;
  await new Promise((r) => socket.close(r));
  return n;
}
try {
  for (const name of ["data", "backup"]) mkdirSync(path(name));
  assert.throws(() => initialize("http://daycenter-example.duckdns.org", root));
  initialize(origin, root);
  const env = {
    ...parseEnv(readFileSync(path("daycenter.env"), "utf8")),
    HOST: "127.0.0.1",
    DAY_PROXY: "loopback",
    PORT: "3000",
    DAY_DATA: path("data"),
    DAY_BACKUP_DIR: path("backup"),
    NODE_ENV: "production",
    PATH: process.env.PATH,
    HOME: root,
  };
  assert.throws(() => initialize(origin, root));
  assert.throws(() => preflight(env));
  const file = path("data/day.db");
  const db = vault(file, env.DAY_KEY);
  assert.throws(() => preflight(env), /총괄/);
  const password = randomBytes(24).toString("hex");
  const owner = account("rehearsal", password);
  db.add(owner);
  db.close();
  chmodSync(env.DAY_BACKUP_DIR, 0o755);
  assert.throws(() => preflight(env), /권한/);
  chmodSync(env.DAY_BACKUP_DIR, 0o700);
  assert.throws(() =>
    preflight({ ...env, DAY_KEY: randomBytes(32).toString("hex") }),
  );
  assert.throws(() => preflight({ ...env, DAY_BACKUP_DIR: env.DAY_DATA }));
  execFileSync(process.execPath, ["deploy/setup.js", "check"], {
    env,
    stdio: "inherit",
  });
  const caddy = process.env.CADDY || "caddy";
  const proxyEnv = {
    PATH: env.PATH,
    HOME: root,
    XDG_DATA_HOME: root,
    XDG_CONFIG_HOME: root,
  };
  execFileSync(
    caddy,
    ["validate", "--adapter", "caddyfile", "--config", path("daycenter.caddy")],
    { env: proxyEnv, stdio: "pipe" },
  );
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=daycenter-example.duckdns.org",
      "-addext",
      "subjectAltName=DNS:daycenter-example.duckdns.org",
      "-keyout",
      path("key"),
      "-out",
      path("cert"),
    ],
    { stdio: "pipe" },
  );
  const backend = await port();
  let front = await port();
  while (front === backend) front = await port();
  const site = readFileSync(path("daycenter.caddy"), "utf8")
    .replace(
      "daycenter-example.duckdns.org {",
      `daycenter-example.duckdns.org:${front} {
    bind 127.0.0.1
    tls "${path("cert")}" "${path("key")}"`,
    )
    .replace("127.0.0.1:3000", "127.0.0.1:" + backend);
  writeFileSync(
    path("Caddyfile"),
    "{\n admin off\n auto_https off\n}\n" + site,
  );
  const app = start(process.execPath, ["server.js"], {
    ...env,
    PORT: String(backend),
  });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(Error("서버 시작 시간 초과")),
      10000,
    );
    app.once("exit", () => {
      clearTimeout(timeout);
      reject(Error("운영 서버 시작 실패"));
    });
    app.stdout.once("data", () => {
      clearTimeout(timeout);
      resolve();
    });
  });
  start(caddy, ["run", "--config", path("Caddyfile")], proxyEnv);
  const ca = readFileSync(path("cert"));
  let cookie = "";
  const phone = testPhone();
  let token = "";
  function call(route, data, status = 200) {
    return new Promise((resolve, reject) => {
      const device = route.startsWith("/phone/");
      const req = request(
        {
          host: "127.0.0.1",
          servername: "daycenter-example.duckdns.org",
          port: front,
          ca,
          agent: false,
          path: route,
          method: data ? "POST" : "GET",
          headers: {
            host: "daycenter-example.duckdns.org",
            origin,
            "Content-Type": "application/json",
            ...(device ? { authorization: "Bearer " + token } : { cookie }),
          },
        },
        (res) => {
          res.setEncoding("utf8");
          let body = "";
          res.on("data", (chunk) => (body += chunk));
          res.on("end", () => {
            try {
              assert.equal(res.statusCode, status, route);
              assert.ok(res.headers["strict-transport-security"]);
              if (route === "/login") {
                const header = res.headers["set-cookie"][0];
                for (const flag of [
                  "__Host-session=",
                  "HttpOnly",
                  "Secure",
                  "SameSite=Strict",
                ])
                  assert.ok(header.includes(flag));
                cookie = header.split(";")[0];
              }
              resolve(JSON.parse(body));
            } catch (e) {
              reject(e);
            }
          });
        },
      );
      req.setTimeout(5000, () => req.destroy(Error("HTTPS timeout")));
      req.on("error", reject);
      req.end(
        data
          ? JSON.stringify(device ? phone(route.slice(7), data, token) : data)
          : undefined,
      );
    });
  }
  for (let n = 0; ; n++) {
    try {
      await call("/admin/state", undefined, 401);
      break;
    } catch (e) {
      if (n >= 60 || children.some((c) => c.exitCode !== null)) throw e;
      await delay(100);
    }
  }
  await call("/login", { name: owner.name, password, code: totp(owner.seed) });
  const center = (await call("/admin/center", { name: "가상센터" })).key;
  const admin = (op, body = {}) => call("/admin/" + op, { center, ...body });
  await admin("worker", {
    name: "가상근로자",
    phone: "01000000000",
    memo: "",
    license: "",
    gender: "",
    age: "",
  });
  const worker = (await call("/admin/state")).centers[0].workers[0].id;
  token = (await call("/phone/pair", await admin("pair"))).token;
  await admin("survey", { worker });
  const job = await call("/phone/claim", {});
  assert.ok(job.body.includes(origin + "/#"));
  assert.ok(!(await call("/phone/claim", {})).id);
  await call("/phone/report", {
    id: job.id,
    attempt: job.attempt,
    result: "sent",
  });
  assert.equal((await call("/admin/state")).jobs[0].status, "sent");
  await call("/admin/logout", {});
  await call("/admin/state", undefined, 401);
  const cli = (...args) =>
    execFileSync(process.execPath, ["security.js", ...args], {
      env,
      encoding: "utf8",
    }).trim();
  const snapshot = cli("backup", env.DAY_BACKUP_DIR);
  const restored = vault(
    cli("restore", snapshot, env.DAY_BACKUP_DIR),
    env.DAY_KEY,
  );
  assert.equal(restored.accounts().length, 0);
  assert.ok(restored.read().centers[0].paused);
  restored.close();
  console.log("HTTPS 로그인·발송폰 모의 인계·로그아웃·백업·격리 복구 통과");
} finally {
  await Promise.all(
    children.map(async (child) => {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        const done = once(child, "exit");
        child.kill();
        await done;
      }
    }),
  );
  rmSync(root, { recursive: true, force: true });
}
