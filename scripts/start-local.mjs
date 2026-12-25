import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const port = '3009';
const base = `http://127.0.0.1:${port}`;
const logPath = "data/v9-local.log";

async function probe() {
  const options = { signal: AbortSignal.timeout(2000), redirect: "error" };
  const health = await fetch(base + "/api/v1/health", options);
  const info = await health.json();
  if (!health.ok || info.status !== "ok" || info.db !== "ok" || !info.adapters?.amapLbs) {
    throw new Error(`Port ${port} did not return a healthy Hedian API.`);
  }
  if (!/^9\./.test(String(info.version ?? ''))) throw new Error(`Another Hedian version is running on port ${port}.`);
  const home = await fetch(base + "/", options);
  if (!home.ok || !(await home.text()).includes("<title>合点 AI V9")) {
    throw new Error("Hedian homepage unavailable. Check apps/web/dist.");
  }
}

async function start() {
  try {
    await probe();
    return;
  } catch (err) {
    if (err.cause?.code !== "ECONNREFUSED") throw err;
  }
  if (!existsSync("apps/web/dist/index.html")) {
    throw new Error("Missing web build. Run pnpm --filter @hedian/web build first.");
  }
  mkdirSync("data", { recursive: true });
  const log = openSync(logPath, "a");
  const child = spawn(process.execPath, ["src/server.ts"], {
    cwd: "apps/api",
    env: { ...process.env, HOST: '127.0.0.1', PORT: port, HEDIAN_DB: fileURLToPath(new URL('../data/hedian-v9.db',import.meta.url)) },
    windowsHide: true,
    detached: true,
    stdio: ["ignore", log, log],
  });
  closeSync(log);
  child.unref();
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    await wait(400);
    try {
      await probe();
      return;
    } catch (err) {
      if (child.exitCode !== null || err.cause?.code !== "ECONNREFUSED") throw err;
    }
  }
  throw new Error("Server startup timed out.");
}

try {
  await start();
  console.log("Hedian AI ready at " + base);
} catch (err) {
  console.error(err.message, "See " + logPath);
  process.exitCode = 1;
}
