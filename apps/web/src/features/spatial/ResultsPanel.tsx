import { lazy,Suspense,useCallback,useEffect,useRef,useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calculator,
  Car,
  CheckCircle2,
  Compass,
  Crosshair,
  ExternalLink,
  FileText,
  Footprints,
  Loader2,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  Users,
} from "lucide-react";
import type {
  Coord,
  Hub,
  Member,
  Mode,
  Profile,
  SpatialComputeResult,
  VoteSummary,
} from "@hedian/contracts";
const QianyuProfileCharts=lazy(()=>import("../../components/Charts").then(m=>({default:m.QianyuProfileCharts})));
// Export tab only: keeps qrcode + poster canvas code out of the first-screen bundle.
const PersonalMapPanel=lazy(()=>import("../../components/PersonalMapPanel").then(m=>({default:m.PersonalMapPanel})));
import { FairnessBars } from "../../components/FairnessBars";
import { balanced, Compare, StrategyBar } from "./Strategy";
import { BaselineCard, useMidpointHeadline } from "./BaselineCard";
import { ShopFinderCard } from "./ShopFinderCard";
import { CareComparisonCard } from "../care/CareComparisonCard";
import { DecisionChain } from "../chain/DecisionChain";
import { FairnessFrontier } from "../frontier/FairnessFrontier";
import { TOUR_ANCHORS, TOUR_EVENT, dispatchTourAction, type TourAction } from "../../content/story";
const TeamReport=lazy(()=>import("../report/TeamReport").then(m=>({default:m.TeamReport})));
import {
  CARE_DISCLAIMER,
  CARE_META,
  CATEGORY_LABELS,
  COMPUTE_STAGES,
  MEMBER_PALETTE,
  TRAVEL_MODE_META,
  candidateSideWalkLabel,
  carePlanText,
  describeEvidenceConfidence,
  disabledTermReason,
  emptyResultGuidance,
  explanationSource,
  formatDeviceCount,
  formatLedgerValue,
  isochroneSubsetNote,
  itinerarySummary,
  QIANYU_ISOCHRONE_MAX_MINUTES,
  QIANYU_ISOCHRONE_MEMBER_LIMIT,
  QIANYU_PROFILE_DEFINITION,
  scoreLedger,
  VIBRANCY_FORMULA,
} from "../../lib/constants";
import { CARE_RULES,careForSelection,compareTrips,timeAlternatives,type RoomSnapshot } from "@hedian/contracts";
import { AgreementPanel } from './AgreementPanel';
import {MeetupDecision} from './MeetupDecision';

/**
 * V5 契约新增的可选字段（GPT 并行实现）。用窄交叉类型读取：契约已有或尚未加入都能编译，
 * 字段缺失时按 dataStatus / deterministic 等既有字段诚实推导。
 */
type ResultWithV5 = SpatialComputeResult & { confidenceNote?: string; summary?: string; suggestions?: string[] };
type ExplanationWithV5 = Hub["explanation"] & { evidenceDeterministic?: boolean; summarySource?: "rules" | "llm" };

interface Props {
  snapshot:RoomSnapshot|null;
  ranked:SpatialComputeResult|null;
  pendingEdits:boolean;
  refresh:()=>Promise<void>;
  roomTitle?: string;
  computing?: boolean;
  computeProgress?: { stage: string; message: string; percent: number } | null;
  computeIssue?: { message: string; retryable: boolean; timedOut?: boolean } | null;
  computeElapsedSec?: number;
  strategy:typeof balanced;
  changeStrategy:(s:typeof balanced)=>void;
  hovered:string|null;
  onHover:(id:string|null)=>void;
  onFocusStop?: (coord: Coord, label: string) => void;
  mode: Mode;
  members: Member[];
  result: SpatialComputeResult | null;
  originalResult?: SpatialComputeResult | null;
  votes: VoteSummary[];
  selectedHubId: string | null;
  onSelectHub: (id: string) => void;
  onVote: (candidateId: string) => void;
  onAddShop: (poiId:string)=>void;
  onRelaxAndRecompute: (candidateId:string) => void;
  isoLoading: boolean;
  profileLoading: boolean;
  mapLoading: boolean;
  onTriggerQianyuIsochrone: () => void;
  onTriggerQianyuProfile: (candidateId: string) => void;
  onTriggerPersonalMap: (candidateId: string) => void;
  onOpenPublishModal: () => void;
  onRetryCompute?: () => void;
  onRefreshCompute?: () => void;
}

