import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Crosshair,
  Database,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  Wrench,
} from "lucide-react";
import type { AssistantResult, Coord, Hub, Member, Mode } from "@hedian/contracts";
import { api, HttpClientError } from "../../lib/api";
import { TOUR_ANCHORS } from "../../content/story";

const QUICK_PROMPTS_HEJU = [
  "想吃川菜、要安静、有包间",
  "适合聊天办公的咖啡馆",
  "人均百元左右评分高的餐厅",
];

const QUICK_PROMPTS_HEXIE = [
  "周边 15 分钟内大型超市",
  "附近适合散步的公园绿地",
  "安静适合办公的咖啡馆",
];

const SOURCE_META: Record<
  AssistantResult["source"],
  { label: string; tone: string; degraded: boolean }
> = {
  "llm+mcp": {
    label: "大模型 + 高德官方 MCP",
    tone: "border-emerald-200 bg-emerald-50 text-emerald-800",
    degraded: false,
  },
  "rules+mcp": {
    label: "规则提取 + 高德官方 MCP",
    tone: "border-teal-200 bg-teal-50 text-teal-800",
    degraded: false,
  },
  "llm+rest": {
    label: "大模型 + 高德 REST（MCP 已降级）",
    tone: "border-amber-200 bg-amber-50 text-amber-800",
    degraded: true,
  },
  "rules+rest": {
    label: "规则提取 + 高德 REST（MCP 已降级）",
    tone: "border-amber-200 bg-amber-50 text-amber-800",
    degraded: true,
  },
};

