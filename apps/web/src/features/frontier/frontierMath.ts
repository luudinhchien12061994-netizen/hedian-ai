import type { BaselineComparison, Coord, SpatialComputeResult } from "@hedian/contracts";

export type CheckedCandidateStatus = "displayed" | "pareto" | "dominated" | "infeasible";
export type CheckedCandidateReason = "overLimit" | "careLimit" | "noRoute" | "unknown" | "excluded";

/**
 * Contract aligned with sprint/v4/requests/gpt.md Claude #6:
 * result.audit.checkedCandidates?: CheckedCandidate[]
 */
export interface CheckedCandidate {
  candidateId: string;
  name: string;
  coord?: Coord;
  status: CheckedCandidateStatus;
  maxRawMinutes: number | null;
  totalMinutes: number | null;
  rawRangeMinutes: number | null;
  reason?: CheckedCandidateReason;
}

export interface PlottedCandidate {
  candidateId: string;
  name: string;
  status: CheckedCandidateStatus;
  maxRawMinutes: number;
  totalMinutes: number;
  rawRangeMinutes: number | null;
  reason?: CheckedCandidateReason;
  isTop1: boolean;
  isMinTotal: boolean;
  on2DFrontier: boolean;
}

export interface MidpointPlotPoint {
  name: string;
  maxRawMinutes: number;
  totalMinutes: number;
  rawRangeMinutes: number | null;
}

export interface InfeasibleSummary {
  total: number;
  plotted: number;
  unplotted: number;
  byReason: Record<CheckedCandidateReason, number>;
}

export interface AxisScale {
  min: number;
  max: number;
  ticks: number[];
}

export interface CalloutBox {
  id: "top1" | "minTotal" | "midpoint";
  text: string;
  pointX: number;
  pointY: number;
  labelX: number;
  labelY: number;
  anchor: "start" | "end" | "middle";
}

export interface FrontierLayout {
  width: number;
  height: number;
  pad: { top: number; right: number; bottom: number; left: number };
  xAxis: AxisScale;
  yAxis: AxisScale;
  points: Array<PlottedCandidate & { x: number; y: number }>;
  frontierPoints: Array<{ candidateId: string; x: number; y: number }>;
  midpoint: (MidpointPlotPoint & { x: number; y: number }) | null;
  callouts: CalloutBox[];
}

const VALID_STATUSES = new Set<string>(["displayed", "pareto", "dominated", "infeasible"]);
const VALID_REASONS = new Set<string>(["overLimit", "careLimit", "noRoute", "unknown", "excluded"]);

export const REASON_LABELS: Record<CheckedCandidateReason, string> = {
  overLimit: "超出个人时间上限",
  careLimit: "超出关怀步行或换乘上限",
  noRoute: "无可用路线",
  unknown: "路网或步行数据不足",
  excluded: "不符合偏好条件",
};

export const STATUS_LABELS: Record<CheckedCandidateStatus, string> = {
  displayed: "展示候选",
  pareto: "帕累托保留",
  dominated: "被帕累托淘汰",
  infeasible: "不可行",
};

function finiteNumOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * Safely read optional result.audit.checkedCandidates (returns null when absent/empty).
 * Never fabricates data for older jobs or when backend has not delivered the field yet.
 */
export function extractCheckedCandidates(
  result: SpatialComputeResult | null | undefined,
): CheckedCandidate[] | null {
  const raw = (result?.audit as { checkedCandidates?: unknown } | undefined)?.checkedCandidates;
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const out: CheckedCandidate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.candidateId !== "string" || typeof rec.name !== "string") continue;
    if (typeof rec.status !== "string" || !VALID_STATUSES.has(rec.status)) continue;
    const reason =
      typeof rec.reason === "string" && VALID_REASONS.has(rec.reason)
        ? (rec.reason as CheckedCandidateReason)
        : undefined;
    out.push({
      candidateId: rec.candidateId,
      name: rec.name,
      coord: rec.coord as Coord | undefined,
      status: rec.status as CheckedCandidateStatus,
      maxRawMinutes: finiteNumOrNull(rec.maxRawMinutes),
      totalMinutes: finiteNumOrNull(rec.totalMinutes),
      rawRangeMinutes: finiteNumOrNull(rec.rawRangeMinutes),
      ...(reason ? { reason } : {}),
    });
  }
  return out.length > 0 ? out : null;
}

