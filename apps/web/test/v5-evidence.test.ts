import test from "node:test";
import assert from "node:assert/strict";
import {
  BUDGET_SOFT_MIN,
  budgetHint,
  describeEvidenceConfidence,
  disabledTermReason,
  emptyResultGuidance,
  explanationSource,
  formatLedgerValue,
  itinerarySummary,
  plazaCloneLabel,
  scoreLedger,
} from "../src/lib/constants.ts";
import { VALUE } from "../src/content/story.ts";

// Synthetic test-only fixtures (strictly for unit tests, never imported by UI).
// Weights mirror spatial-core rankScores() after renormalising with weather/vibrancy/preference missing.
const SCORE = {
  total: 0,
  tMax: 0.72,
  tMean: 0.55,
  variance: 0.0123,
  range: 0.31,
  weatherPenalty: 0.2,
  vibrancy: 0.6,
  preferenceMatch: null,
  livingCircle15: null,
};
const WEIGHTS = { tMax: 0.4, variance: 0.2, range: 0.1, tMean: 0.1, weather: 0.08, vibrancy: 0.07, preference: 0, livingCircle15: 0 };
// Same summation order and rules as packages/spatial-core rankScores().
SCORE.total =
  SCORE.tMax * WEIGHTS.tMax + SCORE.tMean * WEIGHTS.tMean + SCORE.variance * WEIGHTS.variance + SCORE.range * WEIGHTS.range +
  SCORE.weatherPenalty * WEIGHTS.weather + (1 - SCORE.vibrancy) * WEIGHTS.vibrancy + (1 - 0) * WEIGHTS.preference + (1 - 0) * WEIGHTS.livingCircle15;

test("scoreLedger re-sums every term × weight back to the API total J", () => {
  const ledger = scoreLedger(SCORE, WEIGHTS);
  assert.equal(ledger.rows.length, 8);
  assert.ok(ledger.reproducible, `sum ${ledger.sum} vs total ${ledger.total}`);
  const vib = ledger.rows.find((r) => r.key === "vibrancy")!;
  assert.equal(vib.value, 0.6);
  assert.ok(Math.abs(vib.term! - 0.4) < 1e-12, "vibrancy enters J as 1 − value");
  const pref = ledger.rows.find((r) => r.key === "preference")!;
  assert.equal(pref.enabled, false);
  assert.equal(pref.value, null);
  assert.equal(pref.contribution, 0);
  assert.deepEqual(ledger.rows.filter((r) => r.core).map((r) => r.key), ["tMax", "variance", "range", "tMean"]);
});

test("scoreLedger flags a total that does not match the terms", () => {
  const ledger = scoreLedger({ ...SCORE, total: SCORE.total + 0.01 }, WEIGHTS);
  assert.equal(ledger.reproducible, false);
});

test("formatLedgerValue and disabled-term reasons", () => {
  assert.equal(formatLedgerValue("tMax", 0.72), "72.0%");
  assert.equal(formatLedgerValue("variance", 0.0123), "0.0123");
  assert.equal(formatLedgerValue("weather", 0.2), "0.200");
  assert.equal(formatLedgerValue("preference", null), "无数据");
  assert.match(disabledTermReason("livingCircle15", "heju"), /仅合栖/);
  assert.match(disabledTermReason("weather", "heju", "ignored"), /不考虑天气/);
  assert.match(disabledTermReason("weather", "heju", "fresh"), /已取得天气预报.*室外步行暴露/);
  assert.match(disabledTermReason("weather", "heju", "unavailable"), /数据不全/);
  assert.match(disabledTermReason("vibrancy", "heju", "fresh"), /千舆/);
});

