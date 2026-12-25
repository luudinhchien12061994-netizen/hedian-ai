import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "../apps/api/node_modules/playwright-core/index.mjs";

const BASE = process.env.DEMO_BASE_URL || "http://127.0.0.1:3048";
const output = join(process.cwd(), "dist", "合点AI-V9.2功能演示视频.mp4");
const temp = join(tmpdir(), "hedian-v92-demo");
const raw = join(temp, "walkthrough.webm");
mkdirSync(temp, { recursive: true });
mkdirSync(join(process.cwd(), "dist"), { recursive: true });

export const narration = [
  "合点 AI V9.2 的主张只有一句话：不替最远的人沉默，也不替绕路的人慷慨。在首页北京北城真实路网留档中，拖动五分钟、八分钟、十分钟绕行上限，可选地点会随每个人的边界实时变化，把换店代价明明白白摊在桌面上。",
  "切到成都原店换店演练：群里原提议尚东茶楼，换到望芸阁虽让最远成员缩短一分四十二秒，阿陈却要多骑十二分十二秒。上限设十二分钟时阿陈超出十二秒，系统不拿别人节省去抵扣；调到十三分钟并点击阿陈拒绝后，房主被锁定无法定案。直到小周改乘公交，全组比同期原店省下三十八分零六秒，旧表态自动作废并重新确认。",
  "进入真实工作台打开北京四人混合交通示范局：地铁、驾车、骑行同屏汇合，浅色三维沙盘清晰标注直线中点偏差。右侧依次展示三种选法对比、时间 AA 账单与可复算数值账单——天气百分之八、千舆到访规模百分之七等权重全部展开，前端独立复算对账，百分百确定性可验证。",
  "面对带长辈的周末家宴，引擎会在高德同一次返回的多套公交方案中自动挑出少换乘、出站少走路的方案，并零额外请求生成关怀对照。而在八人企业团建场景，一键即可生成可打印另存 PDF 的团队出行公平报告。",
  "切换到深圳双人合栖模式，同一套空间公平底座反转早高峰通勤方向，在平衡双人通勤极差的同时，用高德步行规划逐项核验周边超市、药房、公园与公交十五分钟生活圈，严守合规边界，绝不虚构房价。",
  "回到北京示范打开周边人气页签，高德千舆提供剔除水域的官方真等时圈交集，以及千舆观测窗口内周边五百米约二十一点五万台到访设备规模与客群结构，全部持久化缓存复用并动态参与计权。",
  "进入带到高德页签，一键导出时间 AA 账单分享海报发群，并支持高德官方专属地图二维码扫码唤端。在武汉两场真实聚餐试用中，十一位参与者已有十人实际到店，其中五人换店局真实触发两位绕路独立成员本人确认接受。",
  "从九阶段透明决策链、五百米网格隐私防反推，到五城实测广场、支持工具自发现的标准 MCP 试跑台与千舆三态防刷积分账本——合点 AI V9.2，不替最远的人沉默，也不替绕路的人慷慨，感谢各位评委观看！"
];
writeFileSync(join(temp, "captions.json"), JSON.stringify(narration, null, 2), "utf8");

const voiceData = JSON.parse(readFileSync(join(temp, "voiceover.json"), "utf8"));
const voiceDurations = voiceData.scenes.map((entry) => entry.durationMs);

