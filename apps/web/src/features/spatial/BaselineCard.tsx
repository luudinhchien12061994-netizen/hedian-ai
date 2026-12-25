import { Suspense, lazy, useEffect, useState } from "react";
import { Loader2, RefreshCw, Scale } from "lucide-react";
import type { BaselineComparison, Hub, Member, Mode, SpatialComputeResult } from "@hedian/contracts";
import { HttpClientError, api } from "../../lib/api";

import { TOUR_ANCHORS } from "../../content/story";
import { useEvaluationFacts } from "../evaluation/evalCache";

const EvaluationPanel = lazy(() => import("../evaluation/EvaluationPanel").then((m) => ({ default: m.EvaluationPanel })));

/* -------------------------------------------------------------------------- data */

interface BaselineResult {
  data: BaselineComparison | null;
  failed: boolean;
}

const cache = new Map<string, Promise<BaselineResult>>();
const resolvedByJob = new Map<string, BaselineComparison>();
export function clearBaselineCache() {
  cache.clear();
  resolvedByJob.clear();
}

/** Read-only helper so SharePosterModal can show verified midpoint saving for the SAME job without extra calls. */
export function getLatestBaselineForHub(
  candidateId: string,
  jobId?: string,
  version?: number,
): BaselineComparison | null {
  if (!jobId) return null;
  const hit = resolvedByJob.get(`${jobId}@${version ?? 0}`);
  if (!hit || hit.chosen.candidateId !== candidateId) return null;
  return hit;
}

const RETRY_DELAYS_MS = [1100, 2300] as const;

function shouldRetryError(err: unknown): boolean {
  if (err instanceof HttpClientError) {
    return err.retryable || err.status === 409 || err.status === 429 || err.status >= 500;
  }
  return true; // Network/abort transient errors
}

