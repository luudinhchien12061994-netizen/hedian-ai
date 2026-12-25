import { useMemo, useState } from "react";
import { Compass } from "lucide-react";
import type { BaselineComparison, SpatialComputeResult } from "@hedian/contracts";
import { useBaseline } from "../spatial/BaselineCard";
import {
  REASON_LABELS,
  STATUS_LABELS,
  buildFrontierConclusion,
  extractCheckedCandidates,
  projectFrontierLayout,
  resolveFrontierData,
  type CheckedCandidateReason,
  type PlottedCandidate,
} from "./frontierMath";

export interface FairnessFrontierProps {
  result: SpatialComputeResult | null | undefined;
  /** Optional preloaded baseline; if omitted, reuses BaselineCard's deduplicated cache when checkedCandidates exists. */
  baseline?: BaselineComparison | null;
  /** Compact mode for narrower sidebars (e.g. ResultsPanel). */
  compact?: boolean;
  /** Attach data-tour="frontier" (default true). */
  tourAnchor?: boolean;
  /** Optional click handler when user selects a displayed candidate point. */
  onSelectCandidate?: (candidateId: string) => void;
  /** Optional active candidateId to emphasize on the plot. */
  selectedCandidateId?: string | null;
}

type InspectTarget =
  | { kind: "candidate"; item: PlottedCandidate }
  | {
      kind: "midpoint";
      name: string;
      maxRawMinutes: number;
      totalMinutes: number;
      rawRangeMinutes: number | null;
    };

const fmtMin = (v: number | null | undefined): string => {
  if (v == null || !Number.isFinite(v)) return "未知";
  return Math.abs(v - Math.round(v)) < 0.05 ? `${Math.round(v)} 分钟` : `${v.toFixed(1)} 分钟`;
};

const STATUS_BADGE_CLASS: Record<PlottedCandidate["status"], string> = {
  displayed: "border-teal-200 bg-teal-50 text-teal-800",
  pareto: "border-sky-200 bg-sky-50 text-sky-800",
  dominated: "border-slate-200 bg-slate-100 text-slate-600",
  infeasible: "border-rose-200 bg-rose-50 text-rose-800",
};

const CALLOUT_STYLE: Record<
  "top1" | "minTotal" | "midpoint",
  { bg: string; stroke: string; text: string }
> = {
  top1: { bg: "#0F766E", stroke: "#F59E0B", text: "#FFFFFF" },
  minTotal: { bg: "#EEF2FF", stroke: "#4F46E5", text: "#3730A3" },
  midpoint: { bg: "#FFF1F2", stroke: "#BE123C", text: "#9F1239" },
};

function starPoints(cx: number, cy: number, outerR: number, innerR: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return pts.join(" ");
}

function trianglePoints(cx: number, cy: number, r: number): string {
  return [
    `${cx.toFixed(1)},${(cy - r).toFixed(1)}`,
    `${(cx + r * 0.92).toFixed(1)},${(cy + r * 0.78).toFixed(1)}`,
    `${(cx - r * 0.92).toFixed(1)},${(cy + r * 0.78).toFixed(1)}`,
  ].join(" ");
}

function diamondPoints(cx: number, cy: number, r: number): string {
  return [
    `${cx.toFixed(1)},${(cy - r).toFixed(1)}`,
    `${(cx + r).toFixed(1)},${cy.toFixed(1)}`,
    `${cx.toFixed(1)},${(cy + r).toFixed(1)}`,
    `${(cx - r).toFixed(1)},${cy.toFixed(1)}`,
  ].join(" ");
}