const browser = await chromium.launch({
  headless: true,
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  args: ["--autoplay-policy=no-user-gesture-required", "--disable-features=Translate", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  locale: "zh-CN",
  timezoneId: "Asia/Shanghai",
  reducedMotion: "no-preference",
  recordVideo: { dir: temp, size: { width: 1280, height: 800 } },
});
const page = await context.newPage();
page.setDefaultTimeout(45000);

const errors = [];
const sceneStarts = [];
let lastScene = null;
let introVisibleMs = null;
let blockedPaidCount = 0;

page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
page.on("console", (message) => {
  if (message.type() === "error") {
    const txt = message.text();
    if (!/ERR_BLOCKED_BY_CLIENT/i.test(txt)) errors.push(`console: ${txt}`);
  }
});
await page.route(/qianyu|personal-map/i, (route) => {
  if (route.request().method() === "GET") return route.continue();
  blockedPaidCount += 1;
  return route.abort("blockedbyclient");
});

await page.addInitScript(() => {
  const install = () => {
    if (document.getElementById("hd-demo-cursor")) return;
    const style = document.createElement("style");
    style.textContent = `
      #hd-demo-cursor{position:fixed;left:0;top:0;width:16px;height:16px;margin:-8px 0 0 -8px;border:2.5px solid #fff;border-radius:50%;background:#0d9488;box-shadow:0 0 0 3px rgba(13,148,136,.35),0 4px 14px rgba(15,23,42,.35);z-index:999999;pointer-events:none;transform:translate(-120px,-120px);transition:transform 280ms cubic-bezier(.22,1,.36,1)}
      #hd-demo-ripple{position:fixed;left:0;top:0;width:16px;height:16px;margin:-8px;border:2px solid #14b8a6;border-radius:50%;z-index:999998;pointer-events:none;opacity:0;transform:scale(.35)}
      #hd-demo-ripple.on{animation:hdRipple 520ms ease-out}
      @keyframes hdRipple{0%{opacity:.95;transform:scale(.35)}100%{opacity:0;transform:scale(3.4)}}
      #hd-demo-caption{position:fixed;bottom:10px;left:50%;transform:translateX(-50%);width:max-content;max-width:min(1040px,calc(100vw - 28px));padding:7px 16px;border:1px solid rgba(94,234,212,.35);border-radius:12px;background:rgba(7,21,29,.92);color:#f8fafc;box-shadow:0 10px 28px rgba(2,6,23,.45);backdrop-filter:blur(12px);font:500 13px/1.5 "Microsoft YaHei","PingFang SC",sans-serif;z-index:999998;pointer-events:none;text-align:center}
      #hd-demo-caption b{color:#5eead4;font:700 11px/1.3 "Microsoft YaHei",sans-serif;margin-right:8px}
    `;
    document.documentElement.append(style);
    const cursor = document.createElement("div");
    cursor.id = "hd-demo-cursor";
    const ripple = document.createElement("div");
    ripple.id = "hd-demo-ripple";
    const caption = document.createElement("div");
    caption.id = "hd-demo-caption";
    document.body.append(cursor, ripple, caption);
    window.__hdCaption = (index, text) => {
      caption.innerHTML = `<b>0${index + 1}/08</b><span></span>`;
      caption.querySelector("span").textContent = text;
    };
    window.__hdMove = (x, y) => { cursor.style.transform = `translate(${x}px,${y}px)`; };
    window.__hdClick = (x, y) => {
      ripple.style.left = `${x}px`;
      ripple.style.top = `${y}px`;
      ripple.classList.remove("on");
      void ripple.offsetWidth;
      ripple.classList.add("on");
    };
  };
  if (document.body) install();
  else document.addEventListener("DOMContentLoaded", install, { once: true });
});

const ms = () => Math.round(performance.now());
const scene = async (index, text) => {
  if (lastScene) {
    const required = voiceDurations[lastScene.index - 1] + 500;
    const elapsed = ms() - lastScene.startMs;
    if (elapsed < required) await page.waitForTimeout(required - elapsed);
  }
  lastScene = { index: index + 1, startMs: ms() };
  sceneStarts.push(lastScene);
  await page.evaluate(({ index, text }) => window.__hdCaption(index, text), { index, text });
};

const moveTo = async (locator) => {
  await locator.waitFor({ state: "visible", timeout: 45000 });
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  const box = await locator.boundingBox();
  if (!box) throw new Error("Target is not visible");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.evaluate(({ x, y }) => window.__hdMove(x, y), { x, y });
  await page.waitForTimeout(300);
  return { x, y };
};

const click = async (locator, options = {}) => {
  const point = await moveTo(locator);
  await page.evaluate(({ x, y }) => window.__hdClick(x, y), point);
  await locator.click({ timeout: 30000, ...options });
  await page.waitForTimeout(320);
};

const closeDialog = async () => {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const dlg = page.locator('[role="dialog"]');
  if (await dlg.count()) {
    const closeBtn = dlg.locator('button[aria-label*="关闭"], button[title*="关闭"], button:has-text("关闭")').first();
    if (await closeBtn.count()) {
      await closeBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(300);
    }
  }
};

const settle = () =>
  page.waitForFunction(
    () => /可选地点（\d+）|推荐地点（\d+）|已定地点|暂无全员同时满足|都不能让每个人满足/.test(document.body.innerText),
    null,
    { timeout: 90000 },
  );

const scrollIfVisible = async (regex, pauseMs = 1800) => {
  const loc = page.getByText(regex).first();
  if (await loc.count()) {
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    await page.waitForTimeout(pauseMs);
  }
};

try {
  const recordingStartMs = ms();
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator('[data-story-cta="demo"]').waitFor({ state: "visible", timeout: 30000 });
  await page.locator(".hd-city.is-ready canvas").waitFor({ timeout: 25000 }).catch(() => {});
  introVisibleMs = ms();

  // Scene 1: V9.2 3D Hero + Beijing Detour Limit Interactive Caps
  await scene(0, narration[0]);
  await page.waitForTimeout(2400);
  await click(page.locator('[data-hero-cap="5"]'));
  await page.waitForTimeout(1800);
  await click(page.locator('[data-hero-cap="10"]'));
  await page.waitForTimeout(1800);
  await click(page.locator('[data-story-cta="demo"]'));
  await page.waitForTimeout(2200);
  await click(page.locator('[data-detour-cap="8"]'));
  await page.waitForTimeout(2200);

  // Scene 2: Chengdu Original-Venue Detour Conflict -> Decline Block -> Transit Change -> Re-confirm
  await scene(1, narration[1]);
  await click(page.locator('[data-story-cta="chengdu"]'));
  const tea = page.getByTestId("chengdu-case");
  await tea.waitFor({ state: "visible", timeout: 15000 });
  await tea.scrollIntoViewIfNeeded();
  await page.waitForTimeout(2600);
  await click(tea.getByRole("button", { name: "13 分钟" }));
  await page.waitForTimeout(1600);
  await click(tea.getByText("模拟阿陈拒绝"));
  await page.waitForTimeout(2600);
  await click(tea.getByText("小周改乘公交"));
  await page.waitForTimeout(2600);
  await click(tea.getByText("模拟确认地点"));
  await page.waitForTimeout(1800);

  // Scene 3: Enter Studio Workspace -> Beijing 4-person 3D Sandbox + Evidence Ledger
  await scene(2, narration[2]);
  await click(page.getByRole("button", { name: "进入工作台", exact: true }));
  await click(page.locator('[data-tour="presets"] button', { hasText: "北京 · 4人" }).first());
  await settle();
  await page.waitForTimeout(3000);
  await scrollIfVisible(/三种选法对比/, 2200);
  await scrollIfVisible(/时间 AA 账单/, 2000);
  await scrollIfVisible(/可复算数值账单/, 3200);

  // Scene 4: Weekend Family Care + 8-Person Team PDF Report
  await scene(3, narration[3]);
  await click(page.locator('[data-tour="presets"] button[title*="家宴"]').first());
  await settle();
  await page.waitForTimeout(1500);
  await scrollIfVisible(/关怀出行对照/, 3000);
  await click(page.locator('[data-tour="presets"] button[title*="团建"]').first());
  await settle();
  await page.waitForTimeout(1500);
  await click(page.getByRole("button", { name: /生成出行公平报告/ }).first());
  await page.waitForTimeout(3000);
  await closeDialog();

  // Scene 5: Shenzhen Dual-Career Commute & 15-Min Living Circle
  await scene(4, narration[4]);
  await click(page.locator('[data-tour="presets"] button[title*="深圳"]').first());
  await settle();
  await page.waitForTimeout(2400);
  await scrollIfVisible(/15 分钟|生活圈/, 3000);

  // Scene 6: Qianyu Official Water-Excluded Isochrones & 500m Visitor Device Scale
  await scene(5, narration[5]);
  await click(page.locator('[data-tour="presets"] button', { hasText: "北京 · 4人" }).first());
  await settle();
  await page.waitForTimeout(1400);
  await click(page.getByRole("button", { name: "周边人气" }).first());
  await page.waitForTimeout(4200);

  // Scene 7: Time-AA Share Poster & Official Amap Personal Map QR
  await scene(6, narration[6]);
  await click(page.getByRole("button", { name: "带到高德" }).first());
  await page.waitForTimeout(1600);
  const posterBtn = page.getByRole("button", { name: /海报/ }).first();
  if (await posterBtn.count()) {
    await click(posterBtn);
    await page.waitForTimeout(3200);
    await closeDialog();
  }
  await page.waitForTimeout(2000);

  // Scene 8: 9-Stage Decision Chain, 5-City Plaza, Self-Discovering MCP Playground & Quota Ledger
  await scene(7, narration[7]);
  await click(page.getByRole("button", { name: /它是怎么算的/ }).first());
  await page.waitForTimeout(2400);
  await closeDialog();

  await click(page.getByRole("button", { name: "广场" }).first());
  await page.waitForTimeout(2400);

  await click(page.getByRole("button", { name: /更多/ }).first());
  await page.waitForTimeout(250);
  await click(page.getByRole("menuitem", { name: /MCP/i }).first());
  await page.waitForTimeout(400);
  await click(page.getByRole("button", { name: /运行 compare_routes/ }).first());
  await page.waitForTimeout(2500);
  await closeDialog();

  await click(page.getByRole("button", { name: /更多/ }).first());
  await page.waitForTimeout(250);
  await click(page.getByRole("menuitem", { name: /配额与千舆账本/ }).first());
  await page.waitForTimeout(2800);

  const finalRequired = voiceDurations[7] + 500;
  const finalElapsed = ms() - lastScene.startMs;
  if (finalElapsed < finalRequired) await page.waitForTimeout(finalRequired - finalElapsed);
  const finalMs = ms();
  const video = page.video();
  await page.evaluate(() => {
    const c = document.getElementById("hd-demo-caption");
    if (c) c.style.display = "none";
  });
  await page.waitForTimeout(1000);
  await context.close();
  await video.saveAs(raw);
  await browser.close();

  const report = {
    baseUrl: BASE,
    recordingStartMs,
    introVisibleMs,
    finalMs,
    sceneStarts,
    errors,
    blockedPaidCount,
    raw,
    output,
    narration,
  };
  writeFileSync(join(temp, "recording.json"), JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify(report));
  if (errors.length) process.exitCode = 2;
} catch (error) {
  await context.close().catch(() => {});
  await browser.close().catch(() => {});
  console.error(error.stack ?? error);
  process.exitCode = 1;
}
