import type { V7TrialGroup } from "./v7TrialsData";

export type EvalMetric = {
  name: string;
  maxMinutes: number | null;
  totalMinutes: number | null;
  spreadMinutes?: number | null;
};

export type EvalGroupInput = {
  id: string;
  city?: string;
  top1?: EvalMetric | null;
  minTotal?: EvalMetric | null;
  midpoint?: EvalMetric | null;
  ranked?: readonly { name: string; seconds: readonly number[] }[];
  midpointSeconds?: readonly number[];
  timeComparable?: boolean;
};

export type EvaluationRigor = {
  sampleCount: number;
  cityCount: number;
  vsMidpoint: {
    improvedCount: number;
    worseCount: number;
    tiedCount: number;
    meanSavedMin: number;
    medianSavedMin: number;
    ci95: [number, number];
    wilcoxonP: number;
  };
  vsMinTotal: {
    sameVenueCount: number;
    switchedCount: number;
    allMaxSavedMeanMin: number;
    allMaxSavedCi95: [number, number];
    allMaxWilcoxonP: number;
    allTotalDeltaMeanMin: number;
    switchedMaxSavedMeanMin: number;
    switchedTotalDeltaMeanMin: number;
    pofMean: number;
    pofMax: number;
    pofMaxGroupId: string;
  };
  rows: {
    id: string;
    city: string;
    top1Name: string;
    minTotalName: string;
    switched: boolean;
    midpointSavedMin: number | null;
    vsMinTotalMaxSavedMin: number;
    vsMinTotalSumDeltaMin: number;
    pofRatio: number;
  }[];
};

const EPSILON = 1e-9;
const DEFAULT_SEED = 20261208;
const DEFAULT_REPS = 10000;

