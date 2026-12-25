import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFrontierConclusion,
  computeAxisScale,
  computeParetoFrontier,
  extractCheckedCandidates,
  projectFrontierLayout,
  resolveFrontierData,
  summarizeInfeasible,
  type CheckedCandidate,
} from "../src/features/frontier/frontierMath.ts";

// Synthetic test-only fixtures (strictly for unit tests, never imported by UI)
const SAMPLE_CANDIDATES: CheckedCandidate[] = [
  {
    candidateId: "c1",
    name: "合点第一名示例",
    status: "displayed",
    maxRawMinutes: 36,
    totalMinutes: 124,
    rawRangeMinutes: 12,
  },
  {
    candidateId: "c2",
    name: "只求总时最短示例",
    status: "displayed",
    maxRawMinutes: 44,
    totalMinutes: 112,
    rawRangeMinutes: 26,
  },
  {
    candidateId: "c3",
    name: "帕累托中间点",
    status: "pareto",
    maxRawMinutes: 39,
    totalMinutes: 118,
    rawRangeMinutes: 17,
  },
  {
    candidateId: "c4",
    name: "被淘汰点",
    status: "dominated",
    maxRawMinutes: 46,
    totalMinutes: 132,
    rawRangeMinutes: 24,
  },
  {
    candidateId: "c5",
    name: "超预算不可行点",
    status: "infeasible",
    maxRawMinutes: 68,
    totalMinutes: 160,
    rawRangeMinutes: 41,
    reason: "overLimit",
  },
  {
    candidateId: "c6",
    name: "无路线不可行点",
    status: "infeasible",
    maxRawMinutes: null,
    totalMinutes: null,
    rawRangeMinutes: null,
    reason: "noRoute",
  },
];

test("extractCheckedCandidates returns null when field is absent or empty", () => {
  assert.equal(extractCheckedCandidates(null), null);
  assert.equal(extractCheckedCandidates(undefined), null);
  assert.equal(extractCheckedCandidates({ audit: {} } as any), null);
  assert.equal(extractCheckedCandidates({ audit: { checkedCandidates: [] } } as any), null);
});

test("computeParetoFrontier returns lower-left non-dominated points in ascending X order", () => {
  const feasible = SAMPLE_CANDIDATES.filter(
    (c): c is CheckedCandidate & { totalMinutes: number; maxRawMinutes: number } =>
      c.status !== "infeasible" && c.totalMinutes != null && c.maxRawMinutes != null,
  );
  const frontier = computeParetoFrontier(feasible);
  assert.deepEqual(
    frontier.map((p) => p.candidateId),
    ["c2", "c3", "c1"],
  );
  // Strictly increasing X and strictly decreasing Y along frontier
  for (let i = 1; i < frontier.length; i++) {
    assert.ok(frontier[i].totalMinutes >= frontier[i - 1].totalMinutes);
    assert.ok(frontier[i].maxRawMinutes < frontier[i - 1].maxRawMinutes);
  }
});

test("summarizeInfeasible separates plotted vs unplotted null-minute candidates and counts reasons", () => {
  const summary = summarizeInfeasible(SAMPLE_CANDIDATES);
  assert.equal(summary.total, 2);
  assert.equal(summary.plotted, 1);
  assert.equal(summary.unplotted, 1);
  assert.equal(summary.byReason.overLimit, 1);
  assert.equal(summary.byReason.noRoute, 1);
  assert.equal(summary.byReason.careLimit, 0);
});

test("resolveFrontierData identifies top1, minTotal, comparable midpoint, and excludes null-minute points", () => {
  const mockResult = {
    candidates: [{ candidateId: "c1" }],
    audit: { checkedCandidates: SAMPLE_CANDIDATES },
  } as any;

  const comparableBaseline = {
    timeComparable: true,
    midpoint: {
      coord: null,
      offsetMetersToTop1: 2100,
      members: [],
      maxRawMinutes: 52,
      rawRangeMinutes: 30,
      totalMinutes: 138,
      observedAt: "2026-12-08T10:00:00+08:00",
    },
    minTotal: {
      candidateId: "c2",
      name: "只求总时最短示例",
      maxRawMinutes: 44,
      rawRangeMinutes: 26,
      totalMinutes: 112,
    },
    chosen: {
      candidateId: "c1",
      name: "合点第一名示例",
      maxRawMinutes: 36,
      rawRangeMinutes: 12,
      totalMinutes: 124,
    },
  } as any;

  const resolved = resolveFrontierData(SAMPLE_CANDIDATES, mockResult, comparableBaseline);
  // c6 has null minutes so only 5 candidates are plotted
  assert.equal(resolved.plotted.length, 5);
  assert.equal(resolved.top1?.candidateId, "c1");
  assert.equal(resolved.minTotal?.candidateId, "c2");
  assert.equal(resolved.top1IsMinTotal, false);
  assert.ok(resolved.midpoint);
  assert.equal(resolved.midpoint?.maxRawMinutes, 52);

  // Non-comparable baseline must omit midpoint from scatter plot
  const nonComparable = resolveFrontierData(SAMPLE_CANDIDATES, mockResult, {
    ...comparableBaseline,
    timeComparable: false,
  });
  assert.equal(nonComparable.midpoint, null);
});

