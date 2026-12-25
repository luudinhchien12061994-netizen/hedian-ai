import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Coins,
  Compass,
  ExternalLink,
  HeartHandshake,
  Layers,
  Loader2,
  MapPin,
  PlayCircle,
  RefreshCw,
  Route,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import type { Evaluation, MapConfig } from "@hedian/contracts";
import {
  BRAND,
  CHENGDU_EXAMPLE,
  CAPABILITIES,
  CREDIT_POLICY,
  GLOSSARY,
  MEMORY_ANCHORS,
  PRIVACY,
  SCENARIOS,
  STORY,
  VALUE,
  evaluationClaims,
  evaluationFacts,
  type StoryCta,
} from "../../content/story";
import { api } from "../../lib/api";
import { BeijingArchiveCase } from "./BeijingArchiveCase";
import { ChengduCase } from "./ChengduCase";
import { BEIJING_CASE_META,DETOUR_CAP_OPTIONS,evaluateBeijingCaseById,formatSpan,hasLiveMapKey,type DetourCapOption } from "./beijingCaseMath";
import {DEFAULT_BEIJING_CASE_ID,type BeijingCaseId} from './beijing1Archive';
import { CareEvidenceCard } from "./CareEvidenceCard";
import { MidpointTrapDiagram } from "./MidpointTrapDiagram";

const HeroCityBackdrop = lazy(() => import("./HeroCityBackdrop"));
const EvaluationPanel = lazy(() =>
  import("../evaluation/EvaluationPanel").then((m) => ({ default: m.EvaluationPanel })),
);

interface Props {
  onResume?: () => void;
  onDraft: (text: string, value: Awaited<ReturnType<typeof api.draft>>) => void;
  onStartTour: () => void;
  onEnterDemo: () => void;
  onCreateRoom: () => void;
  onOpenValue: () => void;
}

const VALUE_BADGE_TONE: Record<string, string> = {
  社会价值: "border-emerald-200 bg-emerald-50 text-emerald-800",
  商业价值: "border-amber-200 bg-amber-50 text-amber-800",
  社会与商业: "border-teal-200 bg-teal-50 text-teal-800",
};

const HERO_DECISION_LOOP = [
  {
    step: "01",
    title: "多人出行负担不均",
    short: "直线中点忽视换乘与路况，最远者常暗中多扛",
    detail:
      "成员仅以约 500 米网格或公共站点加入，可带群里原提议店参比，不暴露精确门牌住址。",
    Icon: Users,
  },
  {
    step: "02",
    title: "逐人可接受上限",
    short: "各设交通方式、时长或绕行上限与关怀约束",
    detail:
      "公交、驾车、骑行、步行按各自方式设上限；长辈与带娃成员单独限制换乘次数和出站步行。",
    Icon: SlidersHorizontal,
  },
  {
    step: "03",
    title: "路线核验",
    short: "高德路网逐人实算，对照原店、中点与总时",
    detail:
      "按各自交通方式核对高德路线，比较原店与候选。驾车与骑行采用查询时估计，出发前需复核。",
    Icon: Route,
  },
  {
    step: "04",
    title: "成员确认",
    short: "逐人增减透明上桌，投票约定后定时间导航",
    detail:
      "独立加入且行程增加的成员需本人接受。房主代填者单独处理，定案后可复制集合通知并打开高德导航。",
    Icon: CheckCircle2,
  },
] as const;

const JUDGE_EVIDENCE_STATES = [
  { label: "实时路网", detail: "高德路线与候选点证据", tone: "border-teal-200 bg-teal-50 text-teal-800" },
  { label: "留档演示", detail: "可复算的历史案例", tone: "border-sky-200 bg-sky-50 text-sky-800" },
  { label: "模拟表态", detail: "演示成员的同意状态", tone: "border-amber-200 bg-amber-50 text-amber-800" },
  { label: "独立会话测试", detail: "成员本人可拒绝或退出", tone: "border-violet-200 bg-violet-50 text-violet-800" },
  { label: "真人试用记录", detail: "武汉线下 2 场实测成行 + 北京跨城手机演练，与仿真严格分列", tone: "border-emerald-200 bg-emerald-50 text-emerald-800" },
] as const;

