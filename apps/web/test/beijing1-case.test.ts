import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateBeijingArchiveModuleSource } from "../scripts/extract-beijing1.mjs";
import { TOUR_STEPS } from "../src/content/story.ts";
import {
  BEIJING_ARCHIVES,
  BEIJING_NORTH_ARCHIVE,
  BEIJING1_ARCHIVE,
  DEFAULT_BEIJING_CASE_ID,
  V7_TRIALS_ARCHIVE,
} from "../src/features/story/beijing1Archive.ts";
import {
  BEIJING_CASE_META,
  DETOUR_CAP_OPTIONS,
  detourCapLabel,
  evaluateArchiveSensitivity,
  evaluateBeijingCapCurve,
  evaluateBeijingCase,
  evaluateBeijingCaseById,
  firstStepIndexOfChapter,
  formatMinSec,
  formatSignedDelta,
  formatSpan,
  hasLiveMapKey,
  summarizeMemberModes,
} from "../src/features/story/beijingCaseMath.ts";

test("beijing1Archive matches docs/v7-trials.json without runtime external dependency", () => {
  const docsTrials = JSON.parse(
    readFileSync(new URL("../../../docs/v7-trials.json", import.meta.url), "utf8"),
  ) as Array<{
    id: string;
    checked: number;
    feasible: number;
    members: Array<{ station: string; mode: string; limit: number }>;
    ranked: Array<{ name: string; seconds: number[] }>;
    midpoint: number[];
    qianyu: { creditsConsumed: number };
  }>;

  const rawBj1 = docsTrials.find((t) => t.id === "beijing-1")!;
  assert.ok(rawBj1);
  assert.equal(BEIJING1_ARCHIVE.id, "beijing-1");
  assert.equal(BEIJING1_ARCHIVE.checked, rawBj1.checked);
  assert.equal(BEIJING1_ARCHIVE.feasible, rawBj1.feasible);
  assert.equal(BEIJING1_ARCHIVE.qianyuCredits, 0);
  assert.deepEqual(BEIJING1_ARCHIVE.members, rawBj1.members);
  assert.deepEqual(BEIJING1_ARCHIVE.ranked, rawBj1.ranked);
  assert.deepEqual(BEIJING1_ARCHIVE.midpoint, rawBj1.midpoint);
  assert.equal(V7_TRIALS_ARCHIVE.length, docsTrials.length);

  // Verify runtime source files never import or read files outside apps/web/src
  for (const rel of [
    "../src/features/story/beijing1Archive.ts",
    "../src/features/story/beijingCaseMath.ts",
    "../src/features/story/BeijingArchiveCase.tsx",
    "../src/features/story/StoryHome.tsx",
  ]) {
    const src = readFileSync(new URL(rel, import.meta.url), "utf8");
    assert.doesNotMatch(src, /node:fs|docs\/v7-trials\.json|\.\.\/\.\.\/\.\.\//, rel);
  }
});

test("evaluateBeijingCase computes exact longest, total, and per-member deltas from archive", () => {
  const res = evaluateBeijingCase(10, 0);

  // Reference is resolved dynamically as minimum total feasible candidate (壹拾叁餐厅)
  assert.equal(res.reference.name, "壹拾叁餐厅");
  assert.equal(res.reference.rank, 5);
  assert.equal(formatMinSec(res.reference.longestSeconds), "70 分 35 秒");
  assert.equal(res.reference.longestMemberStation, "天宫院");
  assert.equal(formatMinSec(res.reference.totalSeconds), "163 分 38 秒");

  // V7 Top-1 (鸿坤广场购物中心) metrics & bearer swap
  assert.equal(res.v7Top1.name, "鸿坤广场购物中心");
  assert.equal(formatMinSec(res.v7Top1.longestSeconds), "57 分 57 秒");
  assert.equal(res.v7Top1.longestMemberStation, "六里桥");
  assert.equal(res.v7Top1.longestBearerChanged, true);
  assert.equal(formatSignedDelta(res.v7Top1.longestDeltaSeconds), "少 12 分 38 秒");
  assert.equal(formatMinSec(res.v7Top1.totalSeconds), "197 分 47 秒");
  assert.equal(formatSignedDelta(res.v7Top1.totalDeltaSeconds), "多 34 分 09 秒");
  assert.equal(res.v7Top1.maxPersonalExtraMemberStation, "六里桥");
  assert.equal(formatSpan(res.v7Top1.maxPersonalExtraSeconds), "29 分 50 秒");

  // Per-member table matches V8 optimization plan Section 3 word-for-word
  const rows = res.v7Top1.memberRows.map((r) => ({
    station: r.station,
    ref: formatMinSec(r.refSeconds),
    top1: formatMinSec(r.candidateSeconds),
    delta: formatSignedDelta(r.deltaSeconds),
  }));
  assert.deepEqual(rows, [
    { station: "天宫院", ref: "70 分 35 秒", top1: "53 分 19 秒", delta: "少 17 分 16 秒" },
    { station: "国贸", ref: "30 分 25 秒", top1: "34 分 47 秒", delta: "多 4 分 22 秒" },
    { station: "六里桥", ref: "28 分 07 秒", top1: "57 分 57 秒", delta: "多 29 分 50 秒" },
    { station: "宋家庄", ref: "34 分 31 秒", top1: "51 分 44 秒", delta: "多 17 分 13 秒" },
  ]);

  // Midpoint summary from archive
  assert.equal(formatMinSec(res.midpoint.longestSeconds), "77 分 57 秒");
  assert.equal(formatMinSec(res.midpoint.totalSeconds), "216 分 48 秒");
});

test("switching detour caps 5 / 8 / 10 / 不限 updates feasible candidates and excess seconds accurately", () => {
  assert.deepEqual(DETOUR_CAP_OPTIONS, [5, 8, 10, null]);
  assert.deepEqual(DETOUR_CAP_OPTIONS.map(detourCapLabel), [
    "5 分钟",
    "8 分钟",
    "10 分钟",
    "不限",
  ]);

  const at5 = evaluateBeijingCase(5, 0);
  assert.equal(at5.feasibleCandidates.length, 1);
  assert.equal(at5.recommended.name, "壹拾叁餐厅");
  assert.equal(at5.v7Top1.overCapCount, 2);
  assert.deepEqual(
    at5.v7Top1.overCapMembers.map((m) => [m.station, formatSpan(m.overCapSeconds)]),
    [
      ["六里桥", "24 分 50 秒"],
      ["宋家庄", "12 分 13 秒"],
    ],
  );
  // TIANWU COFFEE (#3) has 国贸 +5m53s -> 3 members over cap at 5m, 2 members over cap at 8m
  assert.equal(at5.candidates[2].name, "TIANWU COFFEE");
  assert.equal(at5.candidates[2].overCapCount, 3);
  assert.equal(formatSpan(at5.candidates[2].memberRows[1].overCapSeconds), "53 秒");

  const at8 = evaluateBeijingCase(8, 0);
  assert.equal(at8.feasibleCandidates.length, 1);
  assert.equal(at8.recommended.name, "壹拾叁餐厅");
  assert.equal(at8.candidates[2].overCapCount, 2);
  assert.deepEqual(
    at8.v7Top1.overCapMembers.map((m) => [m.station, formatSpan(m.overCapSeconds)]),
    [
      ["六里桥", "21 分 50 秒"],
      ["宋家庄", "9 分 13 秒"],
    ],
  );

  const at10 = evaluateBeijingCase(10, 0);
  assert.equal(at10.feasibleCandidates.length, 1);
  assert.equal(at10.recommended.name, "壹拾叁餐厅");
  assert.deepEqual(
    at10.v7Top1.overCapMembers.map((m) => [m.station, formatSpan(m.overCapSeconds)]),
    [
      ["六里桥", "19 分 50 秒"],
      ["宋家庄", "7 分 13 秒"],
    ],
  );

  const unlimited = evaluateBeijingCase(null, 0);
  assert.equal(unlimited.feasibleCandidates.length, 6);
  assert.equal(unlimited.recommended.name, "鸿坤广场购物中心");
  assert.equal(unlimited.v7Top1.overCapCount, 0);
});

test("evaluateArchiveSensitivity reproduces V8 8-group offline simulation table", () => {
  const table = ([5, 8, 10, null] as const).map((cap) => {
    const s = evaluateArchiveSensitivity(cap);
    return {
      cap,
      changed: `${s.changedFromV7Top1Count}/${s.totalGroups}`,
      saved: s.meanLongestSavedMinutes.toFixed(2),
      extra: s.meanTotalExtraMinutes.toFixed(2),
    };
  });

  assert.deepEqual(table, [
    { cap: 5, changed: "2/8", saved: "0.11", extra: "0.47" },
    { cap: 8, changed: "2/8", saved: "0.85", extra: "1.92" },
    { cap: 10, changed: "1/8", saved: "1.35", extra: "1.75" },
    { cap: null, changed: "0/8", saved: "2.93", extra: "6.01" },
  ]);
});

test("map key helper, StoryHome CTAs/selectors, and JudgeTour 4-chapter jump stay intact", () => {
  assert.equal(hasLiveMapKey(null), false);
  assert.equal(hasLiveMapKey(undefined), false);
  assert.equal(hasLiveMapKey({ amapConfigured: false, jsKey: "" }), false);
  assert.equal(hasLiveMapKey({ amapConfigured: true, jsKey: "live-key" }), true);

  assert.equal(firstStepIndexOfChapter(TOUR_STEPS, "看懂问题"), 0);
  assert.equal(firstStepIndexOfChapter(TOUR_STEPS, "看懂证据"), 4);
  assert.equal(firstStepIndexOfChapter(TOUR_STEPS, "看懂平台"), 8);
  assert.equal(firstStepIndexOfChapter(TOUR_STEPS, "看懂价值"), 11);

  const storyHome = readFileSync(
    new URL("../src/features/story/StoryHome.tsx", import.meta.url),
    "utf8",
  );
  assert.match(storyHome, /data-story-cta="tour"/);
  assert.match(storyHome, /data-story-cta="demo"/);
  assert.match(storyHome, /data-story-cta="create"/);
  assert.match(storyHome, /aria-label="组局需求"/);
  assert.match(storyHome, /onEnterDemo/);

  const judgeTour = readFileSync(
    new URL("../src/features/tour/JudgeTour.tsx", import.meta.url),
    "utf8",
  );
  assert.match(judgeTour, /data-tour-chapter=\{ch\}/);
  assert.match(judgeTour, /data-testid="judge-tour-card"/);
  assert.match(judgeTour, /data-testid="tour-next-btn"/);
});

test("judge-facing evidence categories explicitly avoid implying every claim was tested in the current demo", () => {
  const storyHome = readFileSync(
    new URL("../src/features/story/StoryHome.tsx", import.meta.url),
    "utf8",
  );

  assert.match(storyHome, /data-testid="ai-responsibility-map"/);
  assert.match(storyHome, /data-testid="evidence-status-contract"/);
  assert.match(storyHome, /data-testid="fairness-ledger-preview"/);
  assert.match(storyHome, /data-testid="evidence-status-disclaimer"/);
  assert.match(storyHome, /以下为证据类别，不代表当前演示每项均已实测/);
  assert.match(storyHome, /实时路网/);
  assert.match(storyHome, /留档演示/);
  assert.match(storyHome, /模拟表态/);
  assert.match(storyHome, /独立会话测试/);
  assert.match(storyHome, /真人试点/);
});

test("extract-beijing1.mjs deterministically reproduces beijing1Archive.ts for both North and South cases", () => {
  const rawTrials = JSON.parse(
    readFileSync(new URL("../../../docs/v7-trials.json", import.meta.url), "utf8"),
  );
  const generated = generateBeijingArchiveModuleSource(rawTrials);
  const committed = readFileSync(
    new URL("../src/features/story/beijing1Archive.ts", import.meta.url),
    "utf8",
  );
  assert.equal(generated.replace(/\r\n/g, "\n"), committed.replace(/\r\n/g, "\n"));

  const rawNorth = rawTrials.find((t: { id: string }) => t.id === "beijing");
  assert.ok(rawNorth);
  assert.equal(DEFAULT_BEIJING_CASE_ID, "beijing");
  assert.equal(BEIJING_NORTH_ARCHIVE.id, "beijing");
  assert.equal(BEIJING_ARCHIVES.beijing.id, "beijing");
  assert.equal(BEIJING_ARCHIVES["beijing-1"].id, "beijing-1");
  assert.deepEqual(BEIJING_NORTH_ARCHIVE.members, rawNorth.members);
  assert.deepEqual(BEIJING_NORTH_ARCHIVE.ranked, rawNorth.ranked);
  assert.deepEqual(BEIJING_NORTH_ARCHIVE.midpoint, rawNorth.midpoint);
});

test("North beijing default positive case has 1/3/4/6 cap curve and separates longest bearer, net total, and extra walkers sum", () => {
  const northCurve = evaluateBeijingCapCurve(BEIJING_NORTH_ARCHIVE);
  const southCurve = evaluateBeijingCapCurve(BEIJING1_ARCHIVE);

  assert.deepEqual(
    northCurve.map((pt) => pt.feasibleCount),
    [1, 3, 4, 6],
  );
  assert.deepEqual(
    southCurve.map((pt) => pt.feasibleCount),
    [1, 1, 1, 6],
  );

  // Default case ("beijing") at default 10-minute cap
  const north10 = evaluateBeijingCaseById("beijing", 10);
  assert.equal(north10.caseId, "beijing");
  assert.equal(north10.datasetUid, "v7-trials:beijing");
  assert.equal(north10.feasibleCandidates.length, 4);
  assert.equal(north10.reference.name, "老北京百年卤煮(志新桥店)");
  assert.equal(north10.reference.rank, 4);
  assert.equal(north10.recommended.name, "唐人街购物中心");
  assert.equal(north10.inspected.name, "唐人街购物中心");

  // 1. Longest bearer: 国贸站 (公交) 59:01 -> 49:05 (-9:56), same bearer
  assert.equal(formatMinSec(north10.reference.longestSeconds), "59 分 01 秒");
  assert.equal(formatMinSec(north10.inspected.longestSeconds), "49 分 05 秒");
  assert.equal(north10.reference.longestMemberStation, "国贸站");
  assert.equal(north10.inspected.longestMemberStation, "国贸站");
  assert.equal(north10.inspected.longestBearerChanged, false);
  assert.equal(formatSignedDelta(north10.inspected.longestDeltaSeconds), "少 9 分 56 秒");

  // 2. Net total delta: 154:59 -> 165:12 (+10:13)
  assert.equal(formatMinSec(north10.reference.totalSeconds), "154 分 59 秒");
  assert.equal(formatMinSec(north10.inspected.totalSeconds), "165 分 12 秒");
  assert.equal(formatSignedDelta(north10.inspected.totalDeltaSeconds), "多 10 分 13 秒");

  // 3. Extra walkers combined burden: 3 members sum to +20:09 (offset by 1 saver -9:56 => net +10:13)
  assert.equal(north10.inspected.extraWalkersCount, 3);
  assert.equal(formatSpan(north10.inspected.extraWalkersTotalSeconds), "20 分 09 秒");
  assert.equal(north10.inspected.timeSaversCount, 1);
  assert.equal(formatSpan(north10.inspected.timeSaversTotalSeconds), "9 分 56 秒");
  assert.equal(
    north10.inspected.extraWalkersTotalSeconds - north10.inspected.timeSaversTotalSeconds,
    north10.inspected.totalDeltaSeconds,
  );
  assert.equal(north10.inspected.maxPersonalExtraMemberStation, "中关村站");
  assert.equal(formatSpan(north10.inspected.maxPersonalExtraSeconds), "8 分 44 秒");

  const northRows = north10.inspected.memberRows.map((r) => ({
    station: r.station,
    delta: formatSignedDelta(r.deltaSeconds),
  }));
  assert.deepEqual(northRows, [
    { station: "望京站", delta: "多 2 分 42 秒" },
    { station: "西二旗站", delta: "多 8 分 43 秒" },
    { station: "国贸站", delta: "少 9 分 56 秒" },
    { station: "中关村站", delta: "多 8 分 44 秒" },
  ]);

  // At 8 minutes in North: #1 唐人街 has 2 members over cap (+43s, +44s), so #2 313羊庄 is auto-selected
  const north8 = evaluateBeijingCaseById("beijing", 8);
  assert.equal(north8.feasibleCandidates.length, 3);
  assert.equal(north8.v7Top1.overCapCount, 2);
  assert.equal(north8.recommended.name, "313羊庄·铁锅烀羊肉(民族园店)");
  assert.equal(north8.inspected.name, "313羊庄·铁锅烀羊肉(民族园店)");
  assert.equal(north8.inspected.longestBearerChanged, true);
  assert.equal(north8.inspected.longestMemberStation, "望京站");
  assert.equal(formatSpan(north8.inspected.maxPersonalExtraSeconds), "7 分 07 秒");

  // At 5 minutes in North: only reference passes (1/6), auto-inspects #1 to explain restraint
  const north5 = evaluateBeijingCaseById("beijing", 5);
  assert.equal(north5.feasibleCandidates.length, 1);
  assert.equal(north5.recommended.isReference, true);
  assert.equal(north5.recommended.name, "老北京百年卤煮(志新桥店)");
  assert.equal(north5.inspected.name, "唐人街购物中心");

  // South counterexample extra walkers combined burden: 3 members sum to 51:25 vs net +34:09
  const south10 = evaluateBeijingCaseById("beijing-1", 10);
  assert.equal(south10.feasibleCandidates.length, 1);
  assert.equal(south10.recommended.name, "壹拾叁餐厅");
  assert.equal(south10.inspected.name, "鸿坤广场购物中心");
  assert.equal(south10.inspected.extraWalkersCount, 3);
  assert.equal(formatSpan(south10.inspected.extraWalkersTotalSeconds), "51 分 25 秒");
  assert.equal(formatSignedDelta(south10.inspected.totalDeltaSeconds), "多 34 分 09 秒");
});

test("mode summary reports 4 members across 3 modes and UI copy states V7 provenance, disclaimers, and collapsible drawers", () => {
  const northModes = summarizeMemberModes(BEIJING_NORTH_ARCHIVE.members);
  const southModes = summarizeMemberModes(BEIJING1_ARCHIVE.members);
  assert.equal(northModes.memberCount, 4);
  assert.equal(northModes.distinctModeCount, 3);
  assert.equal(northModes.headlineText, "4 人 3 种交通（2 公交 / 1 驾车 / 1 骑行）");
  assert.equal(southModes.headlineText, "4 人 3 种交通（2 公交 / 1 驾车 / 1 骑行）");
  assert.equal(BEIJING_CASE_META.beijing.datasetUid, "v7-trials:beijing");
  assert.equal(BEIJING_CASE_META["beijing-1"].datasetUid, "v7-trials:beijing-1");

  const componentSrc = readFileSync(
    new URL("../src/features/story/BeijingArchiveCase.tsx", import.meta.url),
    "utf8",
  );
  const mathSrc = readFileSync(
    new URL("../src/features/story/beijingCaseMath.ts", import.meta.url),
    "utf8",
  );

  // Guard against the old "4 人 4 种出行 / 交通" factual error
  assert.doesNotMatch(componentSrc, /4\s*人\s*4\s*种/);
  assert.doesNotMatch(componentSrc, /四人四种/);

  // Explicit provenance, non-original-shop reference, non-consent disclaimer, and fixed-15 distinction
  assert.match(componentSrc, /V7 增测留档/);
  assert.match(componentSrc, /与固定评测 15 组独立区分/);
  assert.match(componentSrc, /非群友原店/);
  assert.match(componentSrc, /不是本人真实同意/);

  // Three distinct metrics & collapsible detail drawers
  assert.match(componentSrc, /data-metric="longest-bearer"/);
  assert.match(componentSrc, /data-metric="net-total-delta"/);
  assert.match(componentSrc, /data-metric="extra-walkers-total"/);
  assert.match(componentSrc, /<details[\s\S]*data-testid="beijing-detail-drawer"/);
  assert.match(componentSrc, /<details[\s\S]*data-testid="beijing-methodology-drawer"/);
  assert.match(mathSrc, /仅作试算假设/);
});
