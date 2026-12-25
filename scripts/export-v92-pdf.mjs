// Export docs/HeDian-AI-V9.2-Proposal.md + 8 V9.2 screenshots into executive print-ready A4 PDF
// docs/合点AI-V9.2作品方案文档.pdf using headless Chrome.
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const require = createRequire("C:/Users/33571/.t3/scratch/2026-12-07-21972853/sprint/v8-final/source/apps/api/package.json");
const { chromium } = require("playwright-core");

const REPO = "C:/Users/33571/.t3/scratch/2026-12-07-21972853/sprint/v8-final/source";
const MD_PATH = resolve(REPO, "docs/HeDian-AI-V9.2-Proposal.md");
const OUT_DIR = resolve(REPO, "docs/screenshots");
const PDF_PATH = resolve(REPO, "docs/合点AI-V9.2作品方案文档.pdf");

if (!existsSync(MD_PATH)) throw new Error(`Missing ${MD_PATH}`);

const md = readFileSync(MD_PATH, "utf8");
const imgs = [
  ["01-v92-hero-3d", "叙事首页与 3D 城市场景：北京北城四档个人绕行上限实时试算"],
  ["02-v92-chengdu-consent", "成都原店换店冲突演练：13 分钟上限与独立成员拒绝阻断房主定案"],
  ["03-v92-beijing-3d-sandbox", "北京 4 人混合交通浅色 3D 沙盘、成员全览、千舆真等时圈交集与三种选法对比"],
  ["04-v92-evidence-ledger", "可复算数值账单与权重拆解（天气 8.0% 与千舆 7.0% 权重激活及前端对账）"],
  ["05-v92-family-care", "北京周末家宴：高德同批多套公交方案关怀择优与零额外请求对照卡"],
  ["06-v92-team-report", "北京 8 人跨区团建：企业级《团队出行公平报告》（默认脱敏，一键打印存 PDF）"],
  ["07-v92-shenzhen-hexie", "深圳双人合栖：早高峰反向通勤与 15 分钟步行生活圈逐项实测"],
  ["08-v92-mcp-quota", "支持工具自发现的标准 JSON-RPC 2.0 MCP 试跑台（绕行排除 + 帕累托前沿 + 公平排序）"],
];

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fmtInline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");

const bodyMd = md.split("## 实机界面与核心能力展示")[0];
const lines = bodyMd.split(/\r?\n/);
const htmlBlocks = [];
let tableBuf = [];
let inlineChartIdx = 0;
const flushTable = () => {
  if (!tableBuf.length) return;
  const rows = tableBuf
    .filter((r) => !/^\|\s*:?-{2,}/.test(r.trim()))
    .map((r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => fmtInline(c.trim())));
  if (rows.length) {
    const head = `<thead><tr>${rows[0].map((c) => `<th>${c}</th>`).join("")}</tr></thead>`;
    const body = `<tbody>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody>`;
    const cls = rows.length <= 8 ? "tbl-wrap compact-tbl" : "tbl-wrap";
    htmlBlocks.push(`<div class="${cls}"><table>${head}${body}</table></div>`);
  }
  tableBuf = [];
};

let titleText = "合点 AI V9.2｜不替最远的人沉默，也不替绕路的人慷慨";
let subtitleText = "2026 高德空间智能开发者大赛 · 探图者计划（形式 B）作品方案文档 ｜ 公网体验：https://47.110.60.37";
let abstractHtml = "";
let seenTitle = false;
let seenSubtitle = false;

for (const raw of lines) {
  const line = raw.trim();
  if (line.startsWith("|")) {
    tableBuf.push(line);
    continue;
  }
  flushTable();
  if (!line || line === "---") continue;
  if (!seenTitle && line.startsWith("# ")) {
    titleText = line.slice(2).trim();
    seenTitle = true;
    continue;
  }
  if (seenTitle && !seenSubtitle && !line.startsWith("## ") && !line.startsWith("**摘要**")) {
    subtitleText = line;
    seenSubtitle = true;
    continue;
  }
  if (!abstractHtml && line.startsWith("**摘要**")) {
    abstractHtml = fmtInline(line.replace(/^\*\*摘要\*\*\s*/, ""));
    continue;
  }
  if (line.startsWith("## ")) {
    const heading = line.slice(3).trim();
    const parts = heading.split("、");
    const badge = parts.length > 1 ? `<span class="sec-num">${esc(parts[0])}</span>` : "";
    const rest = parts.length > 1 ? parts.slice(1).join("、") : heading;
    htmlBlocks.push(`<h2>${badge}<span>${fmtInline(rest)}</span></h2>`);
  } else if (line.startsWith("### ")) {
    htmlBlocks.push(`<h3>${fmtInline(line.slice(4))}</h3>`);
  } else if (/^!\[([^\]]*)\]\(([^)]+)\)$/.test(line)) {
    const [, cap, rel] = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    const imgPath = resolve(REPO, "docs", rel);
    if (existsSync(imgPath)) {
      const b64 = readFileSync(imgPath).toString("base64");
      inlineChartIdx += 1;
      htmlBlocks.push(`<figure class="shot inline-chart"><div class="shot-frame"><img src="data:image/png;base64,${b64}" /></div><figcaption><span class="fig-badge">图表 ${inlineChartIdx}</span><span>${esc(cap)}</span></figcaption></figure>`);
    }
  } else if (line.startsWith("- ")) {
    htmlBlocks.push(`<p class="bullet"><span class="dot"></span><span>${fmtInline(line.slice(2))}</span></p>`);
  } else if (/^\d+\.\s/.test(line)) {
    htmlBlocks.push(`<p class="item">${fmtInline(line)}</p>`);
  } else {
    htmlBlocks.push(`<p>${fmtInline(line)}</p>`);
  }
}
flushTable();