test("projectFrontierLayout keeps all points and callouts inside SVG bounds", () => {
  const mockResult = { candidates: [{ candidateId: "c1" }] } as any;
  const baseline = {
    timeComparable: true,
    midpoint: {
      coord: null,
      offsetMetersToTop1: 1800,
      members: [],
      maxRawMinutes: 52,
      rawRangeMinutes: 30,
      totalMinutes: 138,
      observedAt: "2026-12-08T10:00:00+08:00",
    },
    minTotal: null,
    chosen: {
      candidateId: "c1",
      name: "合点第一名示例",
      maxRawMinutes: 36,
      rawRangeMinutes: 12,
      totalMinutes: 124,
    },
  } as any;

  const resolved = resolveFrontierData(SAMPLE_CANDIDATES, mockResult, baseline);
  const layout = projectFrontierLayout(resolved.plotted, resolved.midpoint, 420, 256);

  assert.equal(layout.points.length, 5);
  assert.equal(layout.frontierPoints.length, 3);
  assert.equal(layout.callouts.length, 3);

  for (const pt of layout.points) {
    assert.ok(pt.x >= layout.pad.left && pt.x <= layout.width - layout.pad.right);
    assert.ok(pt.y >= layout.pad.top && pt.y <= layout.height - layout.pad.bottom);
  }
  for (const c of layout.callouts) {
    assert.ok(c.labelX >= layout.pad.left && c.labelX <= layout.width - layout.pad.right);
    assert.ok(c.labelY >= layout.pad.top && c.labelY <= layout.height - layout.pad.bottom);
  }
});

test("buildFrontierConclusion computes exact data-driven trade-off without fabricated numbers", () => {
  const mockResult = { candidates: [{ candidateId: "c1" }] } as any;
  const resolved = resolveFrontierData(SAMPLE_CANDIDATES, mockResult, null);
  const text = buildFrontierConclusion({
    top1: resolved.top1,
    minTotal: resolved.minTotal,
    top1IsMinTotal: resolved.top1IsMinTotal,
    midpoint: { name: "直线中点", maxRawMinutes: 50, totalMinutes: 135, rawRangeMinutes: 28 },
    totalChecked: SAMPLE_CANDIDATES.length,
    feasibleCount: 4,
  });
  assert.match(text, /最远的人少 8 分钟/);
  assert.match(text, /全员合计多 12 分钟/);
  assert.match(text, /比直线中点最远的人少 14 分钟/);

  // Same winner for top1 and minTotal
  const singleOnly: CheckedCandidate[] = [
    {
      candidateId: "only",
      name: "唯一最优点",
      status: "displayed",
      maxRawMinutes: 30,
      totalMinutes: 90,
      rawRangeMinutes: 5,
    },
  ];
  const singleRes = resolveFrontierData(singleOnly, { candidates: [{ candidateId: "only" }] } as any, null);
  assert.equal(singleRes.top1IsMinTotal, true);
  const singleText = buildFrontierConclusion({
    top1: singleRes.top1,
    minTotal: singleRes.minTotal,
    top1IsMinTotal: singleRes.top1IsMinTotal,
    midpoint: null,
    totalChecked: 1,
    feasibleCount: 1,
  });
  assert.match(singleText, /同时也是可行候选里全员合计最短/);
});

test("computeAxisScale handles single-value and degenerate inputs safely", () => {
  const single = computeAxisScale([42]);
  assert.ok(single.min < 42 && single.max > 42);
  assert.ok(single.ticks.length >= 2);

  const empty = computeAxisScale([]);
  assert.ok(empty.max > empty.min);
});

test("resolveFrontierData never mislabels top1 or minTotal when server winners are missing from checkedCandidates", () => {
  const mockResult = {
    candidates: [{ candidateId: "missing-top1" }],
    audit: { checkedCandidates: SAMPLE_CANDIDATES },
  } as any;

  const baselineWithUnplottedMinTotal = {
    timeComparable: true,
    midpoint: {
      coord: null,
      offsetMetersToTop1: 1500,
      members: [],
      maxRawMinutes: 50,
      rawRangeMinutes: 25,
      totalMinutes: 140,
      observedAt: "2026-12-08T10:00:00+08:00",
    },
    minTotal: {
      candidateId: "missing-min-total",
      name: "未在 checkedCandidates 中的总时最短",
      maxRawMinutes: 45,
      rawRangeMinutes: 20,
      totalMinutes: 105,
    },
    chosen: {
      candidateId: "missing-top1",
      name: "缺失的第一名",
      maxRawMinutes: 35,
      rawRangeMinutes: 10,
      totalMinutes: 120,
    },
  } as any;

  const resolved = resolveFrontierData(SAMPLE_CANDIDATES, mockResult, baselineWithUnplottedMinTotal);
  assert.equal(resolved.top1, null);
  assert.equal(resolved.minTotal, null);
  assert.equal(resolved.top1IsMinTotal, false);
  assert.equal(resolved.plotted.some((p) => p.isTop1), false);
  assert.equal(resolved.plotted.some((p) => p.isMinTotal), false);
});