function isIncompleteBaseline(b: BaselineComparison, version?: number): boolean {
  if (version != null && (b.permissionVersion ?? 0) < version) return true;
  if (b.midpoint.members.some((m) => m.status === "unknown")) return true;
  return false;
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/**
 * One deduplicated request per job and permission version, shared by every component that shows the comparison.
 * Performs bounded retries on transient errors or partial "unknown" route statuses (e.g. 8-person cold midpoint
 * calculation right after job completion), never fabricating numbers.
 */
function loadBaseline(
  jobId: string,
  version?: number,
  manualAttempt = 0,
  onRetrying?: () => void,
): Promise<BaselineResult> {
  const key = `${jobId}@${version ?? 0}`;
  if (manualAttempt > 0) {
    cache.delete(key);
  }
  let p = cache.get(key);
  if (!p) {
    p = (async (): Promise<BaselineResult> => {
      let lastPartial: BaselineComparison | null = null;
      for (let i = 0; i <= RETRY_DELAYS_MS.length; i++) {
        if (i > 0) {
          onRetrying?.();
          await sleep(RETRY_DELAYS_MS[i - 1]);
        }
        try {
          const b = await api.fetchBaseline(jobId);
          const staleVersion = version != null && (b.permissionVersion ?? 0) < version;
          if (!staleVersion) {
            resolvedByJob.set(key, b);
            lastPartial = b;
          }
          if (!isIncompleteBaseline(b, version)) {
            if (!midpointStats(b) || !b.minTotal || (version != null && b.permissionVersion !== version)) {
              cache.delete(key);
            }
            return { data: b, failed: false };
          }
          // Partial "unknown" or stale version: retry up to RETRY_DELAYS_MS.length times
          if (i === RETRY_DELAYS_MS.length) {
            cache.delete(key);
            return { data: lastPartial, failed: !lastPartial };
          }
        } catch (err) {
          if (!shouldRetryError(err) || i === RETRY_DELAYS_MS.length) {
            cache.delete(key);
            return { data: lastPartial, failed: !lastPartial };
          }
        }
      }
      cache.delete(key);
      return { data: lastPartial, failed: !lastPartial };
    })();
    cache.set(key, p);
  }
  return p;
}

interface BaselineState {
  data: BaselineComparison | null;
  status: "idle" | "loading" | "ready" | "error";
  retrying: boolean;
}

function useBaselineState(
  jobId: string | undefined,
  version?: number,
  attempt = 0,
): BaselineState {
  const key = JSON.stringify([jobId, version, attempt]);
  const [state, setState] = useState<{
    key: string;
    data: BaselineComparison | null;
    status: "loading" | "ready" | "error";
    retrying: boolean;
  } | null>(null);

  useEffect(() => {
    let live = true;
    if (!jobId) return;
    setState({ key, data: null, status: "loading", retrying: false });
    loadBaseline(jobId, version, attempt, () => {
      if (live) {
        setState((prev) =>
          prev && prev.key === key ? { ...prev, retrying: true } : prev,
        );
      }
    }).then((res) => {
      if (!live) return;
      setState({
        key,
        data: res.data,
        status: res.failed ? "error" : "ready",
        retrying: false,
      });
    });
    return () => {
      live = false;
    };
  }, [jobId, version, attempt, key]);

  if (!jobId) return { data: null, status: "idle", retrying: false };
  if (!state || state.key !== key) return { data: null, status: "loading", retrying: false };
  return { data: state.data, status: state.status, retrying: state.retrying };
}

export function useBaseline(jobId: string | undefined, version?: number, attempt = 0) {
  return useBaselineState(jobId, version, attempt).data;
}

interface Stats {
  max: number;
  range: number;
  total: number;
}

/** Rounded to whole minutes first, so every difference shown is consistent with the numbers shown. */
function hubStats(hub: Hub): Stats | null {
  if (!hub.members.length) return null;
  const xs = hub.members.map((m) => m.rawMinutes);
  return {
    max: Math.round(Math.max(...xs)),
    range: Math.round(Math.max(...xs) - Math.min(...xs)),
    total: Math.round(xs.reduce((a, b) => a + b, 0)),
  };
}

function midpointStats(b: BaselineComparison | null): Stats | null {
  const m = b?.midpoint;
  if (!m || m.maxRawMinutes == null || m.rawRangeMinutes == null || m.totalMinutes == null) return null;
  return { max: Math.round(m.maxRawMinutes), range: Math.round(m.rawRangeMinutes), total: Math.round(m.totalMinutes) };
}

/* -------------------------------------------------------------------------- headline */

/** Short headline fact for the verdict card; null when the comparison is not (yet) meaningful. */
export function useMidpointHeadline(jobId: string | undefined, hub: Hub, version?: number): string | null {
  const b = useBaseline(jobId, version);
  const mid = midpointStats(b);
  const own = hubStats(hub);
  // Older jobs planned transit at query time while the midpoint used the appointment: no savings claim then.
  if (!mid || !own || b?.timeComparable === false) return null;
  const saved = mid.max - own.max;
  if (saved >= 1) return `比直线中点：最远的人少 ${saved} 分钟`;
  return null;
}

/* -------------------------------------------------------------------------- why-this-one */

type Weights = SpatialComputeResult["weights"];

/**
 * When another verified candidate is at least as good on every raw-minute measure, the ranking must
 * have been decided by something else. Name it from the actual weighted score terms (lower J wins).
 */
function rankingReasons(a: Hub, b: Hub, w: Weights, mode: Mode): string[] {
  const sa = a.score;
  const sb = b.score;
  const burden = (s: Hub["score"]) => s.tMax * w.tMax + s.tMean * w.tMean + s.variance * w.variance + s.range * w.range;
  const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
  const terms: { gain: number; text: string }[] = [
    {
      gain: burden(sb) - burden(sa),
      text: "按各人时间预算折算后的通行负担更低（公交每次换乘另计 5 分钟，步行段加权）",
    },
    {
      gain: ((sb.weatherPenalty ?? 0) - (sa.weatherPenalty ?? 0)) * w.weather,
      text: "天气暴露更少",
    },
    {
      gain: ((sa.vibrancy ?? 0) - (sb.vibrancy ?? 0)) * w.vibrancy,
      text: `千舆周边活力更高（${pct(sa.vibrancy)} 对 ${pct(sb.vibrancy)}）`,
    },
    {
      gain: ((sa.preferenceMatch ?? 0) - (sb.preferenceMatch ?? 0)) * w.preference,
      text: "更符合成员填写的偏好",
    },
    {
      gain: ((sa.livingCircle15 ?? 0) - (sb.livingCircle15 ?? 0)) * w.livingCircle15,
      text:
        mode === "hexie"
          ? `15 分钟生活圈覆盖更全（${pct(sa.livingCircle15)} 对 ${pct(sb.livingCircle15)}）`
          : "步行可达的配套更全",
    },
  ];
  return terms
    .filter((t) => t.gain > 0.002)
    .sort((x, y) => y.gain - x.gain)
    .slice(0, 2)
    .map((t) => t.text);
}

/* -------------------------------------------------------------------------- card */

export function BaselineCard({
  jobId,
  version,
  hub,
  candidates,
  weights,
  mode,
  members,
}: {
  jobId: string;
  version?: number;
  hub: Hub;
  candidates: Hub[];
  weights: Weights;
  mode: Mode;
  members: Member[];
}) {
  const [attempt, retry] = useState(0);
  const { data: b, status, retrying } = useBaselineState(jobId, version, attempt);
  const [evalOpen, setEvalOpen] = useState(false);
  const evalFacts = useEvaluationFacts();
  const own = hubStats(hub);
  const mid = midpointStats(b);
  if (!own) return null;

  const isLoading = status === "loading";

  // The server picks the min-total place from every verified feasible candidate, which may be outside the top 3
  // shown here, so its minutes come from the baseline itself rather than from the displayed list.
  const minTotal = b?.minTotal && b.minTotal.candidateId !== hub.candidateId ? b.minTotal : null;
  const greedy: Stats | null = minTotal
    ? { max: Math.round(minTotal.maxRawMinutes), range: Math.round(minTotal.rawRangeMinutes), total: Math.round(minTotal.totalMinutes) }
    : null;
  const greedyLabel = b?.minTotalScope === "displayed" ? "展示候选内总时最短" : "只求总时最短";
  const comparable = b?.timeComparable !== false;

  // A lower-ranked verified alternative that is no worse on all three raw measures and strictly better on one:
  // the ranking must then have been decided by something else, which we name below.
  const dominating = candidates
    .filter((c) => c.rank > hub.rank)
    .map((c) => ({ c, s: hubStats(c) }))
    .find(
      ({ s }) =>
        s &&
        s.max <= own.max &&
        s.range <= own.range &&
        s.total <= own.total &&
        (s.max < own.max || s.range < own.range || s.total < own.total),
    );
  const reasons = dominating ? rankingReasons(hub, dominating.c, weights, mode) : [];

  type Col = { key: string; label: string; sub: string; s: Stats | null; ours?: boolean };
  const cols: Col[] = [
    { key: "mid", label: "直线中点", sub: "各人位置取平均", s: mid },
    { key: "ours", label: hub.rank === 1 ? "合点推荐" : `合点 TOP ${hub.rank}`, sub: hub.center.name, s: own, ours: true },
  ];
  if (!b?.minTotal || minTotal) cols.push({ key: "greedy", label: greedyLabel, sub: minTotal?.name ?? (isLoading ? "对比实测中" : ""), s: greedy });

  const rows: { label: string; pick: (s: Stats) => number }[] = [
    { label: "最远的人", pick: (s) => s.max },
    { label: "成员差距", pick: (s) => s.range },
    { label: "全员合计", pick: (s) => s.total },
  ];

  const savedMax = mid ? mid.max - own.max : 0;
  const memberName = (id: string) => members.find((m) => m.memberId === id)?.displayName ?? "成员";
  const worstAtMid = [...(b?.midpoint.members ?? [])]
    .filter((m) => m.rawMinutes != null)
    .sort((x, y) => (y.rawMinutes ?? 0) - (x.rawMinutes ?? 0))[0];

  const lines: string[] = [];
  if (!comparable) {
    lines.push("这是旧版本算出的结果：推荐地点的公交按查询时刻规划，中点按预约时刻规划，两者口径不同，这里只列数字，不做节省归因。");
  } else if (mid && savedMax >= 1) {
    lines.push(
      `去直线中点，最远的${worstAtMid ? `「${memberName(worstAtMid.memberId)}」` : "人"}要 ${mid.max} 分钟；${hub.rank === 1 ? "合点推荐" : "这个方案"}把最远者压到 ${own.max} 分钟。`,
    );
  } else if (mid && savedMax <= -1) {
    lines.push(`这一组里直线中点的最远者反而更短（${mid.max} 对 ${own.max} 分钟）；不过直线中点只是一个坐标，未必有可去的公共地点，本方案按已核验地点的综合负担排序。`);
  }
  if (comparable && greedy && minTotal && greedy.total < own.total && greedy.max > own.max) {
    lines.push(
      `只看全员合计会选「${minTotal.name}」，合计少 ${own.total - greedy.total} 分钟，但最远的人要 ${greedy.max} 分钟、差距拉到 ${greedy.range} 分钟——这正是只算总和会牺牲个别人的地方。`,
    );
  }

  return (
    <div data-tour={TOUR_ANCHORS.baseline} className="rounded-2xl border border-slate-200/90 bg-white p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
        <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <Scale className="h-3.5 w-3.5 shrink-0 text-teal-600" />
          {cols.length >= 3
            ? "三种选法对比（高德路线实测，单位：分钟）"
            : "两种选法对比（本方案同时全员总时最短 · 分钟）"}
        </span>
        {isLoading && (
          <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>{retrying ? "正在重试实测对照路线…" : "正在实测对照路线…"}</span>
          </span>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-100">
        <table className="w-full table-fixed text-[11px]">
          <thead>
            <tr className="bg-slate-50 text-slate-500">
              <th className="w-[24%] px-2 py-1.5 text-left font-medium" />
              {cols.map((c) => (
                <th key={c.key} className={`px-1 py-1.5 text-center font-semibold ${c.ours ? "text-teal-800" : "text-slate-700"}`}>
                  <div className="whitespace-nowrap">{c.label}</div>
                  <div className="truncate text-[11px] font-normal text-slate-500" title={c.sub}>
                    {c.sub}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const presentVals = cols.flatMap((c) => (c.s ? [r.pick(c.s)] : []));
              const best = presentVals.length > 1 ? Math.min(...presentVals) : null;
              return (
                <tr key={r.label} className="border-t border-slate-100">
                  <td className="px-2 py-1.5 text-slate-500">{r.label}</td>
                  {cols.map((c) => {
                    const num = c.s ? r.pick(c.s) : null;
                    const display = num != null ? num : isLoading ? "实测中…" : "缺测";
                    return (
                      <td
                        key={c.key}
                        className={`px-1.5 py-1.5 text-center font-mono tabular-nums ${c.ours ? "bg-teal-50/60" : ""} ${
                          num != null && best != null && num === best
                            ? "font-bold text-teal-700"
                            : num == null
                              ? "text-[10px] text-slate-500"
                              : "text-slate-700"
                        }`}
                      >
                        {display}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {lines.map((l, i) => (
        <p key={i} className="mt-2 text-[11px] leading-relaxed text-slate-700">
          {l}
        </p>
      ))}
      {dominating && dominating.s && (
        <p className="mt-2 rounded-lg bg-amber-50/80 px-2 py-1.5 text-[11px] leading-relaxed text-amber-900">
          只看原始分钟，排在后面的「{dominating.c.center.name}」更短（最远 {dominating.s.max}、差距 {dominating.s.range}、合计 {dominating.s.total}）。
          {reasons.length
            ? `本方案仍排在它前面，是因为${reasons.join("；")}。`
            : "两者综合得分接近，可在上方切换查看，或直接投票决定。"}
        </p>
      )}
      <p className="mt-2 text-[11px] text-slate-500">
        {mid && b && `中点路线于 ${new Date(b.midpoint.observedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })} 由高德路线规划实测 · `}加粗为该行最优 · 不消耗千舆积分
        {b?.minTotalScope === "displayed" ? " · 旧结果的总时最短只在展示的候选里比较" : ""}
      </p>
      {!isLoading && (!mid || !b?.minTotal) && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-900">
          <span>部分对照路线暂未完整返回，缺项已如实标示「缺测」。</span>
          <button
            type="button"
            className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-800 shadow-2xs ring-1 ring-teal-200 hover:bg-teal-50 sm:min-h-0 sm:px-2 sm:py-0.5"
            onClick={() => retry((n) => n + 1)}
          >
            <RefreshCw className="h-3 w-3" />
            <span>重新查询对照路线</span>
          </button>
        </div>
      )}
      <button
        type="button"
        data-tour={TOUR_ANCHORS.evaluation}
        onClick={() => setEvalOpen(true)}
        className="mt-2 inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-[11px] font-semibold text-teal-800 transition hover:bg-teal-100 sm:min-h-[34px] sm:px-2.5 sm:py-1"
      >
        {evalFacts
          ? `查看 ${evalFacts.cities.length} 城 ${evalFacts.groups} 组固定路线评测 →`
          : "查看固定路线评测 →"}
      </button>
      {evalOpen && (
        <Suspense fallback={null}>
          <EvaluationPanel onClose={() => setEvalOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
