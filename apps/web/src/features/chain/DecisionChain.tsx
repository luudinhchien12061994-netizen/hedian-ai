import {
  ArrowRight,
  CheckCircle2,
  Clock,
  CloudSun,
  Compass,
  Database,
  Filter,
  Grid2x2,
  Loader2,
  MapPin,
  Route,
  Scale,
  Search,
  Sparkles,
  Trophy,
} from "lucide-react";
import type { SpatialComputeResult } from "@hedian/contracts";
import { TOUR_ANCHORS } from "../../content/story";
import { FairnessFrontier } from "../frontier/FairnessFrontier";

export interface DecisionChainProps {
  variant?: "full" | "compact";
  result?: SpatialComputeResult | null;
  computing?: boolean;
  computeProgress?: { stage: string; message: string; percent: number } | null;
  computeElapsedSec?: number;
  /** Attach data-tour="chain" on the full container (default true for full, false for compact/live overlay). */
  tourAnchor?: boolean;
  onOpenFull?: () => void;
}

const SSE_ORDER = [
  "accepted",
  "geocoding",
  "candidate_generation",
  "matrix_screening",
  "poi_enrichment",
  "weather_enrichment",
  "qianyu_enrichment",
  "ranking",
] as const;

type SseStageKey = (typeof SSE_ORDER)[number];

interface ChainNodeDef {
  id: string;
  label: string;
  stage: SseStageKey;
  icon: typeof Grid2x2;
}

const CHAIN_NODES: ChainNodeDef[] = [
  { id: "grid", label: "地址网格化", stage: "geocoding", icon: Grid2x2 },
  { id: "seeds", label: "生成种子", stage: "candidate_generation", icon: Compass },
  { id: "seedChecks", label: "种子核验", stage: "matrix_screening", icon: MapPin },
  { id: "around", label: "周边搜索", stage: "poi_enrichment", icon: Search },
  { id: "routes", label: "逐人路线核验", stage: "qianyu_enrichment", icon: Route },
  { id: "weather", label: "天气预报", stage: "weather_enrichment", icon: CloudSun },
  { id: "qianyu", label: "千舆缓存", stage: "qianyu_enrichment", icon: Sparkles },
  { id: "pareto", label: "帕累托比较", stage: "ranking", icon: Filter },
  { id: "ranking", label: "公平排序", stage: "ranking", icon: Scale },
  { id: "result", label: "展示结果", stage: "ranking", icon: Trophy },
];

const STAGE_LABEL: Record<string, string> = {
  geocoding: "地址网格化",
  candidate_generation: "生成种子",
  matrix_screening: "种子核验",
  poi_enrichment: "周边搜索",
  weather_enrichment: "目标日期预报",
  qianyu_enrichment: "逐人路线核验与千舆缓存",
  ranking: "帕累托与公平排序",
};

const WEATHER_STATUS_LABEL: Record<string, string> = {
  fresh: "目标日期预报",
  stale: "缓存预报",
  unavailable: "无可用预报",
  ignored: "已忽略天气",
};

const QIANYU_STATUS_LABEL: Record<string, string> = {
  fresh: "已命中缓存",
  stale: "缓存",
  unavailable: "未使用/无缓存",
  ignored: "未启用",
};

const INTERFACE_LABEL: Record<string, string> = {
  "/v3/direction/transit/integrated": "公交路线规划",
  "/v3/direction/driving": "驾车路线规划",
  "/v3/direction/walking": "步行路线规划",
  "/v4/direction/bicycling": "骑行路线规划",
  "/v3/distance": "驾车距离矩阵",
  "/v3/place/around": "周边地点搜索",
  "/v3/place/text": "关键词搜索",
  "/v3/weather/weatherInfo": "城市天气预报",
  "/v3/geocode/regeo": "逆地理编码",
  "/v3/geocode/geo": "地理编码",
  "amap-mcp": "高德官方 MCP",
  "qianyu/profile": "千舆客群画像",
  "qianyu/isochrone": "千舆等时圈",
  "qianyu/personal-map": "千舆专属地图",
};

