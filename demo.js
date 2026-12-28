import { activateSurvey } from "./phone.js";
import { reminderEligible } from "./operations.js";
// Separate entry point. Never mount this application inside the production service.
import express from "express";
import { readFileSync } from "node:fs";
import { randomBytes, createHash } from "node:crypto";
import { account, totp, vault } from "./security.js";
import { service } from "./server.js";
import { day } from "./domain.js";
import { settle } from "./payroll.js";

const key = () => randomBytes(24).toString("hex");
const ttl = 60 * 60 * 1000;
function sample() {
  const now = Date.now();
  const links = [];
  const centers = ["한강 물류센터", "솔빛 유통센터"].map((name, index) => {
    const rate = {
      hourly: index ? 13500 : 13000,
      meal: 10000,
      allowance: 0,
      transport: 3000,
      fixed: 0,
      premium: true,
    };
    const workers = (
      index
        ? ["오하늘", "박다솜", "김새봄", "한지호", "윤가람", "심수빈"]
        : [
            "김일터",
            "최가온",
            "이유진",
            "장민준",
            "서지안",
            "임하람",
            "안다온",
            "정유나",
          ]
    ).map((name, i) => ({
      id: key(),
      name,
      phone: "0100000" + String(1000 + index * 100 + i),
      age: "",
      gender: "",
      license: i % 3 === 1 ? "지게차운전기능사" : "",
      memo: "가상 직원",
      profile: {
        skill: i % 4,
        hold: null,
        certificates:
          i % 3 === 1
            ? [{ name: "지게차운전기능사", until: day(i === 1 ? 12 : 90) }]
            : [],
      },
      preference: i % 2 ? "희망" : "미확인",
      links: {},
      days: Object.fromEntries(
        Array.from({ length: 14 }, (_, d) => [
          day(d),
          (i + d) % 5 === 4 ? "주간" : "가능",
        ]),
      ),
    }));
    function shift(date, site, count) {
      return {
        ...rate,
        id: key(),
        date,
        site,
        count,
        operator: "예시 운영사",
        employer: "가상 고용사",
        clauses: {
          place: name + " 1동 정문",
          task: site,
          payday: "근무일 다음 영업일",
          method: "본인 명의 계좌로 이체",
          leave: "주휴일은 요건 충족 시 부여, 그 외 관계 법령에 따름",
          annual: "근로기준법에 따라 부여",
          bonus: "없음",
          employment: "적용",
          accident: "적용",
          health: "미적용 (가상)",
          pension: "미적용 (가상)",
          address: "가상시 예시로 1",
          contact: "02-000-0000",
          representative: "가상 대표",
        },
        signer: "예시 담당자",
        approval: { by: "demo", at: now },
        conditions:
          "체험용 가상 근무 · 정문 집합, 근무 다음 날 계좌 지급. 실제 계약에 사용하지 마세요.",
        start: "09:00",
        end: "18:00",
        breaks: "12:00-13:00",
        holiday: false,
        people: [],
      };
    }
    const today = shift(
      day(),
      index ? "신선 포장" : "입고 검수",
      index ? 4 : 6,
    );
    const next = shift(day(1), "상품 분류", 4);
    today.people = workers.slice(0, index ? 3 : 4).map((w, i) => ({
      id: w.id,
      status: "확정",
      ...(i === 1 ? { checkin: "09:05" } : {}),
    }));
    next.people.push({ id: workers[0].id, status: "요청", until: now + ttl });
    function link(w, scope, title) {
      const token = key();
      w.links[scope] = {
        digest: createHash("sha256").update(token).digest("hex"),
        expires: now + ttl,
      };
      links.push({ title, name: w.name, center: name, token });
    }
    if (!index) {
      link(workers[0], next.id, "내일 출근 요청");
      link(workers[0], today.id, "오늘 출퇴근·계약");
      link(workers[1], "survey", "2주 희망일 조사");
    }
    const shifts = [today, next];
    for (const offset of [1, 3, 7, 14, 21, 30, 45, 60, 90, 120, 150]) {
      const s = shift(day(-offset), "상품 분류", 3);
      s.people = workers.slice(0, 3).map((w, i) => {
        const actual = {
          start: s.start,
          end: i === 2 ? "19:00" : s.end,
          breaks: s.breaks,
        };
        const pay = settle(s, actual);
        return {
          id: w.id,
          status: "확정",
          actual,
          checkin: actual.start,
          pay,
          ...(offset === 1 && i === 0
            ? {}
            : {
                closed: now,
                ...(offset > 1
                  ? {
                      paid: {
                        date: day(1 - offset),
                        amount: pay.net,
                        actor: "demo",
                        at: now,
                      },
                    }
                  : {}),
              }),
        };
      });
      shifts.push(s);
    }
    const billing = Object.fromEntries(
      shifts.slice(2).map((s) => [
        s.id,
        {
          revenue: index ? 490000 : 510000,
          expenses: 30000,
          revision: 1,
          by: "demo",
          at: now,
        },
      ]),
    );
    const clients = [
      {
        name: "예시 운영사",
        id: key(),
        rates: [
          {
            from: day(-180),
            amount: index ? 165000 : 170000,
            by: "demo",
            at: now,
          },
        ],
      },
    ];
    // A reply a worker texted back to the sending phone.
    const inbox = index
      ? []
      : [
          {
            id: key(),
            sms: "1",
            device: "demo",
            worker: workers[2].id,
            phone: workers[2].phone,
            text: "내일은 오후에만 가능해요. 오전 근무는 어렵습니다.",
            at: now - 20 * 60000,
            received: now - 20 * 60000,
          },
        ];
    return { id: key(), name, rate, workers, shifts, billing, clients, inbox };
  });
  return { centers, links };
}

