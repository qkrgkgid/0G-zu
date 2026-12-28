import { randomBytes } from "node:crypto";
import { readdirSync, lstatSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { z } from "zod";
import { account, base32, matches, totp } from "./security.js";
import { sha256 } from "./contracts.js";
import { roleOf } from "./access.js";

const role = z.enum(["manager", "dispatch", "field", "payroll"]);
const inviteRole = z.enum(["owner", "manager", "dispatch", "field", "payroll"]);
const username = z.string().regex(/^[a-zA-Z0-9_-]{3,40}$/);
const password = z.string().min(12).max(256);
const requireOk = (ok, msg) => {
  if (!ok) throw Error(msg);
};
const token = () => randomBytes(24).toString("hex");
const warnings = new Set([
  "login-failed",
  "denied",
  "shift-denied",
  "export-denied",
  "reauth-failed",
  "backup-failed",
  "paused",
  "otp-disabled",
]);
// Second factor at admin login. Absent means required.
export const otpRequired = (store) => store.settings().otp !== false;
const snapshotId = /^day-[A-Za-z0-9]{6}$/;
function backups(dir) {
  if (!dir) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((x) => x.isDirectory() && snapshotId.test(x.name))
    .flatMap((x) => {
      const info = lstatSync(join(dir, x.name, "day.db"), {
        throwIfNoEntry: false,
      });
      return info?.isFile()
        ? [{ id: x.name, at: info.mtimeMs, size: info.size }]
        : [];
    })
    .sort((a, b) => b.at - a.at);
}

export function mountSecurity(
  app,
  { store, sessions, limit, backupDir, cookieName, cookie },
) {
  const invitations = new Map();
  let busy = false;
  const { audit } = store;
  function prune() {
    for (const [key, x] of invitations) {
      const issuer = store.user(x.by);
      if (
        x.expires <= Date.now() ||
        !issuer ||
        issuer.disabled ||
        issuer.salt !== x.salt ||
        issuer.revision !== x.revision ||
        roleOf(issuer) !== "owner" ||
        // An invitation creates a new account; a reset replaces an existing one.
        !!store.user(x.name) !== !!x.reset
      )
        invitations.delete(key);
    }
  }
  function reauth(req, res) {
    limit("reauth:" + req.user.name, 8);
    if (matches(req.user, req.body.password)) return true;
    audit(req.user.name, "reauth-failed", req.user.center);
    res.status(403).json({ error: "현재 비밀번호를 확인하세요." });
    return false;
  }
  function disconnect(name) {
    for (const [key, x] of sessions) if (x.name === name) sessions.delete(key);
  }
  // Redeem a short-lived invitation once. A separate handle binds the OTP setup.
  app.post("/register/:step", (req, res) => {
    limit("register:" + req.ip, 12);
    prune();
    const key = sha256(z.string().length(48).parse(req.body.token));
    const x = invitations.get(key);
    requireOk(
      x && x.step === req.params.step,
      "초대가 만료되었거나 유효하지 않습니다.",
    );
    if (x.step === "start") {
      invitations.delete(key);
      const handle = token();
      x.step = "finish";
      // With 2-step login off, registration sets only the password.
      x.otp = otpRequired(store);
      x.seed = x.otp ? randomBytes(20).toString("hex") : null;
      x.tries = 0;
      invitations.set(sha256(handle), x);
      return res.json({
        token: handle,
        name: x.name,
        ...(x.otp ? { secret: base32(x.seed) } : {}),
        otp: x.otp,
        expires: x.expires,
        reset: !!x.reset,
      });
    }
    if (x.otp !== otpRequired(store)) {
      invitations.delete(key);
      throw Error(
        "로그인 방식이 바뀌었습니다. 새 코드를 받아 다시 등록하세요.",
      );
    }
    const step = Math.floor(Date.now() / 30000);
    if (x.otp && totp(x.seed, step) !== req.body.code) {
      if (++x.tries >= 5) invitations.delete(key);
      audit(x.name, "login-failed", x.center);
      throw Error("인증 앱의 현재 번호를 확인하세요.");
    }
    const u = account(x.name, password.parse(req.body.next), x.center, x.role);
    if (x.otp) {
      u.seed = x.seed;
      u.last = step;
    } else u.noOtp = true;
    if (x.reset) {
      // New password (and authenticator); the revision change ends old sessions.
      const target = store.user(x.name);
      requireOk(target, "계정이 삭제되었습니다.");
      store.change(
        target,
        {
          salt: u.salt,
          password: u.password,
          ...(x.otp ? { seed: u.seed, last: u.last, noOtp: false } : {}),
        },
        x.by,
        "account-reset",
      );
      disconnect(x.name);
    } else store.add(u, x.by);
    invitations.delete(key);
    res.json({});
  });

  app.post("/admin/password", (req, res) => {
    if (!reauth(req, res)) return;
    const u = req.user;
    requireOk(
      req.body.next !== req.body.password,
      "다른 비밀번호를 사용하세요.",
    );
    const next = account(
      u.name,
      password.parse(req.body.next),
      u.center,
      roleOf(u),
    );
    store.change(
      u,
      { password: next.password, salt: next.salt },
      u.name,
      "password-changed",
    );
    disconnect(u.name);
    res.clearCookie(cookieName, cookie).json({});
  });

  app.get("/admin/security", (req, res) => {
    prune();
    const now = Date.now();
    const accounts = store.accounts();
    for (const x of sessions.values()) {
      const u = accounts.find((u) => u.name === x.name);
      if (u && !u.disabled && x.idle > now && u.revision === (x.revision || 0))
        u.until = x.idle;
    }
    const events = activity();
    const { files, unavailable, stale } = backupStatus();
    res.json({
      accounts,
      events,
      pending: [...invitations.values()].map(
        ({ name, center, role, expires }) => ({ name, center, role, expires }),
      ),
      configured: !!backupDir,
      unavailable,
      stale,
      files: files.slice(0, 20),
      busy,
      otp: otpRequired(store),
      otpChanged: store.settings().otpChanged || null,
    });
  });

  app.post("/admin/control", async (req, res) => {
    if (!reauth(req, res)) return;
    const actor = req.user.name,
      b = req.body;
    prune();
    if (b.action === "review-alerts") {
      const ids = z
        .array(z.number().int().positive())
        .min(1)
        .max(200)
        .parse(b.ids);
      const pending = activity().filter((x) => x.alert && !x.reviewed);
      const selected = new Set(ids);
      requireOk(
        pending.filter((x) => selected.has(x.id)).length === ids.length,
        "확인 대상이 변경되었습니다. 목록을 새로고침하세요.",
      );
      audit(actor, "review-alerts", null, { ids });
      return res.json({});
    }
    if (["snapshot", "verify", "recover"].includes(b.action)) {
      requireOk(backupDir && !busy, "백업 경로나 진행 중인 작업을 확인하세요.");
      limit("backup", 5);
      busy = true;
      try {
        let output;
        if (b.action === "snapshot")
          output = basename(dirname(await store.snapshot(backupDir)));
        else {
          requireOk(
            backups(backupDir).some((x) => x.id === b.id),
            "백업 목록을 확인하세요.",
          );
          const path = join(backupDir, b.id, "day.db");
          if (b.action === "verify") {
            store.verify(path);
            output = b.id;
          } else
            output = basename(dirname(await store.recover(path, backupDir)));
        }
        audit(actor, b.action, null, output);
        return res.json({ output });
      } catch {
        audit(actor, "backup-failed");
        throw Error("백업 경로, 권한과 데이터 무결성을 확인하세요.");
      } finally {
        busy = false;
      }
    }
    if (b.action === "login-policy") {
      requireOk(
        roleOf(req.user) === "owner",
        "총괄 관리자만 변경할 수 있습니다.",
      );
      const otp = z.boolean().parse(b.otp);
      requireOk(otp !== otpRequired(store), "이미 변경된 상태입니다.");
      // Turning the second factor off needs the current code as well as the password.
      // Either way the owner proves a working authenticator. One who joined
      // while it was off registers a new key here, so turning it on cannot lock them out.
      const enrolling = otp && req.user.noOtp;
      const proven = enrolling
        ? store.enroll(
            req.user,
            z
              .string()
              .regex(/^[0-9a-f]{40}$/)
              .parse(b.seed),
            b.code,
          )
        : store.login(req.user, b.code);
      if (!proven) {
        audit(actor, "reauth-failed", req.user.center);
        throw Error("인증 앱의 현재 6자리 번호를 확인하세요.");
      }
      store.saveSettings({
        ...store.settings(),
        otp,
        otpChanged: { by: actor, at: Date.now() },
      });
      audit(actor, otp ? "otp-enabled" : "otp-disabled");
      return res.json({});
    }
    const name = username.parse(b.name);
    if (b.action === "invite") {
      requireOk(
        !store.user(name) &&
          ![...invitations.values()].some((x) => x.name === name),
        "이미 등록했거나 초대 중인 계정입니다.",
      );
      const kind = inviteRole.parse(b.role);
      const center =
        kind === "owner"
          ? null
          : store.read().centers.find((c) => c.id === b.center);
      requireOk(
        kind === "owner" ? !b.center : center,
        kind === "owner"
          ? "총괄 관리자는 센터를 지정하지 않습니다."
          : "센터를 확인하세요.",
      );
      const code = token(),
        expires = Date.now() + 900000;
      invitations.set(sha256(code), {
        name,
        center: center?.id ?? null,
        role: kind,
        by: actor,
        salt: req.user.salt,
        revision: req.user.revision,
        expires,
        step: "start",
      });
      audit(actor, "invited", center?.id ?? null, { name, role: kind });
      return res.json({ code, expires });
    }
    if (b.action === "withdraw") {
      const item = [...invitations.entries()].find(
        ([, x]) => x.name === name && x.expires === b.expires,
      );
      requireOk(item, "초대 내역이 변경되었습니다.");
      invitations.delete(item[0]);
      audit(actor, "invite-cancelled", item[1].center, { name });
      return res.json({});
    }
    const target = store.user(name);
    requireOk(
      target && target.name !== actor && (target.revision || 0) === b.revision,
      "계정 상태를 다시 확인하세요.",
    );
    const otherOwners = () =>
      store
        .accounts()
        .filter(
          (u) => roleOf(u) === "owner" && !u.disabled && u.name !== target.name,
        ).length;
    if (b.action === "revoke") {
      store.change(target, {}, actor, "session-revoked");
    } else if (b.action === "remove") {
      requireOk(b.confirm === name, "삭제할 계정명을 정확히 입력하세요.");
      requireOk(
        roleOf(target) !== "owner" || otherOwners() > 0,
        "마지막 총괄 관리자는 삭제할 수 없습니다.",
      );
      for (const [k, x] of invitations)
        if (x.name === name) invitations.delete(k);
      store.remove(name, actor);
    } else if (b.action === "reset") {
      for (const [k, x] of invitations)
        if (x.name === name) invitations.delete(k);
      const code = token(),
        expires = Date.now() + 900000;
      invitations.set(sha256(code), {
        name,
        center: target.center ?? null,
        role: roleOf(target),
        reset: true,
        by: actor,
        salt: req.user.salt,
        revision: req.user.revision,
        expires,
        step: "start",
      });
      audit(actor, "reset-issued", target.center ?? null, { name });
      return res.json({ code, expires, reset: true });
    } else if (b.action === "disable" || b.action === "enable") {
      const disabled = b.action === "disable";
      requireOk(!!target.disabled !== disabled, "이미 변경된 상태입니다.");
      requireOk(
        !disabled || roleOf(target) !== "owner" || otherOwners() > 0,
        "마지막 총괄 관리자는 사용 중지할 수 없습니다.",
      );
      store.change(
        target,
        { disabled },
        actor,
        disabled ? "disabled" : "enabled",
      );
    } else {
      requireOk(
        target.center,
        "총괄 관리자의 센터와 직무는 지정하지 않습니다.",
      );
      if (b.action === "assign")
        store.change(
          target,
          {
            center: z.string().min(1).parse(b.center),
            role: role.parse(b.role),
          },
          actor,
          "role-changed",
        );
      else throw Error("지원하지 않는 작업입니다.");
    }
    disconnect(name);
    res.json({});
  });
  function activity() {
    const now = Date.now();
    const rows = store.logs(200);
    // Reviews follow their source records, so both are visible while the source is in this window.
    const reviews = new Map();
    for (const row of rows) {
      if (row.event === "review-alerts")
        for (const id of row.target.ids)
          reviews.set(id, { actor: row.actor, time: row.time });
    }
    return rows.map(({ id, time, event, actor, center, target }) => ({
      id,
      reviewed: reviews.get(id),
      time,
      event,
      actor:
        typeof actor === "string" && actor.length === 48 ? "근로자" : actor,
      center,
      subject:
        typeof target === "object" && target?.name
          ? target.name
          : typeof target === "string" &&
              [
                "profile-view",
                "card-view",
                "verifyIdentity",
                "saveBank",
                "removeBank",
                "saveResident",
                "removeResident",
                "revealResident",
                "editWorker",
                "profile",
                "document",
                "purge",
              ].includes(event)
            ? target.slice(-8)
            : undefined,
      alert: warnings.has(event) && Date.parse(time) > now - 86400000,
    }));
  }
  function backupStatus() {
    const now = Date.now();
    let files = [],
      unavailable = false;
    try {
      files = backups(backupDir);
    } catch {
      unavailable = true;
    }
    const stale =
      !!backupDir &&
      !unavailable &&
      (!files.length || now - files[0].at > 36 * 3600000);
    return { files, unavailable, stale };
  }
  return function summary() {
    const pending = activity().filter((x) => x.alert && !x.reviewed);
    const { files, unavailable, stale } = backupStatus();
    return {
      pending: pending.length,
      failures: pending.filter((x) => x.event === "login-failed").length,
      backup: !backupDir
        ? "off"
        : unavailable
          ? "error"
          : stale
            ? "stale"
            : "recent",
      lastBackup: files[0]?.at,
      otp: otpRequired(store),
    };
  };
}
