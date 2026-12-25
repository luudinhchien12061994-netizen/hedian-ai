import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  bootstrapMeanCI,
  buildResearchAuditCsv,
  buildResearchAuditJson,
  buildResearchAuditMarkdown,
  computeEvaluationRigor,
  exactWilcoxonSignedRank,
  giniCoefficient,
  jainFairnessIndex,
  runRouteCounterfactual,
  type EvalGroupInput,
} from "../src/features/evaluation/fairnessStats.ts";
import { V7_TRIALS } from "../src/features/evaluation/v7TrialsData.ts";

const sourceRoot = new URL("../../../", import.meta.url);

test("V7 archive preserves all group, candidate, member and midpoint second values", () => {
  const archive = JSON.parse(readFileSync(new URL("docs/v7-trials.json", sourceRoot), "utf8")) as {
    id: string;
    dateTime: string;
    members: { station: string; mode: string; limit: number }[];
    checked: number;
    feasible: number;
    qianyu: object;
    ranked: { name: string; seconds: number[] }[];
    midpoint: number[];
    timeComparable: boolean;
  }[];
  assert.equal(V7_TRIALS.length, archive.length);
  for (let index = 0; index < archive.length; index++) {
    const raw = archive[index];
    const copied = V7_TRIALS[index];
    assert.equal(copied.id, raw.id);
    assert.equal(copied.dateTime, raw.dateTime);
    assert.deepEqual(copied.members, raw.members);
    assert.equal(copied.checked, raw.checked);
    assert.equal(copied.feasible, raw.feasible);
    assert.deepEqual(copied.qianyu, raw.qianyu);
    assert.deepEqual(copied.ranked, raw.ranked);
    assert.deepEqual(copied.midpoint, raw.midpoint);
    assert.equal(copied.timeComparable, raw.timeComparable);
  }
});

test("exact Wilcoxon removes near-zero pairs, handles ties and is two-sided", () => {
  assert.deepEqual(exactWilcoxonSignedRank([]), { n: 0, wPositive: 0, stat: 0, pTwoSided: 1 });
  const allPositive = exactWilcoxonSignedRank([1, 2, 3, 4]);
  assert.equal(allPositive.n, 4);
  assert.equal(allPositive.wPositive, 10);
  assert.equal(allPositive.stat, 0);
  assert.equal(allPositive.pTwoSided, 0.125);
  const tied = exactWilcoxonSignedRank([1, -1, 0, 1e-10]);
  assert.equal(tied.n, 2);
  assert.equal(tied.wPositive, 1.5);
  assert.equal(tied.stat, 1.5);
  assert.equal(tied.pTwoSided, 1);
});

test("bootstrap is reproducible and fairness indices cover equal and zero vectors", () => {
  const first = bootstrapMeanCI([1, 2, 3, 4], { seed: 42, reps: 500 });
  assert.deepEqual(bootstrapMeanCI([1, 2, 3, 4], { seed: 42, reps: 500 }), first);
  assert.equal(first.mean, 2.5);
  assert.equal(first.median, 2.5);
  assert.equal(first.reps, 500);
  assert.equal(first.seed, 42);
  assert.equal(jainFairnessIndex([0, 0, 0]), 1);
  assert.equal(jainFairnessIndex([2, 2, 2]), 1);
  assert.equal(giniCoefficient([0, 0]), 0);
  assert.equal(giniCoefficient([4, 4, 4]), 0);
  assert.equal(giniCoefficient([0, 0, 10]), 2 / 3);
});

test("fixed evaluation reproduces study comparisons, counts and audit exports", () => {
  const archive = JSON.parse(readFileSync(new URL("apps/api/src/evaluation.json", sourceRoot), "utf8")) as {
    groups: EvalGroupInput[];
  };
  const rigor = computeEvaluationRigor(archive.groups);
  assert.equal(rigor.sampleCount, 15);
  assert.equal(rigor.cityCount, 5);
  assert.equal(rigor.vsMidpoint.improvedCount, 14);
  assert.equal(rigor.vsMidpoint.worseCount, 1);
  assert.equal(rigor.vsMinTotal.sameVenueCount, 8);
  assert.equal(rigor.vsMinTotal.switchedCount, 7);
  assert.ok(Math.abs(rigor.vsMidpoint.meanSavedMin - 10.92) < 0.01);
  assert.ok(Math.abs(rigor.vsMidpoint.ci95[0] - 6.46) < 0.02);
  assert.ok(Math.abs(rigor.vsMidpoint.ci95[1] - 15.40) < 0.02);
  assert.equal(rigor.vsMidpoint.wilcoxonP, 0.00115966796875);
  assert.equal(rigor.vsMidpoint.wilcoxonP.toFixed(4), "0.0012");
  assert.ok(Math.abs(rigor.vsMinTotal.allMaxSavedCi95[0] - 0.34) < 0.03);
  assert.ok(Math.abs(rigor.vsMinTotal.allMaxSavedCi95[1] - 3.84) < 0.03);
  assert.equal(rigor.vsMinTotal.allMaxWilcoxonP, 0.015625);
  assert.ok(Math.abs(rigor.vsMinTotal.pofMean - 1.0375) < 0.0002);
  assert.equal(rigor.vsMinTotal.pofMaxGroupId, "shenzhen-1");
  assert.ok(Math.abs(rigor.vsMinTotal.pofMax - 1.1709) < 0.0001);

  const csv = buildResearchAuditCsv(rigor);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.equal(csv.trimEnd().split(/\r?\n/).length, 16);
  const json = JSON.parse(buildResearchAuditJson(rigor, { paired: 4 }));
  assert.equal(json.rigor.sampleCount, 15);
  assert.deepEqual(json.careSummary, { paired: 4 });
  const markdown = buildResearchAuditMarkdown(rigor);
  assert.match(markdown, /深圳第 1 组/);
  assert.match(markdown, /成都第 3 组/);
  assert.match(markdown, /非全城因果外推/);
});

test("route counterfactual uses source seconds, personal caps and allowed Pareto candidates", () => {
  const trial = V7_TRIALS.find((item) => item.id === "chengdu-1")!;
  const result = runRouteCounterfactual(trial, { alpha: 0.5, maxPersonalDetourMin: 0 });
  assert.equal(result.totalCount, 6);
  assert.equal(result.reference.name, "凯德广场(魅力城店)");
  assert.ok(result.allowedCount < result.totalCount);
  assert.ok(result.candidates.filter((item) => item.isPareto).every((item) => item.allowed));
  assert.ok(result.candidates.every((item) => item.pof >= 1));
  assert.ok(result.winner?.allowed);
  assert.equal(result.midpointTotalSec, trial.midpoint.reduce((sum, value) => sum + value, 0));
  const unrestricted = runRouteCounterfactual(trial, { alpha: 0, maxPersonalDetourMin: null });
  assert.equal(unrestricted.allowedCount, unrestricted.totalCount);
  assert.equal(unrestricted.winner?.name, unrestricted.reference.name);
});
