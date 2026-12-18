import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { update } from "./duckdns.js";
const token = randomUUID();
const domain = "daycenter-example.duckdns.org";
let calls = 0;
async function mock(url, options) {
  calls++;
  assert.equal(url.origin, "https://www.duckdns.org");
  assert.equal(url.pathname, "/update");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    domains: "daycenter-example",
    token,
    ip: "",
  });
  assert.equal(options.redirect, "error");
  return new Response("OK\n");
}
await update(domain, token, mock);
for (const name of [
  "",
  "duckdns.org",
  domain + ".invalid",
  "a.b.duckdns.org",
  domain + "/path",
])
  await assert.rejects(update(name, token, mock));
await assert.rejects(update(domain, "", mock));
assert.equal(calls, 1);
for (const result of [new Response("KO"), new Response("OK", { status: 503 })])
  await assert.rejects(update(domain, token, async () => result));
console.log("DuckDNS 모의 갱신 및 잘못된 응답 차단 통과");