test("describeEvidenceConfidence prefers the API note and otherwise derives an honest one", () => {
  const fromApi = describeEvidenceConfidence({
    scoreConfidence: "full",
    dataStatus: { poiEnrichment: "fresh", weather: "fresh", qianyu: "unavailable" },
    confidenceNote: "  API 原文说明  ",
  });
  assert.equal(fromApi.badge, "核心证据完整");
  assert.equal(fromApi.note, "API 原文说明");
  assert.equal(fromApi.noteFromApi, true);

  const derived = describeEvidenceConfidence({
    scoreConfidence: "reduced",
    dataStatus: { poiEnrichment: "fresh", weather: "unavailable", qianyu: "stale" },
  });
  assert.equal(derived.badge, "部分证据降级");
  assert.equal(derived.noteFromApi, false);
  assert.match(derived.note, /^部分证据降级/);
  assert.match(derived.note, /天气本轮未取得/);
  assert.match(derived.note, /千舆增强来自缓存/);
  assert.deepEqual(derived.sources.map((s) => s.ok), [true, false, false]);

  // Old results were always tagged "reduced"; with nothing missing the note must say so instead of inventing a gap.
  const conservative = describeEvidenceConfidence({
    scoreConfidence: "reduced",
    dataStatus: { poiEnrichment: "fresh", weather: "ignored", qianyu: "fresh" },
    confidenceNote: "",
  });
  assert.match(conservative.note, /保守口径/);
});

test("explanationSource is compatible with old and new explanation fields", () => {
  assert.equal(explanationSource({ deterministic: true }).source, "rules");
  assert.equal(explanationSource({ deterministic: false }).source, "llm");
  assert.equal(explanationSource({ deterministic: false }).evidenceDeterministic, true);
  assert.equal(explanationSource({ deterministic: false, summarySource: "rules" }).source, "rules");
  assert.match(explanationSource({ deterministic: false }).label, /不改任何数值/);
});

test("emptyResultGuidance keeps only non-empty API strings", () => {
  assert.deepEqual(emptyResultGuidance({}), { summary: null, suggestions: [] });
  assert.deepEqual(
    emptyResultGuidance({ summary: " 两人时间上限过低 ", suggestions: ["放宽到 30 分钟", " ", 3, "换出行方式"] }),
    { summary: "两人时间上限过低", suggestions: ["放宽到 30 分钟", "换出行方式"] },
  );
});

test("budgetHint warns below 10 minutes without blocking", () => {
  assert.equal(BUDGET_SOFT_MIN, 10);
  assert.match(budgetHint(5)!, /不足 10 分钟/);
  assert.match(budgetHint(9)!, /15–30 分钟/);
  assert.equal(budgetHint(10), null);
  assert.equal(budgetHint(75), null);
  assert.equal(budgetHint(null), null);
  assert.equal(budgetHint(Number.NaN), null);
});

test("plazaCloneLabel never shows a cold '0 次复刻'", () => {
  assert.equal(plazaCloneLabel(0), "待首次复刻");
  assert.equal(plazaCloneLabel(1), "1 次复刻");
  assert.equal(plazaCloneLabel(12), "12 次复刻");
});

test("itinerarySummary sums walk links after the meeting point and the planned stays", () => {
  const out = itinerarySummary([
    { order: 1, walkFromPreviousMinutes: 0, stayMinutes: 45 },
    { order: 2, walkFromPreviousMinutes: 6.4, stayMinutes: 45 },
    { order: 3, walkFromPreviousMinutes: 3.6, stayMinutes: 45 },
  ]);
  assert.deepEqual(out, { stops: 3, walkMinutes: 10, stayMinutes: 135 });
});

test("VALUE keeps the field shape ValuePage and StoryHome read, and stays honest about the stage", () => {
  for (const k of ["title", "thesis", "principle", "cost"] as const) assert.equal(typeof VALUE.business[k], "string");
  assert.equal(VALUE.business.payers.length, 3);
  for (const p of VALUE.business.payers) for (const k of ["who", "buys", "settle", "metric"] as const) assert.ok(p[k].length > 0);
  assert.match(VALUE.business.principle, /不能改变候选集与名次/);
  assert.match(VALUE.stage.body, /没有付费用户/);
  assert.ok(VALUE.stage.steps.length >= 3);
});
