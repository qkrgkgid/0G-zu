import { randomBytes } from "node:crypto";
import {
  accessSync,
  constants,
  lstatSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve, sep } from "node:path";
import { vault } from "../security.js";

export function hostname(origin) {
  const url = new URL(origin);
  if (
    url.protocol !== "https:" ||
    url.origin !== origin ||
    url.port ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
      url.hostname,
    ) ||
    url.hostname.length > 253
  )
    throw Error("포트와 경로가 없는 HTTPS 도메인을 입력하세요.");
  return url.hostname;
}

export function initialize(origin, dir) {
  const name = hostname(origin);
  privatePath(dir, true);
  const template = readFileSync(
    new URL("./Caddyfile", import.meta.url),
    "utf8",
  );
  const env = join(dir, "daycenter.env");
  const site = join(dir, "daycenter.caddy");
  if (lstatSync(site, { throwIfNoEntry: false }))
    throw Error("기존 사이트 설정을 보존합니다.");
  writeFileSync(
    env,
    "PUBLIC_URL=" +
      origin +
      "\nDAY_KEY=" +
      randomBytes(32).toString("hex") +
      "\n",
    { mode: 0o600, flag: "wx" },
  );
  writeFileSync(site, template.replace("{$DAY_DOMAIN}", name), {
    mode: 0o644,
    flag: "wx",
  });
}

function privatePath(path, directory) {
  const st = lstatSync(path);
  if (
    !path.startsWith("/") ||
    realpathSync(path) !== resolve(path) ||
    (directory ? !st.isDirectory() : !st.isFile()) ||
    st.uid !== process.getuid() ||
    st.mode & 0o077
  )
    throw Error("전용 계정의 비공개 절대 경로와 권한을 확인하세요.");
  accessSync(
    path,
    constants.R_OK | constants.W_OK | (directory ? constants.X_OK : 0),
  );
}
export function preflight(env) {
  hostname(env.PUBLIC_URL);
  if (
    env.HOST !== "127.0.0.1" ||
    env.PORT !== "3000" ||
    env.DAY_PROXY !== "loopback" ||
    !/^[a-f0-9]{64}$/i.test(env.DAY_KEY || "")
  )
    throw Error("서비스 주소, 프록시 또는 암호화 키 설정을 확인하세요.");
  const paths = [
    env.DAY_DATA,
    ...(env.DAY_BACKUP_DIR ? [env.DAY_BACKUP_DIR] : []),
  ].map((p) => {
    privatePath(p, true);
    return realpathSync(p) + sep;
  });
  const web = realpathSync("public") + sep;
  if (
    [...paths, web].some((p, i, all) =>
      all.some((q, j) => i !== j && p.startsWith(q)),
    )
  )
    throw Error("데이터, 백업 및 웹 경로를 분리하세요.");
  for (const file of [
    "index.html",
    "public/web.js",
    "public/web.css",
    "public/sheet-worker.js",
    "public/pdf.min.mjs",
    "public/pdf.worker.min.mjs",
    "public/pdf.renderer.min.mjs",
  ])
    accessSync(file, constants.R_OK);
  accessSync("/usr/bin/chromium", constants.X_OK);
  const file = join(env.DAY_DATA, "day.db");
  privatePath(file, false);
  // Verify read-only before opening the live vault, which can initialize an empty database.
  const verifier = vault(":memory:", env.DAY_KEY);
  try {
    verifier.verify(file);
  } finally {
    verifier.close();
  }
  const db = vault(file, env.DAY_KEY);
  try {
    if (!db.accounts().some((x) => x.role === "owner" && !x.disabled))
      throw Error("활성 총괄 계정이 필요합니다.");
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  const [mode, origin, dir] = process.argv.slice(2);
  try {
    if (mode === "init" && origin && dir) {
      initialize(origin, dir);
      console.log("신규 설정 생성 완료. 암호화 키는 DB와 분리해 보관하세요.");
    } else if (mode === "check") {
      preflight(process.env);
      console.log("운영 설정·DB·총괄 계정 확인 완료");
    } else throw Error("init HTTPS주소 설정디렉터리 또는 check");
  } catch (e) {
    console.error("설치 점검 실패", e.code || e.message);
    process.exitCode = 1;
  }
}