export function ShopFinderCard({
  mode = "heju",
  jobId,
  hub,
  members,
  onFocusStop,
  canAdd = false,
  isComputing = false,
  candidatePoiIds = [],
  onAddCandidate,
}: {
  mode?: Mode;
  jobId: string;
  hub: Hub;
  members: Member[];
  onFocusStop?: (coord: Coord, label: string) => void;
  canAdd?: boolean;
  isComputing?: boolean;
  candidatePoiIds?: string[];
  onAddCandidate?: (poiId:string)=>void;
}) {
  const isHexie = mode === "hexie";
  const quickPrompts = isHexie ? QUICK_PROMPTS_HEXIE : QUICK_PROMPTS_HEJU;
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<AssistantResult | null>(null);
  const sequence = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Reset shop search when switching rooms, jobs, or selected candidate hub
  useEffect(() => {
    setData(null);
    setBusy(false);
    setError(null);
    return () => { sequence.current++; controller.current?.abort(); };
  }, [jobId, hub.candidateId]);

  const memberName = (id: string) =>
    members.find((m) => m.memberId === id)?.displayName ?? "成员";

  const runSearch = async (queryText: string) => {
    const q = queryText.trim();
    if (!q || busy) return;
    setPrompt(q);
    setBusy(true);
    setError(null);
    setData(null);
    const seq = ++sequence.current;
    controller.current?.abort();
    const abort = controller.current = new AbortController();
    try {
      const res = await api.findShops(jobId, q, hub.candidateId, abort.signal);
      if (seq !== sequence.current) return;
      if (res.jobId !== jobId || res.candidateId !== hub.candidateId) throw new Error('这次返回的地点不对，请再试一次');
      setData(res);
    } catch (e: unknown) {
      if (seq !== sequence.current) return;
      if (e instanceof HttpClientError) {
        if (e.code === 'JOB_NOT_FOUND') {
          setError('这次计算已过期，请重新计算后再找店');
        } else if (e.status === 404 || e.status === 501) {
          setError('找店服务暂未开放');
        } else if (e.code === "STALE_MEMBERS" || e.status === 409) {
          setError("房间成员已变动，请先点「重新计算」刷新公平区域后再找店");
        } else if (e.code === "NO_SESSION" || e.status === 401) {
          setError("请先加入当前房间后再使用 AI 找店");
        } else {
          setError(e.message || "AI 找店请求失败");
        }
      } else {
        setError(e instanceof Error ? e.message : "AI 找店请求失败");
      }
    } finally {
      if (seq === sequence.current) setBusy(false);
    }
  };

  const sourceInfo = data ? SOURCE_META[data.source] : null;

  return (
    <div data-tour={TOUR_ANCHORS.shopfinder} className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/55 via-white to-teal-50/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <Store className="h-3.5 w-3.5 text-indigo-600" />
          <span>{isHexie ? "AI 核验周边配套" : "AI 补充找店"}</span>
        </span>
        <span className="rounded-full bg-indigo-100/80 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
          围绕「{hub.center.name.slice(0, 10)}{hub.center.name.length > 10 ? "…" : ""}」{isHexie ? "生活圈" : "公平区"}
        </span>
      </div>

      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
        {isHexie
          ? "周边配套检索优先用高德 MCP，必要时改用 REST。逐人核对通勤路线，现场营业情况请以实际为准。"
          : "附近找店优先用高德 MCP，必要时改用 REST。逐人核对路线，价格和包间需向商家确认。"}
      </p>

      <form
        className="mt-2 flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch(prompt);
        }}
      >
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            data-testid="shop-finder-input"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={isHexie ? "例如：附近评分高的超市、公园或咖啡馆" : "例如：想吃川菜、要安静、有包间"}
            maxLength={500}
            className="min-h-[36px] w-full rounded-xl border border-slate-200 bg-white py-1.5 pr-2.5 pl-8 text-sm outline-none focus:border-indigo-500 lg:min-h-0 lg:text-xs"
          />
        </div>
        <button
          data-testid="shop-finder-submit"
          type="submit"
          disabled={busy || !prompt.trim()}
          className="hd-tap inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-indigo-700 disabled:opacity-45 lg:min-h-0"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          <span>{busy ? (isHexie ? "核验中" : "找店中") : (isHexie ? "查配套" : "找店")}</span>
        </button>
      </form>

      <div className="mt-1.5 flex flex-nowrap gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0">
        {quickPrompts.map((q) => (
          <button
            key={q}
            type="button"
            disabled={busy}
            onClick={() => void runSearch(q)}
            className="shrink-0 whitespace-nowrap rounded-lg border border-indigo-100 bg-white/90 px-2 py-0.5 text-[10px] font-medium text-indigo-800 transition hover:border-indigo-300 hover:bg-indigo-50 disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {busy && (
        <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-indigo-200/70 bg-white/90 px-3 py-2 text-[11px] text-indigo-900">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-600" />
          <span>正在调用高德官方 MCP 检索周边店铺，并按每人交通方式核验路线分钟…</span>
        </div>
      )}

      {error && (
        <div className="mt-2.5 rounded-xl border border-rose-200 bg-rose-50/90 px-3 py-2 text-[11px] text-rose-800">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        </div>
      )}

      {data && sourceInfo && (
        <div data-testid="shop-finder-result" className="mt-3 space-y-2.5">

          {/* Source & Summary */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${sourceInfo.tone}`}
              >
                {sourceInfo.degraded ? (
                  <AlertTriangle className="h-3 w-3" />
                ) : (
                  <CheckCircle2 className="h-3 w-3" />
                )}
                <span>{sourceInfo.label}</span>
              </span>
              <span className="text-[10px] text-slate-500">
                全员路线通过 {data.items.length} 家
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{data.summary}</p>
          </div>

          {/* Recommended Shop Cards */}
          {data.items.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900">
              可尝试更换品类或搜索片区，价格与接待条件请向商家确认。
            </div>
          ) : (
            <div className="space-y-2">
              {data.items.map((item, idx) => (
                <div
                  key={`${item.poiId}-${idx}`}
                  className="rounded-xl border border-slate-200/90 bg-white p-2.5 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="shrink-0 rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          #{idx + 1}
                        </span>
                        <span className="truncate text-xs font-bold text-slate-900">
                          {item.name}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                        {item.rating !== null && (
                          <span className="font-semibold text-amber-600">★ {item.rating.toFixed(1)}</span>
                        )}
                        {item.cost !== null ? <span>参考人均 ¥{Math.round(item.cost)}</span>:<strong className="text-amber-800">价格待核实</strong>}
                        <span className="text-slate-600">{item.matchReason}</span>
                      </div>
                    </div>

                    {onFocusStop && (
                      <button
                        type="button"
                        onClick={() => onFocusStop(item.coord, item.name)}
                        className="hd-tap inline-flex shrink-0 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2 py-1 text-[10px] font-semibold text-indigo-800 hover:bg-indigo-100"
                      >
                        <Crosshair className="h-3 w-3" />
                        <span>看地图</span>
                      </button>
                    )}
                  </div>

                  {canAdd && (candidatePoiIds.includes(item.poiId) ? (
                    <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800" role="status">
                      <CheckCircle2 className="h-3.5 w-3.5" />已在本轮候选
                    </p>
                  ) : (
                    <button
                      type="button"
                      data-testid="shop-add-candidate"
                      disabled={busy || isComputing}
                      onClick={() => onAddCandidate?.(item.poiId)}
                      className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3 text-[11px] font-bold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      重新核验并加入候选
                    </button>
                  ))}

                  {/* Key Fairness Metrics */}
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-[11px]">
                    <span className="font-semibold text-slate-800">
                      最远者 <strong className="text-teal-700">{Math.round(item.farthestMinutes)} 分钟</strong>
                      {item.farthestMemberIds.length > 0 && (
                        <span className="font-normal text-slate-500">
                          （{item.farthestMemberIds.map(memberName).join("、")}）
                        </span>
                      )}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-slate-700">
                      快慢差距 <strong>{Math.round(item.spreadMinutes)} 分钟</strong>
                    </span>
                  </div>

                  {/* Per-Member Minutes */}
                  {item.memberMinutes.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {item.memberMinutes.map((mm) => {
                        const isFarthest = item.farthestMemberIds.includes(mm.memberId);
                        return (
                          <span
                            key={mm.memberId}
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                              isFarthest
                                ? "border-amber-200 bg-amber-50 text-amber-900"
                                : "border-slate-200/80 bg-slate-50 text-slate-700"
                            }`}
                          >
                            {memberName(mm.memberId)} {Math.round(mm.minutes)} 分
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Amap MCP Invocation Chain Trace */}
          {data.trace.length > 0 && (
            <div className="rounded-xl border border-slate-200/90 bg-slate-900 p-2.5 text-slate-100">
              <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-bold text-teal-300">
                  <Wrench className="h-3.5 w-3.5" />
                  <span>高德 MCP 调用链（{data.trace.length} 步）</span>
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  总耗时 {data.trace.reduce((s, t) => s + t.durationMs, 0)} ms
                </span>
              </div>

              <div className="space-y-1.5">
                {data.trace.map((step, i) => (
                  <div
                    key={`${step.tool}-${i}`}
                    className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-teal-500/20 font-mono text-[10px] font-bold text-teal-300">
                          {i + 1}
                        </span>
                        <code className="font-mono text-[11px] font-semibold text-white">
                          {step.tool}
                        </code>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="inline-flex items-center gap-0.5 font-mono text-slate-300">
                          <Clock className="h-2.5 w-2.5" />
                          {step.durationMs} ms
                        </span>
                        <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-slate-200">
                          {step.resultCount} 条
                        </span>
                        {step.cached && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/20 px-1.5 py-0.5 font-semibold text-sky-300">
                            <Database className="h-2.5 w-2.5" />
                            缓存
                          </span>
                        )}
                        <span
                          className={`rounded-full px-1.5 py-0.5 font-bold ${
                            step.status === "success"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-amber-500/25 text-amber-300"
                          }`}
                        >
                          {step.status === "success" ? "成功" : "已降级"}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1 text-[10px] text-slate-300">
                      {step.paramsSummary}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