function formatQianyuDay(raw: string): string {
  return /^\d{8}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}` : raw;
}

function summarizeQianyuProfile(profile: Profile | null): {
  /** 观测窗口内周边 500 米到访设备数，如「21.5 万台」；不是实时客流 */
  devicesText: string | null;
  topAge: string | null;
} {
  if (!profile) return { devicesText: null, topAge: null };
  const rawProfile = profile.profile;
  const overview = rawProfile["总览"] as Record<string, unknown> | undefined;
  const rawDevices = overview?.["总设备数"] ?? rawProfile.deviceCount;
  let devicesText: string | null = null;
  if (rawDevices != null) devicesText = formatDeviceCount(Number(String(rawDevices).replaceAll(",", "")));
  const ageObj = rawProfile["年龄"] as Record<string, unknown> | undefined;
  let topAge: string | null = null;
  if (ageObj && typeof ageObj === "object") {
    let bestKey: string | null = null;
    let bestVal = -1;
    for (const [k, v] of Object.entries(ageObj)) {
      const num = Number(v);
      if (Number.isFinite(num) && num > bestVal) {
        bestVal = num;
        bestKey = k;
      }
    }
    if (bestKey) topAge = bestKey.replace(/占比$/, "");
  }
  return { devicesText, topAge };
}

export function ResultsPanel({
  snapshot,ranked,pendingEdits,refresh,
  roomTitle = "合点 AI 公平方案",
  computing = false,
  computeProgress = null,
  computeIssue = null,
  computeElapsedSec = 0,
  strategy,changeStrategy,hovered,onHover,onFocusStop,
  mode,
  members,
  result,
  originalResult,
  votes,
  selectedHubId,
  onSelectHub,
  onVote,
  onAddShop,
  onRelaxAndRecompute,
  isoLoading,
  profileLoading,
  mapLoading,
  onTriggerQianyuIsochrone,
  onTriggerQianyuProfile,
  onTriggerPersonalMap,
  onOpenPublishModal,
  onRetryCompute,
  onRefreshCompute,
}: Props) {
  const [subTab, setSubTab] = useState<"fairness" | "qianyu" | "export">("fairness");
  const [pk,setPk]=useState(false);
  const [reportOpen,setReportOpen]=useState(false);
  const closeReport=useCallback(()=>setReportOpen(false),[]);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [subTab]);
  // A new computation (new room, preset or re-run) always opens on the fairness verdict, not a stale sub-tab.
  const jobKey = result?.jobId ?? null;
  useEffect(() => { setSubTab("fairness"); setPk(false); setReportOpen(false);scrollRef.current?.scrollTo({top:0}); }, [jobKey,snapshot?.decision?.confirmedAt,snapshot?.agreement?.revision]);
  // Judge tour: switch sub-tabs or open the report when the tour asks (content/story.ts TOUR_EVENT).
  useEffect(() => {
    const onTour = (e: Event) => {
      const action = (e as CustomEvent<TourAction>).detail;
      if (action?.kind === "resultsTab") setSubTab(action.tab);
      if (action?.kind === "open" && action.panel === "report") setReportOpen(true);
    };
    window.addEventListener(TOUR_EVENT, onTour);
    return () => window.removeEventListener(TOUR_EVENT, onTour);
  }, []);

  if (!result) {
    const activeStageIdx = COMPUTE_STAGES.findIndex((s) => s.key === computeProgress?.stage);
    return (
      <div className="flex h-full flex-col justify-between overflow-y-auto bg-white p-4 sm:p-5">
        <div className="space-y-4">
          {computing ? (
            <div className="rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50/90 via-white to-emerald-50/50 p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-900">
                  <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
                  <span>正在计算全员最公平的见面点</span>
                </span>
                <span className="shrink-0 rounded-full bg-teal-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                  {computeProgress?.percent ?? 8}%
                </span>
              </div>

              <p className="mt-2 text-xs font-semibold text-slate-800">
                {computeProgress?.message ?? "正在用高德真实路网逐人核对路线…"}
              </p>

              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-teal-100">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all duration-300"
                  style={{ width: `${Math.max(8, computeProgress?.percent ?? 8)}%` }}
                />
              </div>

              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                <span>已用时 {computeElapsedSec} 秒</span>
                <span>首次冷算约 15–30 秒，热缓存通常 3 秒内</span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-1.5">
                {COMPUTE_STAGES.map((st, idx) => {
                  const isActive = idx === activeStageIdx || (activeStageIdx < 0 && idx === 0);
                  const isDone = activeStageIdx > idx;
                  return (
                    <div
                      key={st.key}
                      className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] transition ${
                        isActive
                          ? "border-teal-500 bg-teal-600 font-bold text-white shadow-2xs"
                          : isDone
                            ? "border-emerald-200 bg-emerald-50/80 font-medium text-emerald-800"
                            : "border-slate-200 bg-slate-50/70 text-slate-600"
                      }`}
                    >
                      <span className="font-mono text-[10px]">
                        {isDone ? "✓" : `${idx + 1}.`}
                      </span>
                      <span className="truncate">{st.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : computeIssue ? (
            <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-950">
              <div className="flex items-center gap-2 text-sm font-bold"><AlertTriangle className="h-4 w-4 text-rose-700" />本轮计算未完成</div>
              <p className="mt-2 text-xs leading-relaxed text-rose-800">{computeIssue.message}</p>
              <p className="mt-2 text-[11px] text-rose-700">如果页面显示的是旧结果，它只用于参考，不能代表当前条件。</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {computeIssue.retryable && onRetryCompute && <button type="button" onClick={onRetryCompute} className="min-h-10 rounded-lg bg-rose-700 px-3 text-xs font-bold text-white hover:bg-rose-800">按原条件重试</button>}
                {onRefreshCompute && <button type="button" onClick={onRefreshCompute} className="min-h-10 rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100">刷新任务状态</button>}
              </div>
            </div>
          ) : (
            <>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
                <Compass className="h-3.5 w-3.5" />
                合点 AI · 多人见面选址
              </div>
              <h3 className="text-lg font-bold text-slate-900">
                为什么不直接约在「中间点」？
              </h3>
              <p className="text-xs leading-relaxed text-slate-600">
                地图上的中间点可能在河边、高架下，也可能离地铁很远；开车 30 分钟和挤公交 30 分钟也不是一回事。合点 AI 分三步，找一个对每个人都说得过去的地方：
              </p>
            </>
          )}

          <div className="space-y-2 text-xs">
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3">
              <div className="font-bold text-slate-800">
                1. 每个人按自己的交通方式算真实路线
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                用高德路线规划逐人核对候选地点：公交算上换乘和步行，骑行、驾车各算各的，超过本人可接受时间的地点直接排除。
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3">
              <div className="font-bold text-slate-800">
                2. 先照顾最远的人，再缩小彼此差距
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                排序综合比较最大相对负担、成员差距和平均负担。路上最久的人和相对负担最大的人可能不同。
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3">
              <div className="font-bold text-slate-800">
                3. 成员投票，房主确认后打开高德导航
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                独立加入且行程增加的成员需本人接受。定案后可复制集合通知和打开高德导航。
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-2xl border border-teal-200/70 bg-teal-50/50 p-3 text-[11px] text-teal-900">
          实时路线需要高德地图服务。首页的北京和成都案例可用留档复算。
        </div>
      </div>
    );
  }

  // Handle No Feasible / Insufficient Data (distinct diagnostics!)
  if (!result.candidates.length) {
    const isInsufficient = result.status === "insufficientData";
    if(ranked?.candidates.length&&snapshot?.agreement)return <div className="h-full space-y-3 overflow-y-auto bg-white p-4">
      <h2 className="font-bold">暂时没有符合约定的地点</h2>
      <p className="text-xs">已核验 {ranked.candidates.length} 处。{pendingEdits?'条件已变，请重算。':'个人上限仅向有权编辑的人显示。'}</p>
      {!pendingEdits&&!computing&&<AgreementPanel key={snapshot.agreement.revision} room={snapshot} result={ranked} refresh={refresh} expanded/>}
    </div>;
    const options=timeAlternatives(result).slice(0,3);
    const onlyCare = result.diagnostics.length > 0 && result.diagnostics.every((d) => d.reason === "careLimit");
    // One row per member: how many checked places failed for them, and one concrete example.
    const grouped = [...result.diagnostics.reduce((map, d) => {
      const list = map.get(d.memberId) ?? [];
      list.push(d);
      return map.set(d.memberId, list);
    }, new Map<string, typeof result.diagnostics>())];
    const shortDetail = (s?: string) => s?.replace(/[。；]?\s*只控制步行时长与换乘次数.*$/, "").trim();
    const describe = (list: typeof result.diagnostics) => {
      const d = list[0];
      const n = new Set(list.map((x) => x.candidateId ?? x.reason)).size;
      const times = list.length > 1 && list.some((x) => x.candidateId) ? `${n} 个候选都未满足 · ` : "";
      if (d.reason === "careLimit") return `${times}${shortDetail(d.detail) ?? "超出关怀出行的步行或换乘上限"}`;
      if (d.reason === "overLimit") {
        const least = Math.min(...list.map((x) => x.overByMinutes ?? Infinity));
        return Number.isFinite(least) ? `${times}最少也超出本人时间上限约 ${Math.ceil(least)} 分钟` : `${times}超出本人时间上限`;
      }
      if (d.reason === "noRoute") return "当前出行方式跨距过远，无直通方案";
      if (d.reason === "unknown") return shortDetail(d.detail) ?? "上游路网或换乘、步行证据不足（可重试）";
      return shortDetail(d.detail) ?? "硬性换乘 / 室内条件未命中";
    };
    // V5: the API's own top-level reason and next steps come first; per-member diagnostics stay as the evidence.
    const guidance = emptyResultGuidance(result as ResultWithV5);
    const hasGuidance = Boolean(guidance.summary || guidance.suggestions.length);
    const diagnosticRows = (
      <div className="mt-3 space-y-1.5">
        {grouped.map(([memberId, list]) => {
          const m = members.find((x) => x.memberId === memberId);
          const care = m?.preferences.care ?? null;
          return (
            <div key={memberId} className="flex items-start gap-2 rounded-xl bg-white/90 px-3 py-2 text-xs text-slate-700">
              <span className="shrink-0 font-semibold text-slate-900">{m?.displayName ?? "成员"}</span>
              {care && (
                <span className={`shrink-0 rounded border px-1 py-px text-[10px] font-semibold ${CARE_META[care].badge}`}>{CARE_META[care].short}</span>
              )}
              <span className="min-w-0 flex-1 text-right text-amber-800" title={list[0].detail}>
                {describe(list)}
              </span>
            </div>
          );
        })}
      </div>
    );
    return (
      <div className="flex h-full flex-col overflow-y-auto bg-white p-4 sm:p-6">
        <div className="rounded-3xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-amber-900">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
            <h3 className="text-sm font-bold">
              {isInsufficient
                ? "部分路径或约束证据暂时缺失，请核验后重试"
                : onlyCare
                  ? "按关怀上限，本轮核验的地点都不能让每个人满足"
                  : "当前时长与约束下，暂无全员同时满足的地点"}
            </h3>
          </div>

          {result.audit?.original&&<div className="my-3 space-y-1 border-y border-amber-200 py-3 text-xs text-amber-950">
            <strong>原店 · {result.audit.original.place.name}</strong>
            {result.audit.original.members.map(r=><p key={r.memberId}>{members.find(m=>m.memberId===r.memberId)?.displayName} · {r.rawMinutes===null?'用时未知':`${r.rawMinutes.toFixed(1)} 分钟`} · {r.reason?({overLimit:'超出上限',careLimit:'超出关怀限制',unknown:'证据不足',noRoute:'无路线',excluded:'不符合要求'})[r.reason]:'符合要求'}</p>)}
          </div>}
          {hasGuidance && (
            <div className="mt-2 space-y-2">
              {guidance.summary && (
                <p className="rounded-xl bg-white/90 px-3 py-2 text-xs leading-relaxed text-slate-800">
                  <span className="font-bold text-amber-900">原因：</span>
                  {guidance.summary}
                </p>
              )}
              {guidance.suggestions.length > 0 && (
                <div className="rounded-xl bg-white/90 px-3 py-2 text-xs text-slate-800">
                  <div className="font-bold text-amber-900">可以这样调整：</div>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-4 leading-relaxed">
                    {guidance.suggestions.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}

          {hasGuidance ? (
            grouped.length > 0 && (
              <details open className="mt-2 rounded-xl border border-amber-200/80 bg-amber-50/40 px-3 py-2">
                <summary className="cursor-pointer text-[11px] font-semibold text-amber-900">
                  逐人诊断明细（{grouped.length} 人{result.audit?.checked ? ` · 已核验 ${result.audit.checked} 个候选` : ""}）
                </summary>
                {diagnosticRows}
              </details>
            )
          ) : (
            <>
              <p className="mt-1.5 text-xs leading-relaxed text-amber-800">
                {result.audit?.checked===0?"本轮未找到可核验的候选地点。":isInsufficient
                  ? "以下成员的路线缺少换乘或步行数据，系统不猜测，如实列出："
                  : `已用高德真实路网核验 ${result.audit?.checked ?? "若干"} 个候选，以下成员的条件没有被满足：`}
              </p>
              {diagnosticRows}
            </>
          )}

          {onlyCare && (
            <p className="mt-3 text-[11px] leading-relaxed text-slate-600">
              可以改为驾车接送关怀成员、换一个时段，或在成员「调整」里改关怀档位后重算。{CARE_DISCLAIMER}
            </p>
          )}

          {options.length>0&&<h3 className="mt-4 font-bold text-sm">按已核验路线试算 · 优先少改人</h3>}
          {options.map(option=>{
            const owner=members.some(m=>m.memberId===snapshot?.selfMemberId&&m.role==='owner');
            const canApply=owner&&option.changes.every(c=>snapshot?.agreement?.editable.includes(c.memberId));
            return <div key={option.candidateId} className="mt-3 border-t border-amber-200 pt-2 text-xs leading-relaxed"><strong>{option.name}</strong>
              {option.changes.map(c=><p key={c.memberId}>{members.find(m=>m.memberId===c.memberId)?.displayName} · 行程上限需调至 {c.maxMinutes} 分钟</p>)}
              {canApply?<button disabled={pendingEdits||computing} onClick={()=>onRelaxAndRecompute(option.candidateId)} className="mt-1 min-h-10 rounded-md bg-teal-700 px-3 font-bold text-white disabled:opacity-50">征得同意后调整并重算</button>:<p>需相应成员自行确认并调整，再由房主重算。</p>}
            </div>;
          })}
        </div>
      </div>
    );
  }

  const activeHub: Hub =
    result.candidates.find((c) => c.candidateId === selectedHubId) ??
    result.candidates[0];
  const activeProfile =
    result.qianyuProfiles.find((p) => p.candidateId === activeHub.candidateId) ??
    null;
  const activePersonalMap =
    result.personalMaps.find((m) => m.candidateId === activeHub.candidateId) ??
    null;
  const qianyuBrief = summarizeQianyuProfile(activeProfile);
  const leadingVote = votes
    .filter((v) => v.rank1Count > 0)
    .sort((a, b) => b.rank1Count - a.rank1Count)[0] ?? null;
  const leadingHub = leadingVote
    ? result.candidates.find((c) => c.candidateId === leadingVote.candidateId) ?? null
    : null;

  const labelFor=(hub:Hub)=>({grade:compareTrips(result,hub),tone:'text-teal-800 bg-teal-50 border-teal-200'});
  const activeGrade = labelFor(activeHub);
  const locked=!!snapshot?.decision||pendingEdits||computing;
  const care=careForSelection(result,activeHub,members);
  const hasMembers = activeHub.members.length > 0;
  const fastestMinutes = hasMembers
    ? Math.min(...activeHub.members.map((m) => m.rawMinutes))
    : null;
  const farthestLeg = hasMembers
    ? activeHub.members.reduce((a, b) => (b.rawMinutes > a.rawMinutes ? b : a))
    : null;
  const originalHub =
    originalResult?.candidates.find((c) => c.candidateId === activeHub.candidateId) ??
    activeHub;
  const isSimulatedStrategy =
    Math.abs(originalHub.score.total - activeHub.score.total) > 0.0005;

  return (
    <div className="relative flex h-full flex-col bg-[#FBFDFC]">
      {/* Recomputing Overlay Banner when previous result is still displayed (P0) */}
      {computing && (
        <div
          role="status"
          aria-live="polite"
          className="z-20 shrink-0 border-b border-amber-300 bg-amber-50/95 px-3.5 py-2.5 text-xs text-amber-950 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2 font-bold">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-700" />
              <span>正在按最新条件重新计算…</span>
            </span>
            <span className="shrink-0 font-mono text-[11px] text-amber-800">
              {computeProgress?.percent ?? 10}% · {computeElapsedSec}秒
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-amber-200/80">
            <div
              className="h-full rounded-full bg-amber-600 transition-all duration-300"
              style={{ width: `${Math.max(10, computeProgress?.percent ?? 10)}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-amber-800">
            <span className="truncate">{computeProgress?.message ?? "正在核对最新路线…"}</span>
            <span className="shrink-0 font-semibold">下方为旧结果，完成后自动更新</span>
          </div>
        </div>
      )}
      {computeIssue && !computing && result && (
        <div role="alert" className="z-20 shrink-0 border-b border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-950 shadow-xs">
          <div className="flex items-center justify-between gap-2 font-bold">
            <span className="inline-flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5 text-rose-700" />新条件计算未完成，当前仍显示旧结果</span>
            <span className="shrink-0 text-[10px] text-rose-700">旧结果仅供参考</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-rose-800">{computeIssue.message}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {computeIssue.retryable && onRetryCompute && <button type="button" onClick={onRetryCompute} className="min-h-9 rounded-lg bg-rose-700 px-3 text-[11px] font-bold text-white hover:bg-rose-800">按原条件重试</button>}
            {onRefreshCompute && <button type="button" onClick={onRefreshCompute} className="min-h-9 rounded-lg border border-rose-300 bg-white px-3 text-[11px] font-semibold text-rose-800 hover:bg-rose-100">刷新任务状态</button>}
          </div>
        </div>
      )}

      {/* 1. Compact Candidate Switcher Strip (horizontal compact tabs on mobile, rich stack on lg+) */}
      <div data-tour={TOUR_ANCHORS.top1} className="shrink-0 border-b border-slate-200/80 bg-[#F4F7F5] px-3 py-2 lg:px-3.5 lg:py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-slate-900">
              {snapshot?.decision?'已定地点':`可选地点（${result.candidates.length}）`}
            </span>
            {(() => {
              const phys = typeof result.audit?.physicalCalls === "number" ? result.audit.physicalCalls : null;
              const hits = typeof result.audit?.cacheHits === "number" ? result.audit.cacheHits : null;
              const reduced = result.scoreConfidence === "reduced";
              const sourceBadge =
                phys != null && hits != null
                  ? phys > 0 && hits === 0
                    ? { label: `全接口实调 (${phys})`, tone: "border-emerald-300 bg-emerald-50 text-emerald-800" }
                    : phys > 0 && hits > 0
                      ? { label: `实调 ${phys} · 缓存 ${hits}`, tone: "border-teal-300 bg-teal-50 text-teal-800" }
                      : hits > 0
                        ? { label: `全接口缓存 (${hits})`, tone: "border-sky-300 bg-sky-50 text-sky-800" }
                        : { label: "本轮无接口记录", tone: "border-slate-200 bg-white text-slate-700" }
                  : { label: "来源未记录", tone: "border-slate-200 bg-white text-slate-700" };
              return (
                <>
                  <span
                    data-testid="result-source-badge"
                    className={`rounded-full border px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${sourceBadge.tone}`}
                    title="来源严格取自本次服务端全接口 audit 审计字段（含路线、搜索与可选增强），不把缓存标成新算"
                  >
                    {sourceBadge.label}
                  </span>
                  {reduced && (
                    <span className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                      部分缺测降级
                    </span>
                  )}
                </>
              );
            })()}
          </div>
          <span
            className="text-[11px] font-medium text-teal-800"
            title={`排序依据：最远的人占本人可接受时间的比例（本轮权重 ${result.weights.tMax.toFixed(2)}）、大家负担的方差（${result.weights.variance.toFixed(2)}）、快慢差距与平均值，以及同组可比较时才计入的天气、偏好和千舆 500 米到访规模；评分越低越公平`}
          >
            硬约束 → 帕累托 → 公平排序
          </span>
        </div>

        {/* One-line human-language verdict banner derived dynamically from activeHub */}
        <p
          data-testid="result-verdict-summary"
          className="mt-1.5 rounded-xl border border-teal-200/80 bg-white/90 px-2.5 py-1.5 text-[11px] leading-snug text-slate-800"
        >
          <strong className="text-teal-900">
            {snapshot?.decision ? "已定" : `推荐 #${activeHub.rank}`}「{activeHub.center.name}」：
          </strong>
          最远 <strong>{Math.round(activeHub.maxRawMinutes)} 分</strong>、快慢差{" "}
          <strong>{Math.round(activeHub.rawRangeMinutes)} 分</strong>、全员合计{" "}
          <strong>{Math.round(activeHub.members.reduce((acc, leg) => acc + leg.rawMinutes, 0))} 分</strong>；
          {activeHub.feasible
            ? snapshot?.decision
              ? "路线预算已核验并已定案"
              : "路线预算已核验，定案看本人回复"
            : "存在超限项"}
          ；本轮评分账本可按已披露权重逐项复核。
        </p>

        {/* Compact Runtime Evidence & Dataflow Strip */}
        <div
          data-testid="runtime-evidence-strip"
          className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border border-slate-200/80 bg-white/80 px-2.5 py-1 text-[10px] text-slate-600"
        >
          <span className="font-semibold text-slate-800">运行证据</span>
          <span className="font-mono tabular-nums">
            {typeof result.audit?.physicalCalls === "number" && typeof result.audit?.cacheHits === "number"
              ? `实调 ${result.audit.physicalCalls} · 缓存 ${result.audit.cacheHits}`
              : "审计未记录"}
          </span>
          <span className="font-mono tabular-nums">
            千舆新增 {result.audit?.qianyu?.creditsConsumed ?? 0} 积分
            {result.audit?.qianyu
              ? `（缓存画像 ${result.audit.qianyu.profileHits} · 圈 ${result.audit.qianyu.isochroneHits}）`
              : ""}
          </span>
          <span>
            入账权重：天气 {result.weights.weather > 0 ? `${(result.weights.weather * 100).toFixed(0)}%` : "0%"} · 千舆{" "}
            {result.weights.vibrancy > 0 ? `${(result.weights.vibrancy * 100).toFixed(0)}%` : "0%"}
          </span>
        </div>

        {!result.audit?.fullComparison&&!!result.audit?.dominatedCount && (
          <p className="mt-1 text-[11px] text-slate-600">{mode === 'hexie' ? `另有 ${result.audit.dominatedCount} 处被淘汰：总有别的住处让每个人的通勤负担都不更重，15 分钟生活圈也不更差。` : `另有 ${result.audit.dominatedCount} 个地点被淘汰：总有别的地点让每个人的出行负担都不更重。`}</p>
        )}
        {!snapshot?.decision && leadingVote && leadingHub && (
          <div className="mt-1.5 flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50/80 px-2.5 py-1 text-[11px] font-semibold text-teal-900">
            <span className="truncate">
              投票领先：第 {leadingHub.rank} 名 · {leadingHub.center.name}
            </span>
            <span className="shrink-0 font-mono text-teal-700">
              {leadingVote.rank1Count}/{leadingVote.eligibleMembers} 票
            </span>
          </div>
        )}

        {/* Mobile compact horizontal switcher (O8: frees ~100px vertical viewport) */}
        <div className={`mt-1.5 ${mode==='hexie'?'lg:hidden':''} ${snapshot?.decision?'hidden':''}`}>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {result.candidates.filter(h=>!snapshot?.decision||h.candidateId===activeHub.candidateId).map((hub) => {
              const selected = hub.candidateId === activeHub.candidateId;
              return (
                <button
                  key={hub.candidateId}
                  title={hub.center.name}
                  aria-pressed={selected}
                  type="button"
                  onClick={() => onSelectHub(hub.candidateId)}
                  className={`hd-tap flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    selected
                      ? "border-teal-600 bg-teal-600 text-white shadow-2xs"
                      : "border-slate-200 bg-white text-slate-700"
                  }`}
                >
                  <span className="font-bold">{hub.candidateId===result.audit?.original?.candidateId?'原店':`#${hub.rank}`}</span>
                  <span className="max-w-[104px] truncate">{hub.center.name}</span>
                  {hub.selectionSource==='assistant'&&<span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-900">找店</span>}
                </button>
              );
            })}
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-teal-200/80 bg-white px-2.5 py-1.5 text-[11px]">
            <span className="truncate text-slate-700">
              最远 <strong>{Math.round(activeHub.maxRawMinutes)} 分</strong> · 差{" "}
              <strong>{Math.round(activeHub.rawRangeMinutes)} 分</strong>
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${activeGrade.tone}`}>
                {activeGrade.grade}
              </span>
              <button
                type="button"
                disabled={locked}
                onClick={() => onVote(activeHub.candidateId)}
                className="hd-tap inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
              >
                <ThumbsUp className="h-2.5 w-2.5 text-teal-600" />
                <span>投它 ({votes.find((v) => v.candidateId === activeHub.candidateId)?.rank1Count ?? 0})</span>
              </button>
            </div>
          </div>
        </div>

        {/* Desktop full candidate list */}
        <div className={`mt-2 hidden space-y-1.5 ${mode==='hexie'?'lg:block':''}`}>
          {result.candidates.map((hub) => {
            const selected = hub.candidateId === activeHub.candidateId;
            const grade = labelFor(hub);
            const voteCount =
              votes.find((v) => v.candidateId === hub.candidateId)?.rank1Count ?? 0;

            if (!selected) {
              return (
                <div
                  key={hub.candidateId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-2.5 py-1.5 transition hover:border-teal-400 hover:bg-white"
                >
                  <button
                    type="button"
                    onClick={() => onSelectHub(hub.candidateId)}
                    className="hd-tap flex min-w-0 flex-1 items-center gap-1.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded"
                  >
                    <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                      TOP {hub.rank}
                    </span>
                    <span className="truncate text-xs font-semibold text-slate-800">
                      {hub.center.name}
                    </span>
                    {hub.selectionSource==='assistant'&&<span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">AI 找店</span>}
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600"
                      title={`${grade.grade} · 公平评分 ${hub.score.total.toFixed(3)}（越低越公平）`}
                    >
                      最远 {Math.round(hub.maxRawMinutes)} 分 · 差 {Math.round(hub.rawRangeMinutes)} 分
                    </span>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => onVote(hub.candidateId)}
                      className="hd-tap inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:border-teal-500 hover:bg-teal-50 hover:text-teal-700"
                    >
                      <ThumbsUp className="h-2.5 w-2.5 text-teal-600" />
                      <span>{voteCount}</span>
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={hub.candidateId}
                onClick={() => onSelectHub(hub.candidateId)}
                className="cursor-pointer rounded-2xl border border-teal-600 bg-white p-2.5 shadow-sm ring-1 ring-teal-600/20 transition"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-md bg-teal-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        TOP {hub.rank}
                      </span>
                      <span className="truncate text-xs font-bold text-slate-900">
                        {hub.center.name}
                      </span>
                      {hub.selectionSource==='assistant'&&<span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">AI 找店</span>}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">
                      {CATEGORY_LABELS[hub.center.category ?? "other"] ?? "公共空间"}
                      {hub.center.businessArea ? ` · ${hub.center.businessArea}` : ""}
                      {hub.center.rating ? ` · ★ ${hub.center.rating}` : ""}
                      {hub.center.cost ? ` · 人均 ¥${hub.center.cost}` : ""}
                    </div>
                  </div>

                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${grade.tone}`}
                    title={`公平评分 J=${hub.score.total.toFixed(3)}（越低越公平），展开下方「计算过程」可看每一项`}
                  >
                    {grade.grade}
                  </span>
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600">
                  <span>
                    最远的人 <strong>{Math.round(hub.maxRawMinutes)} 分钟</strong> · 快慢相差{" "}
                    <strong>{Math.round(hub.rawRangeMinutes)} 分钟</strong>
                  </span>

                  <button
                    type="button"
                    disabled={locked}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onVote(hub.candidateId);
                    }}
                    className="hd-tap inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 transition hover:border-teal-500 hover:bg-teal-50 hover:text-teal-700"
                  >
                    <ThumbsUp className="h-3 w-3 text-teal-600" />
                    <span>投它 ({voteCount})</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Sub-Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-100 px-3 pt-2 text-xs font-semibold">
        {(
          [
            ["fairness", "公平与行程", BarChart3],
            ["qianyu", "周边人气", Sparkles],
            ["export", "带到高德", QrCode],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            data-tour={id === "qianyu" ? TOUR_ANCHORS.tabQianyu : id === "export" ? TOUR_ANCHORS.tabExport : undefined}
            onClick={() => setSubTab(id)}
            className={`hd-tap flex items-center justify-center gap-1.5 border-b-2 pb-2.5 transition ${
              subTab === id
                ? "border-teal-600 text-teal-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* 3. Sub-Tab Content (dimmed gently during recompute so old result is never mistaken for new) */}
      <div
        ref={scrollRef}
        className={`min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] transition-opacity ${
          computing ? "opacity-55" : "opacity-100"
        }`}
      >
        {subTab === "fairness" && (
          <>
            {mode==='heju'&&snapshot&&ranked?.audit&&<MeetupDecision key={`decision:${result.jobId}`} room={snapshot} result={ranked} hub={activeHub} refresh={refresh} select={onSelectHub} pending={pendingEdits||computing} openReport={()=>setReportOpen(true)}/>}
            {result.audit?.qianyu&&!!(result.audit.qianyu.profileHits||result.audit.qianyu.isochroneHits)&&<div className="border-l-2 border-teal-600 pl-2 text-xs leading-relaxed text-slate-700">
              <b>千舆缓存</b> · 画像 {result.audit.qianyu.profileHits} 处，等时圈 {result.audit.qianyu.isochroneHits}/{members.length} 人
              <p>{result.weights.vibrancy>0?`人气排序权重 ${(result.weights.vibrancy*100).toFixed(1)}%`:'人气权重为零，画像仅作参考'}。等时圈为区域参考，通行时间按逐人路线核验。</p>
            </div>}
            {mode === "heju" && !pendingEdits && !computing && <ShopFinderCard key={`${result.jobId}:${activeHub.candidateId}:${snapshot?.agreement?.revision}`} mode={mode} jobId={result.jobId} hub={activeHub} members={members} onFocusStop={onFocusStop}
              canAdd={members.some(m=>m.memberId===snapshot?.selfMemberId&&m.role==='owner')}
              isComputing={computing} candidatePoiIds={result.candidates.flatMap(c=>c.center.poiId?[c.center.poiId]:[])} onAddCandidate={onAddShop}/>}
            {/* Plain-Language Judge Verdict + Direct Closed-Loop Amap/Poster CTA */}
            <div className="rounded-2xl border border-teal-200/80 bg-gradient-to-br from-teal-50/75 via-white to-emerald-50/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-bold text-slate-900">
                  {activeHub.rank===1?'为什么推荐':'路线核验'}「{activeHub.center.name}」
                </span>
                <VerdictBadge
                  jobId={result.jobId}
                  version={result.permissionVersion}
                  hub={activeHub}
                  fallback={
                    result.audit?.checked
                      ? `实测 ${result.audit.checked} 处 · 第 ${activeHub.rank} 名`
                      : activeGrade.grade
                  }
                  title={`${activeGrade.grade} · 综合负担 J=${activeHub.score.total.toFixed(3)}（越低越优）`}
                />
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-700">
                {hasMembers && fastestMinutes !== null && farthestLeg ? (
                  <>
                    最远的是 <strong>{members.find((x) => x.memberId === farthestLeg.memberId)?.displayName ?? "成员"}</strong>
                    （{TRAVEL_MODE_META[farthestLeg.route.mode]?.short}），路上{" "}
                    <strong>{Math.round(farthestLeg.rawMinutes)} 分钟</strong>。{activeHub.members.length} 人按各自交通方式估算，快慢相差{" "}
                    <strong>{Math.round(activeHub.rawRangeMinutes)} 分钟</strong>
                  </>
                ) : (
                  <>这个地点已完成路线核验，但缺少逐人分钟明细</>
                )}
                {qianyuBrief.devicesText ? `；千舆观测窗口内周边 500 米到访设备约 ${qianyuBrief.devicesText}` : ""}。
              </p>

              {/* First-Screen Closed-Loop Actions (Qianyu Profile + Amap Personal Map / Share Poster) */}
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSubTab("qianyu")}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200/90 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-indigo-800 shadow-2xs transition hover:border-indigo-400 hover:bg-indigo-50/60"
                >
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  <span>看周边到访人群（千舆）</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab("export")}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-2xs transition hover:bg-teal-700"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>带到高德 / 发群海报</span>
                </button>
              </div>
              <button
                type="button"
                data-tour={TOUR_ANCHORS.report}
                onClick={() => setReportOpen(true)}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white/90 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-teal-400 hover:text-teal-800"
              >
                <FileText className="h-3.5 w-3.5 text-teal-600" />
                <span>生成出行公平报告（团队 / 行政可直接打印存 PDF）</span>
              </button>
            </div>

            {care && <CareComparisonCard comparison={care} members={members} mode={mode} />}

            {/* Quantitative proof: straight-line midpoint vs our pick vs min-total (real Amap route minutes) */}
            <BaselineCard
              jobId={result.jobId}
              version={result.permissionVersion}
              hub={activeHub}
              candidates={ranked?.candidates??result.candidates}
              weights={result.weights}
              mode={mode}
              members={members}
            />

            {mode === "hexie" && !pendingEdits && !computing && <ShopFinderCard key={`${result.jobId}:${activeHub.candidateId}:${snapshot?.agreement?.revision}`} mode={mode} jobId={result.jobId} hub={activeHub} members={members} onFocusStop={onFocusStop}
              canAdd={false}
              isComputing={computing} candidatePoiIds={result.candidates.flatMap(c=>c.center.poiId?[c.center.poiId]:[])} onAddCandidate={onAddShop}/>}

            {/* Time-AA bill: every member's real minutes, share of their own limit, transfers, walking and care */}
            <div data-tour={TOUR_ANCHORS.bill} className="rounded-2xl border border-slate-200/90 bg-white p-3">
              <div className="mb-1.5 flex items-start justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">
                  时间 AA 账单
                  <span className="ml-1 font-medium text-slate-500">
                    · {mode === "heju" ? "每个人为这次见面付出的路上时间" : "两个人每天的通勤时间"}
                  </span>
                </span>
                <span className="shrink-0 text-[10px] text-slate-600">右侧：占本人上限的比例</span>
              </div>
              <FairnessBars
                hub={activeHub}
                members={members}
                hovered={hovered}
                onHover={onHover}
              />

              {/* Individual Member Route & Navigation Links */}
              <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
                {activeHub.members.map((leg, idx) => {
                  const m = members.find((x) => x.memberId === leg.memberId);
                  const color = MEMBER_PALETTE[idx % MEMBER_PALETTE.length];
                  const care = m?.preferences.care ?? null;
                  const walk = leg.route.walkingMinutes;
                  return (
                    <div
                      key={leg.memberId}
                      onMouseEnter={()=>onHover(leg.memberId)} onMouseLeave={()=>onHover(null)}
                      style={hovered===leg.memberId?{outline:"2px solid #24a995"}:undefined}
                      className="flex items-center justify-between gap-2 rounded-xl bg-slate-50/80 px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="font-semibold text-slate-800">
                          {m?.displayName ?? `成员 ${idx + 1}`}
                        </span>
                        {care && (
                          <span className={`rounded border px-1 py-px text-[10px] font-semibold ${CARE_META[care].badge}`}>
                            {CARE_META[care].short}
                          </span>
                        )}
                        <span className="text-[11px] text-slate-500">
                          {TRAVEL_MODE_META[leg.route.mode]?.short} ·{" "}
                          {(leg.route.distanceMeters / 1000).toFixed(1)} 公里 ·{" "}
                          {Math.round(leg.rawMinutes)} 分钟
                          {leg.route.mode === "transit" && leg.route.transfers != null ? ` · 换乘 ${leg.route.transfers} 次` : ""}
                          {(leg.route.mode === "transit" || leg.route.mode === "walking") && walk != null
                            ? ` · 步行 ${Math.round(walk)} 分钟`
                            : care && leg.route.mode === "transit"
                              ? " · 步行未知"
                              : ""}
                        </span>
                        {care && leg.route.mode === "transit" && (() => {
                          const rule = CARE_RULES[care];
                          const side = leg.route.candidateSideWalkingMinutes ?? null;
                          const t = leg.route.transfers;
                          const ok = side != null && t != null && side <= rule.maxWalk && t <= rule.maxTransfers;
                          const plan = carePlanText(leg.route);
                          return (
                            <span className={`basis-full pl-[18px] text-[10px] ${ok ? "text-rose-700" : "text-amber-700"}`}>
                              关怀核对{ok ? " ✓" : ""}：{candidateSideWalkLabel(mode)} {side != null ? `${Math.round(side)} 分钟` : "未知"}（上限 {rule.maxWalk}）· 换乘 {t ?? "未知"} 次（上限 {rule.maxTransfers}）{plan ? ` · ${plan}` : ""}
                            </span>
                          );
                        })()}
                      </div>
                      {leg.navigationDeeplink && (
                        <a
                          href={leg.navigationDeeplink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-lg border border-teal-200/80 bg-white px-2 py-0.5 text-[11px] font-semibold text-teal-700 transition hover:border-teal-400 hover:bg-teal-50/70"
                        >
                          <span>导航</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* V5: reproducible score ledger — every term × this round's weight, summed back to the API's J */}
            <EvidenceLedgerCard result={result as ResultWithV5} hub={activeHub} mode={mode} simulated={isSimulatedStrategy} />

            {/* Fairness frontier: every checked candidate on (total minutes, farthest minutes); hidden for old results */}
            <FairnessFrontier
              result={originalResult ?? result}
              compact
              selectedCandidateId={activeHub.candidateId}
              onSelectCandidate={onSelectHub}
            />

            {/* Spatial decision chain (compact): real audit counts of this computation; opens the full chain panel */}
            <DecisionChain
              variant="compact"
              result={result}
              computing={computing}
              computeProgress={computeProgress}
              computeElapsedSec={computeElapsedSec}
              onOpenFull={() => dispatchTourAction({ kind: "open", panel: "chain" })}
            />

            {/* Micro-Itinerary / Living Circle (heju: the decided group's walk-linked store visits) */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Footprints className="h-3.5 w-3.5 text-amber-600" />
                  {mode === "heju"
                    ? "集合后的步行行程"
                    : "15 分钟步行生活圈（逐项实测）"}
                </span>
                {mode === "hexie" && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    {activeHub.score.livingCircle15 != null
                      ? `已证实覆盖至少 ${Math.round(activeHub.score.livingCircle15 * 100)}%`
                      : "覆盖率待核验"}
                  </span>
                )}
                {mode === "heju" && activeHub.microItinerary.length > 1 && (() => {
                  const sum = itinerarySummary(activeHub.microItinerary);
                  return (
                    <span
                      className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800"
                      title="步行衔接为高德步行路线实测分钟；停留时长按本次聚会时长规划，可自行调整"
                    >
                      {sum.stops} 站 · 步行衔接 {Math.round(sum.walkMinutes)} 分钟
                    </span>
                  );
                })()}
              </div>
              {mode === "heju" && activeHub.microItinerary.length > 1 && (
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  从会合点出发，后续各站按高德步行路线衔接。出发前请确认营业时间和座位。
                </p>
              )}

              {activeHub.microItinerary.length > 0 ? (
                <div className="mt-2 space-y-1.5">
                  {activeHub.microItinerary.map((stop) => (
                    <button
                      type="button"
                      key={`${stop.order}-${stop.name}`}
                      onClick={() => onFocusStop?.(stop.coord, stop.name)}
                      title="点击在 3D 地图上平滑飞行定位该站点"
                      className="group flex w-full items-center justify-between rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 text-left text-xs transition hover:border-amber-300 hover:bg-amber-50/40"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-100 text-[11px] font-bold text-amber-800">
                          {stop.order}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-800 group-hover:text-amber-900">
                            {stop.name}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {CATEGORY_LABELS[stop.category] ?? stop.category}
                            {mode === "heju" && stop.stayMinutes > 0 ? ` · 建议停留约 ${Math.round(stop.stayMinutes)} 分钟` : ""}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 text-right text-[11px] text-slate-600">
                        {mode==="hexie"?<span>从片区步行 {Math.ceil(stop.walkFromPreviousMinutes)} 分钟</span>:stop.order === 1 ? (
                          <span className="font-semibold text-teal-700">会合点</span>
                        ) : (
                          <span>上一站步行 {Math.round(stop.walkFromPreviousMinutes)} 分钟</span>
                        )}
                        <Crosshair className="h-3.5 w-3.5 text-slate-400 transition group-hover:text-amber-600" />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">
                  当前缺少可核验的步行设施或后续站点。
                </p>
              )}

              {mode === "hexie" && (
                <div className="mt-2 flex items-center gap-1.5 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                  <span>
                    通勤从住宅片区出发前往工作地。各设施单独核验步行时间，缺少路线的类别仍计入需求总数。
                  </span>
                </div>
              )}
              {mode==="heju"&&activeHub.microItinerary.length===1&&<p className="mt-2 text-xs text-slate-500">仅保留会合点。没有同时满足类别、步行证据与活动时长的后续站。</p>}

              {mode === "heju" && activeHub.microItinerary.length > 0 && (
                <div className="mt-2.5 border-t border-slate-200 pt-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {activeHub.deeplinks.taxiUrls[0] && (
                      <a
                        href={activeHub.deeplinks.taxiUrls[0]}
                        target="_blank"
                        rel="noreferrer"
                        className="hd-tap inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-teal-400 hover:text-teal-800"
                      >
                        <Car className="h-3 w-3 text-teal-600" />
                        <span>高德打车到会合点</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setSubTab("export")}
                      className="hd-tap inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-teal-400 hover:text-teal-800"
                    >
                      <QrCode className="h-3 w-3 text-teal-600" />
                      <span>会合点与后续站带到高德专属地图</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Strategy What-If + PK + Collapsible Technical Algorithm Evidence */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {result.candidates.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setPk(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 shadow-2xs transition hover:border-teal-400 hover:bg-teal-50/60 hover:text-teal-800"
                  >
                    <span>对比前两名</span>
                  </button>
                )}
                {activeProfile && (
                  <button
                    type="button"
                    onClick={() => setSubTab("qianyu")}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-left text-[11px] font-semibold text-indigo-800 transition hover:bg-indigo-100"
                    title={`${QIANYU_PROFILE_DEFINITION}排序用${VIBRANCY_FORMULA}，只在同组候选都有画像时计权。`}
                  >
                    <Sparkles className="h-3 w-3 shrink-0 text-indigo-600" />
                    <span>
                      {result.weights.vibrancy > 0
                        ? `周边到访规模（千舆）计入排序 ${(result.weights.vibrancy * 100).toFixed(1)}%`
                        : "本次未计入周边到访规模（同组候选画像不全）"}
                    </span>
                    <ArrowRight className="h-3 w-3 shrink-0" />
                  </button>
                )}
              </div>
              {pk&&result.candidates.length>1&&<Compare hubs={result.candidates} members={members} profiles={result.qianyuProfiles} onClose={()=>setPk(false)}/>}
              {!snapshot?.decision&&<StrategyBar value={strategy} change={changeStrategy} weights={result.weights}/>}

              <details className="rounded-2xl border border-slate-200/90 bg-slate-50/75 p-3">
                <summary className="flex cursor-pointer items-center justify-between text-xs font-bold text-slate-800">
                  <span>
                    {isSimulatedStrategy
                      ? `查看计算过程（原始评分 J=${originalHub.score.total.toFixed(3)} · 换侧重后 ${activeHub.score.total.toFixed(3)}）`
                      : `查看计算过程（公平评分 J=${originalHub.score.total.toFixed(3)}，越低越公平）`}
                  </span>
                  <span className="rounded bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500">
                    {explanationSource(activeHub.explanation as ExplanationWithV5).source === "rules"
                      ? "排序由公式计算 · 摘要为规则模板"
                      : "排序由公式计算 · AI 只润色文字"}
                  </span>
                </summary>
                {result.audit && (
                  <p className="mt-2 text-[11px] text-slate-500">
                    出发时间 {new Date(result.audit.dateTime).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false})}（北京时间）· 实测 {result.audit.checked} 个候选 · 地点搜索 {result.audit.searches.reduce((n,s)=>n+s.physical,0)}/3 次。
                    {result.candidates.length===1?"本轮只有一处入选。":`入选地点彼此相距 ${result.audit.distancesMeters.join("、")} 米。`}
                  </p>
                )}
                <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                  {activeHub.explanation.summary}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeHub.explanation.evidence.map((ev, i) => (
                    <span
                      key={i}
                      className="rounded-lg border border-slate-200/80 bg-white px-2 py-0.5 text-[10px] text-slate-600"
                    >
                      {ev}
                    </span>
                  ))}
                </div>
              </details>
            </div>
          </>
        )}

        {subTab === "qianyu" && (
          <div className="space-y-3.5">
            {/* Official Qianyu True Isochrone */}
            <div className="rounded-2xl border border-teal-200/80 bg-gradient-to-br from-teal-50/70 via-white to-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Sparkles className="h-4 w-4 shrink-0 text-teal-600" />
                  <span>每个人在可接受时间内能到哪里（千舆等时圈）</span>
                </span>
                {!!result.qianyuIsochrones?.individual.length && (
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                    <span>已画在地图上</span>
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                高德千舆按真实路网算出成员在本人时间上限内能到达的范围（已剔除江河湖海；单圈最长 {QIANYU_ISOCHRONE_MAX_MINUTES} 分钟，上限更长的成员按 {QIANYU_ISOCHRONE_MAX_MINUTES} 分钟画），再求出重叠区。等时圈是空间参照，推荐与排序始终以逐人路线核验为准。结果缓存 30 天，重复查看不再扣积分。
              </p>
              {isochroneSubsetNote(members.length) && (
                <p
                  data-testid="iso-subset-note"
                  className="mt-2 flex items-start gap-1.5 rounded-xl border border-sky-200 bg-sky-50/80 px-2.5 py-1.5 text-[11px] leading-relaxed text-sky-900"
                >
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" />
                  <span>{isochroneSubsetNote(members.length)}</span>
                </p>
              )}

              {!result.qianyuIsochrones ? (
                <button
                  type="button"
                  disabled={isoLoading}
                  onClick={onTriggerQianyuIsochrone}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50"
                >
                  {isoLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>千舆正在计算（驾车通常几秒，公交可能要 1 分钟左右）…</span>
                    </>
                  ) : (
                    <span>
                      查看千舆等时圈
                      {members.length > QIANYU_ISOCHRONE_MEMBER_LIMIT ? `（前 ${QIANYU_ISOCHRONE_MEMBER_LIMIT} 位成员；` : "（"}
                      有缓存时免费，否则每人 250 积分）
                    </span>
                  )}
                </button>
              ) : (
                <div className="mt-2.5 rounded-xl bg-white/90 px-3 py-2 text-[11px] text-slate-700">
                  已加载 {result.qianyuIsochrones.individual.length}/{members.length} 人的等时圈
                  {mode === "hexie" ? "（从工作地出发的参考范围）" : ""}
                  {(() => {
                    // Only scope.state === "empty" means every target boundary was verified and none overlap.
                    const iso = result.qianyuIsochrones;
                    const scope = iso.scope;
                    const hasArea = (iso.intersection?.coordinates.length ?? 0) > 0;
                    const covered = scope?.coveredMemberIds.length ?? iso.individual.length;
                    if (scope) {
                      if (scope.state === "overlap")
                        return scope.complete ? " · 已画出大家都能到的重叠区（地图左上角可切换）" : ` · 已画出这 ${covered} 人的重叠区（全员准入与得分仍以逐人路线为准）`;
                      if (scope.state === "subset")
                        return hasArea ? ` · 已画出这 ${covered} 人的重叠区（全员准入与得分仍以逐人路线为准）` : ` · 目前只覆盖 ${covered} 人，暂不画全员重叠区`;
                      if (scope.state === "empty") return " · 已核验：大家的范围没有共同重叠";
                      if (scope.state === "redacted") return " · 有成员隐藏了位置，重叠区对你不可见";
                      return iso.pendingMemberIds?.length ? " · 等所有人算完后再画重叠区" : " · 边界数据不足，暂不判断有没有重叠";
                    }
                    if (hasArea)
                      return iso.individual.length < members.length
                        ? ` · 已画出这 ${iso.individual.length} 人的重叠区（全员准入与得分仍以逐人路线为准）`
                        : " · 已画出大家都能到的重叠区（地图左上角可切换）";
                    return iso.pendingMemberIds?.length ? " · 等所有人算完后再画重叠区" : "";
                  })()}
                  {!!result.qianyuIsochrones.pendingMemberIds?.length && (
                    <button
                      type="button"
                      disabled={isoLoading}
                      onClick={onTriggerQianyuIsochrone}
                      className="hd-tap mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-900 disabled:opacity-50"
                    >
                      {isoLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {result.qianyuIsochrones.pendingMemberIds.length} 人（多为公交）还在千舆计算中 · 点此继续查询（沿用原任务，不重复扣费）
                    </button>
                  )}
                  {!!result.qianyuIsochrones.failedMemberIds?.length && (
                    <p className="mt-1.5 text-rose-700">
                      {result.qianyuIsochrones.failedMemberIds.length} 人的等时圈千舆计算失败，积分已退回；不影响路线核验。
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Official Qianyu Single Location Crowd Profile */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Users className="h-4 w-4 text-indigo-600" />
                  「{activeHub.center.name}」周边 500 米到访人群规模（千舆）
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600" title={`排序用${VIBRANCY_FORMULA}，只在同组候选都有画像时计权。`}>
                {QIANYU_PROFILE_DEFINITION}可用来判断氛围合不合适。
              </p>

              {activeProfile ? (
                <div className="mt-3 space-y-2">
                  <p className="text-[11px] font-medium text-teal-700">
                    {qianyuBrief.devicesText ? `观测窗口内到访设备约 ${qianyuBrief.devicesText}` : "到访设备数未返回"}
                    {` · 观测窗口 ${formatQianyuDay(activeProfile.startTime)} ~ ${formatQianyuDay(activeProfile.endTime)}`}
                  </p>
                  <p className="text-[11px] leading-relaxed text-slate-600">
                    {(result?.weights.vibrancy ?? 0) > 0
                      ? `计入排序 ${((result?.weights.vibrancy ?? 0) * 100).toFixed(1)}%${activeHub.score.vibrancy != null ? `（本地点活力值 ${activeHub.score.vibrancy.toFixed(3)}）` : ""} · ${VIBRANCY_FORMULA}`
                      : "本次排序未计入到访规模（同组有候选缺少千舆画像，仅作参考展示）"}
                  </p>
                  <Suspense fallback={<div className="h-40" />}><QianyuProfileCharts profile={activeProfile} /></Suspense>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={profileLoading}
                  onClick={() => onTriggerQianyuProfile(activeHub.candidateId)}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3.5 py-2.5 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100 disabled:opacity-50"
                >
                  {profileLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>正在查询千舆到访人群…</span>
                    </>
                  ) : (
                    <span>查看周边到访人群（有缓存时免费，否则 500 积分）</span>
                  )}
                </button>
              )}
            </div>
          </div>
        )}

        {subTab === "export" && (
          <Suspense fallback={<div className="flex h-24 items-center justify-center"><Loader2 className="h-4 w-4 animate-spin text-teal-600" /></div>}>
          <PersonalMapPanel
            roomTitle={roomTitle}
            members={members}
            profile={activeProfile}
            hub={activeHub}
            mode={mode}
            personalMap={activePersonalMap}
            loading={mapLoading}
            onGenerate={() => onTriggerPersonalMap(activeHub.candidateId)}
            onOpenPublishModal={onOpenPublishModal}
            jobId={result.jobId}
            version={result.permissionVersion}
          />
          </Suspense>
        )}
      </div>
      {reportOpen &&
        createPortal(
          <Suspense fallback={null}>
            <TeamReport
              snapshot={snapshot?.currentJobId===result.jobId&&!pendingEdits&&!computing?snapshot:undefined}
              agreement={snapshot?.agreement?.jobId===result.jobId?snapshot.agreement:undefined}
              consent={snapshot?.agreement?.jobId===result.jobId?snapshot.decisionConsents?.find(c=>c.candidateId===activeHub.candidateId):undefined}
              result={{...result,careComparison:care}}
              meetAt={snapshot?.decision?.jobId===result.jobId&&snapshot.decision.candidateId===activeHub.candidateId?snapshot.decision.meetAt:undefined}
              hub={activeHub}
              members={members}
              mode={mode}
              roomTitle={roomTitle}
              onClose={closeReport}
            />
          </Suspense>,
          document.body,
        )}
    </div>
  );
}

/**
 * 可复算数值账单：把公平评分 J 拆成「指标值 × 本轮权重 = 贡献」，前端按 API 数值重新求和并与 J 对账。
 * 只展示 API 已返回的数字；证据完整度优先用 API 的 confidenceNote，没有就按 dataStatus 生成诚实说明。
 */
function EvidenceLedgerCard({ result, hub, mode, simulated }: { result: ResultWithV5; hub: Hub; mode: Mode; simulated: boolean }) {
  const ledger = scoreLedger(hub.score, result.weights);
  const confidence = describeEvidenceConfidence(result);
  const explain = explanationSource(hub.explanation as ExplanationWithV5);
  const core = ledger.rows.filter((r) => r.core);
  const context = ledger.rows.filter((r) => !r.core);
  const pct = (w: number) => `${(w * 100).toFixed(1)}%`;
  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <Calculator className="h-3.5 w-3.5 text-teal-600" />
          可复算数值账单与权重拆解
        </span>
        <span
          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${confidence.tone}`}
          title={`scoreConfidence = ${confidence.level}`}
        >
          {confidence.badge}
        </span>
      </div>

      <div className="mt-2 flex items-start gap-1.5 rounded-xl border border-teal-200/80 bg-teal-50/60 px-2.5 py-1.5 text-[11px] leading-relaxed text-teal-950">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
        <span>
          <strong>核心数值与证据链 100% 确定性可复算</strong>：输入相同（逐人路线分钟、时间上限与下表各项数据），评分和名次必然相同；大模型不参与任何打分。
        </span>
      </div>

      <p className="mt-2 text-[11px] leading-relaxed text-slate-600">{confidence.note}</p>

      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[300px] text-[11px]">
          <thead>
            <tr className="border-b border-slate-100 text-left text-[10px] text-slate-500">
              <th className="py-1 pr-2 font-medium">公平指标</th>
              <th className="py-1 pr-2 text-right font-medium">本候选</th>
              <th className="py-1 pr-2 text-right font-medium">本轮权重</th>
              <th className="py-1 text-right font-medium">贡献</th>
            </tr>
          </thead>
          <tbody>
            {core.map((r) => (
              <tr key={r.key} className="border-b border-slate-50" title={r.plain}>
                <td className="py-1 pr-2 font-semibold text-slate-800">{r.label}</td>
                <td className="py-1 pr-2 text-right font-mono text-slate-700">{formatLedgerValue(r.key, r.value)}</td>
                <td className="py-1 pr-2 text-right font-mono text-slate-700">{pct(r.weight)}</td>
                <td className="py-1 text-right font-mono text-slate-900">{r.contribution.toFixed(4)}</td>
              </tr>
            ))}
            {context.map((r) =>
              r.enabled ? (
                <tr key={r.key} className="border-b border-slate-50" title={r.plain}>
                  <td className="py-1 pr-2 text-slate-700">
                    {r.label}
                    {r.term != null && r.term !== r.value && (
                      <span className="ml-1 text-[10px] text-slate-500">（计入 {r.term.toFixed(3)}）</span>
                    )}
                  </td>
                  <td className="py-1 pr-2 text-right font-mono text-slate-700">{formatLedgerValue(r.key, r.value)}</td>
                  <td className="py-1 pr-2 text-right font-mono text-slate-700">{pct(r.weight)}</td>
                  <td className="py-1 text-right font-mono text-slate-900">{r.contribution.toFixed(4)}</td>
                </tr>
              ) : (
                <tr key={r.key} className="border-b border-slate-50 text-slate-500">
                  <td className="py-1 pr-2">{r.label}</td>
                  <td colSpan={3} className="py-1 text-right text-[10px]">
                    未启用 · {disabledTermReason(r.key, mode, result.dataStatus.weather)}
                  </td>
                </tr>
              ),
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3} className="pt-1.5 pr-2 text-right font-semibold text-slate-700">
                合计（前端按上表重算）
              </td>
              <td className="pt-1.5 text-right font-mono font-bold text-slate-900">{ledger.sum.toFixed(4)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p className={`mt-1.5 text-[11px] ${ledger.reproducible ? "text-emerald-700" : "text-amber-700"}`}>
        {ledger.reproducible
          ? `✓ 与 API 返回的公平评分 J=${ledger.total.toFixed(4)} 一致（越低越公平）${simulated ? "；当前为「换侧重」模拟权重" : ""}`
          : `前端重算 ${ledger.sum.toFixed(4)} 与 API 返回 J=${ledger.total.toFixed(4)} 不一致，请以 API 为准并反馈`}
      </p>

      <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
        {confidence.sources.map((s) => (
          <span
            key={s.key}
            className={`rounded-lg border px-1.5 py-0.5 ${s.ok ? "border-slate-200 bg-slate-50 text-slate-600" : "border-amber-200 bg-amber-50 text-amber-800"}`}
          >
            {s.label}：{s.text}
          </span>
        ))}
      </div>
      <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
        {explain.label}；证据清单{explain.evidenceDeterministic ? "由规则从上述数值逐条生成" : "含模型生成内容"}。展开下方「查看计算过程」可看原文。
      </p>
    </div>
  );
}

/** Verdict badge: shows the measured midpoint saving when available, otherwise a plain verified-rank fact. */
function VerdictBadge({ jobId, version, hub, fallback, title }: { jobId: string; version?: number; hub: Hub; fallback: string; title: string }) {
  const headline = useMidpointHeadline(jobId, hub, version);
  return (
    <span
      className="shrink-0 rounded-full bg-teal-600/10 px-2 py-0.5 text-[10px] font-bold text-teal-800"
      title={title}
    >
      {headline ?? fallback}
    </span>
  );
}
