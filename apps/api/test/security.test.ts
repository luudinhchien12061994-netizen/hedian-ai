import assert from "node:assert/strict";
import {request} from "node:http";
import {test, type TestContext} from "node:test";
import {ErrorSchema} from "@hedian/contracts";
import {buildServer} from "../src/server.ts";
import {SlidingWindowLimiter} from "../src/security.ts";

async function fixture(t: TestContext, options: Parameters<typeof buildServer>[0] = {}) {
  const {app} = await buildServer({dbPath: ":memory:", http: async () => {
    throw Error("Unexpected upstream request");
  }, ...options});
  t.after(() => app.close());
  return app;
}

const draft = {text: "test", model: false};
test("draft aliases and room commands share an IP limit; local health checks remain available", async t => {
  const app = await fixture(t);
  for (let i = 0; i < 15; i++) {
    const url = i % 2 ? "/api/v1/drafts/parse" : "/api/v1/draft";
    assert.equal((await app.inject({method: "POST", url, payload: draft})).statusCode, 200);
  }
  for (const url of ["/api/v1/draft", "/api/v1/rooms/missing/command", "/api/v1/spatial-computations/missing/assistant"]) {
    const response = await app.inject({method: "POST", url, payload: draft});
    assert.equal(response.statusCode, 429);
    const retry = Number(response.headers["retry-after"]);
    assert.ok(retry > 0 && retry <= 60);
    const {error} = ErrorSchema.parse(response.json());
    assert.equal(error.code, "RATE_LIMITED");
    assert.equal(error.retryable, true);
    assert.ok(error.message);
  }
  assert.equal((await app.inject({method: "POST", url: "/api/v1/draft", payload: draft,
    headers: {"x-forwarded-for": "192.0.2.3"}})).statusCode, 200);
  for (const remoteAddress of ["127.0.0.1", "::1"]) {
    for (let i = 0; i < 241; i++)
      assert.equal((await app.inject({url: "/api/v1/unused", remoteAddress})).statusCode, i < 240 ? 404 : 429);
    assert.equal((await app.inject({url: "/api/v1/health", remoteAddress})).statusCode, 200);
  }
});

test("mutation, computation and Amap limits cover each registered route independently of the fallback", async t => {
  const app = await fixture(t);
  for (const [limit, paths] of [
    [20, ["rooms", "presets/missing/launch", "plaza/cards", "plaza/cards/missing/clone"]],
    [15, ["rooms/missing/spatial-computations", "geo/resolve", "spatial-computations/missing/qianyu-isochrone",
      "spatial-computations/missing/qianyu-profile", "spatial-computations/missing/personal-map"]],
  ] as const) {
    for (let i = 0; i < limit; i++) {
      const res = await app.inject({method: "POST", url: "/api/v1/" + paths[i % paths.length], payload: {}});
      assert.ok([404, 422].includes(res.statusCode));
    }
    for (const path of paths)
      assert.equal((await app.inject({method: "POST", url: "/api/v1/" + path, payload: {}})).statusCode, 429);
  }
  for (let i = 0; i <= 180; i++)
    assert.equal((await app.inject("/_AMapService/invalid")).statusCode, i < 180 ? 404 : 429);
  assert.equal((await app.inject("/api/v1/presets")).statusCode, 200);
});

test("sliding expiry releases individual slots and the IP cap retains active limits", () => {
  const limiter = new SlidingWindowLimiter(2);
  for (let i = 0; i < 15; i++) assert.equal(limiter.retryAfter("a", "llm", i * 1000), 0);
  assert.equal(limiter.retryAfter("b", "llm", 14000), 0);
  assert.equal(limiter.retryAfter("a", "llm", 15000), 45);
  assert.equal(limiter.retryAfter("c", "llm", 15000), 59);
  assert.equal(limiter.retryAfter("a", "llm", 60000), 0);
  assert.equal(limiter.retryAfter("a", "llm", 60000), 1);
  assert.equal(limiter.retryAfter("c", "llm", 74000), 0);
});