const linkifyUrls = (s) =>
  esc(s).replace(/(https:\/\/[^\s<>　｜]+)/g, '<a href="$1" style="color:inherit;text-decoration:underline;text-underline-offset:2pt;">$1</a>');

const mastheadHtml = `
<section class="masthead">
  <div class="mast-top">
    <span class="mast-pill">2026 高德空间智能开发者大赛 · 探图者计划（形式 B）</span>
    <span class="mast-url"><a href="https://47.110.60.37" style="color:inherit;text-decoration:none;">公网体验：https://47.110.60.37</a></span>
  </div>
  <h1>${esc(titleText)}</h1>
  <div class="mast-sub">${linkifyUrls(subtitleText)}</div>
  <div class="kpi-grid">
    <div class="kpi">
      <div class="kpi-val">10.92 <small>分钟</small></div>
      <div class="kpi-lbl">五城 15 组均省（14/15 优于中点）</div>
    </div>
    <div class="kpi">
      <div class="kpi-val">10 / 11 <small>人</small></div>
      <div class="kpi-lbl">武汉两场线下自报到店 · 2 人真实接受换店</div>
    </div>
    <div class="kpi">
      <div class="kpi-val">4.86 <small>分钟</small></div>
      <div class="kpi-lbl">关怀评测长辈出站步行组均缩短</div>
    </div>
    <div class="kpi">
      <div class="kpi-val">100% <small>可复算</small></div>
      <div class="kpi-lbl">确定性公式前后端对账 · 大模型不打分</div>
    </div>
  </div>
</section>
${abstractHtml ? `<div class="abstract"><div class="abstract-tag">执行摘要</div><p>${abstractHtml}</p></div>` : ""}
`;

let galleryHtml = `<h2 class="gallery-title"><span class="sec-num">附</span><span>实机界面与核心能力展示（V9.2 全流程实拍）</span></h2>`;
imgs.forEach(([stem, cap], idx) => {
  const p = resolve(OUT_DIR, `${stem}.png`);
  if (existsSync(p)) {
    const b64 = readFileSync(p).toString("base64");
    galleryHtml += `<figure class="shot"><div class="shot-frame"><img src="data:image/png;base64,${b64}" /></div><figcaption><span class="fig-badge">图 ${idx + 1}</span><span>${esc(cap)}</span></figcaption></figure>`;
  }
});

const fullHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 16mm 14mm 16mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; color: #0f172a; font-size: 9.8pt; line-height: 1.64; margin: 0; }
  .masthead {
    background: linear-gradient(135deg, #071923 0%, #0d2f3a 58%, #0f5c5b 100%);
    color: #f8fafc;
    border-radius: 10pt;
    padding: 15pt 16pt 14pt 16pt;
    margin-bottom: 11pt;
  }
  .mast-top { display: flex; justify-content: space-between; align-items: center; gap: 8pt; margin-bottom: 7pt; }
  .mast-pill {
    display: inline-block; background: rgba(94, 234, 212, 0.16); color: #99f6e4;
    border: 0.6pt solid rgba(94, 234, 212, 0.4); border-radius: 999pt;
    padding: 2pt 8pt; font-size: 7.8pt; font-weight: 700; letter-spacing: 0.03em;
  }
  .mast-url { font-size: 8pt; color: #cbd5e1; font-family: Consolas, monospace; }
  .masthead h1 { font-size: 16.5pt; font-weight: 900; color: #ffffff; margin: 0 0 4pt 0; letter-spacing: -0.01em; line-height: 1.28; }
  .mast-sub { font-size: 8.3pt; color: #bae6fd; opacity: 0.9; margin-bottom: 10pt; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 7pt; }
  .kpi {
    background: rgba(255, 255, 255, 0.08); border: 0.6pt solid rgba(148, 226, 213, 0.25);
    border-radius: 6pt; padding: 6.5pt 7.5pt;
  }
  .kpi-val { font-size: 13pt; font-weight: 900; color: #5eead4; line-height: 1.15; font-variant-numeric: tabular-nums; }
  .kpi-val small { font-size: 8pt; font-weight: 700; color: #ccfbf1; }
  .kpi-lbl { font-size: 7.2pt; color: #e2e8f0; margin-top: 2.5pt; line-height: 1.3; }
  .abstract {
    background: #f0fdfa; border: 0.7pt solid #99f6e4; border-left: 3.5pt solid #0d9488;
    border-radius: 6pt; padding: 8pt 11pt; margin-bottom: 12pt;
  }
  .abstract-tag { font-size: 8pt; font-weight: 800; color: #0f766e; letter-spacing: 0.06em; margin-bottom: 2.5pt; }
  .abstract p { margin: 0; font-size: 9.2pt; color: #134e4a; }
  h2 {
    display: flex; align-items: center; gap: 7pt;
    font-size: 12.2pt; font-weight: 800; color: #0f172a;
    border-bottom: 1.2pt solid #cbd5e1; padding-bottom: 4pt;
    margin: 14pt 0 7pt 0; page-break-after: avoid;
  }
  .sec-num {
    display: inline-flex; align-items: center; justify-content: center;
    min-width: 19pt; height: 17pt; padding: 0 5pt; border-radius: 4pt;
    background: #0d9488; color: #ffffff; font-size: 9pt; font-weight: 800;
  }
  h3 { font-size: 10.4pt; font-weight: 700; color: #0f766e; margin: 10pt 0 4pt 0; page-break-after: avoid; }
  p { margin: 4pt 0; text-align: justify; }
  p.bullet { display: flex; align-items: flex-start; gap: 6pt; padding-left: 4pt; }
  p.bullet .dot { width: 4pt; height: 4pt; border-radius: 999pt; background: #0d9488; margin-top: 6pt; flex-shrink: 0; }
  p.item { padding-left: 8pt; }
  code { font-family: Consolas, monospace; font-size: 8.6pt; background: #f1f5f9; color: #0f766e; padding: 0.8pt 3pt; border-radius: 3pt; }
  .tbl-wrap { margin: 7pt 0 9pt 0; border-radius: 5pt; overflow: hidden; border: 0.6pt solid #cbd5e1; }
  .tbl-wrap.compact-tbl { page-break-inside: avoid; break-inside: avoid; }
  table { width: 100%; border-collapse: collapse; font-size: 8.5pt; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  thead { display: table-header-group; }
  th { background: #0f2933; color: #f0fdfa; font-weight: 700; padding: 4.8pt 6pt; text-align: left; border-right: 0.4pt solid rgba(255,255,255,0.12); }
  th:last-child { border-right: none; }
  td { border-top: 0.5pt solid #e2e8f0; border-right: 0.5pt solid #e2e8f0; padding: 4pt 6pt; vertical-align: top; color: #1e293b; }
  td:last-child { border-right: none; }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  .gallery-title { page-break-before: always; }
  figure.shot { margin: 8pt 0 11pt 0; text-align: center; page-break-inside: avoid; }
  .shot-frame {
    display: inline-block; padding: 4pt; background: #f8fafc;
    border: 0.8pt solid #cbd5e1; border-radius: 7pt;
    box-shadow: 0 2pt 8pt rgba(15, 23, 42, 0.08);
  }
  figure.shot img { display: block; max-width: 100%; max-height: 102mm; border-radius: 4pt; }
  figcaption { display: flex; align-items: center; justify-content: center; gap: 5pt; font-size: 8.5pt; color: #334155; margin-top: 4.5pt; font-weight: 600; }
  .fig-badge { background: #ccfbf1; color: #0f766e; padding: 1pt 5.5pt; border-radius: 999pt; font-size: 7.8pt; font-weight: 800; }
</style></head><body>${mastheadHtml}${htmlBlocks.join("\n")}\n${galleryHtml}</body></html>`;

const browser = await chromium.launch({
  headless: true,
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
});
try {
  const page = await browser.newPage();
  await page.setContent(fullHtml, { waitUntil: "load" });
  await page.pdf({
    path: PDF_PATH,
    format: "A4",
    printBackground: true,
    displayHeaderFooter: true,
    margin: { top: "17mm", bottom: "16mm", left: "14mm", right: "14mm" },
    headerTemplate: `<div style="width:100%;font-size:7.5pt;color:#64748b;font-family:'Microsoft YaHei',sans-serif;padding:0 14mm;display:flex;justify-content:space-between;border-bottom:0.4pt solid #e2e8f0;padding-bottom:3pt;"><span>合点 AI V9.2 · 不替最远的人沉默，也不替绕路的人慷慨</span><span>2026 高德空间智能开发者大赛（形式 B）</span></div>`,
    footerTemplate: `<div style="width:100%;font-size:7.2pt;color:#64748b;font-family:'Microsoft YaHei',sans-serif;padding:0 14mm;display:flex;justify-content:space-between;border-top:0.4pt solid #e2e8f0;padding-top:3pt;"><span>公网体验：https://47.110.60.37　｜　GitHub：https://github.com/luudinhchien12061994-netizen/hedian-ai</span><span>第 <span class="pageNumber"></span> 页 / 共 <span class="totalPages"></span> 页</span></div>`,
  });
  console.log("Exported Executive V9.2 PDF:", PDF_PATH);
} finally {
  await browser.close();
}