function session(origin) {
  const db = vault(":memory:", randomBytes(32).toString("hex"));
  const { centers, links } = sample();
  db.save({ centers, jobs: [] });
  const password = key();
  const user = account("demo", password);
  db.add(user);
  db.audit("demo", "login-failed");
  const inbox = [];
  // Simulate delivery only inside this isolated database. No SMS provider is connected.
  function read() {
    const d = db.read();
    for (const c of d.centers) {
      c.gateway = { fingerprint: "demo" };
      c.deviceUntil = Date.now() + ttl;
      c.seen = Date.now();
    }
    return d;
  }
  function save(d) {
    for (const j of d.jobs) {
      if (
        j.status !== "queued" ||
        j.sendAt > Date.now() ||
        j.until <= Date.now()
      )
        continue;
      const c = d.centers.find((c) => c.id === j.center);
      if (!c || c.paused) continue;
      if (
        j.until <= Date.now() ||
        (j.kind === "출근 알림" && !reminderEligible(c, j))
      ) {
        j.status = "expired";
        j.body = "";
        continue;
      }
      activateSurvey(c, j);
      const w = c.workers.find((w) => w.phone === j.phone);
      const token = j.body.match(/\/#([a-f0-9]{48})$/)?.[1];
      const code = j.kind === "인증" ? j.body.match(/\d{6}/)?.[0] : undefined;
      inbox.unshift({
        title: j.kind,
        center: c.name,
        name: w?.name,
        token,
        code,
        until: j.until,
      });
      inbox.splice(30);
      j.body = "";
      j.status = "sent";
      j.at = Date.now();
    }
    db.save(d);
  }
  const app = service({ ...db, read, save }, origin);
  return {
    app,
    expires: Date.now() + ttl,
    close: db.close,
    credentials: { name: user.name, password, code: totp(user.seed) },
    state: () => {
      const d = read();
      if (d.jobs.some((j) => j.status === "queued" && j.sendAt <= Date.now()))
        save(d);
      return { links, inbox: inbox.filter((x) => x.until > Date.now()) };
    },
  };
}

export function demo(origin = "http://localhost:3000") {
  const app = express();
  const sessions = new Map();
  const html = readFileSync("index.html", "utf8")
    .replace('<html lang="ko">', '<html lang="ko" data-demo="true">')
    .replace("일터 · 인력 관리", "일터 · 체험판");
  const expire = () => {
    for (const [id, item] of sessions)
      if (item.expires <= Date.now()) {
        sessions.delete(id);
        item.close();
      }
  };
  const timer = setInterval(expire, 60000);
  timer.unref();
  app.locals.cleanup = () => {
    clearInterval(timer);
    for (const s of sessions.values()) s.close();
    sessions.clear();
  };
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
      "Content-Security-Policy":
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'",
    });
    if (
      req.method === "POST" &&
      ((req.headers.origin &&
        origin.startsWith("https:") &&
        req.headers.origin !== origin) ||
        !req.is("application/json") ||
        ["same-site", "cross-site"].includes(req.headers["sec-fetch-site"]))
    )
      return res.sendStatus(403);
    next();
  });
  app.get("/", (_, res) => res.send(html));
  app.use(express.static("public", { index: false }));
  app.use(express.json({ limit: "512kb" }));
  app.use((req, res) => {
    expire();
    const id = req.headers.cookie?.match(
      /(?:^|; *)trial=([a-f0-9]{48})(?:;|$)/,
    )?.[1];
    const current = sessions.get(id);
    if (req.method === "POST" && req.path === "/demo/start") {
      if (!current && sessions.size >= 12)
        return res
          .status(429)
          .json({ error: "체험 인원이 많습니다. 잠시 후 다시 시도하세요." });
      if (current) {
        sessions.delete(id);
        current.close();
      }
      const handle = key(),
        item = session(origin);
      sessions.set(handle, item);
      res.cookie("trial", handle, {
        httpOnly: true,
        secure: origin.startsWith("https:"),
        sameSite: "strict",
        maxAge: ttl,
      });
      // Keep the nested service session out of the browser's production cookie namespace.
      res.cookie = (name, value) => {
        item.cookie = name + "=" + value;
        return res;
      };
      req.url = "/login";
      req.body = item.credentials;
      const result = item.app(req, res);
      delete item.credentials;
      return result;
    }
    if (req.method === "GET" && req.path === "/demo/state")
      return res.json(
        current ? { ...current.state(), expires: current.expires } : {},
      );
    if (!current)
      return res
        .status(401)
        .json({ error: "체험이 종료되었습니다. 다시 시작하세요." });
    if (
      !/^\/(admin|portal)\/[a-zA-Z]+$/.test(req.path) ||
      /^\/admin\/(saveBank|removeBank|saveResident|removeResident|revealResident|manual|pair|block|disconnect|contractZip|saveForm|removeForm|saveTemplate|applyTemplate|export|control|password)$/i.test(
        req.path,
      )
    )
      return res
        .status(403)
        .json({ error: "체험판에서는 이 기능을 사용할 수 없습니다." });
    // Nobody should leave a real person's numbers in a trial.
    if (
      [req.body, ...(Array.isArray(req.body?.rows) ? req.body.rows : [])].some(
        (x) => x?.resident || x?.account,
      )
    )
      return res.status(403).json({
        error: "체험판에는 주민등록번호와 계좌번호를 등록할 수 없습니다.",
      });
    if (req.path === "/admin/logout") {
      sessions.delete(id);
      current.close();
      return res.clearCookie("trial").json({});
    }
    req.headers.cookie = current.cookie || "";
    return current.app(req, res);
  });
  app.use((err, req, res, next) =>
    res.status(400).json({ error: "체험 요청을 처리할 수 없습니다." }),
  );
  return app;
}
if (import.meta.main)
  demo(process.env.TRIAL_ORIGIN).listen(
    Number(process.env.PORT || 3000),
    process.env.HOST || "127.0.0.1",
    () => console.log("일터 체험판 실행 중"),
  );