test("explicit rate limit opt-out allows a draft burst", async t => {
  const app = await fixture(t, {rateLimitDisabled: true});
  for (let i = 0; i < 16; i++)
    assert.equal((await app.inject({method: "POST", url: "/api/v1/draft", payload: draft})).statusCode, 200);
});

test("Amap validates the raw path and browser origins before calling upstream", async t => {
  const saved = process.env.AMAP_JS_SECURITY_CODE;
  process.env.AMAP_JS_SECURITY_CODE = "fixture";
  t.after(() => {
    if (saved === undefined) delete process.env.AMAP_JS_SECURITY_CODE;
    else process.env.AMAP_JS_SECURITY_CODE = saved;
  });
  let calls = 0;
  const app = await fixture(t, {http: async () => { calls++; return new Response("tile"); }});
  const base = await app.listen({host: "127.0.0.1", port: 0});
  const url = "/_AMapService/v4/map/styles";
  // Send the original path over HTTP. URL-based test clients normalize dot segments.
  for (const suffix of ["v4/a/../map", "v4/%2e%2e/map", "v4/a\\b", "v4/a@b", "v4//map", "v4/a%00"]) {
    const status = await new Promise<number | undefined>((resolve, reject) => {
      request(base, {path: "/_AMapService/" + suffix}, res => {
        res.resume();
        resolve(res.statusCode);
      }).on("error", reject).end();
    });
    assert.equal(status, 404);
  }
  for (const headers of [
    {origin: "https://unrelated.invalid"}, {referer: "https://localhost.invalid/page"},
    {origin: "https://judge.example", referer: "https://unrelated.invalid/page"},
    {"sec-fetch-site": "cross-site"}, {origin: "null"},
  ]) {
    const response = await app.inject({url, headers: {host: "judge.example", "x-forwarded-proto": "https", ...headers}});
    assert.equal(response.statusCode, 403);
  }
  assert.equal(calls, 0);
  for (const protocol of ["http", "https"]) {
    const origin = `${protocol}://judge.example:8443`;
    const response = await app.inject({url, headers: {host: "judge.example:8443", "x-forwarded-proto": protocol,
      origin, referer: origin + "/room", "sec-fetch-site": "same-origin"}});
    assert.equal(response.statusCode, 200);
    assert.equal(response.body, "tile");
  }
  assert.equal(calls, 2);
});

test("security headers protect successful and error responses, including oversized JSON", async t => {
  const app = await fixture(t);
  const large = await app.inject({method: "POST", url: "/api/v1/draft", payload: {text: "x".repeat(65536)}});
  assert.equal(large.statusCode, 413);
  for (const response of [large, await app.inject("/api/v1/health")]) {
    assert.equal(response.headers["x-content-type-options"], "nosniff");
    assert.equal(response.headers["x-frame-options"], "DENY");
    assert.equal(response.headers["referrer-policy"], "strict-origin-when-cross-origin");
    assert.equal(response.headers["permissions-policy"], "camera=(), microphone=(), geolocation=()");
    assert.equal(response.headers["cross-origin-opener-policy"], "same-origin");
    assert.match(String(response.headers["content-security-policy"]), /frame-ancestors 'none'/);
    assert.equal(response.headers["x-powered-by"], undefined);
  }
});

test("room invite and session authentication rejects incorrect tokens of either length", async t => {
  const app = await fixture(t);
  const created = await app.inject({method: "POST", url: "/api/v1/rooms",
    payload: {mode: "heju", title: "Test", creator: {displayName: "Owner"}}});
  assert.equal(created.statusCode, 201);
  const {room, shareToken} = created.json();
  const url = "/api/v1/rooms/" + room.roomId;
  const changeFirst = (s: string) => (s[0] === "x" ? "y" : "x") + s.slice(1);
  for (const token of ["x", changeFirst(shareToken), shareToken]) {
    const joined = await app.inject({method: "POST", url: url + "/join", payload: {displayName: "Guest", shareToken: token}});
    assert.equal(joined.statusCode, token === shareToken ? 201 : 403);
  }
  const {name, value} = created.cookies[0];
  for (const token of ["x", changeFirst(value), value]) {
    const session = await app.inject({url, cookies: {[name]: token}});
    assert.equal(session.statusCode, token === value ? 200 : 401);
  }
});