const isRouteInterface = (key: string) => /\/direction\/|\/distance\b/i.test(key);

function fmtMs(ms: number | undefined): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return null;
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

function sumInterfaces(
  interfaces: Record<string, { sent: number; cacheHits: number }> | undefined,
  matcher: (key: string) => boolean,
): { sent: number; cacheHits: number; total: number } | null {
  if (!interfaces) return null;
  let found = false;
  let sent = 0;
  let cacheHits = 0;
  for (const [k, v] of Object.entries(interfaces)) {
    if (matcher(k)) {
      found = true;
      sent += v.sent;
      cacheHits += v.cacheHits;
    }
  }
  return found ? { sent, cacheHits, total: sent + cacheHits } : null;
}

function stageStatus(
  nodeStage: SseStageKey,
  computing: boolean,
  currentStage: string | undefined,
  hasResult: boolean,
): "done" | "active" | "pending" {
  if (computing) {
    const curIdx = SSE_ORDER.indexOf((currentStage as SseStageKey) ?? "accepted");
    const nodeIdx = SSE_ORDER.indexOf(nodeStage);
    if (curIdx <= 0) return nodeIdx === 1 ? "active" : "pending";
    if (nodeIdx < curIdx) return "done";
    if (nodeIdx === curIdx) return "active";
    return "pending";
  }
  return hasResult ? "done" : "pending";
}