export function summarizeInfeasible(candidates: CheckedCandidate[]): InfeasibleSummary {
  const byReason: Record<CheckedCandidateReason, number> = {
    overLimit: 0,
    careLimit: 0,
    noRoute: 0,
    unknown: 0,
    excluded: 0,
  };
  let total = 0;
  let plotted = 0;
  let unplotted = 0;

  for (const c of candidates) {
    if (c.status !== "infeasible") continue;
    total++;
    if (c.maxRawMinutes != null && c.totalMinutes != null) {
      plotted++;
    } else {
      unplotted++;
    }
    if (c.reason) {
      byReason[c.reason]++;
    }
  }
  return { total, plotted, unplotted, byReason };
}

/**
 * Compute the 2D lower-left Pareto frontier minimizing both totalMinutes (X) and maxRawMinutes (Y)
 * across feasible candidates (status !== "infeasible").
 */
export function computeParetoFrontier<T extends { candidateId: string; totalMinutes: number; maxRawMinutes: number }>(
  feasiblePoints: T[],
): T[] {
  if (feasiblePoints.length === 0) return [];
  const sorted = [...feasiblePoints].sort((a, b) => {
    if (Math.abs(a.totalMinutes - b.totalMinutes) > 1e-9) {
      return a.totalMinutes - b.totalMinutes;
    }
    return a.maxRawMinutes - b.maxRawMinutes;
  });

  const frontier: T[] = [];
  let bestMax = Infinity;
  for (const pt of sorted) {
    if (pt.maxRawMinutes < bestMax - 1e-9) {
      frontier.push(pt);
      bestMax = pt.maxRawMinutes;
    }
  }
  return frontier;
}

export function resolveFrontierData(
  candidates: CheckedCandidate[],
  result: SpatialComputeResult | null | undefined,
  baseline: BaselineComparison | null | undefined,
): {
  plotted: PlottedCandidate[];
  frontierIds: Set<string>;
  top1: PlottedCandidate | null;
  minTotal: PlottedCandidate | null;
  top1IsMinTotal: boolean;
  midpoint: MidpointPlotPoint | null;
  infeasible: InfeasibleSummary;
} {
  const infeasible = summarizeInfeasible(candidates);

  const rawPlottable = candidates.filter(
    (c): c is CheckedCandidate & { maxRawMinutes: number; totalMinutes: number } =>
      c.maxRawMinutes != null && c.totalMinutes != null,
  );

  // Identify HeDian TOP1 strictly by real result TOP1 candidateId (never mislabel a lower-ranked displayed point)
  const resultTop1Id = result?.candidates?.[0]?.candidateId ?? null;
  const top1Id =
    resultTop1Id && rawPlottable.some((c) => c.candidateId === resultTop1Id)
      ? resultTop1Id
      : null;

  // Identify min-total feasible candidate.
  // If baseline.minTotal (or audit.minTotal) is reported by the server, only mark that exact point
  // so it never disagrees with BaselineCard; if it cannot be plotted, omit the min-total marker.
  const feasibleRaw = rawPlottable.filter((c) => c.status !== "infeasible");
  const serverMinTotal = baseline?.minTotal ?? result?.audit?.minTotal ?? null;
  let minTotalId: string | null = null;
  if (serverMinTotal) {
    minTotalId = feasibleRaw.some((c) => c.candidateId === serverMinTotal.candidateId)
      ? serverMinTotal.candidateId
      : null;
  } else if (feasibleRaw.length > 0) {
    const sortedByTotal = [...feasibleRaw].sort((a, b) => {
      if (Math.abs(a.totalMinutes - b.totalMinutes) > 1e-9) return a.totalMinutes - b.totalMinutes;
      return a.maxRawMinutes - b.maxRawMinutes;
    });
    minTotalId = sortedByTotal[0].candidateId;
  }

  // 2D lower-left Pareto frontier over feasible candidates
  const frontierList = computeParetoFrontier(feasibleRaw);
  const frontierIds = new Set(frontierList.map((p) => p.candidateId));

  const plotted: PlottedCandidate[] = rawPlottable.map((c) => ({
    candidateId: c.candidateId,
    name: c.name,
    status: c.status,
    maxRawMinutes: c.maxRawMinutes,
    totalMinutes: c.totalMinutes,
    rawRangeMinutes: c.rawRangeMinutes,
    reason: c.reason,
    isTop1: c.candidateId === top1Id,
    isMinTotal: c.candidateId === minTotalId,
    on2DFrontier: frontierIds.has(c.candidateId),
  }));

  const top1 = plotted.find((p) => p.isTop1) ?? null;
  const minTotal = plotted.find((p) => p.isMinTotal) ?? null;
  const top1IsMinTotal = Boolean(top1 && minTotal && top1.candidateId === minTotal.candidateId);

  // Include geometric midpoint ONLY when baseline is present and time-comparable
  const midpoint: MidpointPlotPoint | null =
    baseline &&
    baseline.timeComparable !== false &&
    baseline.midpoint.totalMinutes != null &&
    baseline.midpoint.maxRawMinutes != null
      ? {
          name: "直线中点",
          totalMinutes: baseline.midpoint.totalMinutes,
          maxRawMinutes: baseline.midpoint.maxRawMinutes,
          rawRangeMinutes: baseline.midpoint.rawRangeMinutes,
        }
      : null;

  return {
    plotted,
    frontierIds,
    top1,
    minTotal,
    top1IsMinTotal,
    midpoint,
    infeasible,
  };
}

