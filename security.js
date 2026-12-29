import { disconnect } from "./phone.js";
import { join } from "node:path";
import { sha256 } from "./contracts.js";
import { roleOf } from "./access.js";
import { DatabaseSync, backup } from "node:sqlite";
import {
  argon2Sync,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, renameSync } from "node:fs";

export function derive(password, salt) {
  return argon2Sync("argon2id", {
    message: password,
    nonce: Buffer.from(salt, "hex"),
    parallelism: 1,
    memory: 65536,
    passes: 3,
    tagLength: 32,
  });
}
// Workers are one company-wide registry (d.workers). Each worker lists the
// centers it is registered at, and each center's c.workers is rebuilt from it
// on read with the same objects, so code working on one center keeps working
// and an edit made through any center is seen by all. Membership is whatever
// c.workers holds when saved: pushing adds a center, filtering removes it, and
// a worker left in no center is dropped.
export function packWorkers(d) {
  const all = new Map();
  for (const w of d.workers || []) all.set(w.id, { w, centers: [] });
  for (const c of d.centers)
    for (const w of c.workers || []) {
      const row = all.get(w.id) || all.set(w.id, { w, centers: [] }).get(w.id);
      if (row.w !== w) Object.assign(row.w, w);
      if (!row.centers.includes(c.id)) row.centers.push(c.id);
      if (w.payAccount && !w.payAccount.center) w.payAccount.center = c.id;
    }
  const workers = [];
  for (const { w, centers } of all.values())
    if (centers.length) workers.push({ ...w, centers });
  return {
    ...d,
    workers,
    centers: d.centers.map(({ workers, ...c }) => c),
  };
}
export function unpackWorkers(d) {
  if (!d.workers) d = packWorkers(d);
  for (const c of d.centers)
    c.workers = d.workers.filter((w) => w.centers.includes(c.id));
  return d;
}
export function account(name, password, center = null, role) {
  const validated = roleOf({ center, role });
  if (
    !/^[a-zA-Z0-9_-]{3,40}$/.test(name) ||
    !(password?.length >= 12 && password.length <= 256)
  )
    throw Error("계정명은 영숫자 및 _- 3~40자, 암호는 12~256자입니다.");
  const salt = randomBytes(16).toString("hex");
  return {
    name,
    center,
    role: validated,
    salt,
    password: derive(password, salt).toString("hex"),
    seed: randomBytes(20).toString("hex"),
    last: -1,
  };
}
export function matches(user, password) {
  return (
    typeof password === "string" &&
    password.length <= 256 &&
    timingSafeEqual(
      derive(password, user.salt),
      Buffer.from(user.password, "hex"),
    )
  );
}
export function totp(seed, step = Math.floor(Date.now() / 30000)) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", Buffer.from(seed, "hex"))
    .update(counter)
    .digest();
  return String(
    (mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}
export function base32(hex) {
  const bits = [...Buffer.from(hex, "hex")]
    .map((x) => x.toString(2).padStart(8, "0"))
    .join("");
  return bits
    .match(/.{5}/g)
    .map((b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[parseInt(b, 2)])
    .join("");
}

export function vault(file, key) {
  if (!/^[a-f0-9]{64}$/i.test(key || ""))
    throw Error("DAY_KEY에 32바이트 무작위 키를 16진수로 지정하세요.");
  const secret = Buffer.from(key, "hex");
  function seal(scope, value) {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", secret, iv);
    cipher.setAAD(Buffer.from(scope));
    const data = Buffer.concat([
      cipher.update(JSON.stringify(value), "utf8"),
      cipher.final(),
    ]);
    return (
      "v2." + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")
    );
  }
  function open(scope, value) {
    if (!value.startsWith("v2."))
      throw Error("이전 DB입니다. 별도 백업 후 migrate를 실행하세요.");
    const b = Buffer.from(value.slice(3), "base64");
    const cipher = createDecipheriv("aes-256-gcm", secret, b.subarray(0, 12));
    cipher.setAAD(Buffer.from(scope));
    cipher.setAuthTag(b.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([cipher.update(b.subarray(28)), cipher.final()]).toString(),
    );
  }
  const bankScope = (center, worker, id) =>
    JSON.stringify(["pay-account", center, worker, id]);
  function lockBank(center, worker, id, details) {
    return seal(bankScope(center, worker, id), details);
  }
  function openBank(center, w) {
    const row = w.payAccount;
    // Accounts are sealed under the center that registered them.
    const value = open(
      bankScope(row.center ?? center, w.id, row.id),
      row.cipher,
    );
    if (value.bank !== row.bank || value.account.slice(-4) !== row.last)
      throw Error("급여 계좌 검증 실패");
    return value;
  }
  // Resident registration numbers are sealed apart from the rest of the state
  // and bound to the worker, so a copied value cannot be opened elsewhere.
  const residentScope = (worker, id) =>
    JSON.stringify(["resident", worker, id]);
  function lockResident(worker, id, number) {
    return seal(residentScope(worker, id), number);
  }
  function openResident(w) {
    const number = open(residentScope(w.id, w.resident.id), w.resident.cipher);
    if (number.slice(0, 6) !== w.resident.shown.slice(0, 6))
      throw Error("주민등록번호 검증 실패");
    return number;
  }
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS state(k INTEGER PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS accounts(name TEXT PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS papers(id TEXT PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,body TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS lock_document_update BEFORE UPDATE ON documents BEGIN SELECT RAISE(ABORT,'immutable document'); END;
 CREATE TRIGGER IF NOT EXISTS lock_document_delete BEFORE DELETE ON documents BEGIN SELECT RAISE(ABORT,'immutable document'); END;
 CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,body TEXT NOT NULL)`);
  const raw = () => db.prepare("SELECT body FROM state WHERE k=1").get()?.body;
  const save = (d) =>
    db
      .prepare("INSERT OR REPLACE INTO state VALUES(1,?)")
      .run(seal("state", packWorkers(d)));
  if (!raw()) save({ centers: [], jobs: [] });
  const read = () => unpackWorkers(open("state", raw()));
  // Login and security settings live in their own row so a business save cannot revert them.
  const settings = () => {
    const row = db.prepare("SELECT body FROM state WHERE k=2").get()?.body;
    return row ? open("settings", row) : {};
  };
  const saveSettings = (next) =>
    db
      .prepare("INSERT OR REPLACE INTO state VALUES(2,?)")
      .run(seal("settings", next));
  function migrate() {
    const old = JSON.parse(raw());
    for (const c of old.centers) {
      delete c.pin;
      delete c.device;
      delete c.seen;
      for (const s of c.shifts)
        for (const a of s.people) if (a.status === "요청") a.status = "만료";
      for (const w of c.workers || []) {
        delete w.link;
        delete w.session;
        delete w.otp;
      }
    }
    for (const j of old.jobs) {
      j.body = "";
      if (j.status === "queued") j.status = "cancelled";
    }
    save(old);
    db.exec("VACUUM");
  }
  function audit(actor, event, center = null, target = null) {
    db.prepare("INSERT INTO audit(body) VALUES(?)").run(
      seal("audit", {
        time: new Date().toISOString(),
        actor,
        event,
        center,
        target,
      }),
    );
  }
  function user(name) {
    const row = db.prepare("SELECT body FROM accounts WHERE name=?").get(name);
    if (!row) return;
    const u = open("user:" + name, row.body);
    Object.defineProperty(u, "original", { value: row.body });
    return u;
  }
  function add(u, actor = u.name) {
    roleOf(u);
    if (u.center && !read().centers.some((c) => c.id === u.center))
      throw Error("센터 ID를 확인하세요.");
    db.prepare("INSERT INTO accounts VALUES(?,?)").run(
      u.name,
      seal("user:" + u.name, u),
    );
    audit(actor, "account-added", u.center, { name: u.name, role: roleOf(u) });
  }
  function login(u, code) {
    if (u.disabled) return false;
    const step = Math.floor(Date.now() / 30000);
    const used = [step, step - 1, step + 1].find(
      (n) => n > u.last && totp(u.seed, n) === code,
    );
    if (!used) return false;
    u.last = used;
    return (
      db
        .prepare("UPDATE accounts SET body=? WHERE name=? AND body=?")
        .run(seal("user:" + u.name, u), u.name, u.original).changes === 1
    );
  }
  // Register an authenticator on one's own account without ending the session.
  function enroll(u, seed, code) {
    const step = Math.floor(Date.now() / 30000);
    const used = [step, step - 1, step + 1].find((n) => totp(seed, n) === code);
    if (used === undefined) return false;
    const next = { ...u, seed, last: used, noOtp: false };
    const ok =
      db
        .prepare("UPDATE accounts SET body=? WHERE name=? AND body=?")
        .run(seal("user:" + u.name, next), u.name, u.original).changes === 1;
    if (ok) audit(u.name, "otp-enrolled", u.center, { name: u.name });
    return ok;
  }
  function change(u, patch, actor, event) {
    const next = { ...u, ...patch, revision: (u.revision || 0) + 1 };
    roleOf(next);
    if (next.center && !read().centers.some((c) => c.id === next.center))
      throw Error("센터를 확인하세요.");
    db.exec("BEGIN IMMEDIATE");
    try {
      if (
        db
          .prepare("UPDATE accounts SET body=? WHERE name=? AND body=?")
          .run(seal("user:" + u.name, next), u.name, u.original).changes !== 1
      )
        throw Error("계정 변경 충돌. 다시 시도하세요.");
      audit(actor, event, next.center, {
        name: u.name,
        role: roleOf(next),
        previous: roleOf(u),
        previousCenter: u.center,
      });
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function setRole(name, role) {
    const u = user(name);
    if (!u?.center || !role) throw Error("센터 계정과 직무를 지정하세요.");
    change(u, { role }, name, "role-changed");
  }
  function accounts() {
    return db
      .prepare("SELECT name FROM accounts ORDER BY name")
      .all()
      .map(({ name }) => {
        const u = user(name);
        return {
          name,
          role: roleOf(u),
          center: u.center,
          disabled: !!u.disabled,
          otp: !u.noOtp,
          revision: u.revision || 0,
        };
      });
  }
  function remove(name, actor = name) {
    db.prepare("DELETE FROM accounts WHERE name=?").run(name);
    audit(actor, "account-removed", null, { name });
  }
  const logs = (limit = 100) =>
    db
      .prepare("SELECT id,body FROM audit ORDER BY id DESC LIMIT ?")
      .all(limit)
      .map((row) => ({ ...open("audit", row.body), id: row.id }));
  function savePaper(center, pages, slots) {
    const data = { center, pages, slots };
    const id = sha256(JSON.stringify(data));
    db.prepare("INSERT OR IGNORE INTO papers VALUES(?,?)").run(
      id,
      seal("paper:" + id, data),
    );
    return { id, center, count: pages.length, slots };
  }
  function paper(layout, source = db) {
    const row = source
      .prepare("SELECT body FROM papers WHERE id=?")
      .get(layout.id);
    if (!row) throw Error("계약 양식 파일이 없습니다.");
    const data = open("paper:" + layout.id, row.body);
    if (
      data.center !== layout.center ||
      sha256(JSON.stringify(data)) !== layout.id ||
      JSON.stringify(data.slots) !== JSON.stringify(layout.slots) ||
      data.pages.length !== layout.count
    )
      throw Error("계약 양식 검증 실패");
    return data.pages;
  }
  function document(doc, source = db) {
    const row = source
      .prepare("SELECT body FROM documents WHERE id=?")
      .get(doc.id);
    if (!row || sha256(doc.text) !== doc.digest)
      throw Error("계약서 본문 검증 실패");
    const record = open("pdf:" + doc.id, row.body);
    const bytes = Buffer.from(record.pdf, "base64");
    if (record.digest !== doc.digest || sha256(bytes) !== doc.pdfHash)
      throw Error("계약서 원본 검증 실패");
    return bytes;
  }
  function commitDocument(d, c, w, doc, bytes) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT INTO documents(id,body) VALUES(?,?)").run(
        doc.id,
        seal("pdf:" + doc.id, {
          digest: doc.digest,
          pdf: bytes.toString("base64"),
        }),
      );
      save(d);
      audit(w.id, "sign", c.id, doc.id);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  async function snapshot(parent) {
    read();
    const dir = mkdtempSync(join(parent, "day-"));
    const path = join(dir, "incomplete.db");
    await backup(db, path);
    verify(path);
    const output = join(dir, "day.db");
    renameSync(path, output);
    return output;
  }
  function verify(path) {
    const copy = new DatabaseSync(path, { readOnly: true });
    try {
      if (copy.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
        throw Error("백업 검사 실패");
      const snapshotState = unpackWorkers(
        open(
          "state",
          copy.prepare("SELECT body FROM state WHERE k=1").get().body,
        ),
      );
      for (const c of snapshotState.centers)
        for (const w of c.workers) {
          if (w.payAccount) openBank(c.id, w);
          if (w.resident) openResident(w);
        }
      const seen = new Set();
      for (const c of snapshotState.centers)
        for (const { layout } of [
          ...(c.contractForms || []),
          ...c.shifts,
          ...(c.presets || []).map((p) => p.terms),
        ]) {
          if (layout && !seen.has(layout.id)) {
            paper(layout, copy);
            seen.add(layout.id);
          }
        }
      for (const c of snapshotState.centers)
        for (const s of c.shifts)
          for (const a of s.people)
            for (const doc of [...(a.previous || []), a.contract])
              if (doc?.id) document(doc, copy);
      for (const row of copy
        .prepare("SELECT name,body FROM accounts")
        .iterate())
        open("user:" + row.name, row.body);
      for (const row of copy.prepare("SELECT body FROM audit").iterate())
        open("audit", row.body);
    } finally {
      copy.close();
    }
  }
  function quarantine() {
    const d = read();
    delete d.sms;
    for (const c of d.centers) {
      disconnect(c);
      c.paused = "백업 복구 후 확인 필요";
      for (const w of c.workers) delete w.links;
      for (const s of c.shifts) {
        delete s.notifyAt;
        for (const a of s.people) if (a.status === "요청") a.status = "만료";
      }
    }
    for (const j of d.jobs) {
      j.body = "";
      if (j.status === "sending") j.status = "unknown";
      else if (["queued", "failed"].includes(j.status)) j.status = "cancelled";
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec("DELETE FROM accounts");
      save(d);
      audit("system", "restore");
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return {
    verify,
    lockBank,
    openBank,
    lockResident,
    openResident,
    quarantine,
    read,
    save,
    settings,
    saveSettings,
    add,
    user,
    login,
    enroll,
    setRole,
    accounts,
    change,
    recover: (source, parent) => restore(source, parent, key),
    remove,
    audit,
    logs,
    migrate,
    document,
    savePaper,
    paper,
    commitDocument,
    snapshot,
    close: () => db.close(),
  };
}
export async function restore(source, parent, key) {
  process.umask(0o077);
  const dir = mkdtempSync(join(parent, "restore-"));
  const path = join(dir, "incomplete.db");
  const input = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(input, path);
  } finally {
    input.close();
  }
  const verifier = vault(":memory:", key);
  try {
    verifier.verify(path);
  } finally {
    verifier.close();
  }
  const target = vault(path, key);
  try {
    target.quarantine();
    target.verify(path);
  } finally {
    target.close();
  }
  const output = join(dir, "day.db");
  renameSync(path, output);
  return output;
}
export function localVault() {
  process.umask(0o077);
  const dir = process.env.DAY_DATA || "data";
  mkdirSync(dir, { recursive: true });
  return vault(join(dir, "day.db"), process.env.DAY_KEY);
}
if (import.meta.main) {
  const [op, name, center, role] = process.argv.slice(2);
  if (op === "restore") {
    console.log(await restore(name, center, process.env.DAY_KEY));
  } else {
    if (
      op === "backup" &&
      !existsSync(join(process.env.DAY_DATA || "data", "day.db"))
    )
      throw Error("원본 DB가 없습니다.");
    const store = localVault();
    if (op === "migrate") store.migrate();
    else {
      const d = store.read();
      if (op === "backup" && name) console.log(await store.snapshot(name));
      else if (op === "centers")
        console.table(d.centers.map(({ id, name }) => ({ id, name })));
      else if (op === "audit") console.table(store.logs());
      else if (op === "role") store.setRole(name, center);
      else if (op === "remove") store.remove(name);
      else if (op === "add" && (center === "owner" || center?.length === 48)) {
        if (!process.stdout.isTTY)
          throw Error("인증 키 등록에는 개인 터미널이 필요합니다.");
        const u = account(
          name,
          process.env.NEW_PASSWORD,
          center === "owner" ? null : center,
          role,
        );
        store.add(u);
        console.log(
          "인증 앱 등록 키 (비공개, SHA1, 30초, 6자리)",
          base32(u.seed),
        );
      } else
        throw Error(
          "add NAME owner|CENTER_ID [ROLE] / role NAME ROLE / remove NAME / centers / audit / migrate",
        );
    }
    store.close();
  }
}