export function FairnessFrontier({
  result,
  baseline: baselineProp,
  compact = false,
  tourAnchor = true,
  onSelectCandidate,
  selectedCandidateId,
}: FairnessFrontierProps) {
  const checked = useMemo(() => extractCheckedCandidates(result), [result]);
  const hasChecked = Boolean(checked && checked.length > 0);

  // Only tap BaselineCard's shared cache when checkedCandidates actually exists and caller did not pass baseline.
  const cachedBaseline = useBaseline(
    hasChecked && baselineProp === undefined ? result?.jobId : undefined,
    result?.permissionVersion,
  );
  const baseline = baselineProp !== undefined ? baselineProp : cachedBaseline;

  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);

  const resolved = useMemo(() => {
    if (!checked) return null;
    return resolveFrontierData(checked, result, baseline);
  }, [checked, result, baseline]);

  const layout = useMemo(() => {
    if (!resolved || resolved.plotted.length === 0) return null;
    return projectFrontierLayout(
      resolved.plotted,
      resolved.midpoint,
      compact ? 420 : 500,
      compact ? 256 : 272,
    );
  }, [resolved, compact]);

  // Hide entire block cleanly if checkedCandidates is absent or has zero plottable candidates
  if (!checked || !resolved || !layout) return null;

  const activeKey = hoveredKey ?? pinnedKey ?? resolved.top1?.candidateId ?? null;
  const activeTarget: InspectTarget | null = (() => {
    if (activeKey === "__midpoint__" && resolved.midpoint) {
      return { kind: "midpoint", ...resolved.midpoint };
    }
    const found = resolved.plotted.find((p) => p.candidateId === activeKey);
    if (found) return { kind: "candidate", item: found };
    if (resolved.top1) return { kind: "candidate", item: resolved.top1 };
    return resolved.plotted[0] ? { kind: "candidate", item: resolved.plotted[0] } : null;
  })();

  const feasibleCount = checked.filter((c) => c.status !== "infeasible").length;
  const conclusion = buildFrontierConclusion({
    top1: resolved.top1,
    minTotal: resolved.minTotal,
    top1IsMinTotal: resolved.top1IsMinTotal,
    midpoint: resolved.midpoint,
    totalChecked: checked.length,
    feasibleCount,
  });

  const frontierPolyline =
    layout.frontierPoints.length >= 2
      ? layout.frontierPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")
      : null;

  const reasonEntries = (Object.entries(resolved.infeasible.byReason) as Array<
    [CheckedCandidateReason, number]
  >).filter(([, count]) => count > 0);

  return (
    <section
      data-tour={tourAnchor ? "frontier" : undefined}
      data-testid="fairness-frontier"
      aria-label="公平前沿散点图"
      className="rounded-2xl border border-slate-200/90 bg-white p-3.5 text-xs text-slate-700"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 font-bold text-slate-900">
          <Compass className="h-3.5 w-3.5 shrink-0 text-teal-700" />
          <span>公平代价与帕累托前沿（{checked.length} 处逐人核验）</span>
        </div>
        <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
          ↖ 越往左下越优（横轴全员总时 × 纵轴最远成员）
        </span>
      </div>

      {/* Three-tier deterministic rule priority card */}
      <div
        data-testid="three-tier-rules"
        className="mt-2 grid grid-cols-1 gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/90 p-2 text-[11px] sm:grid-cols-3"
      >
        <div className="rounded-lg bg-white px-2 py-1.5 border border-slate-200/70">
          <div className="font-bold text-slate-900">① 路线与上限硬准入</div>
          <p className="mt-0.5 leading-snug text-slate-600">逐人核验路网、个人/绕行上限与长辈关怀，超限或无路线直接排除。</p>
        </div>
        <div className="rounded-lg bg-white px-2 py-1.5 border border-slate-200/70">
          <div className="font-bold text-slate-900">② 帕累托前沿优先</div>
          <p className="mt-0.5 leading-snug text-slate-600">优先保留不被他店全面压过的候选；完整对照视图仍可核对两轴投影。</p>
        </div>
        <div className="rounded-lg bg-white px-2 py-1.5 border border-slate-200/70">
          <div className="font-bold text-slate-900">③ 可复算排序与定案许可</div>
          <p className="mt-0.5 leading-snug text-slate-600">Minimax 负担+方差/极差/均值可复算排序；换店定案须经受影响独立成员本人同意。</p>
        </div>
      </div>

      {/* Scatter Plot SVG */}
      <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-100 bg-slate-50/75 p-1.5">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label={`公平前沿散点图：横轴全员合计分钟，纵轴最远的人分钟，共展示 ${layout.points.length} 个核验候选点`}
        >
          {/* Grid lines & Y-axis ticks */}
          {layout.yAxis.ticks.map((tick) => {
            const y =
              layout.pad.top +
              (1 -
                (tick - layout.yAxis.min) /
                  Math.max(1e-6, layout.yAxis.max - layout.yAxis.min)) *
                (layout.height - layout.pad.top - layout.pad.bottom);
            return (
              <g key={`y-${tick}`}>
                <line
                  x1={layout.pad.left}
                  y1={y}
                  x2={layout.width - layout.pad.right}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <text
                  x={layout.pad.left - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#64748B"
                  fontSize="10.5"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Grid lines & X-axis ticks */}
          {layout.xAxis.ticks.map((tick) => {
            const x =
              layout.pad.left +
              ((tick - layout.xAxis.min) /
                Math.max(1e-6, layout.xAxis.max - layout.xAxis.min)) *
                (layout.width - layout.pad.left - layout.pad.right);
            return (
              <g key={`x-${tick}`}>
                <line
                  x1={x}
                  y1={layout.pad.top}
                  x2={x}
                  y2={layout.height - layout.pad.bottom}
                  stroke="#E2E8F0"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <text
                  x={x}
                  y={layout.height - layout.pad.bottom + 15}
                  textAnchor="middle"
                  fill="#64748B"
                  fontSize="10.5"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Axes */}
          <line
            x1={layout.pad.left}
            y1={layout.height - layout.pad.bottom}
            x2={layout.width - layout.pad.right}
            y2={layout.height - layout.pad.bottom}
            stroke="#94A3B8"
            strokeWidth="1.2"
          />
          <line
            x1={layout.pad.left}
            y1={layout.pad.top}
            x2={layout.pad.left}
            y2={layout.height - layout.pad.bottom}
            stroke="#94A3B8"
            strokeWidth="1.2"
          />

          {/* Axis labels */}
          <text
            x={layout.pad.left + (layout.width - layout.pad.left - layout.pad.right) / 2}
            y={layout.height - 8}
            textAnchor="middle"
            fill="#475569"
            fontSize="11"
            fontWeight="700"
          >
            全员合计（分钟）→
          </text>
          <text
            x={14}
            y={layout.pad.top + (layout.height - layout.pad.top - layout.pad.bottom) / 2}
            textAnchor="middle"
            fill="#475569"
            fontSize="11"
            fontWeight="700"
            transform={`rotate(-90 14 ${layout.pad.top + (layout.height - layout.pad.top - layout.pad.bottom) / 2})`}
          >
            最远的人（分钟）
          </text>

          {/* Pareto Frontier Polyline */}
          {frontierPolyline && (
            <polyline
              points={frontierPolyline}
              fill="none"
              stroke="#0D9488"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="5 3"
              opacity="0.88"
            />
          )}

          {/* Plot candidate points: infeasible & dominated first, then pareto, then displayed/special on top */}
          {[...layout.points]
            .sort((a, b) => {
              const order = (p: PlottedCandidate) =>
                p.isTop1 ? 5 : p.isMinTotal ? 4 : p.status === "displayed" ? 3 : p.status === "pareto" ? 2 : p.status === "dominated" ? 1 : 0;
              return order(a) - order(b);
            })
            .map((p) => {
              const isActive = activeKey === p.candidateId;
              const isSelected = selectedCandidateId === p.candidateId;
              const handleActivate = () => {
                setPinnedKey(p.candidateId);
                if (p.status === "displayed" && onSelectCandidate) {
                  onSelectCandidate(p.candidateId);
                }
              };

              return (
                <g
                  key={p.candidateId}
                  role="button"
                  tabIndex={0}
                  aria-label={`${p.name}，${STATUS_LABELS[p.status]}，最远 ${fmtMin(p.maxRawMinutes)}，全员合计 ${fmtMin(p.totalMinutes)}`}
                  className="cursor-pointer focus:outline-none"
                  onMouseEnter={() => setHoveredKey(p.candidateId)}
                  onMouseLeave={() => setHoveredKey((k) => (k === p.candidateId ? null : k))}
                  onFocus={() => setHoveredKey(p.candidateId)}
                  onBlur={() => setHoveredKey((k) => (k === p.candidateId ? null : k))}
                  onClick={handleActivate}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleActivate();
                    }
                  }}
                >
                  {/* Generous invisible hit area */}
                  <circle cx={p.x} cy={p.y} r="13" fill="transparent" />

                  {(isActive || isSelected) && (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={p.isTop1 ? 12 : 9.5}
                      fill="none"
                      stroke={p.isTop1 ? "#F59E0B" : "#0D9488"}
                      strokeWidth="2"
                      strokeDasharray={isActive ? undefined : "2 2"}
                      opacity="0.9"
                    />
                  )}

                  {p.isTop1 ? (
                    <polygon
                      points={starPoints(p.x, p.y, 8.5, 4.2)}
                      fill="#0D9488"
                      stroke="#F59E0B"
                      strokeWidth="1.8"
                    />
                  ) : p.isMinTotal ? (
                    <polygon
                      points={trianglePoints(p.x, p.y, 7.2)}
                      fill="#4F46E5"
                      stroke="#FFFFFF"
                      strokeWidth="1.6"
                    />
                  ) : p.status === "displayed" ? (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r="6"
                      fill="#0D9488"
                      stroke="#FFFFFF"
                      strokeWidth="1.8"
                    />
                  ) : p.status === "pareto" ? (
                    <rect
                      x={p.x - 4.8}
                      y={p.y - 4.8}
                      width="9.6"
                      height="9.6"
                      rx="2"
                      fill="#0284C7"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                  ) : p.status === "dominated" ? (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r="4.2"
                      fill="#94A3B8"
                      stroke="#FFFFFF"
                      strokeWidth="1.2"
                      opacity="0.85"
                    />
                  ) : (
                    /* Infeasible plotted as distinct X cross */
                    <g stroke="#E11D48" strokeWidth="2" strokeLinecap="round">
                      <line x1={p.x - 4.2} y1={p.y - 4.2} x2={p.x + 4.2} y2={p.y + 4.2} />
                      <line x1={p.x + 4.2} y1={p.y - 4.2} x2={p.x - 4.2} y2={p.y + 4.2} />
                    </g>
                  )}
                </g>
              );
            })}

          {/* Geometric Midpoint Marker (only when baseline exists and time-comparable) */}
          {layout.midpoint && (
            <g
              role="button"
              tabIndex={0}
              aria-label={`直线中点，最远 ${fmtMin(layout.midpoint.maxRawMinutes)}，全员合计 ${fmtMin(layout.midpoint.totalMinutes)}`}
              className="cursor-pointer focus:outline-none"
              onMouseEnter={() => setHoveredKey("__midpoint__")}
              onMouseLeave={() => setHoveredKey((k) => (k === "__midpoint__" ? null : k))}
              onFocus={() => setHoveredKey("__midpoint__")}
              onBlur={() => setHoveredKey((k) => (k === "__midpoint__" ? null : k))}
              onClick={() => setPinnedKey("__midpoint__")}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setPinnedKey("__midpoint__");
                }
              }}
            >
              <circle cx={layout.midpoint.x} cy={layout.midpoint.y} r="13" fill="transparent" />
              {activeKey === "__midpoint__" && (
                <circle
                  cx={layout.midpoint.x}
                  cy={layout.midpoint.y}
                  r="11"
                  fill="none"
                  stroke="#BE123C"
                  strokeWidth="1.8"
                />
              )}
              <polygon
                points={diamondPoints(layout.midpoint.x, layout.midpoint.y, 7)}
                fill="#FFF1F2"
                stroke="#BE123C"
                strokeWidth="2"
              />
            </g>
          )}

          {/* Non-overlapping Callout Labels for Special Points */}
          {layout.callouts.map((c) => {
            const st = CALLOUT_STYLE[c.id];
            const charW = [...c.text].reduce(
              (acc, ch) => acc + (/[\u4e00-\u9fff]/.test(ch) ? 10.2 : 5.8),
              10,
            );
            const rectX =
              c.anchor === "start"
                ? c.labelX - 4
                : c.anchor === "end"
                  ? c.labelX - charW + 4
                  : c.labelX - charW / 2;
            const rectY = c.labelY - 12.5;
            return (
              <g key={c.id} className="pointer-events-none">
                <line
                  x1={c.pointX}
                  y1={c.pointY}
                  x2={c.labelX}
                  y2={c.labelY - 4}
                  stroke={st.stroke}
                  strokeWidth="1"
                  strokeDasharray="2 2"
                  opacity="0.7"
                />
                <rect
                  x={rectX}
                  y={rectY}
                  width={charW}
                  height="17"
                  rx="5"
                  fill={st.bg}
                  stroke={st.stroke}
                  strokeWidth="1"
                  opacity="0.96"
                />
                <text
                  x={c.labelX}
                  y={c.labelY}
                  textAnchor={c.anchor}
                  fill={st.text}
                  fontSize="10"
                  fontWeight="700"
                >
                  {c.text}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Colorblind-Safe Legend (Shape + Color + Label) */}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1">
          <span className="font-bold text-teal-700" aria-hidden="true">★</span>
          <span>合点第一名</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-teal-600" aria-hidden="true" />
          <span>展示</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-sky-600" aria-hidden="true" />
          <span>帕累托保留</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />
          <span>被淘汰</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="font-bold text-rose-600" aria-hidden="true">×</span>
          <span>不可行</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="font-bold text-indigo-600" aria-hidden="true">▲</span>
          <span>只求总时最短</span>
        </span>
        {resolved.midpoint && (
          <span className="inline-flex items-center gap-1">
            <span className="font-bold text-rose-700" aria-hidden="true">◇</span>
            <span>直线中点</span>
          </span>
        )}
        {frontierPolyline && (
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-teal-600" aria-hidden="true" />
            <span>帕累托前沿</span>
          </span>
        )}
      </div>

      {/* Interactive Inspect Readout (hover / tap / keyboard focus) */}
      {activeTarget && (
        <div
          data-testid="frontier-readout"
          className="mt-2.5 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-xs font-bold text-slate-900">
                {activeTarget.kind === "midpoint" ? activeTarget.name : activeTarget.item.name}
              </span>
              {activeTarget.kind === "midpoint" ? (
                <span className="shrink-0 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                  几何平均对照
                </span>
              ) : (
                <span
                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_BADGE_CLASS[activeTarget.item.status]}`}
                >
                  {activeTarget.item.isTop1
                    ? "合点第一名"
                    : STATUS_LABELS[activeTarget.item.status]}
                </span>
              )}
              {activeTarget.kind === "candidate" && activeTarget.item.isMinTotal && (
                <span className="shrink-0 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                  只求总时最短
                </span>
              )}
            </div>
            <span className="text-[11px] text-slate-500">悬停或点选任意点查看</span>
          </div>

          <div className="mt-1.5 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
            <div className="rounded-lg bg-white px-2 py-1">
              <div className="font-sans text-[11px] text-slate-500">最远的人</div>
              <div className="font-bold text-slate-900">
                {fmtMin(
                  activeTarget.kind === "midpoint"
                    ? activeTarget.maxRawMinutes
                    : activeTarget.item.maxRawMinutes,
                )}
              </div>
            </div>
            <div className="rounded-lg bg-white px-2 py-1">
              <div className="font-sans text-[11px] text-slate-500">全员合计</div>
              <div className="font-bold text-slate-900">
                {fmtMin(
                  activeTarget.kind === "midpoint"
                    ? activeTarget.totalMinutes
                    : activeTarget.item.totalMinutes,
                )}
              </div>
            </div>
            <div className="rounded-lg bg-white px-2 py-1">
              <div className="font-sans text-[11px] text-slate-500">成员差距</div>
              <div className="font-bold text-slate-900">
                {fmtMin(
                  activeTarget.kind === "midpoint"
                    ? activeTarget.rawRangeMinutes
                    : activeTarget.item.rawRangeMinutes,
                )}
              </div>
            </div>
          </div>

          {activeTarget.kind === "candidate" &&
            activeTarget.item.status === "infeasible" &&
            activeTarget.item.reason && (
              <div className="mt-1.5 text-[11px] text-rose-700">
                不可行原因：{REASON_LABELS[activeTarget.item.reason]}
              </div>
            )}
        </div>
      )}

      {/* One-Sentence Data-Driven Conclusion */}
      <p className="mt-2.5 text-xs leading-relaxed font-medium text-slate-800">{conclusion}</p>

      {/* Infeasible Count Note (including unplotted candidates with null minutes) */}
      {resolved.infeasible.total > 0 && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
          本轮不可行候选共 {resolved.infeasible.total} 处
          {resolved.infeasible.unplotted > 0
            ? `（其中 ${resolved.infeasible.unplotted} 处缺少完整分钟未落点）`
            : "（均已用 × 标出）"}
          {reasonEntries.length > 0
            ? `：${reasonEntries.map(([r, n]) => `${REASON_LABELS[r]} ${n} 处`).join("、")}。`
            : "。"}
        </p>
      )}
    </section>
  );
}