function buildNodeMetrics(
  nodeId: string,
  result: SpatialComputeResult | null | undefined,
): { primary?: string; details: string[]; ms?: string | null } {
  if (!result) return { details: [] };
  const audit = result.audit;
  const funnel = audit?.funnel;
  const interfaces = audit?.interfaces;
  const stageMs = audit?.stageMs;
  const qy = audit?.qianyu;
  const details: string[] = [];

  switch (nodeId) {
    case "grid": {
      const geo = sumInterfaces(interfaces, (k) => /\/geocode\//i.test(k));
      if (geo) {
        details.push(`逆地理 实调 ${geo.sent} · 缓存 ${geo.cacheHits}`);
      }
      return {
        primary: "500m 网格",
        details,
        ms: fmtMs(stageMs?.geocoding),
      };
    }
    case "seeds": {
      return {
        primary: funnel ? `${funnel.seeds} 颗种子` : undefined,
        details,
        ms: fmtMs(stageMs?.candidate_generation),
      };
    }
    case "seedChecks": {
      const mat = sumInterfaces(interfaces, (k) => /\/distance\b/i.test(k));
      if (mat && mat.total > 0) {
        details.push(`距离矩阵 ${mat.total} 次（实调 ${mat.sent} · 缓存 ${mat.cacheHits}）`);
      }
      return {
        primary: funnel ? `逻辑核验 ${funnel.seedChecks} 次` : undefined,
        details,
        ms: fmtMs(stageMs?.matrix_screening),
      };
    }
    case "around": {
      const placeIf = sumInterfaces(interfaces, (k) => /\/place\//i.test(k));
      const searchPhysical = audit?.searches?.reduce((s, x) => s + x.physical, 0);
      if (funnel) {
        details.push(
          result.mode === "hexie"
            ? `过滤住宅池 ${funnel.publicPool} 处`
            : `过滤公共场所 ${funnel.publicPool} 处`,
        );
      }
      if (placeIf) {
        details.push(`搜索 实调 ${placeIf.sent} · 缓存 ${placeIf.cacheHits}`);
      } else if (searchPhysical != null) {
        details.push(`外部检索 ${searchPhysical} 次`);
      }
      return {
        primary: funnel
          ? `去重 ${funnel.placesFound} 处`
          : searchPhysical != null
            ? `外部检索 ${searchPhysical} 次`
            : undefined,
        details,
        ms: fmtMs(stageMs?.poi_enrichment),
      };
    }
    case "routes": {
      const checked = funnel?.checked ?? audit?.checked;
      const routeIf = sumInterfaces(interfaces, isRouteInterface);
      if (routeIf) {
        details.push(`实调 ${routeIf.sent} · 缓存 ${routeIf.cacheHits}`);
      }
      if (funnel) {
        details.push(`候选 ${funnel.attempted} → 完成 ${funnel.checked} 处`);
      } else if (audit) {
        details.push(`高德外部实调 ${audit.lbsCalls} 次`);
      }
      return {
        primary: routeIf
          ? `${routeIf.total} 条路线`
          : checked != null
            ? `核验 ${checked} 处候选`
            : undefined,
        details,
      };
    }
    case "weather": {
      const wIf = sumInterfaces(interfaces, (k) => /weather/i.test(k));
      if (wIf) details.push(`预报 实调 ${wIf.sent} · 缓存 ${wIf.cacheHits}`);
      return {
        primary: WEATHER_STATUS_LABEL[result.dataStatus.weather] ?? result.dataStatus.weather,
        details,
        ms: fmtMs(stageMs?.weather_enrichment),
      };
    }
    case "qianyu": {
      if (qy) {
        const hits = qy.isochroneHits + qy.profileHits + qy.personalMapHits;
        details.push(`缓存命中 ${hits} 次`);
        if (hits > 0) {
          details.push(
            `画像 ${qy.profileHits} · 等时圈 ${qy.isochroneHits} · 专属图 ${qy.personalMapHits}`,
          );
        }
      } else {
        details.push(QIANYU_STATUS_LABEL[result.dataStatus.qianyu] ?? result.dataStatus.qianyu);
      }
      return {
        primary: qy ? `本次 ${qy.creditsConsumed} 积分` : QIANYU_STATUS_LABEL[result.dataStatus.qianyu],
        details,
        ms: fmtMs(stageMs?.qianyu_enrichment),
      };
    }
    case "pareto": {
      const feasible = funnel?.feasible ?? audit?.feasible;
      const dominated = audit?.dominatedCount;
      if (feasible != null) details.push(`全员可行 ${feasible} 处`);
      if (dominated != null) details.push(`非前沿地点 ${dominated} 处`);
      return {
        primary:
          funnel
            ? `保留 ${funnel.pareto} 处`
            : dominated != null
              ? `淘汰 ${dominated} 处`
              : feasible != null
                ? `可行 ${feasible} 处`
                : undefined,
        details,
      };
    }
    case "ranking": {
      details.push(
        result.scoreConfidence === "full" ? "完整信号排序" : "按共同可用信号排序",
      );
      return {
        primary: `最远者权重 ${Math.round(result.weights.tMax * 100)}%`,
        details,
        ms: fmtMs(stageMs?.ranking),
      };
    }
    case "result": {
      const displayed = funnel?.displayed ?? result.candidates.length;
      const top1 = result.candidates[0];
      if (top1) {
        details.push(`当前首选 ${top1.center.name}`);
      }
      return {
        primary: displayed===result.candidates.length?`展示 ${displayed} 处`:`初选 ${displayed} 处，当前可选 ${result.candidates.length} 处`,
        details,
      };
    }
    default:
      return { details };
  }
}

export function DecisionChain({
  variant = "full",
  result,
  computing = false,
  computeProgress = null,
  computeElapsedSec = 0,
  tourAnchor,
  onOpenFull,
}: DecisionChainProps) {
  const audit = result?.audit;
  const funnel = audit?.funnel;
  const interfaces = audit?.interfaces;
  const stageMs = audit?.stageMs;
  const qy = audit?.qianyu;
  const hasResult = Boolean(result);

  const routeStats = sumInterfaces(interfaces, isRouteInterface);

  const webStats = interfaces
    ? Object.entries(interfaces).reduce(
        (acc, [name, v]) =>
          name.startsWith("qianyu") || name.startsWith("mcp")
            ? acc
            : { sent: acc.sent + v.sent, cacheHits: acc.cacheHits + v.cacheHits },
        { sent: 0, cacheHits: 0 },
      )
    : null;

  const interfaceTotals = interfaces
    ? Object.values(interfaces).reduce(
        (acc, v) => ({ sent: acc.sent + v.sent, cacheHits: acc.cacheHits + v.cacheHits }),
        { sent: 0, cacheHits: 0 },
      )
    : null;

  const sortedInterfaces = interfaces
    ? Object.entries(interfaces).sort(([, a], [, b]) => {
        const ta = a.sent + a.cacheHits;
        const tb = b.sent + b.cacheHits;
        if (tb !== ta) return tb - ta;
        return b.sent - a.sent;
      })
    : [];

  const totalStageMs = stageMs
    ? Object.values(stageMs).reduce((sum, v) => sum + v, 0)
    : null;

  if (variant === "compact") {
    const funnelSteps: { label: string; value: number }[] = [];
    if (funnel) {
      funnelSteps.push(
        { label: "种子", value: funnel.seeds },
        { label: "去重地点", value: funnel.placesFound },
        { label: "核验候选", value: funnel.checked },
        { label: "可行", value: funnel.feasible },
        { label: "帕累托保留", value: funnel.pareto },
        { label: "展示", value: funnel.displayed },
      );
    } else if (audit) {
      funnelSteps.push(
        { label: "核验候选", value: audit.checked },
        { label: "可行", value: audit.feasible },
        { label: "展示", value: result?.candidates.length ?? 0 },
      );
    }

    return (
      <div className="rounded-2xl border border-slate-200/90 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
            {computing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" />
            ) : (
              <Route className="h-3.5 w-3.5 text-teal-600" />
            )}
            <span>空间智能决策链</span>
          </span>
          {onOpenFull && (
            <button
              type="button"
              onClick={onOpenFull}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-[11px] font-semibold text-teal-800 transition hover:bg-teal-100 sm:min-h-0 sm:px-2 sm:py-0.5"
            >
              <span>展开完整链条</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>

        {computing && computeProgress && (
          <div className="mt-2 rounded-xl border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-[11px] text-teal-900">
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span className="truncate">{computeProgress.message}</span>
              <span className="shrink-0 font-mono">{computeProgress.percent}%</span>
            </div>
          </div>
        )}

        {funnelSteps.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
            {funnelSteps.map((item, idx) => (
              <span key={item.label} className="inline-flex items-center gap-1">
                <span className="rounded-lg border border-slate-200/80 bg-slate-50 px-2 py-0.5 font-medium text-slate-700">
                  {item.label}{" "}
                  <strong className="font-mono tabular-nums text-teal-800">{item.value}</strong>
                </span>
                {idx < funnelSteps.length - 1 && (
                  <ArrowRight className="h-3 w-3 shrink-0 text-slate-300" />
                )}
              </span>
            ))}
          </div>
        )}

        {(audit || qy || routeStats || interfaceTotals) && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
            {routeStats ? (
              <span>
                逐人路线 <strong className="font-mono text-slate-800">{routeStats.total}</strong> 条：实调{" "}
                <strong className="font-mono text-slate-700">{routeStats.sent}</strong> · 缓存{" "}
                <strong className="font-mono text-teal-700">{routeStats.cacheHits}</strong>
              </span>
            ) : audit ? (
              <span>
                高德外部实调 <strong className="font-mono text-slate-700">{audit.lbsCalls}</strong> 次
              </span>
            ) : null}
            {audit?.dominatedCount != null && (
              <span>
                非前沿地点 <strong className="font-mono text-slate-700">{audit.dominatedCount}</strong> 处
              </span>
            )}
            {interfaceTotals && (
              <span>
                全部接口 实调 <strong className="font-mono text-slate-700">{interfaceTotals.sent}</strong> · 缓存{" "}
                <strong className="font-mono text-teal-700">{interfaceTotals.cacheHits}</strong>
              </span>
            )}
            {qy && (
              <span>
                本次千舆 <strong className="font-mono text-teal-700">{qy.creditsConsumed}</strong> 积分
              </span>
            )}
          </div>
        )}
      </div>
    );
  }

  // Full variant
  const shouldAttachTour = tourAnchor ?? true;

  return (
    <div
      data-tour={shouldAttachTour ? TOUR_ANCHORS.chain : undefined}
      className="space-y-4 text-xs text-slate-700"
    >
      {/* Live Computing Header */}
      {computing && (
        <div className="rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50 via-white to-emerald-50/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-bold text-teal-900">
              <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
              <span>实时计算进行中：{computeProgress?.message ?? "正在按高德真实路网逐人实算…"}</span>
            </span>
            <span className="rounded-full bg-teal-600 px-2.5 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
              {computeProgress?.percent ?? 8}%{computeElapsedSec > 0 ? ` · ${computeElapsedSec}s` : ""}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-teal-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all duration-300"
              style={{ width: `${Math.max(8, computeProgress?.percent ?? 8)}%` }}
            />
          </div>
        </div>
      )}

      {/* Summary KPI Strip (Strictly real audit numbers only) */}
      {hasResult && audit && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3">
            <div className="text-[11px] font-medium text-slate-500">
              {routeStats ? "逐人路线（含距离矩阵）" : "高德外部实调（未含缓存）"}
            </div>
            <div className="mt-1 font-mono text-lg font-extrabold tabular-nums text-slate-900">
              {routeStats ? (
                <>
                  {routeStats.total} <span className="text-[11px] font-medium text-slate-500">条</span>
                </>
              ) : (
                <>
                  {audit.lbsCalls} <span className="text-[11px] font-medium text-slate-500">次</span>
                </>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {routeStats
                ? `实调 ${routeStats.sent} · 缓存 ${routeStats.cacheHits}`
                : `核验 ${funnel?.checked ?? audit.checked} 处候选 · 可行 ${funnel?.feasible ?? audit.feasible} 处`}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3">
            <div className="text-[11px] font-medium text-slate-500">
              {interfaceTotals ? "全部接口（实调 / 缓存）" : "周边外部检索"}
            </div>
            <div className="mt-1 font-mono text-lg font-extrabold tabular-nums text-teal-800">
              {interfaceTotals ? (
                <>
                  {interfaceTotals.sent}
                  <span className="mx-1 text-slate-300">/</span>
                  {interfaceTotals.cacheHits}
                </>
              ) : (
                <>
                  {audit.searches.reduce((s, x) => s + x.physical, 0)}
                  <span className="text-[11px] font-medium text-slate-500">
                    /{audit.basicSearchLimit} 次
                  </span>
                </>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {interfaceTotals
                ? `本次外部 LBS 计费调用 ${audit.lbsCalls} 次`
                : "受单次上限保护"}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3">
            <div className="text-[11px] font-medium text-slate-500">非前沿地点</div>
            <div className="mt-1 font-mono text-lg font-extrabold tabular-nums text-slate-900">
              {audit.dominatedCount != null ? (
                <>
                  {audit.dominatedCount} <span className="text-[11px] font-medium text-slate-500">处</span>
                </>
              ) : (
                <span className="text-sm font-semibold text-slate-500">无审计数据</span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {funnel
                ? `核验 ${funnel.checked} → 可行 ${funnel.feasible} → 保留 ${funnel.pareto}`
                : `可行 ${audit.feasible} → 展示 ${result?.candidates.length ?? 0} 处`}
            </div>
          </div>

          <div className="rounded-2xl border border-teal-200/80 bg-teal-50/60 p-3">
            <div className="text-[11px] font-medium text-teal-800">本次千舆积分</div>
            <div className="mt-1 font-mono text-lg font-extrabold tabular-nums text-teal-900">
              {qy ? (
                <>
                  {qy.creditsConsumed} <span className="text-[11px] font-medium text-teal-700">积分</span>
                </>
              ) : (
                <span className="text-sm font-semibold text-teal-700">无审计数据</span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-teal-700">
              {qy
                ? `缓存命中 ${qy.isochroneHits + qy.profileHits + qy.personalMapHits} 次`
                : `千舆状态：${QIANYU_STATUS_LABEL[result?.dataStatus.qianyu ?? "unavailable"] ?? "—"}`}
            </div>
          </div>
        </div>
      )}

      {/* 10-Stage Visual Chain */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-900">
            从出发地到推荐结果的 10 步决策链
          </span>
          {totalStageMs != null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
              <Clock className="h-3 w-3 text-slate-400" />
              记录阶段耗时合计 {fmtMs(totalStageMs)}
            </span>
          )}
        </div>

        <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {CHAIN_NODES.map((node, idx) => {
            const st = stageStatus(node.stage, computing, computeProgress?.stage, hasResult);
            const metrics = buildNodeMetrics(node.id, computing ? null : result);
            const Icon = node.icon;

            return (
              <li
                key={node.id}
                className={`relative flex flex-col justify-between rounded-2xl border p-2.5 transition ${
                  st === "active"
                    ? "border-teal-500 bg-teal-600 text-white shadow-md ring-2 ring-teal-500/25"
                    : st === "done"
                      ? "border-slate-200/90 bg-slate-50/75 text-slate-800"
                      : "border-slate-200 bg-slate-50/60 text-slate-600"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 font-bold">
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-lg text-[10px] ${
                          st === "active"
                            ? "bg-white/20 text-white"
                            : st === "done"
                              ? "bg-teal-100 text-teal-800"
                              : "bg-slate-200/70 text-slate-500"
                        }`}
                      >
                        {st === "active" ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : st === "done" ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          idx + 1
                        )}
                      </span>
                      <span className="text-[11px] leading-tight">{node.label}</span>
                    </span>
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        st === "active" ? "text-teal-100" : st === "done" ? "text-teal-600" : "text-slate-300"
                      }`}
                    />
                  </div>

                  {metrics.primary && (
                    <div
                      className={`mt-2 font-mono text-xs font-extrabold tabular-nums ${
                        st === "active" ? "text-white" : "text-slate-900"
                      }`}
                    >
                      {metrics.primary}
                    </div>
                  )}

                  {metrics.details.length > 0 && (
                    <div className="mt-1 space-y-0.5">
                      {metrics.details.map((d, i) => (
                        <div
                          key={i}
                          className={`truncate text-[11px] ${
                            st === "active" ? "text-teal-100" : "text-slate-500"
                          }`}
                          title={d}
                        >
                          {d}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {metrics.ms && (
                  <div
                    className={`mt-2 flex items-center justify-end font-mono text-[11px] ${
                      st === "active" ? "text-teal-100" : "text-slate-600"
                    }`}
                  >
                    {metrics.ms}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {/* Fairness Frontier Scatter Plot near Pareto Elimination (auto-hides when audit.checkedCandidates is absent) */}
      {!computing && hasResult && <FairnessFrontier result={result} tourAnchor={false} />}

      {/* Capability Call Evidence Matrix (full single-screen judge matrix) */}
      {hasResult && !computing && (
        <div
          data-testid="capability-evidence-matrix"
          className="rounded-2xl border border-teal-200/80 bg-white p-3.5"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <Sparkles className="h-3.5 w-3.5 text-teal-700" />
              <span>本任务高德能力与算法调用证据矩阵</span>
            </span>
            <span className="text-[11px] font-medium text-slate-600">
              {typeof audit?.physicalCalls === "number" && typeof audit?.cacheHits === "number"
                ? `全接口合计：实调 ${audit.physicalCalls} · 缓存 ${audit.cacheHits}（以下按能力层拆列，不重复相加）`
                : "严格区分实调 / 缓存 / 降级 / 未记录边界"}
            </span>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200/80">
            <table className="w-full min-w-[540px] border-collapse text-left text-[11px]">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th className="whitespace-nowrap px-2.5 py-1.5 font-bold">能力层</th>
                  <th className="px-2.5 py-1.5 font-bold">业务用途</th>
                  <th className="px-2.5 py-1.5 font-bold">本轮实调 / 缓存</th>
                  <th className="px-2.5 py-1.5 font-bold">降级与成本边界</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                <tr>
                  <td className="whitespace-nowrap px-2.5 py-1.5 font-semibold text-slate-900">高德 Web 服务</td>
                  <td className="px-2.5 py-1.5">编码、周边检索、4 方式逐人路线核验</td>
                  <td className="px-2.5 py-1.5 font-mono tabular-nums">
                    {webStats
                      ? `实调 ${webStats.sent} · 缓存 ${webStats.cacheHits}${routeStats ? `（路线 ${routeStats.sent}/${routeStats.cacheHits}）` : ""}`
                      : typeof audit?.physicalCalls === "number" && typeof audit?.cacheHits === "number"
                        ? `全接口实调 ${audit.physicalCalls} · 缓存 ${audit.cacheHits}（含增强）`
                        : "未记录"}
                  </td>
                  <td className="px-2.5 py-1.5 text-slate-600">5 QPS 限流；主任务常规 LBS ≤64、搜索 ≤3、天气 ≤1；无路线标缺测不填零</td>
                </tr>
                <tr>
                  <td className="whitespace-nowrap px-2.5 py-1.5 font-semibold text-slate-900">高德天气预报</td>
                  <td className="px-2.5 py-1.5">对照目标时段户外暴露，计算天气惩罚</td>
                  <td className="px-2.5 py-1.5 font-medium">
                    {WEATHER_STATUS_LABEL[result?.dataStatus?.weather ?? "unavailable"] ?? "未记录"}
                  </td>
                  <td className="px-2.5 py-1.5 text-slate-600">单任务 ≤1 次；缺测时整组天气权重归零并重归一</td>
                </tr>
                <tr>
                  <td className="whitespace-nowrap px-2.5 py-1.5 font-semibold text-slate-900">高德千舆增强</td>
                  <td className="px-2.5 py-1.5">官方真等时圈、500m 观测窗口到访规模、专属地图</td>
                  <td className="px-2.5 py-1.5 font-mono tabular-nums">
                    {QIANYU_STATUS_LABEL[result?.dataStatus?.qianyu ?? "unavailable"] ?? "按需"}
                    {audit?.qianyu ? `（画像 ${audit.qianyu.profileHits} · 圈 ${audit.qianyu.isochroneHits}，已计入全接口合计）` : ""}
                  </td>
                  <td className="px-2.5 py-1.5 text-slate-600">三态账本防刷（主流程 0 积分）；非实时客流，组内不齐不计权</td>
                </tr>
                <tr>
                  <td className="whitespace-nowrap px-2.5 py-1.5 font-semibold text-slate-900">高德官方 MCP</td>
                  <td className="px-2.5 py-1.5">启动探活 + 右侧「AI 找店」周边与详情核验</td>
                  <td className="px-2.5 py-1.5 text-slate-700">按需触发（不冒充主计算实调）</td>
                  <td className="px-2.5 py-1.5 text-slate-600">4s 超时自动回退 Web REST，并保留调用轨迹</td>
                </tr>
                <tr>
                  <td className="whitespace-nowrap px-2.5 py-1.5 font-semibold text-slate-900">AI 与确定性引擎</td>
                  <td className="px-2.5 py-1.5">AI 仅做自然语言解析/解释；排序由纯函数确定性求解</td>
                  <td className="px-2.5 py-1.5 font-mono tabular-nums">
                    {audit?.totalMs != null ? `本轮耗时 ${fmtMs(audit.totalMs)}` : "耗时未记录"}
                  </td>
                  <td className="px-2.5 py-1.5 text-slate-600">大模型不打分、不编造门店、不代人同意；无模型仍可全流程求解</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p
            data-testid="dataflow-audit-note"
            className="mt-2 text-[10px] leading-relaxed text-slate-600"
          >
            数据流口径：上表统计直出本轮服务端 job 审计字段；千舆缓存命中仅表明历史观测字段在本轮可用（组内齐全才进入活力权重，不齐则归零重归一），不代表实时客流，亦不作为随机消融因果证明。
          </p>
        </div>
      )}

      {/* Interface Call Breakdown (only shown when audit.interfaces exists) */}
      {sortedInterfaces.length > 0 && (
        <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <Database className="h-3.5 w-3.5 text-teal-600" />
              <span>接口调用与缓存明细</span>
            </span>
            {routeStats && (
              <span className="text-[11px] text-slate-500">
                其中路线类接口合计 {routeStats.total} 条（实调 {routeStats.sent} · 缓存 {routeStats.cacheHits}）
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {sortedInterfaces.map(([name, stat]) => {
              const active = stat.sent + stat.cacheHits > 0;
              const friendly = INTERFACE_LABEL[name];
              return (
                <div
                  key={name}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] ${
                    active
                      ? "border-slate-200/80 bg-slate-50/80"
                      : "border-slate-100 bg-slate-50/35 opacity-60"
                  }`}
                >
                  <div className="min-w-0">
                    {friendly && (
                      <div className="truncate text-[11px] font-semibold text-slate-800">
                        {friendly}
                      </div>
                    )}
                    <code
                      className="block truncate font-mono text-[11px] text-slate-500"
                      title={name}
                    >
                      {name}
                    </code>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-600">
                    实调 <strong>{stat.sent}</strong> · 缓存{" "}
                    <strong className="text-teal-700">{stat.cacheHits}</strong>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Stage Timing Breakdown (only shown when audit.stageMs exists) */}
      {stageMs && Object.keys(stageMs).length > 0 && (
        <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3">
          <div className="mb-2 text-[11px] font-bold text-slate-800">
            各阶段耗时（按 SSE 计算阶段切换计时，非单一接口时延）
          </div>
          {(audit?.totalMs != null || audit?.physicalCalls != null || audit?.cacheHits != null) && (
            <div className="mb-2 flex flex-wrap gap-1.5 text-[11px]">
              {audit.totalMs != null && (
                <span className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-teal-900">
                  本轮总耗时 <strong className="font-mono tabular-nums">{fmtMs(audit.totalMs)}</strong>
                </span>
              )}
              {audit.physicalCalls != null && (
                <span className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-700">
                  外部实调 <strong className="font-mono tabular-nums">{audit.physicalCalls}</strong> 次
                </span>
              )}
              {audit.cacheHits != null && (
                <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-emerald-900">
                  缓存命中 <strong className="font-mono tabular-nums">{audit.cacheHits}</strong> 次
                </span>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(stageMs).map(([key, ms]) => (
              <span
                key={key}
                className="rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[11px] text-slate-700"
              >
                {STAGE_LABEL[key] ?? key}{" "}
                <strong className="font-mono tabular-nums text-teal-800">{fmtMs(ms)}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Honest footnote */}
      {!hasResult && !computing && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          尚未产生本次计算账目。启动任意示范或点击「开始计算」后，每一环的真实调用与淘汰数字会出现在这里。
        </div>
      )}

      {hasResult && !funnel && !interfaces && (
        <p className="text-[11px] text-slate-500">
          注：本条结果来自较早缓存，无完整漏斗或接口分项审计数据，未记录项已标示「无审计数据」，不作补零或估算。
        </p>
      )}
    </div>
  );
}
