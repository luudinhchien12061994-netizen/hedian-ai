// Capture 8 high-resolution V9.2 screenshots (1440x900 @ 1.5x) for docs/screenshots/*.png
// Runs strictly against Qianyu cap=0 and aborts any paid Qianyu POST.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const require = createRequire("C:/Users/33571/.t3/scratch/2026-12-07-21972853/sprint/v8-final/source/apps/api/package.json");
const { chromium } = require("playwright-core");

const BASE = process.env.SHOT_BASE || "http://127.0.0.1:3048";
const REPO = "C:/Users/33571/.t3/scratch/2026-12-07-21972853/sprint/v8-final/source";
const OUT_DIR = resolve(REPO, "docs/screenshots");
mkdirSync(OUT_DIR, { recursive: true });

const qBefore = (await (await fetch(`${BASE}/api/v1/health/quota`)).json()).providers.qianyu;
if (qBefore.limit !== 0) throw new Error(`Refusing to capture shots unless Qianyu cap=0 (got ${qBefore.limit})`);

const browser = await chromium.launch({
  headless: true,
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"],
});

try {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1.5,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  await page.route(/qianyu|personal-map/i, (r) => (r.request().method() === "GET" ? r.continue() : r.abort()));

  const settle = () =>
    page.waitForFunction(
      () => /可选地点（\d+）|推荐地点（\d+）|已定地点|暂无全员同时满足|都不能让每个人满足/.test(document.body.innerText),
      null,
      { timeout: 90000 },
    );

  // 1. 01-v92-hero-3d.png: V9.2 3D Hero + Beijing Detour Trial
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.locator('[data-story-cta="demo"]').waitFor({ timeout: 25000 });
  await page.locator(".hd-city.is-ready canvas").waitFor({ timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(1800);
  await page.screenshot({ path: resolve(OUT_DIR, "01-v92-hero-3d.png") });
  console.log("Captured 01-v92-hero-3d.png");

  // 2. 02-v92-chengdu-consent.png: Chengdu Original-Venue Detour Conflict & Decline Block
  await page.locator('[data-story-cta="chengdu"]').click();
  const tea = page.getByTestId("chengdu-case");
  await tea.waitFor({ state: "visible", timeout: 15000 });
  await tea.getByRole("button", { name: "13 分钟" }).click();
  await tea.getByText("模拟阿陈拒绝").click();
  await tea.getByText(/房主不能定案/).waitFor({ timeout: 10000 });
  await tea.scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  await page.screenshot({ path: resolve(OUT_DIR, "02-v92-chengdu-consent.png") });
  console.log("Captured 02-v92-chengdu-consent.png");

  // Enter real studio workspace and launch Beijing 4-person preset
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await page.locator('[data-tour="presets"] button', { hasText: "北京 · 4人" }).first().waitFor({ state: "visible", timeout: 20000 });
  await page.locator('[data-tour="presets"] button', { hasText: "北京 · 4人" }).first().click();
  await settle();
  await page.waitForTimeout(3000);

  // 3. 03-v92-beijing-3d-sandbox.png: Beijing 4-person light-paper 3D sandbox + Qianyu isochrone + 3-way comparison
  await page.screenshot({ path: resolve(OUT_DIR, "03-v92-beijing-3d-sandbox.png") });
  console.log("Captured 03-v92-beijing-3d-sandbox.png");

  // 4. 04-v92-evidence-ledger.png: Deterministic J-score Evidence Ledger (Weather 8% + Qianyu 7% active!)
  const ledger = page.getByText(/可复算数值账单|公平前沿/).first();
  if (await ledger.count()) {
    await ledger.scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
  }
  await page.screenshot({ path: resolve(OUT_DIR, "04-v92-evidence-ledger.png") });
  console.log("Captured 04-v92-evidence-ledger.png");

  // 5. 05-v92-family-care.png: Weekend Family Care Comparison Card
  await page.locator('[data-tour="presets"] button[title*="家宴"]').first().click();
  await settle();
  await page.waitForTimeout(2200);
  const careCard = page.getByText(/关怀出行对照/).first();
  if (await careCard.count()) await careCard.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: resolve(OUT_DIR, "05-v92-family-care.png") });
  console.log("Captured 05-v92-family-care.png");

  // 6. 06-v92-team-report.png: 8-Person Corporate Team Fairness Report (PDF-ready)
  await page.locator('[data-tour="presets"] button[title*="团建"]').first().click();
  await settle();
  await page.waitForTimeout(2000);
  const reportBtn = page.getByRole("button", { name: /生成出行公平报告/ }).first();
  await reportBtn.scrollIntoViewIfNeeded();
  await reportBtn.click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: resolve(OUT_DIR, "06-v92-team-report.png") });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  console.log("Captured 06-v92-team-report.png");

  // 7. 07-v92-shenzhen-hexie.png: Shenzhen Dual-Career Commute + 15-Min Living Circle
  await page.locator('[data-tour="presets"] button[title*="深圳"]').first().click();
  await settle();
  await page.waitForTimeout(2400);
  await page.screenshot({ path: resolve(OUT_DIR, "07-v92-shenzhen-hexie.png") });
  console.log("Captured 07-v92-shenzhen-hexie.png");

  // 8. 08-v92-mcp-quota.png: Self-Discovering MCP JSON-RPC 2.0 Playground
  await page.getByRole("button", { name: /更多/ }).first().click();
  await page.waitForTimeout(250);
  await page.getByRole("menuitem", { name: /MCP/i }).first().click();
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: /运行 compare_routes/ }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: resolve(OUT_DIR, "08-v92-mcp-quota.png") });
  await page.keyboard.press("Escape");
  console.log("Captured 08-v92-mcp-quota.png");

  await ctx.close();
} finally {
  await browser.close();
}

const qAfter = (await (await fetch(`${BASE}/api/v1/health/quota`)).json()).providers.qianyu;
if (qAfter.consumed !== qBefore.consumed) {
  throw new Error(`Qianyu spend changed during shot capture: ${qBefore.consumed} -> ${qAfter.consumed}`);
}
console.log(`ALL 8 V9.2 SHOTS DONE. Qianyu unchanged: ${qBefore.consumed} -> ${qAfter.consumed}`);