function niceStep(range: number, targetTicks: number): number {
  const rough = Math.max(1e-6, range / Math.max(2, targetTicks));
  const pow = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / pow;
  const mult = norm <= 1.2 ? 1 : norm <= 2.2 ? 2 : norm <= 5.2 ? 5 : 10;
  return Math.max(1, mult * pow);
}

export function computeAxisScale(values: number[], targetTicks = 4): AxisScale {
  if (values.length === 0) {
    return { min: 0, max: 60, ticks: [0, 20, 40, 60] };
  }
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = rawMax - rawMin;
  const pad = span < 1e-6 ? Math.max(5, Math.abs(rawMax) * 0.15) : span * 0.14;
  const lo = Math.max(0, rawMin - pad);
  const hi = rawMax + pad;
  const step = niceStep(hi - lo, targetTicks);
  const min = Math.max(0, Math.floor(lo / step) * step);
  const max = Math.ceil(hi / step) * step;
  const safeMax = max <= min ? min + step : max;

  const ticks: number[] = [];
  for (let v = min; v <= safeMax + step * 0.001; v += step) {
    ticks.push(Math.round(v * 10) / 10);
  }
  return { min, max: safeMax, ticks };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function estimateLabelWidth(text: string): number {
  let w = 12;
  for (const ch of text) {
    w += /[\u4e00-\u9fff]/.test(ch) ? 10.5 : 6.2;
  }
  return w;
}

/**
 * Project points, Pareto polyline, midpoint and non-overlapping callout labels into SVG space.
 */
export function projectFrontierLayout(
  plotted: PlottedCandidate[],
  midpoint: MidpointPlotPoint | null,
  width = 460,
  height = 264,
): FrontierLayout {
  const pad = { top: 24, right: 20, bottom: 44, left: 48 };
  const plotW = Math.max(40, width - pad.left - pad.right);
  const plotH = Math.max(40, height - pad.top - pad.bottom);

  const xVals = plotted.map((p) => p.totalMinutes);
  const yVals = plotted.map((p) => p.maxRawMinutes);
  if (midpoint) {
    xVals.push(midpoint.totalMinutes);
    yVals.push(midpoint.maxRawMinutes);
  }

  const xAxis = computeAxisScale(xVals, 4);
  const yAxis = computeAxisScale(yVals, 4);

  const mapX = (val: number) =>
    pad.left + ((val - xAxis.min) / Math.max(1e-6, xAxis.max - xAxis.min)) * plotW;
  const mapY = (val: number) =>
    pad.top + (1 - (val - yAxis.min) / Math.max(1e-6, yAxis.max - yAxis.min)) * plotH;

  const points = plotted.map((p) => ({
    ...p,
    x: mapX(p.totalMinutes),
    y: mapY(p.maxRawMinutes),
  }));

  const frontierPoints = computeParetoFrontier(points.filter((p) => p.status !== "infeasible")).map(
    (p) => ({
      candidateId: p.candidateId,
      x: p.x,
      y: p.y,
    }),
  );

  const midpointProj = midpoint
    ? {
        ...midpoint,
        x: mapX(midpoint.totalMinutes),
        y: mapY(midpoint.maxRawMinutes),
      }
    : null;

  // Collision-avoided callouts for top1, minTotal, midpoint
  const rawTargets: Array<{ id: CalloutBox["id"]; text: string; px: number; py: number }> = [];
  const top1Pt = points.find((p) => p.isTop1);
  const minTotalPt = points.find((p) => p.isMinTotal);

  if (top1Pt) {
    const label = top1Pt.isMinTotal ? "★ 合点第一名（同为总时最短）" : "★ 合点第一名";
    rawTargets.push({ id: "top1", text: label, px: top1Pt.x, py: top1Pt.y });
  }
  if (minTotalPt && !minTotalPt.isTop1) {
    rawTargets.push({ id: "minTotal", text: "▲ 只求总时最短", px: minTotalPt.x, py: minTotalPt.y });
  }
  if (midpointProj) {
    rawTargets.push({ id: "midpoint", text: "◇ 直线中点", px: midpointProj.x, py: midpointProj.y });
  }

  const placedRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const callouts: CalloutBox[] = [];
  const labelH = 18;

  for (const t of rawTargets) {
    const w = estimateLabelWidth(t.text);
    // Try candidate offsets around the point (above-right, above-left, below-right, below-left, centered above/below)
    const candidates: Array<{ lx: number; ly: number; anchor: CalloutBox["anchor"] }> = [
      { lx: t.px + 10, ly: t.py - 12, anchor: "start" },
      { lx: t.px - 10, ly: t.py - 12, anchor: "end" },
      { lx: t.px + 10, ly: t.py + 18, anchor: "start" },
      { lx: t.px - 10, ly: t.py + 18, anchor: "end" },
      { lx: t.px, ly: t.py - 14, anchor: "middle" },
      { lx: t.px, ly: t.py + 20, anchor: "middle" },
    ];

    let best = candidates[0];
    let bestScore = Infinity;

    for (const cand of candidates) {
      const boxLeft =
        cand.anchor === "start" ? cand.lx : cand.anchor === "end" ? cand.lx - w : cand.lx - w / 2;
      const boxRight = boxLeft + w;
      const boxTop = cand.ly - labelH + 4;
      const boxBottom = cand.ly + 4;

      let penalty = 0;
      if (boxLeft < pad.left + 2) penalty += (pad.left + 2 - boxLeft) * 10;
      if (boxRight > width - pad.right - 2) penalty += (boxRight - (width - pad.right - 2)) * 10;
      if (boxTop < pad.top + 2) penalty += (pad.top + 2 - boxTop) * 10;
      if (boxBottom > height - pad.bottom - 2) penalty += (boxBottom - (height - pad.bottom - 2)) * 10;

      for (const r of placedRects) {
        const ox = Math.max(0, Math.min(boxRight, r.x2) - Math.max(boxLeft, r.x1));
        const oy = Math.max(0, Math.min(boxBottom, r.y2) - Math.max(boxTop, r.y1));
        if (ox > 0 && oy > 0) penalty += ox * oy + 500;
      }

      if (penalty < bestScore) {
        bestScore = penalty;
        best = cand;
      }
    }

    // Clamp final box strictly inside chart plot area
    let lx = best.lx;
    let anchor = best.anchor;
    if (anchor === "start" && lx + w > width - pad.right - 2) {
      if (t.px - 10 - w >= pad.left + 2) {
        anchor = "end";
        lx = t.px - 10;
      } else {
        lx = Math.max(pad.left + 2, width - pad.right - 2 - w);
      }
    } else if (anchor === "end" && lx - w < pad.left + 2) {
      if (t.px + 10 + w <= width - pad.right - 2) {
        anchor = "start";
        lx = t.px + 10;
      } else {
        lx = Math.min(width - pad.right - 2, pad.left + 2 + w);
      }
    } else if (anchor === "middle") {
      lx = clamp(lx, pad.left + 2 + w / 2, width - pad.right - 2 - w / 2);
    }
    const ly = clamp(best.ly, pad.top + labelH, height - pad.bottom - 6);

    const x1 = anchor === "start" ? lx : anchor === "end" ? lx - w : lx - w / 2;
    placedRects.push({ x1, y1: ly - labelH + 4, x2: x1 + w, y2: ly + 4 });
    callouts.push({
      id: t.id,
      text: t.text,
      pointX: t.px,
      pointY: t.py,
      labelX: lx,
      labelY: ly,
      anchor,
    });
  }

  return {
    width,
    height,
    pad,
    xAxis,
    yAxis,
    points,
    frontierPoints,
    midpoint: midpointProj,
    callouts,
  };
}

const fmt1 = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));

