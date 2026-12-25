import {timingSafeEqual} from "node:crypto";
import type {FastifyInstance, FastifyRequest} from "fastify";
import {fail} from "./store.ts";

export const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://webapi.amap.com https://*.amap.com https://*.autonavi.com",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://*.amap.com",
    "img-src 'self' data: blob: https://*.amap.com https://*.autonavi.com https://*.is.autonavi.com",
    "connect-src 'self' https://*.amap.com https://*.autonavi.com https://*.is.autonavi.com",
    "font-src 'self' data:", "frame-ancestors 'none'", "base-uri 'self'", "object-src 'none'",
  ].join("; "),
};

export function equalTokenHashes(actual: string, expected: string) {
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

const limits = {llm: 15, mutation: 20, compute: 15, map: 180, suggest: 30, api: 240};
type Tier = keyof typeof limits;
const postTiers = new Map<string, Tier>([
  ["/api/v1/draft", "llm"], ["/api/v1/drafts/parse", "llm"], ["/api/v1/rooms/:roomId/command", "llm"],
  ["/api/v1/spatial-computations/:jobId/assistant", "llm"],
  ["/api/v1/rooms", "mutation"], ["/api/v1/presets/:presetId/launch", "mutation"],
  ["/api/v1/plaza/cards", "mutation"], ["/api/v1/plaza/cards/:cardId/clone", "mutation"],
  ["/api/v1/rooms/:roomId/spatial-computations", "compute"], ["/api/v1/geo/resolve", "compute"], ["/api/v1/geo/venues", "compute"],
  ["/api/v1/spatial-computations/:jobId/personal-map", "compute"],
]);

function requestTier(req: FastifyRequest): Tier | undefined {
  const route = req.routeOptions.url ?? "";
  if (route === "/_AMapService/*") return "map";
  if (req.method === "GET" && route === "/api/v1/health" &&
      ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.ip)) return;
  if(req.method==="GET"&&route==="/api/v1/places/suggest")return "suggest";
  if (req.method === "POST") {
    if (route.startsWith("/api/v1/spatial-computations/:jobId/qianyu-")) return "compute";
    const tier = postTiers.get(route);
    if (tier) return tier;
  }
  if (route.startsWith("/api/") || req.url.startsWith("/api/")) return "api";
}

const windowMs = 60_000;
type Client = {lastAccepted: number; buckets: Partial<Record<Tier, number[]>>};

export class SlidingWindowLimiter {
  private clients = new Map<string, Client>();
  private readonly maxIps: number;
  constructor(maxIps = 4096) { this.maxIps = maxIps; }

  retryAfter(ip: string, tier: Tier, time: number): number {
    const cutoff = time - windowMs;
    // Map order follows the last accepted request. Rejections never prolong a bucket.
    for (const [key, client] of this.clients) {
      if (client.lastAccepted > cutoff) break;
      this.clients.delete(key);
    }
    let client = this.clients.get(ip);
    if (!client) {
      if (this.clients.size >= this.maxIps) {
        const oldest = this.clients.values().next().value!;
        return Math.ceil((oldest.lastAccepted - cutoff) / 1000);
      }
      client = {lastAccepted: time, buckets: {}};
    }
    const hits = client.buckets[tier] ??= [];
    while (hits.length && hits[0] <= cutoff) hits.shift();
    if (hits.length >= limits[tier]) return Math.ceil((hits[0] - cutoff) / 1000);
    hits.push(time);
    client.lastAccepted = time;
    this.clients.delete(ip);
    this.clients.set(ip, client);
    return 0;
  }
}

export function installSecurity(app: FastifyInstance, disabled = false) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.headers(securityHeaders);
    return payload;
  });
  if (disabled) return;
  const limiter = new SlidingWindowLimiter();
  app.addHook("onRequest", async (req, reply) => {
    const tier = requestTier(req);
    if (!tier) return;
    const retry = limiter.retryAfter(req.ip, tier, performance.now());
    if (retry) return reply.code(429).header("Retry-After", retry).send({
      error: {code: "RATE_LIMITED", message: "请求过于频繁，请稍后重试", retryable: true, requestId: req.id},
    });
  });
}

export function mapProxyPath(req: FastifyRequest, publicOrigin?: string) {
  // Inspect the original path before WHATWG URL parsing can normalize dot segments.
  const path = req.url.split("?", 1)[0].slice("/_AMapService".length);
  if (!/^\/(?:v[345]|vdata)\/[A-Za-z0-9_./-]+$/.test(path) || path.includes("..") ||
      path.includes("//") || /[\x00-\x1f\x7f]/.test(path)) {
    fail(404, "NOT_FOUND", "地图资源不存在");
  }
  const allowed = (value: string) => {
    const url = URL.parse(value);
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) return false;
    return url.hostname === "localhost" || url.hostname === "127.0.0.1" ||
      url.origin === URL.parse(`${req.protocol}://${req.headers.host}`)?.origin ||
      (publicOrigin && url.origin === URL.parse(publicOrigin)?.origin);
  };
  const {origin, referer} = req.headers;
  if (req.headers["sec-fetch-site"]?.toString().toLowerCase() === "cross-site" ||
      (origin !== undefined && !allowed(origin)) || (referer !== undefined && !allowed(referer))) {
    fail(403, "ORIGIN_REJECTED", "请求来源不匹配");
  }
  return path;
}