const AI_RESPONSIBILITY_LAYERS = [
  {
    step: "01",
    title: "AI 理解需求",
    body: "把群聊中的城市、时间、成员、交通方式与个人约束整理成可计算条件。",
    Icon: Sparkles,
    tone: "border-indigo-200 bg-indigo-50/70 text-indigo-900",
  },
  {
    step: "02",
    title: "高德提供证据",
    body: "查询真实路网、公共交通、候选 POI 与逐人到达时间；地图数据不由模型编造。",
    Icon: MapPin,
    tone: "border-teal-200 bg-teal-50/70 text-teal-900",
  },
  {
    step: "03",
    title: "规则守住底线",
    body: "确定性规则核验个人绕行上限、团队净增、候选排序与旧许可失效。",
    Icon: ShieldCheck,
    tone: "border-amber-200 bg-amber-50/80 text-amber-950",
  },
  {
    step: "04",
    title: "成员本人确认",
    body: "独立加入者的同意不能由房主代替；只有确认后的集合才进入导航。",
    Icon: Users,
    tone: "border-sky-200 bg-sky-50/80 text-sky-950",
  },
] as const;

export function StoryHome({
  onResume,
  onDraft,
  onStartTour,
  onEnterDemo,
  onCreateRoom,
  onOpenValue,
}: Props) {
  const [mount3D, setMount3D] = useState(false);
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [evalLoading, setEvalLoading] = useState(true);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evalAttempt, setEvalAttempt] = useState(0);
  const [evalDialogOpen, setEvalDialogOpen] = useState(false);
  const [text, setText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState("");
  const [mapConfig, setMapConfig] = useState<MapConfig | null>(null);
  const [mapConfigReady, setMapConfigReady] = useState(false);
  const [example, setExample] = useState<'beijing'|'chengdu'>('beijing');
  const [caseId,setCaseId]=useState<BeijingCaseId>(DEFAULT_BEIJING_CASE_ID);
  const [cap,setCap]=useState<DetourCapOption>(8);
  const trial=useMemo(()=>evaluateBeijingCaseById(caseId,cap),[caseId,cap]);
  const target=trial.v7Top1;
  const most=target.memberRows.find(r=>r.station===target.maxPersonalExtraMemberStation)!;
  const [guided,setGuided] = useState(false);
  const examplesRef = useRef<HTMLDivElement>(null);
  const scrollRootRef = useRef<HTMLDivElement | null>(null);

  async function start(input = text) {
    if (!input.trim()) {
      onCreateRoom();
      return;
    }
    setParsing(true);
    setParseError("");
    try {
      onDraft(input, await api.draft(input));
    } catch (e) {
      setParseError(e instanceof Error ? e.message : "解析失败，请重试");
    } finally {
      setParsing(false);
    }
  }

  // Load Three.js only when the viewport, motion preference and network permit it.
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px) and (prefers-reduced-motion: no-preference)');
    const nav = navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    };
    if (nav.connection?.saveData) return;
    if (nav.connection?.effectiveType && /^(slow-2g|2g)$/i.test(nav.connection.effectiveType)) return;

    const activate = () => setMount3D(media.matches);
    const idle = typeof window.requestIdleCallback === 'function';
    const timer = idle ? window.requestIdleCallback(activate,{timeout:1400}) : window.setTimeout(activate,900);
    media.addEventListener('change',activate);
    return () => {
      media.removeEventListener('change',activate);
      if(idle)window.cancelIdleCallback(timer);else window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void api
      .getMapConfig()
      .then((cfg) => {
        if (alive) {
          setMapConfig(cfg);
          setMapConfigReady(true);
        }
        return cfg;
      })
      .catch(() => {
        if (alive) {
          setMapConfig(null);
          setMapConfigReady(true);
        }
        return null;
      });
    return () => {
      alive = false;
    };
  }, []);

  // Load real multi-city evaluation numbers
  useEffect(() => {
    let alive = true;
    setEvalLoading(true);
    setEvalError(null);
    api
      .getEvaluation()
      .then((d) => {
        if (!alive) return;
        setEvaluation(d);
        setEvalLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setEvalError(err?.message ?? "实测数据暂时无法读取");
        setEvalLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [evalAttempt]);

  const facts = useMemo(
    () => (evaluation ? evaluationFacts(evaluation) : null),
    [evaluation],
  );
  const claims = useMemo(
    () => (facts ? evaluationClaims(facts) : null),
    [facts],
  );

  const liveMapKeyAvailable = hasLiveMapKey(mapConfig);

  const showCase = (city: typeof example, tour=false) => {
    setGuided(tour);
    setExample(city);
    examplesRef.current?.scrollIntoView({block:'start'});
    examplesRef.current?.focus({preventScroll:true});
  };

  const handleCta = (id: StoryCta["id"]) => {
    if (id === "tour") showCase('beijing',true);
    else if (id === "demo") showCase('beijing');
    else onCreateRoom();
  };

  const hasDraftText = text.trim().length > 0;

  return (
    <div
      ref={scrollRootRef}
      className="fixed inset-0 z-40 overflow-x-hidden overflow-y-auto overscroll-y-contain bg-[#F5F7F5] text-slate-900"
    >
      {/* ============================================================ HERO (FIRST SCREEN) */}
      <section className="hd-story-hero relative isolate overflow-hidden bg-[#07131A] text-white">
        {/* Lazy 3D City Canvas (desktop-only) */}
        {mount3D && (
          <Suspense fallback={null}>
            <HeroCityBackdrop candidate={target} city={BEIJING_CASE_META[caseId].roleBadge}/>
          </Suspense>
        )}

        {/* Full-coverage mobile scrim + directional desktop scrim so copy is never occluded */}
        <div
          aria-hidden="true"
          className="hd-city-shade pointer-events-none absolute inset-0"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#061118] to-transparent"
        />

        {/* Top Navigation Bar */}
        <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 sm:px-6 sm:py-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-teal-400/35 bg-teal-500/20 text-teal-200 sm:h-9 sm:w-9">
              <Compass className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="flex min-w-0 items-center gap-2">
              <span className="whitespace-nowrap text-sm font-extrabold tracking-tight text-white sm:text-base">
                {BRAND.name}
              </span>
              <span className="hidden truncate rounded-full border border-teal-300/30 bg-teal-400/15 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200 md:inline">
                {BRAND.tagline}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onOpenValue}
              className="min-h-[40px] whitespace-nowrap rounded-xl border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-semibold text-slate-100 transition hover:border-teal-300/45 hover:bg-white/14"
            >
              项目价值
            </button>
            <button
              type="button"
              onClick={() => {
                if (onResume) {
                  onResume();
                  return;
                }
                if (text.trim()) {
                  void start();
                  return;
                }
                onEnterDemo();
              }}
              className="min-h-[40px] whitespace-nowrap rounded-xl bg-teal-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-teal-300"
            >
              {onResume?'回到我的房间':text.trim()?'带着草稿进工作台':'进入工作台'}
            </button>
          </div>
        </header>

        <div className="relative z-10 mx-auto max-w-6xl px-4 pt-4 pb-6 sm:px-6 sm:pt-8 sm:pb-10 lg:px-8">
          <div className="max-w-[510px] lg:w-[46%]">
            <div className="flex items-center gap-2 text-xs font-bold text-teal-200"><Route size={16}/>{BRAND.name} · 多人约见选址</div>
            <h1 className="mt-3 text-[25px] leading-[1.28] font-black min-[370px]:text-[29px] sm:text-[42px]">
              不替最远的人沉默，<br/><span className="text-teal-200">也不替绕路的人慷慨。</span>
            </h1>
            <p className="mt-3 max-w-md text-sm leading-6 text-slate-200">{BRAND.oneLiner} 独立加入的成员要多走，先由本人点头。</p>
            <div className="hd-hero-trial mt-3 text-xs" data-testid="hero-trial">
              <div className="flex items-center justify-between gap-1 font-semibold text-teal-100">
                <span>{BEIJING_CASE_META[caseId].roleBadge}留档 · 假设每人最多多走</span>
                <strong className="tabular-nums">{trial.feasibleCandidates.length} / {trial.baseFeasibleCount} 可选</strong>
              </div>
              <div role="group" aria-label="首屏绕行试算" className="my-2 grid grid-cols-4 gap-1 rounded-lg bg-black/35 p-1">
                {DETOUR_CAP_OPTIONS.map(option=><button key={option??'all'} type="button" data-hero-cap={option??'unlimited'} aria-pressed={cap===option} onClick={()=>{setCap(option);setExample('beijing');}} className="min-h-10 rounded-md font-bold text-white transition-colors hover:bg-white/15 aria-pressed:bg-teal-200 aria-pressed:text-slate-950">{option==null?'不限':`${option} 分钟`}</button>)}
              </div>
              <p role="status" className="leading-5 text-white">较合计最短，存档首选让{most.station}多走 {formatSpan(most.deltaSeconds)}。<strong className={most.withinCap?'text-teal-200':'text-rose-200'}>{most.withinCap?'可协商，尚未同意。':`超 ${formatSpan(most.overCapSeconds)}，不入围。`}</strong></p>
            </div>
            <nav aria-label="案例与导览" className="my-3 flex flex-wrap items-center gap-x-4 text-xs font-bold sm:gap-x-6 sm:text-sm">
              <button data-story-cta="demo" onClick={()=>showCase('beijing')} className="inline-flex min-h-11 items-center gap-1 text-teal-200 hover:text-white"><MapPin size={16}/>北京试算</button>
              <button data-story-cta="chengdu" onClick={()=>showCase('chengdu')} className="inline-flex min-h-11 items-center gap-1 text-teal-200 hover:text-white"><PlayCircle size={16}/>成都茶局</button>
              <button data-story-cta="tour" onClick={()=>showCase('beijing',true)} className="inline-flex min-h-11 items-center gap-1 text-slate-200 hover:text-white"><BookOpen size={15}/>评委导览</button>
            </nav>
            <div className="rounded-lg border border-teal-200/30 bg-white p-3 text-slate-900 shadow-lg focus-within:ring-2 focus-within:ring-teal-300">
              <textarea aria-label="组局需求" rows={2} maxLength={1200} disabled={parsing} value={text}
                onChange={e=>setText(e.target.value)} placeholder="例：北京，明晚七点。小林从国贸坐地铁，小周从望京开车。"
                className="block min-h-14 max-h-48 w-full resize-y bg-transparent text-base leading-6 outline-none placeholder:text-slate-500 [field-sizing:content]"/>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
                <button disabled={parsing} onClick={()=>{setText(CHENGDU_EXAMPLE);setParseError('');}} className="inline-flex min-h-11 items-center gap-1 text-xs font-bold text-teal-800 hover:text-teal-600"><Sparkles size={15}/>填入成都示例</button>
                {hasDraftText&&<button disabled={parsing} onClick={()=>{setText('');setParseError('');}} aria-label="清空组局需求" title="清空" className="grid size-10 place-items-center"><X size={16}/></button>}
                <button data-story-cta="create" disabled={parsing} onClick={()=>void start()} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800 sm:text-sm">
                  {parsing?<><Loader2 className="animate-spin" size={16}/>正在整理</>:<>{hasDraftText?'核对需求':'建我自己的局'}<ArrowRight size={16}/></>}
                </button>
              </div>
              {parseError&&<p role="alert" className="mt-2 text-xs text-rose-800">{parseError} <button className="underline" onClick={onCreateRoom}>手动建局</button></p>}
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-xs leading-5 text-slate-300"><ShieldCheck size={14}/>{mapConfigReady&&!liveMapKeyAvailable?'当前为留档演示，实时地图未就绪。请用昵称和公共站点。':'请用昵称和公共站点，省略电话和门牌号。'}</p>
          </div>
        </div>
      </section>
      <div ref={examplesRef} tabIndex={-1} className="bg-white outline-none">
        {guided&&<div data-testid="archive-guide" className="bg-teal-950 text-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6 lg:px-8">
            <p className="min-w-0 flex-auto text-sm font-bold">{example==='beijing'?'01 · 北京，少走的时间由谁承担？':'02 · 成都，超出 12 秒能不能定案？'}</p>
            {example==='beijing'?<button className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-teal-200" onClick={()=>showCase('chengdu',true)}>下一幕 · 成都茶局<ArrowRight size={15}/></button>:
              <button className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-teal-200" onClick={()=>setEvalDialogOpen(true)}>03 · 五城评测<ArrowRight size={15}/></button>}
            {liveMapKeyAvailable&&<button className="min-h-11 text-xs text-white" onClick={onStartTour}>工作台六步导览</button>}
            <button className="grid size-11 place-items-center" aria-label="退出评委导览" title="退出评委导览" onClick={()=>{setGuided(false);scrollRootRef.current?.scrollTo(0,0);}}><X size={17}/></button>
          </div>
        </div>}
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 border-b border-slate-200 px-4 pt-2 sm:px-6 lg:px-8">
          <nav aria-label="路线留档" className="flex gap-5 text-sm font-bold">
            {(['beijing','chengdu'] as const).map(city=><button key={city} onClick={()=>setExample(city)} aria-pressed={example===city} className="min-h-12 border-b-2 border-transparent text-slate-500 aria-pressed:border-teal-700 aria-pressed:text-teal-800">{city==='beijing'?'北京 · 四人试算':'成都 · 原店协商'}</button>)}
          </nav>
          {claims&&<button onClick={()=>setEvalDialogOpen(true)} title="五城固定评测" aria-label="五城固定评测" className="flex min-h-11 min-w-10 items-center justify-center gap-2 text-xs font-semibold text-teal-800"><BarChart3 size={16}/><span className="hidden sm:inline">五城固定评测</span></button>}
        </div>
        {example==='beijing'?<BeijingArchiveCase caseId={caseId} setCaseId={setCaseId} capMinutes={cap} setCapMinutes={setCap} hasMapKey={liveMapKeyAvailable} mapConfigReady={mapConfigReady} onEnterDemo={onEnterDemo}/>:<ChengduCase onDraft={()=>{setText(CHENGDU_EXAMPLE);scrollRootRef.current?.scrollTo(0,0);void start(CHENGDU_EXAMPLE);}}/>}
      </div>
      {/* ============================================================ PROBLEM & MIDPOINT TRAP */}
      <section className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-6">
            <span className="inline-flex rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700 ring-1 ring-rose-200/80">
              {STORY.problem.kicker} · 为什么不能只取地图中心
            </span>
            <h2 className="mt-2.5 text-xl leading-snug font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              {STORY.problem.title}
            </h2>
            <p className="mt-3 hidden text-sm leading-relaxed text-slate-600 sm:block">
              {STORY.problem.paragraphs[0]}
            </p>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-600 sm:text-sm">
              {STORY.problem.paragraphs[1]}
            </p>
            <p className="mt-3 rounded-2xl border border-teal-200/80 bg-teal-50/70 px-3.5 py-3 text-xs leading-relaxed font-bold text-teal-950 sm:text-sm">
              {STORY.problem.paragraphs[2]}
            </p>
          </div>

          {/* Real-Data Midpoint Trap SVG Diagram (strictly from /api/v1/evaluation) */}
          <div className="lg:col-span-6">
            <MidpointTrapDiagram evaluation={evaluation} loading={evalLoading} />
          </div>
        </div>

        {/* 3 Concise Memory Anchors (full 12-col width so desktop cards stay wide & readable) */}
        <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-3">
          {MEMORY_ANCHORS.map((anchor, idx) => (
            <article
              key={anchor.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs sm:rounded-3xl sm:p-5"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex rounded-full bg-teal-600/10 px-2.5 py-0.5 text-xs font-extrabold text-teal-800">
                    {anchor.tag}
                  </span>
                  <span className="font-mono text-xs font-bold text-slate-300">
                    0{idx + 1}
                  </span>
                </div>
                <h3 className="mt-2.5 text-base font-extrabold text-slate-900">
                  {anchor.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {anchor.body}
                </p>
              </div>
              {anchor.withEvidence && claims && (
                <div className="mt-3 rounded-xl border border-teal-200/80 bg-teal-50/70 px-3 py-2 text-[11px] font-bold text-teal-900">
                  {claims.headline}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

      {/* ============================================================ 4-STEP VERIFICATION & CONFIRMATION LOOP */}
      <section className="border-y border-slate-200/80 bg-white py-10 sm:py-14">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-teal-700">
                全链路可核验 · 从输入约束到确认成行
              </span>
              <h2 className="mt-1 text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                四步把「不好意思说的不便」变成透明共识
              </h2>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {HERO_DECISION_LOOP.map(({ step, title, detail, Icon }) => (
              <div
                key={step}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-[#F9FBFA] p-4 sm:rounded-3xl sm:p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xl font-black text-teal-600/90">
                      {step}
                    </span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-600/10 text-teal-700">
                      <Icon className="h-4 w-4" />
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-sm font-extrabold text-slate-900 sm:text-base">
                    {title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {detail}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ============================================================ EVIDENCE (LIVE API — PROMOTED FOR JUDGES) */}
      <section data-testid="ai-responsibility-map" className="border-b border-slate-200/80 bg-[#F5F7F5] py-10 sm:py-14">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider text-indigo-700">AI 不是黑箱 · 每一步都能追溯</span>
              <h2 className="mt-1 text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">谁在理解，谁在计算，谁来做最后决定？</h2>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"><ShieldCheck className="h-3.5 w-3.5 text-teal-700" />证据与同意分开记录</span>
          </div>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {AI_RESPONSIBILITY_LAYERS.map(({ step, title, body, Icon, tone }) => (
              <article key={step} className={`rounded-2xl border p-4 sm:rounded-3xl sm:p-5 ${tone}`}>
                <div className="flex items-center justify-between gap-2"><span className="font-mono text-xl font-black opacity-70">{step}</span><Icon className="h-5 w-5" /></div>
                <h3 className="mt-3 text-sm font-extrabold sm:text-base">{title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed opacity-85">{body}</p>
              </article>
            ))}
          </div>
          <div data-testid="evidence-status-contract" className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:rounded-3xl sm:p-5">
            <p data-testid="evidence-status-disclaimer" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold leading-relaxed text-amber-900">
              以下为证据类别，不代表当前演示每项均已实测；本次是否为新题实算，以对应案例标注为准。
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="text-sm font-extrabold text-slate-900 sm:text-base">证据状态合同</h3><p className="mt-1 text-xs leading-relaxed text-slate-600">页面会明确标出数据处于哪一种状态，留档数字不冒充新题实测，模拟表态不冒充真人试点。</p></div>
              <span className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-800">可核验 · 可复算 · 可追责</span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{JUDGE_EVIDENCE_STATES.map((state) => <div key={state.label} className={`rounded-xl border px-3 py-2.5 ${state.tone}`}><div className="text-xs font-extrabold">{state.label}</div><div className="mt-1 text-[11px] leading-snug opacity-80">{state.detail}</div></div>)}</div>
          </div>
          <div data-testid="fairness-ledger-preview" className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="rounded-2xl border border-teal-200/80 bg-teal-950 p-4 text-white sm:rounded-3xl sm:p-5">
              <div className="flex items-center gap-2 text-teal-200"><Route className="h-4 w-4" /><h3 className="text-sm font-extrabold">公平账本 · 每个人都看得见代价</h3></div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">{[['谁少走','逐人节省时间'],['谁多走','逐人增加时间'],['是否越限','个人上限核验'],['谁要同意','独立成员确认']].map(([label, detail]) => <div key={label} className="rounded-xl border border-white/10 bg-white/8 p-3"><div className="font-bold text-teal-200">{label}</div><div className="mt-1 leading-snug text-slate-300">{detail}</div></div>)}</div>
              <p className="mt-3 text-[11px] leading-relaxed text-slate-300">合点不把“平均更近”当成公平结论：候选必须同时通过路网证据、个人约束和成员同意三道门。</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:rounded-3xl sm:p-5"><h3 className="text-sm font-extrabold text-slate-900">评委现场可追问</h3><ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600"><li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />换乘或时间改变后，旧同意是否失效？</li><li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />一个成员拒绝后，系统是否会硬推原方案？</li><li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />演示数据与真人试点，页面是否明确区分？</li></ul></div>
          </div>
        </div>
      </section>

      <section className="border-b border-slate-200/80 bg-[#081720] py-10 text-slate-100 sm:py-14">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider text-teal-300">
                实时读取 /api/v1/evaluation · 含更差组如实保留
              </span>
              <h2 className="mt-1 text-xl font-extrabold tracking-tight text-white sm:text-3xl">
                {STORY.evidenceTitle}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setEvalDialogOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-teal-400/40 bg-teal-500/15 px-3.5 py-2 text-xs font-bold text-teal-200 transition hover:bg-teal-500/25"
            >
              <span>查看全部组别实测明细</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </button>
          </div>

          {evalLoading && (
            <div className="mt-5 flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 p-4 text-xs text-teal-200 sm:text-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>正在读取真实评测数据…</span>
            </div>
          )}

          {!evalLoading && evalError && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-400/30 bg-rose-950/40 p-4 text-xs text-rose-200 sm:text-sm">
              <span>{evalError}</span>
              <button
                type="button"
                onClick={() => setEvalAttempt((n) => n + 1)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>重试读取</span>
              </button>
            </div>
          )}

          {!evalLoading && facts && claims && (
            <div className="mt-5 space-y-4">
              <p className="text-base font-extrabold text-teal-200 sm:text-xl">
                {claims.headline}
              </p>

              {/* 2x2 compact dashboard on mobile, 4-col on desktop */}
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
                <div className="rounded-2xl border border-white/12 bg-white/6 p-3.5 sm:p-4">
                  <div className="text-[11px] text-slate-300 sm:text-xs">
                    最远者平均少花
                  </div>
                  <div className="mt-1 font-mono text-xl font-black text-teal-300 tabular-nums sm:text-2xl">
                    {facts.meanSaving != null ? `${facts.meanSaving.toFixed(1)} 分` : "缺测"}
                  </div>
                  {facts.medianSaving != null && (
                    <div className="mt-1 text-[11px] leading-snug text-slate-400">
                      中位数少 {facts.medianSaving.toFixed(1)} 分钟
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-white/12 bg-white/6 p-3.5 sm:p-4">
                  <div className="text-[11px] text-slate-300 sm:text-xs">
                    更优 / 持平 / 更差
                  </div>
                  <div className="mt-1 font-mono text-xl font-black text-white tabular-nums sm:text-2xl">
                    {facts.better} / {facts.tied} / {facts.worse}
                  </div>
                  <div className="mt-1 text-[11px] leading-snug text-slate-400">
                    共 {facts.pairs} 组 · 更差组如实保留
                  </div>
                </div>

                <div className="rounded-2xl border border-white/12 bg-white/6 p-3.5 sm:p-4">
                  <div className="text-[11px] text-slate-300 sm:text-xs">
                    超上限人次（合点 vs 中点）
                  </div>
                  <div className="mt-1 font-mono text-xl font-black text-amber-300 tabular-nums sm:text-2xl">
                    {facts.overLimit.hedian}{" "}
                    <span className="text-sm text-slate-400">vs</span>{" "}
                    {facts.overLimit.midpoint}
                  </div>
                  <div className="mt-1 text-[11px] leading-snug text-slate-400">
                    共 {facts.overLimit.paired} 人次对照
                  </div>
                </div>

                <div className="rounded-2xl border border-white/12 bg-white/6 p-3.5 sm:p-4">
                  <div className="text-[11px] text-slate-300 sm:text-xs">
                    高德请求与千舆积分
                  </div>
                  <div className="mt-1 font-mono text-xl font-black text-emerald-300 tabular-nums sm:text-2xl">
                    {facts.amapCalls}{" "}
                    <span className="text-xs font-semibold text-slate-300">次</span>
                  </div>
                  <div className="mt-1 text-[11px] leading-snug text-slate-400">
                    千舆 {facts.qianyuCredits} 积分 · {facts.cities.length} 城 {facts.members} 人次
                  </div>
                </div>
              </div>

              <ul className="grid grid-cols-1 gap-2 text-xs leading-relaxed text-slate-200 md:grid-cols-2">
                {claims.lines.map((line, idx) => (
                  <li
                    key={idx}
                    className="rounded-xl border border-white/10 bg-white/5 px-3 py-2"
                  >
                    {line}
                  </li>
                ))}
              </ul>

              <p className="text-[11px] leading-relaxed text-slate-400">
                {claims.footnote}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* ============================================================ SCENARIOS & CARE EVIDENCE */}
      <section className="border-b border-slate-200/80 bg-white py-10 sm:py-14">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <h2 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            {STORY.scenariosTitle}
          </h2>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {SCENARIOS.map((sc) => (
              <div
                key={sc.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-[#F9FBFA] p-3.5 sm:rounded-3xl sm:p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {sc.label}
                    </h3>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        VALUE_BADGE_TONE[sc.value] ??
                        "border-slate-200 bg-slate-100 text-slate-700"
                      }`}
                    >
                      {sc.value}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] font-medium text-slate-500">
                    {sc.who}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    <strong className="text-slate-800">痛点：</strong>
                    {sc.pain}
                  </p>
                </div>
                <p className="mt-2.5 border-t border-slate-200/70 pt-2 text-xs leading-relaxed font-semibold text-teal-800">
                  {sc.answer}
                </p>
              </div>
            ))}
          </div>

          {/* Care Evaluation Evidence (WP11 / B6 — hidden automatically if API absent or empty) */}
          <CareEvidenceCard />
        </div>
      </section>

      {/* ============================================================ CAPABILITIES */}
      <section className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            {STORY.capabilitiesTitle}
          </h2>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>含千舆能力的环节已单独标识</span>
          </span>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((cap) => (
            <div
              key={cap.provider}
              className={`flex flex-col justify-between rounded-2xl border p-3.5 shadow-2xs sm:rounded-3xl sm:p-4 ${
                cap.qianyu
                  ? "border-indigo-200/90 bg-gradient-to-br from-indigo-50/60 via-white to-teal-50/40"
                  : "border-slate-200/90 bg-white"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {cap.provider}
                  </h3>
                  {cap.qianyu ? (
                    <span className="shrink-0 rounded-full bg-indigo-600 px-2 py-0.5 text-[11px] font-bold text-white">
                      千舆能力
                    </span>
                  ) : (
                    <Layers className="h-4 w-4 shrink-0 text-teal-600" />
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {cap.items.map((it) => (
                    <span
                      key={it}
                      className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium ${
                        cap.qianyu
                          ? "border-indigo-200/80 bg-white text-indigo-900"
                          : "border-slate-200/80 bg-slate-50 text-slate-700"
                      }`}
                    >
                      {it}
                    </span>
                  ))}
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-slate-700">
                  {cap.role}
                </p>
              </div>
              <p className="mt-2.5 border-t border-slate-200/60 pt-2 text-[11px] text-slate-500">
                {cap.cost}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* ============================================================ VALUE SUMMARY & STAGE HONESTY */}
      <section className="border-t border-slate-200/80 bg-white py-10 sm:py-14">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              {STORY.valueTitle}
            </h2>
            <button
              type="button"
              onClick={onOpenValue}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-teal-700"
            >
              <span>完整价值与收费路径</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            <div className="rounded-2xl border border-teal-200/80 bg-[#F9FBFA] p-4 sm:rounded-3xl sm:p-5">
              <div className="flex items-center gap-2 text-teal-800">
                <HeartHandshake className="h-5 w-5 shrink-0 text-teal-600" />
                <h3 className="text-sm font-extrabold sm:text-base">
                  {VALUE.social.title}
                </h3>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {VALUE.social.points.map((p) => (
                  <div
                    key={p.title}
                    className="rounded-xl border border-slate-200/70 bg-white p-2.5 sm:p-3"
                  >
                    <div className="text-xs font-bold text-slate-900">
                      {p.title}
                    </div>
                    <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-slate-600 sm:line-clamp-none">
                      {p.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-[#F9FBFA] p-4 sm:rounded-3xl sm:p-5">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 sm:text-base">
                  {VALUE.business.title}
                </h3>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {VALUE.business.payers.map((p) => (
                    <span
                      key={p.who}
                      className="rounded-lg border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-900"
                    >
                      {p.who}
                    </span>
                  ))}
                </div>
                <p className="mt-2.5 hidden text-xs leading-relaxed text-slate-600 sm:block">
                  {VALUE.business.thesis}
                </p>
                <div className="mt-2.5 rounded-xl border border-teal-200/80 bg-teal-50/70 p-3 text-xs leading-relaxed font-semibold text-teal-950">
                  {VALUE.business.principle}
                </div>
              </div>

              <div className="mt-3.5 rounded-xl border border-slate-200 bg-slate-900 p-3 text-xs text-slate-200">
                <div className="font-bold text-teal-300">{VALUE.stage.title}</div>
                <p className="mt-1 leading-relaxed">{VALUE.stage.body}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ PRIVACY, CREDITS & GLOSSARY */}
      <section className="border-t border-slate-200/80 bg-[#F5F7F5] py-10 sm:py-14">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <h2 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            {STORY.privacyTitle}
          </h2>

          <div className="mt-5 grid grid-cols-1 gap-3.5 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:rounded-3xl sm:p-5">
              <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <ShieldCheck className="h-4 w-4 shrink-0 text-teal-600" />
                <span>位置隐私保护</span>
              </div>
              <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600">
                {PRIVACY.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:rounded-3xl sm:p-5">
              <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <Coins className="h-4 w-4 shrink-0 text-amber-600" />
                <span>千舆积分透明</span>
              </div>
              <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600">
                {CREDIT_POLICY.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <details className="mt-4 rounded-2xl border border-slate-200/80 bg-white p-3.5 sm:p-4">
            <summary className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs font-bold text-slate-800">
              <BookOpen className="h-4 w-4 shrink-0 text-teal-600" />
              <span>名词对照卡（体感负担 / 帕累托淘汰 / 关怀上限等）</span>
            </summary>
            <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {GLOSSARY.map((g) => (
                <div
                  key={g.term}
                  className="rounded-xl border border-slate-200/70 bg-[#F9FBFA] p-3"
                >
                  <dt className="text-xs font-bold text-slate-900">{g.term}</dt>
                  <dd className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    {g.plain}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      </section>

      {/* ============================================================ CLOSING */}
      <footer className="bg-[#07131A] pt-10 pb-[max(2.5rem,env(safe-area-inset-bottom))] text-white sm:py-12">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-5 px-4 sm:px-6 md:flex-row md:items-center lg:px-8">
          <div>
            <div className="text-xs font-bold text-teal-300">
              {BRAND.name} · {BRAND.claim}
            </div>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight text-white sm:text-2xl">
              {STORY.closing.title}
            </h2>
            <p className="mt-1.5 text-xs text-slate-300 sm:text-sm">
              {STORY.closing.body}
            </p>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
            {STORY.hero.ctas.map((cta) => (
              <button
                key={cta.id}
                type="button"
                onClick={() => handleCta(cta.id)}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
                  cta.id === "tour"
                    ? "bg-teal-400 text-slate-950 hover:bg-teal-300"
                    : cta.id === "demo"
                      ? "border border-white/25 bg-white/10 text-white hover:bg-white/20"
                      : "border border-white/15 bg-transparent text-slate-200 hover:border-white/35"
                }`}
              >
                <span>{cta.label}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            ))}
          </div>
        </div>
      </footer>

      {evalDialogOpen && (
        <Suspense fallback={null}>
          <EvaluationPanel onClose={() => setEvalDialogOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