/**
 * Build one-sentence data-driven conclusion from real candidate & baseline numbers only.
 */
export function buildFrontierConclusion(params: {
  top1: PlottedCandidate | null;
  minTotal: PlottedCandidate | null;
  top1IsMinTotal: boolean;
  midpoint: MidpointPlotPoint | null;
  totalChecked: number;
  feasibleCount: number;
}): string {
  const { top1, minTotal, top1IsMinTotal, midpoint, totalChecked, feasibleCount } = params;

  if (!top1) {
    return `越往左下越优；本轮共核验 ${totalChecked} 处候选，其中 ${feasibleCount} 处全员满足约束。`;
  }

  const parts: string[] = ["越往左下越优"];

  if (top1IsMinTotal) {
    parts.push(`合点第一名「${top1.name}」同时也是可行候选里全员合计最短的地点（最远 ${fmt1(top1.maxRawMinutes)} 分钟、全员合计 ${fmt1(top1.totalMinutes)} 分钟）`);
  } else if (minTotal) {
    const farthestSaved = minTotal.maxRawMinutes - top1.maxRawMinutes;
    const extraTotal = top1.totalMinutes - minTotal.totalMinutes;
    if (farthestSaved >= 0.05 && extraTotal >= 0.05) {
      parts.push(
        `合点第一名比「只求总时最短」最远的人少 ${fmt1(farthestSaved)} 分钟，全员合计多 ${fmt1(extraTotal)} 分钟`,
      );
    } else if (farthestSaved >= 0.05 && extraTotal < 0.05) {
      parts.push(
        `合点第一名比「只求总时最短」最远的人少 ${fmt1(farthestSaved)} 分钟，且全员合计几乎持平`,
      );
    } else if (farthestSaved <= -0.05) {
      parts.push(
        `按原始分钟看「只求总时最短」最远者更短 ${fmt1(-farthestSaved)} 分钟，合点第一名综合了换乘、步行负担与其他信号`,
      );
    } else {
      parts.push(
        `合点第一名与「只求总时最短」最远者持平（${fmt1(top1.maxRawMinutes)} 分钟），全员合计相差 ${fmt1(Math.abs(extraTotal))} 分钟`,
      );
    }
  } else {
    parts.push(
      `合点第一名「${top1.name}」最远的人 ${fmt1(top1.maxRawMinutes)} 分钟、全员合计 ${fmt1(top1.totalMinutes)} 分钟`,
    );
  }

  if (midpoint) {
    const vsMid = midpoint.maxRawMinutes - top1.maxRawMinutes;
    if (vsMid >= 0.5) {
      parts.push(`比直线中点最远的人少 ${fmt1(vsMid)} 分钟`);
    } else if (vsMid <= -0.5) {
      parts.push(`直线中点最远者为 ${fmt1(midpoint.maxRawMinutes)} 分钟`);
    }
  }

  return `${parts.join("；")}。`;
}
