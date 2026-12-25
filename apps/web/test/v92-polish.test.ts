import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VALUE } from "../src/content/story.ts";

test("App.tsx assigns distinct React sibling keys to CommandBar and VenuePicker", () => {
  const appSource = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(appSource, /<CommandBar\s+key=\{`cmd:\$\{/);
  assert.match(appSource, /<VenuePicker\b[^>]*key=\{`venue:\$\{/);
  assert.doesNotMatch(appSource, /<CommandBar\s+key=\{snapshot\?\.room\.roomId\}/);
});

test("index.html title is updated to V9.2", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /<title>合点 AI V9\.2\b/);
  assert.doesNotMatch(html, /V9\.1/);
});

test("SpatialMapCanvas clears AMap watermark on desktop and ResultsPanel keeps nav link single-line", () => {
  const canvas = readFileSync(new URL("../src/amap/SpatialMapCanvas.tsx", import.meta.url), "utf8");
  assert.match(canvas, /sm:bottom-7/);
  const panel = readFileSync(new URL("../src/features/spatial/ResultsPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /shrink-0 items-center gap-0\.5 whitespace-nowrap/);
});

test("ShopFinderCard adapts quick prompts for hexie residential mode", () => {
  const sf = readFileSync(new URL("../src/features/spatial/ShopFinderCard.tsx", import.meta.url), "utf8");
  assert.match(sf, /QUICK_PROMPTS_HEXIE/);
  assert.match(sf, /AI 核验周边配套/);
});

test("VALUE.stage honestly discloses Wuhan offline trials while keeping zero-revenue wording", () => {
  assert.match(VALUE.stage.body, /武汉 2 场线下真实聚餐/);
  assert.match(VALUE.stage.body, /没有付费用户/);
});

test("index.html and public assets provide favicon and social og:image", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /rel="icon"[^>]*href="\/favicon\.svg"/);
  assert.match(html, /property="og:image"[^>]*content="\/og-cover\.png"/);
  const svg = readFileSync(new URL("../public/favicon.svg", import.meta.url), "utf8");
  assert.match(svg, /<svg/);
  const ico = readFileSync(new URL("../public/favicon.ico", import.meta.url));
  assert.ok(ico.length > 500, "favicon.ico must be non-empty binary");
  const og = readFileSync(new URL("../public/og-cover.png", import.meta.url));
  assert.ok(og.length > 10000, "og-cover.png must be a real PNG image");
});

test("StoryHome carries draft text on top-bar enter and App.tsx offers friendly Beijing demo fallback on 401", () => {
  const story = readFileSync(new URL("../src/features/story/StoryHome.tsx", import.meta.url), "utf8");
  assert.match(story, /带着草稿进工作台/);
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /data-testid="room-restore-error"/);
  assert.match(app, /体验北京示范/);
});

test("ResultsPanel, FairnessFrontier, DecisionChain and EvaluationPanel expose transparent evidence upgrades", () => {
  const rp = readFileSync(new URL("../src/features/spatial/ResultsPanel.tsx", import.meta.url), "utf8");
  assert.match(rp, /data-testid="result-source-badge"/);
  assert.match(rp, /data-testid="result-verdict-summary"/);
  const ff = readFileSync(new URL("../src/features/frontier/FairnessFrontier.tsx", import.meta.url), "utf8");
  assert.match(ff, /data-testid="three-tier-rules"/);
  assert.match(ff, /公平代价与帕累托前沿/);
  const dc = readFileSync(new URL("../src/features/chain/DecisionChain.tsx", import.meta.url), "utf8");
  assert.match(dc, /data-testid="capability-evidence-matrix"/);
  const ev = readFileSync(new URL("../src/features/evaluation/EvaluationPanel.tsx", import.meta.url), "utf8");
  assert.match(ev, /data-testid="eval-fivecity-charts"/);
  assert.match(ev, /data-testid="care-walk-chart"/);
});

test("Precision audit fixes separate Web vs total cache counts, admission vs final consent, 0/0 source, and 6-group care denominator", () => {
  const dc = readFileSync(new URL("../src/features/chain/DecisionChain.tsx", import.meta.url), "utf8");
  assert.match(dc, /全接口合计：实调/);
  assert.match(dc, /已计入全接口合计/);
  assert.match(dc, /主任务常规 LBS ≤64、搜索 ≤3、天气 ≤1/);
  const ff = readFileSync(new URL("../src/features/frontier/FairnessFrontier.tsx", import.meta.url), "utf8");
  assert.match(ff, /① 路线与上限硬准入/);
  assert.match(ff, /② 帕累托前沿优先/);
  assert.match(ff, /③ 可复算排序与定案许可/);
  const rp = readFileSync(new URL("../src/features/spatial/ResultsPanel.tsx", import.meta.url), "utf8");
  assert.match(rp, /本轮无接口记录/);
  assert.match(rp, /来源未记录/);
  assert.match(rp, /路线预算已核验，定案看本人回复/);
  const ev = readFileSync(new URL("../src/features/evaluation/EvaluationPanel.tsx", import.meta.url), "utf8");
  assert.match(ev, /可比组/);
  assert.match(ev, /缺测/);
});

test("MeetupDecision renders restrained finalized confirmation card without leaking member origins or blaming decliners", () => {
  const md = readFileSync(new URL("../src/features/spatial/MeetupDecision.tsx", import.meta.url), "utf8");
  assert.match(md, /集合凭证 · 已定案/);
  assert.match(md, /这次，见面地点一起定了/);
  assert.match(md, /集合地点已定，路上见/);
  assert.match(md, /不含成员出发地/);
  assert.match(md, /僵局最小让步备选/);
  assert.match(md, /不泄露拒绝者/);
  assert.match(md, /对你个人：/);
});

test("ResultsPanel, DecisionChain, and ValuePage implement overtake precision upgrades with honest disclaimers", () => {
  const rp = readFileSync(new URL("../src/features/spatial/ResultsPanel.tsx", import.meta.url), "utf8");
  assert.match(rp, /本轮评分账本可按已披露权重逐项复核/);
  assert.doesNotMatch(rp, /评分公式前后端可复算/);
  assert.match(rp, /data-testid="runtime-evidence-strip"/);
  const dc = readFileSync(new URL("../src/features/chain/DecisionChain.tsx", import.meta.url), "utf8");
  assert.match(dc, /data-testid="dataflow-audit-note"/);
  assert.match(dc, /不作为随机消融因果证明/);
  const vp = readFileSync(new URL("../src/features/story/ValuePage.tsx", import.meta.url), "utf8");
  assert.match(vp, /data-testid="dual-track-value-lab"/);
  assert.match(vp, /data-testid="admin-roi-calculator"/);
  assert.match(vp, /当前付费收入 = ¥0/);
  assert.match(vp, /情景假设模型/);
  const ev = readFileSync(new URL("../src/features/evaluation/EvaluationPanel.tsx", import.meta.url), "utf8");
  assert.match(ev, /data-testid="eval-tab-lab"/);
  assert.match(ev, /data-testid="fairness-whatif-lab"/);
  assert.match(ev, /data-testid="eval-statistical-rigor"/);
  assert.match(ev, /data-testid="export-audit-csv"/);
  assert.match(ev, /实验效用权重 α ≠ 生产 rankScores 公式/);
});