function mean(values: readonly number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function median(values: readonly number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function quantile(values: readonly number[], probability: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const fraction = position - lower;
  return sorted[lower] + (sorted[Math.min(lower + 1, sorted.length - 1)] - sorted[lower]) * fraction;
}

export function exactWilcoxonSignedRank(
  diffs: readonly number[],
): { n: number; wPositive: number; stat: number; pTwoSided: number } {
  const nonzero = diffs
    .filter((value) => Number.isFinite(value) && Math.abs(value) > EPSILON)
    .map((value) => ({ value, abs: Math.abs(value) }))
    .sort((a, b) => a.abs - b.abs);
  const ranks = new Array<number>(nonzero.length);

  for (let start = 0; start < nonzero.length;) {
    let end = start + 1;
    while (end < nonzero.length && Math.abs(nonzero[end].abs - nonzero[start].abs) <= EPSILON) end++;
    const averageRank = ((start + 1) + end) / 2;
    for (let index = start; index < end; index++) ranks[index] = averageRank;
    start = end;
  }

  const totalRank = ranks.reduce((sum, rank) => sum + rank, 0);
  const wPositive = ranks.reduce((sum, rank, index) => sum + (nonzero[index].value > 0 ? rank : 0), 0);
  if (!nonzero.length) return { n: 0, wPositive: 0, stat: 0, pTwoSided: 1 };

  let extreme = 0;
  const combinations = 2 ** nonzero.length;
  for (let mask = 0; mask < combinations; mask++) {
    let sumPositive = 0;
    for (let index = 0; index < ranks.length; index++) {
      if ((mask & (1 << index)) !== 0) sumPositive += ranks[index];
    }
    if (Math.abs(sumPositive - totalRank / 2) + EPSILON >= Math.abs(wPositive - totalRank / 2)) extreme++;
  }

  return {
    n: nonzero.length,
    wPositive,
    stat: Math.min(wPositive, totalRank - wPositive),
    pTwoSided: extreme / combinations,
  };
}

export function bootstrapMeanCI(
  values: readonly number[],
  options: { seed?: number; reps?: number } = {},
): { mean: number; median: number; ciLow: number; ciHigh: number; reps: number; seed: number } {
  const sample = values.filter(Number.isFinite);
  const seed = options.seed ?? DEFAULT_SEED;
  const reps = Math.max(1, Math.floor(options.reps ?? DEFAULT_REPS));
  if (!sample.length) return { mean: 0, median: 0, ciLow: 0, ciHigh: 0, reps, seed };

  let state = seed >>> 0;
  const draws = new Array<number>(reps);
  for (let replicate = 0; replicate < reps; replicate++) {
    let total = 0;
    for (let index = 0; index < sample.length; index++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      total += sample[Math.floor((state / 0x100000000) * sample.length)];
    }
    draws[replicate] = total / sample.length;
  }
  return {
    mean: mean(sample),
    median: median(sample),
    ciLow: quantile(draws, 0.025),
    ciHigh: quantile(draws, 0.975),
    reps,
    seed,
  };
}

export function jainFairnessIndex(values: readonly number[]): number {
  if (!values.length) return 1;
  const total = values.reduce((sum, value) => sum + value, 0);
  const squares = values.reduce((sum, value) => sum + value * value, 0);
  return squares === 0 ? 1 : (total * total) / (values.length * squares);
}

export function giniCoefficient(values: readonly number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].map((value) => Math.max(0, value)).sort((a, b) => a - b);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  if (total === 0) return 0;
  const weighted = sorted.reduce((sum, value, index) => sum + (2 * (index + 1) - sorted.length - 1) * value, 0);
  return weighted / (sorted.length * total);
}

function metricFromRaw(
  group: EvalGroupInput,
  kind: "top1" | "minTotal" | "midpoint",
): { name: string; maxMinutes: number; totalMinutes: number; spreadMinutes?: number } | null {
  const metric = group[kind];
  if (metric) {
    if (metric.maxMinutes == null || metric.totalMinutes == null) return null;
    return {
      name: metric.name,
      maxMinutes: metric.maxMinutes,
      totalMinutes: metric.totalMinutes,
      spreadMinutes: metric.spreadMinutes ?? undefined,
    };
  }
  if (kind === "midpoint" && group.midpointSeconds) {
    const seconds = group.midpointSeconds;
    return {
      name: "直线几何中点",
      maxMinutes: (Math.max(...seconds) ?? 0) / 60,
      totalMinutes: seconds.reduce((sum, value) => sum + value, 0) / 60,
    };
  }
  if (kind !== "midpoint" && group.ranked?.length) {
    const ranked = group.ranked.map((candidate) => ({
      name: candidate.name,
      maxMinutes: Math.max(...candidate.seconds) / 60,
      totalMinutes: candidate.seconds.reduce((sum, value) => sum + value, 0) / 60,
    }));
    return kind === "top1"
      ? ranked[0]
      : ranked.reduce((best, candidate) => candidate.totalMinutes < best.totalMinutes ? candidate : best);
  }
  return null;
}

export function computeEvaluationRigor(groups: readonly EvalGroupInput[]): EvaluationRigor {
  const rows: EvaluationRigor["rows"] = [];
  const midpointDiffs: number[] = [];
  const maxSaved: number[] = [];
  const totalDelta: number[] = [];
  const pofRatios: { id: string; ratio: number }[] = [];
  let sameVenueCount = 0;
  let switchedCount = 0;

  for (const group of groups) {
    const top1 = metricFromRaw(group, "top1");
    const minTotal = metricFromRaw(group, "minTotal");
    const midpoint = group.timeComparable === false ? null : metricFromRaw(group, "midpoint");
    if (!top1 || !minTotal) continue;

    const switched = top1.name !== minTotal.name;
    if (switched) switchedCount++;
    else sameVenueCount++;
    const saved = minTotal.maxMinutes - top1.maxMinutes;
    const delta = top1.totalMinutes - minTotal.totalMinutes;
    const pofRatio = minTotal.totalMinutes > 0 ? top1.totalMinutes / minTotal.totalMinutes : 1;
    const midpointSavedMin = midpoint ? midpoint.maxMinutes - top1.maxMinutes : null;
    maxSaved.push(saved);
    totalDelta.push(delta);
    pofRatios.push({ id: group.id, ratio: pofRatio });
    if (midpointSavedMin != null) midpointDiffs.push(midpointSavedMin);
    rows.push({
      id: group.id,
      city: group.city ?? "",
      top1Name: top1.name,
      minTotalName: minTotal.name,
      switched,
      midpointSavedMin,
      vsMinTotalMaxSavedMin: saved,
      vsMinTotalSumDeltaMin: delta,
      pofRatio,
    });
  }

  const midpointBootstrap = bootstrapMeanCI(midpointDiffs);
  const maxBootstrap = bootstrapMeanCI(maxSaved);
  const maxPof = pofRatios.reduce((best, row) => row.ratio > best.ratio ? row : best, { id: "", ratio: 0 });
  const switchedRows = rows.filter((row) => row.switched);
  return {
    sampleCount: rows.length,
    cityCount: new Set(rows.map((row) => row.city).filter(Boolean)).size,
    vsMidpoint: {
      improvedCount: midpointDiffs.filter((value) => value > EPSILON).length,
      worseCount: midpointDiffs.filter((value) => value < -EPSILON).length,
      tiedCount: midpointDiffs.filter((value) => Math.abs(value) <= EPSILON).length,
      meanSavedMin: mean(midpointDiffs),
      medianSavedMin: median(midpointDiffs),
      ci95: [midpointBootstrap.ciLow, midpointBootstrap.ciHigh],
      wilcoxonP: exactWilcoxonSignedRank(midpointDiffs).pTwoSided,
    },
    vsMinTotal: {
      sameVenueCount,
      switchedCount,
      allMaxSavedMeanMin: mean(maxSaved),
      allMaxSavedCi95: [maxBootstrap.ciLow, maxBootstrap.ciHigh],
      allMaxWilcoxonP: exactWilcoxonSignedRank(maxSaved).pTwoSided,
      allTotalDeltaMeanMin: mean(totalDelta),
      switchedMaxSavedMeanMin: mean(switchedRows.map((row) => row.vsMinTotalMaxSavedMin)),
      switchedTotalDeltaMeanMin: mean(switchedRows.map((row) => row.vsMinTotalSumDeltaMin)),
      pofMean: mean(pofRatios.map((row) => row.ratio)),
      pofMax: maxPof.ratio,
      pofMaxGroupId: maxPof.id,
    },
    rows,
  };
}

export type CounterfactualCandidate = {
  name: string;
  maxSec: number;
  totalSec: number;
  spreadSec: number;
  memberDeltasSec: number[];
  maxPersonalDetourSec: number;
  groupNetDeltaSec: number;
  jain: number;
  gini: number;
  pof: number;
  allowed: boolean;
  isPareto: boolean;
  utility: number;
};

export type RouteCounterfactual = {
  midpointMaxSec: number;
  midpointTotalSec: number;
  reference: CounterfactualCandidate;
  winner: CounterfactualCandidate | null;
  allowedCount: number;
  totalCount: number;
  candidates: CounterfactualCandidate[];
  phaseTransitions: { alpha: number; winnerName: string }[];
};

export function runRouteCounterfactual(
  trial: V7TrialGroup,
  params: { alpha: number; maxPersonalDetourMin: number | null },
): RouteCounterfactual {
  const referenceRaw = trial.ranked.reduce((best, row) =>
    row.seconds.reduce((sum, value) => sum + value, 0) <
      best.seconds.reduce((sum, value) => sum + value, 0) ? row : best,
  );
  const referenceTotal = referenceRaw.seconds.reduce((sum, value) => sum + value, 0);
  const candidates: CounterfactualCandidate[] = trial.ranked.map((row) => {
    const totalSec = row.seconds.reduce((sum, value) => sum + value, 0);
    const memberDeltasSec = row.seconds.map((value, index) => value - referenceRaw.seconds[index]);
    const maxSec = Math.max(...row.seconds);
    return {
      name: row.name,
      maxSec,
      totalSec,
      spreadSec: maxSec - Math.min(...row.seconds),
      memberDeltasSec,
      maxPersonalDetourSec: Math.max(0, ...memberDeltasSec),
      groupNetDeltaSec: totalSec - referenceTotal,
      jain: jainFairnessIndex(row.seconds),
      gini: giniCoefficient(row.seconds),
      pof: referenceTotal > 0 ? totalSec / referenceTotal : 1,
      allowed: params.maxPersonalDetourMin == null ||
        Math.max(0, ...memberDeltasSec) <= params.maxPersonalDetourMin * 60 + 1e-6,
      isPareto: false,
      utility: Number.POSITIVE_INFINITY,
    };
  });

  for (const candidate of candidates) {
    candidate.isPareto = candidate.allowed && !candidates.some((other) =>
      other !== candidate &&
      other.allowed &&
      other.maxSec <= candidate.maxSec &&
      other.totalSec <= candidate.totalSec &&
      (other.maxSec < candidate.maxSec || other.totalSec < candidate.totalSec),
    );
  }

  const allowed = candidates.filter((candidate) => candidate.allowed);
  const minMax = Math.min(...allowed.map((candidate) => candidate.maxSec));
  const maxMax = Math.max(...allowed.map((candidate) => candidate.maxSec));
  const minTotal = Math.min(...allowed.map((candidate) => candidate.totalSec));
  const maxTotal = Math.max(...allowed.map((candidate) => candidate.totalSec));
  const winnerAt = (alpha: number): CounterfactualCandidate | null => {
    if (!allowed.length) return null;
    for (const candidate of allowed) {
      const normMax = maxMax === minMax ? 0 : (candidate.maxSec - minMax) / (maxMax - minMax);
      const normTotal = maxTotal === minTotal ? 0 : (candidate.totalSec - minTotal) / (maxTotal - minTotal);
      candidate.utility = alpha * normMax + (1 - alpha) * normTotal;
    }
    return allowed.reduce((best, candidate) =>
      candidate.utility < best.utility - EPSILON ? candidate : best);
  };

  const winner = winnerAt(Math.min(1, Math.max(0, params.alpha)));
  const phaseTransitions: RouteCounterfactual["phaseTransitions"] = [];
  let previousName: string | null = null;
  for (let step = 0; step <= 20; step++) {
    const alpha = step / 20;
    const phaseWinner = winnerAt(alpha);
    const name = phaseWinner?.name ?? "";
    if (previousName != null && name !== previousName) phaseTransitions.push({ alpha, winnerName: name });
    previousName = name;
  }
  winnerAt(Math.min(1, Math.max(0, params.alpha)));

  const reference = candidates.find((candidate) => candidate.name === referenceRaw.name)!;
  return {
    midpointMaxSec: Math.max(...trial.midpoint),
    midpointTotalSec: trial.midpoint.reduce((sum, value) => sum + value, 0),
    reference,
    winner,
    allowedCount: allowed.length,
    totalCount: candidates.length,
    candidates,
    phaseTransitions,
  };
}

function csvCell(value: string | number | boolean | null): string {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildResearchAuditCsv(rigor: EvaluationRigor): string {
  const header = [
    "组ID", "城市", "合点首选", "合计最短门店", "是否换店",
    "相对几何中点最长节省(分钟)", "相对合计最短最长节省(分钟)",
    "相对合计最短全组增量(分钟)", "PoF比值",
  ];
  const rows = rigor.rows.map((row) => [
    row.id, row.city, row.top1Name, row.minTotalName, row.switched,
    row.midpointSavedMin, row.vsMinTotalMaxSavedMin, row.vsMinTotalSumDeltaMin, row.pofRatio,
  ]);
  return `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export function buildResearchAuditJson(
  rigor: EvaluationRigor,
  careSummary?: unknown,
): string {
  return JSON.stringify({
    method: "固定15组配对观察；最长行程节省=对照最长分钟-合点首选最长分钟；全组增量=合点首选总分钟-合计最短总分钟；PoF=合点首选总分钟/合计最短总分钟。",
    seed: DEFAULT_SEED,
    disclaimer: "统计描述固定已测样本及其抽样不确定性，不代表全城或全国人群因果外推；路线时长为查询时估计。",
    rigor,
    careSummary: careSummary ?? null,
  }, null, 2);
}

export function buildResearchAuditMarkdown(
  rigor: EvaluationRigor,
  careSummary?: unknown,
): string {
  const midpoint = rigor.vsMidpoint;
  const total = rigor.vsMinTotal;
  return [
    "# 固定评测研究摘要",
    "",
    `- 样本单位：同一组出发成员和同一证据快照下的组级配对，共 ${rigor.sampleCount} 组、${rigor.cityCount} 城；成员不是独立样本。`,
    "- 配对方向：正值表示合点首选最长行程更短；相对合计最短的全组增量正值表示首选全组总用时更多。",
    `- 相对几何中点：${midpoint.improvedCount} 组更短、${midpoint.worseCount} 组更长、${midpoint.tiedCount} 组持平；平均节省 ${midpoint.meanSavedMin.toFixed(2)} 分钟，95% bootstrap CI [${midpoint.ci95[0].toFixed(2)}, ${midpoint.ci95[1].toFixed(2)}] 分钟；精确配对 Wilcoxon p=${midpoint.wilcoxonP.toFixed(4)}。`,
    `- 相对合计最短门店：${total.sameVenueCount} 组同店、${total.switchedCount} 组换店；最长行程平均节省 ${total.allMaxSavedMeanMin.toFixed(2)} 分钟，95% bootstrap CI [${total.allMaxSavedCi95[0].toFixed(2)}, ${total.allMaxSavedCi95[1].toFixed(2)}] 分钟；精确配对 Wilcoxon p=${total.allMaxWilcoxonP.toFixed(4)}。全组总用时平均增量 ${total.allTotalDeltaMeanMin.toFixed(2)} 分钟；PoF 均值 ${total.pofMean.toFixed(4)}、最大 ${total.pofMax.toFixed(4)}（${total.pofMaxGroupId}）。`,
    "- 反例：深圳第 1 组首选最长 39:46、中点 30:17，首选反而多 9:29；成都第 3 组相对合计最短最长仅少 0:19、全组总用时多 10:37。",
    "- 方法：组级配对差值；Bootstrap 使用固定 LCG 种子 20261208、10,000 次重抽样；Wilcoxon 对非零差值按绝对值平均秩并枚举符号组合。",
    "- 边界：仅描述固定已测样本、非全城因果外推；估计路线不代表未来出发时刻的实时结果。",
    `- 关怀摘要：${careSummary == null ? "未附加" : JSON.stringify(careSummary)}`,
    "",
  ].join("\n");
}
