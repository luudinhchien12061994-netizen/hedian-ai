import { Component, Suspense, lazy, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Compass,
  GitBranch,
  Globe2,
  HeartHandshake,
  Home,
  Map as MapIcon,
  MoreHorizontal,
  PlayCircle,
  Plug,
  ShieldCheck,
  Users,
} from "lucide-react";
import { CommandBar, Ecosystem, ToolDialog } from "./components/WorkspaceTools";
import { balanced, simulate } from "./features/spatial/Strategy";
import type {
  Coord,
  Health,
  MapConfig,
  Mode,
  Preset,
  Quota,
  RoomSnapshot,
  SpatialComputeResult,
} from "@hedian/contracts";
import { SpatialMapCanvas } from "./amap/SpatialMapCanvas";
import { appointment, beijingClock, nextMeetupSlot, checkLimits, timeAlternatives, personalChanges, compareTrips, parseDraft, type Venue } from "@hedian/contracts";
import { VenuePicker } from './features/places/VenuePicker';
import {
  BRAND,
  CHENGDU_EXAMPLE,
  TOUR_ANCHORS,
  TOUR_EVENT,
  dispatchTourAction,
  scenarioOfPreset,
  type TourAction,
} from "./content/story";
import { DecisionChain } from "./features/chain/DecisionChain";
import { QuotaDialog } from "./features/quota/QuotaPopover";
import { RoomPanel } from "./features/rooms/RoomPanel";
import { ResultsPanel } from "./features/spatial/ResultsPanel";
import { StoryHome } from "./features/story/StoryHome";
import { api, HttpClientError, subscribeSseStream } from "./lib/api";
import { acceptsResult, acceptsSnapshot, sameScope, type JobScope } from "./lib/projection";
import { clearBaselineCache } from './features/spatial/BaselineCard';
import { useEvaluationFacts } from './features/evaluation/evalCache';

type ComputeIssue = {
  jobId: string | null;
  message: string;
  retryable: boolean;
  timedOut?: boolean;
};

type ComputeReplay = {
  weather?: "adaptive" | "ignore";
  duration?: number;
  dateTime?: string;
  original?: Venue;
  additionalPoiIds?: string[];
};

function safeGetSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetSession(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage restrictions (e.g. Safari private mode / sandboxed iframe)
  }
}

function safeRemoveSession(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage restrictions
  }
}

const ValuePage = lazy(() =>
  import("./features/story/ValuePage").then((m) => ({ default: m.ValuePage })),
);
const JudgeTour = lazy(() =>
  import("./features/tour/JudgeTour").then((m) => ({ default: m.JudgeTour })),
);
const EvaluationPanel = lazy(() =>
  import("./features/evaluation/EvaluationPanel").then((m) => ({ default: m.EvaluationPanel })),
);
const PlazaView = lazy(() =>
  import("./features/plaza/PlazaView").then((m) => ({ default: m.PlazaView })),
);
const CreateRoomModal = lazy(() =>
  import("./components/RoomModals").then((m) => ({ default: m.CreateRoomModal })),
);
const JoinRoomModal = lazy(() =>
  import("./components/RoomModals").then((m) => ({ default: m.JoinRoomModal })),
);
const PublishPlazaModal = lazy(() =>
  import("./components/RoomModals").then((m) => ({ default: m.PublishPlazaModal })),
);

class StageErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#071118] p-6 text-center text-sm text-teal-100">
          <p className="font-semibold">空间沙盘视图遇到临时渲染异常</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="min-h-[44px] rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white"
          >
            恢复视图
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const [showStory, setShowStory] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    if (params.get("join") || params.get('room') || safeGetSession('hedian_room')) return false;
    return safeGetSession("hedian_story_seen") !== "1";
  });
  const [restoreError,setRestoreError]=useState('');
  const evalFacts = useEvaluationFacts();
  const [tourOpen, setTourOpen] = useState(false);
  const [valueOpen, setValueOpen] = useState(false);
  const [chainOpen, setChainOpen] = useState(false);
  const [evalOpen, setEvalOpen] = useState(false);
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [tourMissingNotice, setTourMissingNotice] = useState<string | null>(null);
  const [view, setView] = useState<"studio" | "plaza">("studio");
  const [mapConfig, setMapConfig] = useState<MapConfig | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [quota, setQuota] = useState<Quota | null>(null);
  const [presets, setPresets] = useState<Preset[]>([]);

  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [shareTokens, setShareTokens] = useState<Record<string, string>>({});
  const [result, setResult] = useState<SpatialComputeResult | null>(null);
  const [selectedHubId, setSelectedHubId] = useState<string | null>(null);
  const [hovered,setHover]=useState<string|null>(null),[eco,setEco]=useState(false);
  const [focusPoint,setFocusPoint]=useState<{coord:Coord;label:string;key:number}|null>(null);
  const [initialDraft,setInitialDraft]=useState<{text:string;value:Awaited<ReturnType<typeof api.draft>>}|null>(null);
  const [scenario,setScenario]=useState<{job:string;strategy:typeof balanced}|null>(null);
  const strategy=scenario&&scenario.job===result?.jobId?scenario.strategy:balanced;
  const [venueEdit,setVenueEdit]=useState<{room:string;value?:Venue;query:string}|null>(null);
  const decision=snapshot?.decision?.jobId===result?.jobId?snapshot?.decision:null;
  const rule=snapshot?.agreement?.jobId===result?.jobId?snapshot?.agreement:undefined;
  const ranked=useMemo(()=>result?simulate(result,decision?balanced:strategy):null,[result,strategy,decision]);
  const simulated=useMemo(()=>{
    if(!ranked||!rule)return ranked;
    // The server checks all personal limits. Only editable limits reach this session.
    return {...ranked,candidates:ranked.candidates.filter(h=>rule.allowedCandidateIds?.includes(h.candidateId)??checkLimits(ranked,h.members,rule).ok)};
  },[ranked,rule]);
  const activeId=decision?.candidateId??(simulated?.candidates.some(c=>c.candidateId===selectedHubId)?selectedHubId:simulated?.candidates[0]?.candidateId??null);
  function changeStrategy(s:typeof balanced){if(result&&!decision){setScenario({job:result.jobId,strategy:s});setSelectedHubId(null);}}

  const [computing, setComputing] = useState(false);
  const [computeElapsedSec, setComputeElapsedSec] = useState(0);
  const [computeProgress, setComputeProgress] = useState<{
    stage: string;
    message: string;
    percent: number;
  } | null>(null);
  const [computeIssue, setComputeIssue] = useState<ComputeIssue | null>(null);
  const lastComputeReplayRef = useRef<ComputeReplay | null>(null);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 1024px)").matches : true,
  );

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (!computing) {
      setComputeElapsedSec(0);
      return;
    }
    const started = Date.now();
    setComputeElapsedSec(0);
    const id = window.setInterval(() => {
      setComputeElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [computing]);

  const [weatherPolicy, setWeatherPolicy] = useState<"adaptive" | "ignore">("adaptive");
  const [durationMinutes, setDurationMinutes] = useState<number>(180);
  // Default to a plausible meetup slot instead of "right now", so a late-night visit does not plan a 00:30 dinner.
  const [dateTime,setDateTime]=useState(()=>nextMeetupSlot("heju"));
  const [pane,setPane]=useState<"members"|"map"|"results">("map");

  const [isoLoading, setIsoLoading] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [mapLoading, setMapLoading] = useState(false);

  const [createModalMode, setCreateModalMode] = useState<Mode | null>(null);
  const [inviteJoin, setInviteJoin] = useState<{
    roomId: string;
    token: string;
    seat: boolean;
  } | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);

  const [pickTarget, setPickTarget] = useState<
    { type: "new" } | { type: "member"; memberId: string; label: string } | null
  >(null);
  const [pickedForNew, setPickedForNew] = useState<Coord | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);

  const jobStopRef = useRef<(() => void) | null>(null);
  // Long-running enrichment polls must not write a stale job's data into whatever room is open now.
  const activeJobIdRef = useRef<string | null>(null);
  const bootedRef = useRef(false);
  const launchingPresetRef = useRef(false);
  const [launchingPreset, setLaunchingPreset] = useState(false);
  // Reuse already-created demo rooms during JudgeTour and allow returning to a user's own room on tour exit.
  const presetRoomsRef = useRef<Map<string, { roomId: string; shareToken?: string; dateTime: string }>>(new Map());
  const presetRoomIdsRef = useRef<Set<string>>(new Set());
  const tourOriginRoomRef = useRef<{ roomId: string; title: string } | null>(null);
  const [tourReturnRoomTitle, setTourReturnRoomTitle] = useState<string | null>(null);

  const showToast = useCallback((msg: string, tone: "ok" | "err" = "ok") => {
    setToast({ msg, tone });
    setTimeout(() => {
      setToast((cur) => (cur?.msg === msg ? null : cur));
    }, 3200);
  }, []);

  const refreshSystemStatus = useCallback(async () => {
    try {
      const [h, q] = await Promise.all([api.getHealth(), api.getQuota()]);
      setHealth(h);
      setQuota(q);
    } catch {
      // Non-fatal
    }
  }, []);

  // The room the user most recently switched to. A slow snapshot of a room they already left must not overwrite it.
  const scope = useRef<JobScope>({ room: null, epoch: 0, job: null });
  const roomStop = useRef<(() => void) | null>(null);
  const snapshotRef = useRef<RoomSnapshot | null>(null);
  const submitSeq = useRef(0);
  const jobFetch = useRef(new Map<string, ReturnType<typeof api.getJob>>());
  const [roomStreamGeneration, reconnectRoom] = useState(0);
  const [mapPrivacyGeneration, resetMapProjection] = useState(0);
  // The map is rebuilt whenever we leave a room it has drawn (switch, demo launch, stream reset), so nothing of that
  // room survives. Coming from the empty state reuses the empty map: rebuilding it again once the next room loaded
  // made a throwaway map whose in-flight AMap requests threw after it was destroyed.
  const [mapRoomEpoch, rebuildRoomMap] = useState(0);
  // Room version at which someone last hid their location or left. Results projected before that may still carry
  // their routes, so a late response below this floor is dropped instead of being drawn again.
  const privacyFloorRef = useRef(0);
  const invalidateProjection = useCallback((version: number) => {
    privacyFloorRef.current = Math.max(version, privacyFloorRef.current);
    clearBaselineCache(); resetMapProjection(v => v + 1); setResult(null); setFocusPoint(null);
  }, []);
  const switchRoom = useCallback((room: string | null) => {
    roomStop.current?.(); jobStopRef.current?.(); jobStopRef.current = null;
    scope.current = { room, epoch: scope.current.epoch + 1, job: null };
    clearBaselineCache();
    if (snapshotRef.current || activeJobIdRef.current) rebuildRoomMap(v => v + 1);
    submitSeq.current++; privacyFloorRef.current = 0; snapshotRef.current = null;
    activeJobIdRef.current = null; setSnapshot(null); setResult(null); setSelectedHubId(null);
    setVenueEdit(null);
    setIsoLoading(false); setProfileLoading(false); setMapLoading(false);
    setComputing(false); setComputeProgress(null); setFocusPoint(null); setPickedForNew(null); setPickTarget(null);
    setComputeIssue(null); lastComputeReplayRef.current = null;
    setLaunchingPreset(false); launchingPresetRef.current = false;
    return scope.current.epoch;
  }, []);
  const refreshRoomSnapshot = useCallback(async (roomId: string, switchTo = false) => {
    if (switchTo) switchRoom(roomId);
    const request = scope.current;
    const snap = await api.getRoom(roomId).catch((error:unknown)=>{
      if(!switchTo&&request.epoch===scope.current.epoch&&snapshotRef.current?.room.roomId===roomId&&
          error instanceof HttpClientError&&[401,404,410].includes(error.status)){
        switchRoom(null);
        if(safeGetSession('hedian_room')===roomId)safeRemoveSession('hedian_room');
        safeRemoveSession(`hedian_share:${roomId}`);
        setRestoreError(error.status===401?'本机席位已失效，请检查是否已换机或被移除。':'房间已过期或不存在，请重新建局。');
      }
      throw error;
    });
    const prior = snapshotRef.current;
    if (snap.room.roomId !== roomId || !acceptsSnapshot(scope.current, request, roomId, snap.room.version, snap.lastSeq,
        Math.max(privacyFloorRef.current, prior?.room.version ?? 0), prior?.lastSeq ?? 0)) return null;
    const lostLocation = prior?.members.some(m => m.anchor?.coord && !snap.members.some(next => next.memberId === m.memberId && next.anchor?.coord));
    if (lostLocation || (!prior && activeJobIdRef.current && snap.room.version > privacyFloorRef.current)) invalidateProjection(snap.room.version);
    if (!prior) privacyFloorRef.current = Math.max(privacyFloorRef.current, snap.room.version);
    snapshotRef.current = snap;
    setSnapshot(snap);
    safeSetSession("hedian_room", roomId);
    safeSetSession('hedian_story_seen','1');
    if(!prior){
      setShowStory(false);
      setRestoreError('');
      window.history.replaceState({},'',`${window.location.pathname}?room=${encodeURIComponent(roomId)}`);
      if(!snap.currentJobId)setPane('members');
    }
    return snap;
  }, [switchRoom, invalidateProjection]);

  const receive = useCallback((request: JobScope, value: SpatialComputeResult) => {
    if (!acceptsResult(scope.current, request, privacyFloorRef.current, value)) return false;
    const first = activeJobIdRef.current !== value.jobId;
    privacyFloorRef.current = Math.max(privacyFloorRef.current, value.permissionVersion ?? 0);
    activeJobIdRef.current = value.jobId; setResult(value);
    if (first) {
      setSelectedHubId(null);
      if(value.audit?.durationMinutes)setDurationMinutes(value.audit.durationMinutes);
      if(value.audit?.weatherPolicy)setWeatherPolicy(value.audit.weatherPolicy);
      if(window.innerWidth<1024&&!document.querySelector('[data-judge-tour]'))setPane('results');
      if (value.audit) {
        const slot=beijingClock(Date.parse(value.audit.dateTime));
        setDateTime(slot);
        if(request.room)safeSetSession(`hedian_time:${request.room}`,slot);
      }
    }
    setComputing(false); setComputeProgress(null); setComputeIssue(null);
    return true;
  }, []);

  const readJob = useCallback(async (request: JobScope) => {
    if (!request.job || !sameScope(request, scope.current)) return null;
    const key = JSON.stringify([request.epoch, request.job, privacyFloorRef.current]);
    let pending = jobFetch.current.get(key);
    if (!pending) {
      pending = api.getJob(request.job).finally(() => jobFetch.current.delete(key));
      jobFetch.current.set(key, pending);
    }
    const st = await pending;
    if (!sameScope(request, scope.current)) return null;
    if ('candidates' in st && !receive(request, st)) return null;
    return st;
  }, [receive]);

  useEffect(() => {
    if (mapPrivacyGeneration) void readJob(scope.current).catch(() => {});
  }, [mapPrivacyGeneration, readJob]);

  const attachToJob = useCallback(
    (jobId: string, eventsUrl?: string) => {
      if (!scope.current.room || (scope.current.job === jobId && (jobStopRef.current || activeJobIdRef.current === jobId))) return;
      jobStopRef.current?.();
      setIsoLoading(false); setProfileLoading(false); setMapLoading(false);
      const request = scope.current = {...scope.current, job: jobId};
      let polling = false;
      let closed = false;
      const current = () => !closed && sameScope(request, scope.current);
      const recover = async () => {
        if (polling || !current()) return;
        polling = true;
        for (let i = 0; current() && i < 90; i++) {
          const st = await readJob(request).catch(() => null);
          if (!current() || (st && 'candidates' in st)) return;
          if (st?.status === 'failed') {
            const message = st.error.error.message;
            setComputing(false);
            setComputeProgress(null);
            setComputeIssue({ jobId, message, retryable: st.error.error.retryable });
            showToast(message, 'err');
            return;
          }
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
        if (current()) {
          jobStopRef.current?.();
          jobStopRef.current = null;
          setComputing(false);
          setComputeProgress(null);
          setComputeIssue({
            jobId,
            message: "计算等待时间过长，连接可能中断。结果未丢失，可以继续查询或按原条件重试。",
            retryable: true,
            timedOut: true,
          });
        }
      };
      setComputing(true);
      setComputeIssue(null);
      setComputeProgress({
        stage: "accepted",
        message: "开始计算，正在逐人核对路线…",
        percent: 5,
      });

      const streamUrl = eventsUrl ?? `/api/v1/spatial-computations/${encodeURIComponent(jobId)}/events`;
      const stop = subscribeSseStream(
        streamUrl,
        "compute",
        (ev) => {
          if (!current()) return;
          if (ev.event.startsWith("compute.") && "percent" in ev.payload) {
            setComputeProgress({
              stage: ev.payload.stage,
              message: ev.payload.message,
              percent: ev.payload.percent,
            });
          } else if (ev.event === "compute.final") {
            if (!receive(request, ev.payload)) void recover();
            void refreshSystemStatus();
          } else if (ev.event === "compute.failed") {
            setComputing(false);
            setComputeProgress(null);
            setComputeIssue({
              jobId,
              message: ev.payload.error.message,
              retryable: ev.payload.error.retryable,
            });
            showToast(ev.payload.error.message, "err");
          } else if (ev.event === "stream.reset") {
            void recover();
          }
        },
        recover,
      );
      jobStopRef.current = () => { closed = true; stop(); };
    },
    [refreshSystemStatus, showToast, readJob, receive],
  );

  const triggerComputeForRoom = useCallback(
    async (
      roomId: string,
      opts?: { weather?: "adaptive" | "ignore"; duration?: number; dateTime?:string;original?:Venue;additionalPoiIds?:string[] },
    ) => {
      if (scope.current.room !== roomId) return;
      const initial = scope.current;
      const floor = privacyFloorRef.current;
      const seq = ++submitSeq.current;
      setComputeIssue(null);
      try {
        const saved=snapshotRef.current?.room.roomId===roomId?snapshotRef.current:null;
        const edit=venueEdit?.room===roomId?venueEdit:null;
        if(edit?.query.trim()&&!edit.value)throw Error('请先查分店并选中原地点，或清空店名');
        const original=opts?.original??(edit?edit.value:saved?.original);
        lastComputeReplayRef.current = {
          weather: opts?.weather ?? weatherPolicy,
          duration: opts?.duration ?? durationMinutes,
          dateTime: opts?.dateTime ?? dateTime,
          ...(original ? { original } : {}),
          ...(opts?.additionalPoiIds ? { additionalPoiIds: [...opts.additionalPoiIds] } : {}),
        };
        setComputing(true);
        const job = await api.submitCompute(roomId, {
          originalPoiId:original?.poiId,
          additionalPoiIds:opts?.additionalPoiIds,
          fullComparison:saved?.room.mode==='heju'&&!presetRoomIdsRef.current.has(roomId),
          dateTime: appointment(opts?.dateTime??dateTime),
          durationMinutes: opts?.duration ?? durationMinutes,
          weatherPolicy: opts?.weather ?? weatherPolicy,
          options: {
            candidateLimit: 3,
            includeIsochrones: true,
            includeDeeplinks: true,
          },
        });
        if (scope.current.epoch !== initial.epoch || seq !== submitSeq.current) return;
        if (privacyFloorRef.current > floor || (scope.current.job !== initial.job && scope.current.job !== job.jobId)) {
          const snap = await refreshRoomSnapshot(roomId);
          if (snap?.currentJobId !== job.jobId || seq !== submitSeq.current || scope.current.epoch !== initial.epoch) return;
        }
        attachToJob(job.jobId, job.eventsUrl);
      } catch (e: any) {
        if (!sameScope(initial, scope.current) || seq !== submitSeq.current) return;
        setComputing(false);
        setComputeProgress(null);
        setComputeIssue({
          jobId: null,
          message: e?.message ?? "发起空间计算失败",
          retryable: true,
        });
        showToast(e?.message ?? "发起空间计算失败", "err");
      }
    },
    [attachToJob, dateTime,durationMinutes, showToast, weatherPolicy, refreshRoomSnapshot,venueEdit],
  );

  const retryCompute = useCallback(() => {
    if (!snapshot?.room.roomId || computing) return;
    void triggerComputeForRoom(snapshot.room.roomId, lastComputeReplayRef.current ?? undefined);
  }, [snapshot, computing, triggerComputeForRoom]);

  const refreshCompute = useCallback(async () => {
    if (!snapshot?.room.roomId) return;
    const snap = await refreshRoomSnapshot(snapshot.room.roomId);
    if (snap?.currentJobId) {
      setComputeIssue(null);
      attachToJob(snap.currentJobId);
    } else {
      setComputeIssue(null);
    }
  }, [snapshot, refreshRoomSnapshot, attachToJob]);

  const restoreJob = useCallback(async (snap: RoomSnapshot) => {
    if (!snap.currentJobId || scope.current.room !== snap.room.roomId || snapshotRef.current !== snap) return;
    if (scope.current.job && scope.current.job !== snap.currentJobId) return;
    const request = scope.current = {...scope.current, job: snap.currentJobId};
    const st = await readJob(request).catch(() => null);
    if (sameScope(request, scope.current) && st?.status === 'failed') {
      setComputeIssue({
        jobId: snap.currentJobId,
        message: st.error.error.message,
        retryable: st.error.error.retryable,
      });
    } else if (sameScope(request, scope.current) && (!st || st.status === 'queued' || st.status === 'running')) {
      attachToJob(snap.currentJobId);
    }
  }, [readJob, attachToJob]);

  const restoreRoomById = useCallback(
    async (roomId: string, presetId: string | null = null, dateTimeOverride?: string) => {
      setActivePresetId(presetId);
      activePresetIdRef.current = presetId;
      if (presetId) {
        safeSetSession("hedian_room_preset", `${roomId}:${presetId}`);
      } else {
        safeRemoveSession("hedian_room_preset");
      }
      const saved = await refreshRoomSnapshot(roomId, true).catch(() => null);
      if (!saved) return null;
      setDateTime(dateTimeOverride ?? nextMeetupSlot(saved.room.mode));
      await restoreJob(saved);
      return saved;
    },
    [refreshRoomSnapshot, restoreJob],
  );

  const launchPresetAndCompute = useCallback(
    async (presetId: string, opts?: { reuseExisting?: boolean }) => {
      if (launchingPresetRef.current && activePresetIdRef.current === presetId) return;

      if (opts?.reuseExisting) {
        const cached = presetRoomsRef.current.get(presetId);
        if (cached) {
          if (
            scope.current.room === cached.roomId &&
            activePresetIdRef.current === presetId &&
            (resultRef.current || launchingPresetRef.current)
          ) {
            return;
          }
          setView("studio");
          const restored = await restoreRoomById(cached.roomId, presetId, cached.dateTime);
          if (restored) {
            if (cached.shareToken) {
              setShareTokens((prev) => ({ ...prev, [cached.roomId]: cached.shareToken! }));
            }
            if (!restored.currentJobId) {
              await triggerComputeForRoom(restored.room.roomId, { dateTime: cached.dateTime });
            }
            return;
          }
          presetRoomsRef.current.delete(presetId);
        }
      }

      const epoch = switchRoom(null);
      launchingPresetRef.current = true;
      setLaunchingPreset(true);
      try {
        setView("studio");
        setActivePresetId(presetId);
        activePresetIdRef.current = presetId;
        setResult(null);
        setSelectedHubId(null);
        const session = await api.launchPreset(presetId);
        if (scope.current.epoch !== epoch) return;
        scope.current = {...scope.current, room: session.room.roomId};
        if (session.shareToken) {
          safeSetSession(`hedian_share:${session.room.roomId}`,session.shareToken);
          setShareTokens((prev) => ({
            ...prev,
            [session.room.roomId]: session.shareToken!,
          }));
        }
        // Demos plan the next 18:30 dinner (合聚) or weekday 08:30 commute (合栖) so results stay comparable across visits.
        const slot = nextMeetupSlot(session.room.mode);
        presetRoomsRef.current.set(presetId, {
          roomId: session.room.roomId,
          shareToken: session.shareToken,
          dateTime: slot,
        });
        presetRoomIdsRef.current.add(session.room.roomId);
        safeSetSession("hedian_room_preset", `${session.room.roomId}:${presetId}`);
        setDateTime(slot);
        await Promise.all([
          refreshRoomSnapshot(session.room.roomId),
          triggerComputeForRoom(session.room.roomId, { dateTime: slot }),
        ]);
      } catch (e: any) {
        if (scope.current.epoch === epoch) showToast(e?.message ?? "加载城市示范失败", "err");
      } finally {
        if (scope.current.epoch === epoch) { launchingPresetRef.current = false; setLaunchingPreset(false); }
      }
    },
    [refreshRoomSnapshot, restoreRoomById, showToast, triggerComputeForRoom, switchRoom],
  );

  // Initial Boot
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const joinRoomId = params.get("join");
    const seat = new URLSearchParams(window.location.hash.slice(1)).get('seat');
    const joinToken = seat || params.get("token");
    void api.getMapConfig().then(setMapConfig).catch(()=>{});
    void api.listPresets().then(setPresets).catch(()=>{});
    void refreshSystemStatus();
    void (async () => {
      const remembered = joinRoomId || params.get('room') || safeGetSession('hedian_room');
      if (remembered) {
        // A used invitation is never a login credential. Check the room cookie first.
        const saved = await refreshRoomSnapshot(remembered, true).catch((error:unknown) => {
          if(scope.current.room!==remembered)return null;
          const status=error instanceof HttpClientError?error.status:0;
          if(status===401&&joinRoomId&&joinToken){
            setInviteJoin({roomId:joinRoomId,token:joinToken,seat:!!seat});
            window.history.replaceState({},'',window.location.pathname);
          }else{
            if([401,404,410].includes(status)&&safeGetSession('hedian_room')===remembered){
              safeRemoveSession('hedian_room');safeRemoveSession(`hedian_share:${remembered}`);
            }
            setRestoreError(status===401?'该房间链接受原设备会话保护（防越权访问）。请回原浏览器或由原设备发起换机；如需邀请同行请使用房内「邀请好友」专属链接。':status===410||status===404?'房间已过期或不存在，请重新建局或直接体验示范局。':'房间暂时无法连接，请刷新重试。');
          }
          return null;
        });
        if (saved) {
          const slot = safeGetSession(`hedian_time:${remembered}`) || nextMeetupSlot(saved.room.mode);
          const rememberedPreset = safeGetSession("hedian_room_preset");
          if (rememberedPreset?.startsWith(`${remembered}:`)) {
            const pid = rememberedPreset.slice(remembered.length + 1);
            if (pid) {
              setActivePresetId(pid);
              activePresetIdRef.current = pid;
              presetRoomsRef.current.set(pid, { roomId: remembered, dateTime: slot });
              presetRoomIdsRef.current.add(remembered);
            }
          }
          setDateTime(slot);
          await restoreJob(saved);
          if(joinRoomId)showToast(`已回到原房间 · ${saved.members.find(m=>m.memberId===saved.selfMemberId)?.displayName??'当前成员'}`);
          return;
        }
      }
    })();

  }, [launchPresetAndCompute, refreshSystemStatus,refreshRoomSnapshot,restoreJob]);
  useEffect(()=>()=>jobStopRef.current?.(),[]);

  // Subscribe to Room Live SSE Events
  const currentRoomId = snapshot?.room.roomId ?? null;
  useEffect(() => {
    if (!currentRoomId || currentRoomId !== scope.current.room) return;
    const epoch = scope.current.epoch;
    let seq = snapshotRef.current?.lastSeq ?? 0;
    let live = true;
    // A removed or transferred seat loses its stream before it can receive the change event.
    const revalidate=()=>{
      if(live&&scope.current.epoch===epoch)void refreshRoomSnapshot(currentRoomId).catch(()=>{});
    };
    const resume=()=>{if(document.visibilityState==='visible')revalidate();};
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('online',revalidate);
    const stop = subscribeSseStream(
      `/api/v1/rooms/${encodeURIComponent(currentRoomId)}/events`,
      "room",
      (ev) => {
        if (!live || scope.current.epoch !== epoch || scope.current.room !== currentRoomId) return;
        if (ev.event !== 'stream.reset' && ev.seq <= seq) return;
        seq = ev.seq;
        if (ev.event === "room.member_revealed" || ev.event === "room.member_removed") {
          const memberId = ev.payload.memberId;
          invalidateProjection(ev.payload.version);
          setSnapshot(prev => prev && {...prev, members: ev.event === 'room.member_removed' ? prev.members.filter(m => m.memberId !== memberId) : prev.members.map(m => m.memberId === memberId ? {...m, anchor:null} : m)});
          void refreshRoomSnapshot(currentRoomId).catch(() => {});
        } else if (
          ev.event === "room.member_joined" ||
          ev.event === "room.member_updated" ||
          ev.event === "room.vote_changed" || ev.event === "room.decision_changed" || ev.event === 'room.agreement_changed' || ev.event === 'room.consent_changed' || ev.event === 'room.proposal_changed'
        ) {
          void refreshRoomSnapshot(currentRoomId).catch(() => {});
        } else if (ev.event === "room.compute_started") {
          if (!scope.current.job || scope.current.job === ev.payload.jobId) attachToJob(ev.payload.jobId);
          else void refreshRoomSnapshot(currentRoomId).then(snap => {
            if (live && snap?.currentJobId === ev.payload.jobId) attachToJob(ev.payload.jobId);
          }).catch(() => {});
        } else if (ev.event === "stream.reset") {
          // A reset can cover a missed withdrawal. Drop both projections until the new snapshot arrives.
          const resetEpoch = switchRoom(currentRoomId);
          void (async () => {
            while (scope.current.epoch === resetEpoch) {
              const snap = await refreshRoomSnapshot(currentRoomId).catch(() => null);
              if (snap) {
                privacyFloorRef.current = snap.room.version;
                if (snap.currentJobId) attachToJob(snap.currentJobId);
                reconnectRoom(v => v + 1); return;
              }
              await new Promise(resolve => setTimeout(resolve, 2000));
            }
          })();
        } else if (ev.event === "room.compute_finished") {
          void (async () => {
            const snap = await refreshRoomSnapshot(currentRoomId).catch(() => null);
            if (snap?.currentJobId === ev.payload.jobId && live && scope.current.epoch === epoch &&
                (!scope.current.job || scope.current.job === ev.payload.jobId)) attachToJob(ev.payload.jobId);
          })();
        }
      },
      revalidate,
    );
    roomStop.current = () => {
      live = false; stop();
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('online',revalidate);
    };
    return roomStop.current;
  }, [attachToJob, currentRoomId, refreshRoomSnapshot, invalidateProjection, switchRoom, roomStreamGeneration]);

  const currentMode: Mode = snapshot?.room.mode ?? "heju";

  const handleModeSwitch = (targetMode: Mode) => {
    setView("studio");
    if (currentMode === targetMode) return;
    const matchingPreset =
      (targetMode === "heju" ? presets.find((p) => p.presetId === "beijing") : undefined) ??
      presets.find((p) => p.mode === targetMode);
    if (matchingPreset) {
      void launchPresetAndCompute(matchingPreset.presetId);
    } else {
      setCreateModalMode(targetMode);
    }
  };

  const handleMapPicked = async (coord: Coord) => {
    if (!pickTarget) return;
    if (pickTarget.type === "new") {
      setPickedForNew(coord);
      setPane("members");
      setPickTarget(null);
      showToast("已拾取地图位置，点击「确认加入」即可完成量化");
      return;
    }
    if (pickTarget.type === "member" && snapshot) {
      const targetMemberId = pickTarget.memberId;
      setPickTarget(null);
      try {
        const roomCity =
          snapshot.members.find((m) => m.anchor?.city)?.anchor?.city ?? undefined;
        await api.patchMember(snapshot.room.roomId, targetMemberId, {
          anchor: {
            label: "地图点选网格",
            coord,
            city: roomCity,
          },
        });
        await refreshRoomSnapshot(snapshot.room.roomId);
        setPane("members");
        showToast("出发地已更新，点下方按钮重新计算");
      } catch (e: any) {
        showToast(e?.message ?? "在地图上更新出发地失败", "err");
      }
    }
  };

  const handleVote = async (candidateId: string) => {
    if (!snapshot || !result) return;
    try {
      await api.submitVote(snapshot.room.roomId, {
        memberId: snapshot.selfMemberId,
        revision:rule?.revision,
        candidateId,
        jobId: result.jobId,
        rank: 1,
      });
      await refreshRoomSnapshot(snapshot.room.roomId);
      showToast("投票已记录并实时同步至全房间！");
    } catch (e: any) {
      showToast(e?.message ?? "投票失败", "err");
    }
  };

  const handleRelaxAndRecompute = async (candidateId:string) => {
    if (!snapshot||!result) return;
    const option=timeAlternatives(result).find(a=>a.candidateId===candidateId);
    if(!option)return;
    const updates=option.changes.map(c=>`${snapshot.members.find(m=>m.memberId===c.memberId)?.displayName}改为 ${c.maxMinutes} 分钟`).join('、');
    if(!window.confirm(`按「${option.name}」的路线估算，${updates}。已征得当事人同意并重新核验？`))return;
    try {
      await api.adjustTime(snapshot.room.roomId,result.jobId,candidateId);
      await refreshRoomSnapshot(snapshot.room.roomId);
      await triggerComputeForRoom(snapshot.room.roomId);
    } catch (e: any) {
      showToast(e?.message ?? "放宽预算失败", "err");
    }
  };

  const refreshJobEnrichments = async (jobId: string) => {
    if (jobId !== activeJobIdRef.current) return; // user moved to another room/job meanwhile
    if (scope.current.job !== jobId) return;
    await readJob(scope.current);
    await refreshSystemStatus();
  };

  const handleQianyuIsochrone = async () => {
    if (!result) return;
    const jobId = result.jobId;
    const request = scope.current;
    setIsoLoading(true);
    try {
      let pending = 0;
      let iso: Awaited<ReturnType<typeof api.fetchQianyuIsochrone>> | null = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (!sameScope(request, scope.current) || jobId !== scope.current.job) return;
        try {
          iso = await api.fetchQianyuIsochrone(jobId);
          // Long transit tasks come back as a partial result; resuming uses the saved receipt, so no new charge.
          pending = iso.pendingMemberIds?.length ?? 0;
          if (pending && attempt < 3) {
            await refreshJobEnrichments(jobId);
            showToast(`${pending} 位成员的公交等时圈仍在千舆云端计算，正在用原回执免费续查…`);
            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }
          break;
        } catch (err: any) {
          if (err?.code === "QIANYU_PENDING" && attempt < 3) {
            showToast("千舆云端等时圈精算中，正在自动续查回执（不重复扣费）…");
            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }
          throw err;
        }
      }
      if (!sameScope(request, scope.current)) return;
      await refreshJobEnrichments(jobId);
      if (!sameScope(request, scope.current)) return;
      const loaded = iso?.individual.length ?? 0;
      const failed = iso?.failedMemberIds?.length ?? 0;
      if (!loaded) {
        showToast(
          pending
            ? "官方等时圈仍在千舆云端计算，可稍后点「继续查询」免费续查"
            : `${failed || "全部"} 位成员的官方等时圈上游计算失败，积分已释放；路线核验不受影响`,
          "err",
        );
      } else {
        showToast(
          pending
            ? `已加载 ${loaded} 位成员的官方等时圈；${pending} 位仍在计算，可稍后点「继续查询」免费补齐`
            : failed
              ? `已加载 ${loaded} 位成员的官方等时圈；${failed} 位上游计算失败，积分已释放`
              : "高德千舆官方高精度等时圈已加载并叠加至地图！",
        );
      }
    } catch (e: any) {
      if (jobId === activeJobIdRef.current) showToast(e?.message ?? "千舆等时圈调用暂不可用", "err");
    } finally {
      if (sameScope(request, scope.current)) setIsoLoading(false);
    }
  };

  const handleQianyuProfile = async (candidateId: string) => {
    if (!result) return;
    const request = scope.current;
    setProfileLoading(true);
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        if (!sameScope(request, scope.current) || result.jobId !== scope.current.job) return;
        try {
          await api.fetchQianyuProfile(result.jobId, candidateId);
          clearBaselineCache();
          break;
        } catch (err: any) {
          if (err?.code === "QIANYU_PENDING" && attempt < 3) {
            showToast("千舆客群画像异步聚合中，正在自动续查回执…");
            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }
          throw err;
        }
      }
      await refreshJobEnrichments(result.jobId);
      if (!sameScope(request, scope.current)) return;
      showToast("已加载周边 500 米到访人群（千舆）");
    } catch (e: any) {
      if (sameScope(request, scope.current)) showToast(e?.message ?? "千舆客群画像调用暂不可用", "err");
    } finally {
      if (sameScope(request, scope.current)) setProfileLoading(false);
    }
  };

  const handlePersonalMap = async (candidateId: string) => {
    if (!result || scope.current.job !== result.jobId) return;
    const request = scope.current;
    setMapLoading(true);
    try {
      await api.exportPersonalMap(result.jobId, candidateId);
      await refreshJobEnrichments(result.jobId);
      if (!sameScope(request, scope.current)) return;
      showToast("高德官方 MCP 专属地图与二维码已生成！");
    } catch (e: any) {
      if (sameScope(request, scope.current)) showToast(e?.message ?? "生成高德专属地图失败", "err");
    } finally {
      if (sameScope(request, scope.current)) setMapLoading(false);
    }
  };

  const isRoomOwner = Boolean(
    snapshot && snapshot.members.find((m) => m.memberId === snapshot.selfMemberId)?.role === "owner",
  );

  const lastTrial=useRef<{job:string;scope:'group'|'personal'}|null>(null);
  const handleRoomCommand = async (text: string) => {
    if (!snapshot || !isRoomOwner) return null;
    const {changes,rest}=personalChanges(text);
    const reply=(summary:string,actions:string[])=>({applied:true,summary,actions,version:snapshot.room.version,source:'rules' as const});
    const hub=simulated?.candidates.find(c=>c.candidateId===activeId);
    const trial=text.trim().match(/^(?:那|如果|假如)?(每人|个人|全组|合计)?(?:最多|只能|愿意|净增|多走|多花|绕行|限制在|改成|改为|\s)*(\d+)\s*分钟?(?:呢|会怎样|可以吗)?[？?。]?$/);
    const isAbsoluteTripLimit=/每人|行程|出行|路上/.test(text)&&!/多走|多花|绕行|净增/.test(text);
    if(trial&&!isAbsoluteTripLimit&&ranked&&rule&&!computing&&!snapshot.needsRecompute){
      const scope=trial[1]?(/全组|合计/.test(trial[1])?'group':'personal'):lastTrial.current?.job===ranked.jobId?lastTrial.current.scope:null;
      if(scope){
        const minutes=Number(trial[2]);
        if(minutes>(scope==='group'?2880:240))return reply('试算超出可设置范围',[]);
        if(scope==='personal'&&!ranked.audit?.original)return reply('本轮未指定原店，无法比较个人绕行',[]);
        if(decision)return reply('本轮已经定案，请重新计算后再试算',[]);
        const personal=scope==='personal';
        const editable=rule.editable.filter(id=>ranked.audit?.original?.members.some(m=>m.memberId===id&&m.rawMinutes!=null));
        if(personal&&!editable.length)return reply('没有可核对的个人原店路线',[]);
        const limits=personal?{...rule.limits,...Object.fromEntries(editable.map(id=>[id,minutes]))}:rule.limits;
        const group=scope==='group'?minutes:rule.group;
        const preview=await api.agreementPreview(snapshot.room.roomId,{jobId:rule.jobId,revision:rule.revision,
          changes:personal?editable.map(memberId=>({memberId,minutes})):[],...(personal?{}:{group})});
        const checked=ranked.candidates.map(h=>({h,...checkLimits(ranked,h.members,{limits,group})}));
        const ok=checked.filter(a=>preview.allowedCandidateIds.includes(a.h.candidateId)),first=checked[0];
        lastTrial.current={job:ranked.jobId,scope};
        return reply(`假设${personal?'可代填成员绕行':'全组净增'}上限 ${minutes} 分钟，${ok.length} 处可选`,[
          ok[0]?`${compareTrips(ranked,ok[0].h)} · ${ok[0].h.center.name}`:'没有满足条件的地点',
          ...(first&&!first.ok?[`原首选 ${first.h.center.name}`, ...first.excess.map(d=>`${snapshot.members.find(m=>m.memberId===d.memberId)?.displayName}${d.seconds==null?'原店待核验':`超 ${d.seconds} 秒`}`),...(first.groupOver?[`全组超 ${first.groupOver} 秒`]:[])]:[]),
          '仅试算，独立加入者的上限保持不变，未修改房间约定']);
      }
    }
    if(/人均|预算.{0,6}元|包间|包厢|安静|附近找/.test(text)&&!changes.length){
      if(!hub||!result||snapshot.needsRecompute||computing)return reply('请先计算可用的集合地点',[]);
      const shops=await api.findShops(result.jobId,text,hub.candidateId);
      return reply(shops.summary,shops.items.map(p=>`${p.name} · ${p.cost?`人均 ${p.cost} 元`:'价格待核实'} · 最远 ${p.farthestMinutes.toFixed(1)} 分`));
    }
    if(/谁|多少|为什么|值不值|怎么样|如何|[?？呢吗]$/.test(text.trim())){
      if(!hub||!result||snapshot.needsRecompute||computing)return reply('当前没有可核对的有效路线',[]);
      const members=hub.members.map(leg=>{
        const name=snapshot.members.find(m=>m.memberId===leg.memberId)?.displayName??'成员';
        const before=result.audit?.original?.members.find(m=>m.memberId===leg.memberId)?.rawMinutes;
        const delta=before==null?null:Math.round((leg.rawMinutes-before)*60);
        return {name,delta,raw:leg.rawMinutes};
      }).sort((a,b)=>b.raw-a.raw);
      const named=members.filter(m=>text.includes(m.name));
      const rows=named.length?named:/最远|最久|最慢/.test(text)?members.filter(m=>m.raw===members[0].raw):members;
      return reply(`${hub.center.name} · ${compareTrips(result,hub)}`,rows.map(m=>`${m.name} ${(m.raw).toFixed(1)} 分${m.delta==null?'':m.delta===0?' · 与原店相同':` · 比原店${m.delta>0?'多':'少'} ${Math.floor(Math.abs(m.delta)/60)} 分 ${Math.abs(m.delta)%60} 秒`}`));
    }
    if(/多走|绕行|净增/.test(text))return reply('绕行意愿需由成员在结果页确认，本轮条件未变',[]);
    if(!window.confirm(`${changes.length?[...changes.map(c=>`${c.name} · ${c.label}`),rest].filter(Boolean).join('\n'):text}\n确认调整并重新核验全部地点？`))throw Error('已取消，原方案保持不变');
    const cmd = await api.runRoomCommand(snapshot.room.roomId, text);
    if (!cmd.applied) return cmd;
    const nextTime = cmd.dateTime ?? dateTime;
    const nextDuration = cmd.durationMinutes ?? durationMinutes;
    const nextWeather = cmd.weatherPolicy ?? weatherPolicy;
    if (cmd.dateTime) setDateTime(cmd.dateTime);
    if (cmd.durationMinutes) setDurationMinutes(cmd.durationMinutes);
    if (cmd.weatherPolicy) setWeatherPolicy(cmd.weatherPolicy);
    await refreshRoomSnapshot(snapshot.room.roomId);
    showToast(`${cmd.summary}，正在按最新偏好重算公平点…`);
    await triggerComputeForRoom(snapshot.room.roomId, {
      dateTime: nextTime,
      duration: nextDuration,
      weather: nextWeather,
    });
    return cmd;
  };

  const roomOwner=snapshot?.members.find(m=>m.memberId===snapshot.selfMemberId)?.role==='owner';
  const pendingEdits=!!snapshot&&(!!snapshot.needsRecompute||!!result&&(snapshot.currentJobId!==result.jobId||!!(result.audit&&(
    dateTime!==beijingClock(Date.parse(result.audit.dateTime))||
    (venueEdit?venueEdit.value:snapshot.original)?.poiId!==result.audit.original?.place.poiId||!!venueEdit?.query.trim()||
    durationMinutes!==(result.audit.durationMinutes??durationMinutes)||weatherPolicy!==(result.audit.weatherPolicy??weatherPolicy)
  ))));
  const activeShareToken = snapshot && roomOwner
    ? shareTokens[snapshot.room.roomId] ?? safeGetSession(`hedian_share:${snapshot.room.roomId}`)
    : null;

  // Fresh refs for JudgeTour event listener
  const presetsRef = useRef(presets);
  const activePresetIdRef = useRef(activePresetId);
  const resultRef = useRef(result);
  const isDesktopRef = useRef(isDesktop);
  presetsRef.current = presets;
  activePresetIdRef.current = activePresetId;
  resultRef.current = result;
  isDesktopRef.current = isDesktop;

  const markStorySeen = useCallback(() => {
    safeSetSession("hedian_story_seen", "1");
    setShowStory(false);
  }, []);

  const rememberTourOriginIfCustom = useCallback(() => {
    if (tourOriginRoomRef.current) return;
    const snap = snapshotRef.current;
    if (!snap) return;
    if (activePresetIdRef.current !== null || presetRoomIdsRef.current.has(snap.room.roomId)) return;
    tourOriginRoomRef.current = {
      roomId: snap.room.roomId,
      title: snap.room.title,
    };
    setTourReturnRoomTitle(snap.room.title);
  }, []);

  const findPresetForScenario = useCallback(
    (scenario: Exclude<import("./content/story").ScenarioId, "platform">, city?: string) => {
      const list = presetsRef.current;
      const matches = list.filter((p) => scenarioOfPreset(p) === scenario);
      if (!matches.length) return null;
      if (city) {
        if (scenario === "friends" && city.includes("北京")) {
          const exactBj = matches.find((p) => p.presetId === "beijing");
          if (exactBj) return exactBj;
        }
        const byCity = matches.find((p) => p.city.includes(city));
        if (byCity) return byCity;
      }
      return matches[0];
    },
    [],
  );

  const handleStartTour = useCallback(() => {
    markStorySeen();
    rememberTourOriginIfCustom();
    setValueOpen(false);
    setChainOpen(false);
    setEvalOpen(false);
    setEco(false);
    setQuotaOpen(false);
    setMoreOpen(false);
    setTourMissingNotice(null);
    setView("studio");
    setTourOpen(true);
  }, [markStorySeen, rememberTourOriginIfCustom]);

  const handleCloseTour = useCallback(() => {
    setTourOpen(false);
    setTourMissingNotice(null);
    setEvalOpen(false);
    setChainOpen(false);
    setValueOpen(false);
    const origin = tourOriginRoomRef.current;
    tourOriginRoomRef.current = null;
    setTourReturnRoomTitle(null);
    if (origin && scope.current.room !== origin.roomId) {
      void restoreRoomById(origin.roomId, null).then((restored) => {
        if (restored) {
          showToast(`已返回原房间「${origin.title}」`);
        }
      });
    }
  }, [restoreRoomById, showToast]);

  const handleEnterBeijingDemo = useCallback(() => {
    markStorySeen();
    setView("studio");
    if (!mapConfig?.amapConfigured) {
      if (!snapshotRef.current) setPane('members');
      showToast('实时地图未就绪，可核对组局需求或返回首页试算留档');
      return;
    }
    const bj =
      presetsRef.current.find((p) => p.presetId === "beijing") ??
      findPresetForScenario("friends", "北京") ??
      presetsRef.current[0];
    if (bj && activePresetIdRef.current !== bj.presetId && !launchingPresetRef.current) {
      void launchPresetAndCompute(bj.presetId);
    }
  }, [markStorySeen, findPresetForScenario, launchPresetAndCompute, mapConfig, showToast]);

  const handleCreateFromStory = useCallback(() => {
    markStorySeen();
    setView("studio");
    setCreateModalMode("heju");
  }, [markStorySeen]);

  // Listen to JudgeTour actions (launchPreset / open / modal coordination)
  useEffect(() => {
    const onTourAction = (ev: Event) => {
      const action = (ev as CustomEvent<TourAction>).detail;
      if (!action) return;

      if (action.kind === "launchPreset") {
        setEvalOpen(false);
        setChainOpen(false);
        setValueOpen(false);
        setEco(false);
        setQuotaOpen(false);
        setMoreOpen(false);
        setView("studio");

        const target = findPresetForScenario(action.scenario, action.city);
        if (!target) {
          setTourMissingNotice("该场景示范准备中，已保留当前画面，可继续下一步");
          showToast("示范准备中，已保留当前画面");
          return;
        }
        setTourMissingNotice(null);
        if (
          activePresetIdRef.current !== target.presetId ||
          (!resultRef.current && !launchingPresetRef.current)
        ) {
          rememberTourOriginIfCustom();
          void launchPresetAndCompute(target.presetId, { reuseExisting: true });
        }
        return;
      }

      if (action.kind === "open") {
        setTourMissingNotice(null);
        setView("studio");
        setEco(false);
        setQuotaOpen(false);
        setMoreOpen(false);

        if (action.panel === "baseline") {
          setEvalOpen(false);
          setChainOpen(false);
          setValueOpen(false);
          if (!isDesktopRef.current) setPane("results");
          dispatchTourAction({ kind: "resultsTab", tab: "fairness" });
        } else if (action.panel === "evaluation") {
          setChainOpen(false);
          setValueOpen(false);
          setEvalOpen(true);
        } else if (action.panel === "chain") {
          setEvalOpen(false);
          setValueOpen(false);
          setChainOpen(true);
        } else if (action.panel === "value") {
          setEvalOpen(false);
          setChainOpen(false);
          setValueOpen(true);
        } else if (action.panel === "report") {
          setEvalOpen(false);
          setChainOpen(false);
          setValueOpen(false);
          if (!isDesktopRef.current) setPane("results");
        }
        return;
      }

      if (action.kind === "resultsTab" || action.kind === "mapLayer") {
        setTourMissingNotice(null);
        setEvalOpen(false);
        setChainOpen(false);
        setValueOpen(false);
      }
    };

    window.addEventListener(TOUR_EVENT, onTourAction);
    return () => window.removeEventListener(TOUR_EVENT, onTourAction);
  }, [findPresetForScenario, launchPresetAndCompute, rememberTourOriginIfCustom, showToast]);

  // Close "更多" menu on Escape
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMoreOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  const qyQuota = quota?.providers.qianyu ?? null;
  const qyShieldLabel = qyQuota
    ? qyQuota.limit === 0
      ? "千舆只读护盾"
      : `千舆余 ${qyQuota.remaining.toLocaleString()}`
    : null;

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#EEF2F0]">
      {/* Slim Editorial Workbench Header (WP10) */}
      {!showStory&&<>
      <header className="z-30 flex h-12 shrink-0 items-center justify-between gap-1.5 whitespace-nowrap border-b border-slate-200/90 bg-[#F9FBFA]/95 px-2 backdrop-blur-md sm:h-14 sm:px-4">
        {/* Brand: 合点 AI · 照顾最远的那个人 */}
        <button
          type="button"
          onClick={() => setShowStory(true)}
          title="返回合点 AI 叙事首页"
          className="flex min-h-[40px] min-w-0 items-center gap-1.5 rounded-xl px-1 py-0.5 text-left transition hover:bg-slate-100/80 sm:min-h-0 sm:gap-2.5"
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-600 to-slate-900 text-white shadow-sm sm:h-9 sm:w-9 sm:rounded-xl">
            <Compass className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-extrabold tracking-tight text-slate-900 sm:text-sm">
                {BRAND.name}
              </span>
              <span className="hidden text-xs font-semibold text-teal-700 md:inline">
                · {BRAND.claim}
              </span>
            </div>
            <p className="hidden text-[11px] text-slate-500 2xl:block">
              {BRAND.hook}
            </p>
          </div>
        </button>

        {/* Center Compact Mode & View Switcher */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <div className="hidden rounded-xl border border-slate-200/90 bg-slate-100/80 p-0.5 text-xs xl:flex">
            <button
              type="button"
              disabled={launchingPreset}
              onClick={() => handleModeSwitch("heju")}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition disabled:opacity-50 ${
                view === "studio" && currentMode === "heju"
                  ? "bg-white text-teal-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>合聚</span>
            </button>
            <button
              type="button"
              disabled={launchingPreset}
              onClick={() => handleModeSwitch("hexie")}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition disabled:opacity-50 ${
                view === "studio" && currentMode === "hexie"
                  ? "bg-white text-amber-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Home className="h-3.5 w-3.5" />
              <span>合栖</span>
            </button>
          </div>

          <div className="flex rounded-xl border border-slate-200/90 bg-slate-100/80 p-0.5 text-xs">
            <button
              type="button"
              aria-label="沙盘"
              onClick={() => setView("studio")}
              className={`hd-tap flex min-h-[40px] items-center gap-1 rounded-lg px-2 py-1 font-semibold transition sm:min-h-[34px] sm:gap-1.5 sm:px-2.5 sm:py-1.5 ${
                view === "studio"
                  ? "bg-slate-900 text-white shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <MapIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden min-[420px]:inline">沙盘</span>
            </button>
            <button
              type="button"
              aria-label="广场"
              onClick={() => setView("plaza")}
              className={`hd-tap flex min-h-[40px] items-center gap-1 rounded-lg px-2 py-1 font-semibold transition sm:min-h-[34px] sm:gap-1.5 sm:px-2.5 sm:py-1.5 ${
                view === "plaza"
                  ? "bg-slate-900 text-white shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Globe2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden min-[420px]:inline">广场</span>
            </button>
          </div>
        </div>

        {/* Right: Story Home, 3-Min Judge Tour, Decision Chain, Value Page, and "更多" */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => setShowStory(true)}
            className="hidden items-center gap-1 rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-400 hover:text-teal-800 lg:inline-flex"
          >
            <BookOpen className="h-3.5 w-3.5 text-slate-500" />
            <span>首页</span>
          </button>

          <button
            type="button"
            onClick={handleStartTour}
            className="hd-tap inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-teal-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-2xs transition hover:bg-teal-700 sm:min-h-[34px] sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-xs"
            title="在真实工作台上逐步讲解，全程不新增千舆消耗"
          >
            <PlayCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="sm:hidden">导览</span>
            <span className="hidden sm:inline">3 分钟导览</span>
          </button>

          <button
            type="button"
            onClick={() => setChainOpen(true)}
            className="hidden items-center gap-1.5 rounded-xl border border-teal-200/90 bg-teal-50/80 px-2.5 py-1.5 text-xs font-semibold text-teal-800 transition hover:bg-teal-100 md:inline-flex"
            title="查看空间智能决策链：每一步调用、缓存、淘汰与千舆积分"
          >
            <GitBranch className="h-3.5 w-3.5 text-teal-600" />
            <span>它是怎么算的</span>
          </button>

          <button
            type="button"
            data-tour={TOUR_ANCHORS.value}
            aria-label="项目价值"
            onClick={() => setValueOpen(true)}
            className="hd-tap inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-slate-200/90 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-teal-400 hover:text-teal-800 sm:min-h-[34px] sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs"
            title="查看社会价值、商业模式与当前阶段"
          >
            <HeartHandshake className="h-3.5 w-3.5 shrink-0 text-teal-600" />
            <span className="hidden min-[360px]:inline">价值</span>
          </button>

          {/* Consolidated "更多" menu for low-frequency entries (MCP/Skill, Quota, etc.) */}
          <div className="relative">
            <button
              type="button"
              aria-expanded={moreOpen}
              aria-label="更多工具与配额"
              onClick={() => {
                const next = !moreOpen;
                setMoreOpen(next);
                if (next) void refreshSystemStatus();
              }}
              className="hd-tap inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-xl border border-slate-200/90 bg-white px-2 py-1 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 sm:min-h-[34px] sm:min-w-0 sm:px-2.5 sm:py-1.5"
            >
              <MoreHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">更多</span>
            </button>

            {moreOpen && (
              <>
                <div
                  aria-hidden="true"
                  onClick={() => setMoreOpen(false)}
                  className="fixed inset-0 z-40"
                />
                <div
                  role="menu"
                  className="fixed right-2 top-13 z-50 w-60 rounded-2xl border border-slate-200 bg-white p-1.5 text-xs shadow-2xl sm:absolute sm:right-0 sm:top-auto sm:mt-2"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      setShowStory(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-medium text-slate-700 hover:bg-slate-50 lg:hidden"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-slate-500" />
                    <span>返回叙事首页</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      setChainOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-medium text-slate-700 hover:bg-slate-50 md:hidden"
                  >
                    <GitBranch className="h-3.5 w-3.5 text-teal-600" />
                    <span>它是怎么算的（决策链）</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      setEco(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Plug className="h-3.5 w-3.5 text-indigo-600" />
                    <span>MCP / Skill 接入与试跑</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      void refreshSystemStatus();
                      setQuotaOpen(true);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                      <span>配额与千舆账本</span>
                    </span>
                    {qyShieldLabel && (
                      <span className="rounded-full bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold text-teal-800">
                        {qyShieldLabel}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      setEvalOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Compass className="h-3.5 w-3.5 text-teal-600" />
                    <span>
                      {evalFacts
                        ? `${evalFacts.cities.length} 城 ${evalFacts.groups} 组实测报告`
                        : "固定路线评测报告"}
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Studio Compact Single-Row Bar (total top chrome <= 96px on mobile) */}
      {view === "studio" && (
        <div className="flex shrink-0 flex-col border-b border-slate-200 bg-white lg:hidden">
          <div className="flex h-11 items-center justify-between gap-1 px-1.5">
            <nav aria-label="房间面板" className="grid min-w-0 flex-1 grid-cols-3 text-xs">
              {(
                [
                  ["members", `成员${snapshot?.members.length ? ` (${snapshot.members.length})` : ""}`],
                  ["map", "3D 沙盘"],
                  ["results", `公平结果${simulated?.candidates.length ? ` (${simulated.candidates.length})` : ""}`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={pane === key}
                  onClick={() => setPane(key)}
                  className={`flex h-11 items-center justify-center border-b-2 px-1 text-center text-[11px] whitespace-nowrap transition ${
                    pane === key
                      ? "border-teal-600 bg-teal-50/40 font-bold text-teal-700"
                      : "border-transparent font-medium text-slate-600"
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>

            <button
              type="button"
              disabled={launchingPreset}
              onClick={() => handleModeSwitch(currentMode === "heju" ? "hexie" : "heju")}
              title={currentMode === "heju" ? "当前为合聚模式，点此切换到合栖双人通勤" : "当前为合栖模式，点此切换到合聚多人组局"}
              className={`hd-tap min-h-[40px] shrink-0 rounded-lg border px-2 py-1 text-[11px] font-bold transition disabled:opacity-50 md:hidden ${
                currentMode === "heju"
                  ? "border-teal-200 bg-teal-50 text-teal-700"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              {currentMode === "heju" ? "合聚⇄" : "合栖⇄"}
            </button>
          </div>

          {/* Mobile Live Compute Progress Strip (visible across Map / Members / Results!) */}
          {computing && (
            <div className="border-t border-teal-100 bg-teal-50/90 px-3 py-1.5 text-[11px] text-teal-900">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="truncate">
                  {result ? "正在重新计算：" : "正在计算："}
                  {computeProgress?.message ?? "用高德真实路网逐人核对路线…"}
                </span>
                <span className="shrink-0 font-mono text-teal-700">
                  {computeProgress?.percent ?? 8}% · {computeElapsedSec}秒
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-teal-100">
                <div
                  className="h-full rounded-full bg-teal-600 transition-all duration-300"
                  style={{ width: `${Math.max(8, computeProgress?.percent ?? 8)}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}
      {restoreError&&!snapshot&&<div role="alert" data-testid="room-restore-error" className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 sm:text-sm">
        <span className="min-w-0 flex-1 leading-relaxed">{restoreError}</span>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button type="button" className="min-h-9 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800" onClick={()=>{window.history.replaceState({},'','/');setRestoreError('');handleEnterBeijingDemo();}}>体验北京示范</button>
          <button type="button" className="min-h-9 rounded-lg border border-amber-400 bg-white px-2.5 text-xs font-semibold text-amber-950 hover:bg-amber-100" onClick={()=>window.location.reload()}>重试</button>
          <button type="button" className="min-h-9 rounded-lg border border-amber-300 px-2.5 text-xs font-semibold text-amber-950 hover:bg-amber-100" onClick={()=>{window.history.replaceState({},'','/');setRestoreError('');setShowStory(true);}}>返回首页</button>
        </div>
      </div>}
      {view==='studio'&&snapshot&&pendingEdits&&!computing&&<div role="status" data-testid="stale-routes" className="flex shrink-0 items-center justify-between gap-2 border-y border-amber-300 bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-950">
        <span>条件已变，旧路线仅供参考。{roomOwner?'重新计算后才能征询和定案。':'请等待房主重新计算。'}</span>
        {roomOwner&&<button className="min-h-11 shrink-0 rounded-md bg-amber-950 px-3 text-white" disabled={snapshot.members.length<2} onClick={()=>void triggerComputeForRoom(snapshot.room.roomId)}>{snapshot.members.length<2?'需至少两人':'立即重算'}</button>}
      </div>}
      <main className="relative flex-1 overflow-hidden">
        {view === "plaza" ? (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                正在加载同城宝藏局广场…
              </div>
            }
          >
            <PlazaView
              onCloned={async (roomId, time, token, jobId) => {
                setActivePresetId(null);
                activePresetIdRef.current = null;
                safeRemoveSession("hedian_room_preset");
                tourOriginRoomRef.current = null;
                setTourReturnRoomTitle(null);
                if (token) {
                  safeSetSession(`hedian_share:${roomId}`,token);
                  setShareTokens((prev) => ({ ...prev, [roomId]: token }));
                }
                setView("studio");
                setResult(null);
                setSelectedHubId(null);
                const slot = beijingClock(Date.parse(time));
                setDateTime(slot);
                if (!await refreshRoomSnapshot(roomId, true)) return;
                if (jobId) {
                  attachToJob(jobId);
                } else {
                  await triggerComputeForRoom(roomId, {dateTime: slot});
                }
              }}
            />
          </Suspense>
        ) : (
          <div className="relative grid h-full w-full grid-cols-1 lg:grid-cols-[340px_1fr_420px]">
            {/* Left Room & Collaboration Panel */}
            <aside className={`${pane === "members" ? "relative z-20 block" : "hidden"} lg:static lg:z-auto lg:block min-h-0 h-full overflow-hidden border-r border-slate-200/90 bg-[#FBFDFC]`}>
              <RoomPanel
                hovered={hovered} onHover={setHover}
                commandBar={<><CommandBar key={`cmd:${snapshot?.room.roomId ?? "none"}`} llmConfigured={mapConfig?.llmConfigured} hasActiveRoom={isRoomOwner} onRoomCommand={handleRoomCommand} onDraft={(text,value)=>{setInitialDraft({text,value});setCreateModalMode(value.mode??"heju");}}/>
                  {isRoomOwner&&snapshot?.room.mode==='heju'&&<VenuePicker collapsible key={`venue:${snapshot.room.roomId}`} city={snapshot.members.find(m=>m.anchor?.city)?.anchor?.city??''}
                    value={venueEdit?venueEdit.value:snapshot.original} query={venueEdit?.query??''}
                    changeQuery={query=>setVenueEdit({room:snapshot.room.roomId,query})} choose={value=>setVenueEdit({room:snapshot.room.roomId,query:'',value})}/>}
                </>}
                presets={presets}
                snapshot={snapshot}
                shareToken={activeShareToken}
                activePresetId={activePresetId}
                computing={computing}
                computeProgress={computeProgress}
                computeIssue={computeIssue}
                weatherPolicy={weatherPolicy}
                durationMinutes={durationMinutes}
                dateTime={dateTime} onChangeDateTime={setDateTime}
                onChangeWeatherPolicy={setWeatherPolicy}
                onChangeDuration={setDurationMinutes}
                onLaunchPreset={(id) => void launchPresetAndCompute(id)}
                onTeaDraft={()=>{
                  setInitialDraft({text:CHENGDU_EXAMPLE,value:{...parseDraft(CHENGDU_EXAMPLE),source:'rules'}});
                  setCreateModalMode('heju');
                }}
                onOpenCreateModal={() => setCreateModalMode(currentMode)}
                onRefreshRoom={async () => {
                  if (snapshot) await refreshRoomSnapshot(snapshot.room.roomId);
                }}
                onStartCompute={() => {
                  if (snapshot) void triggerComputeForRoom(snapshot.room.roomId);
                }}
                onRetryCompute={retryCompute}
                onRefreshCompute={() => void refreshCompute()}
                onRequestMapPick={(target) => {setPickTarget(target);setPane("map");}}
                pickedForNew={pickedForNew}
                onClearPickedForNew={() => setPickedForNew(null)}
                onToast={showToast}
              />
            </aside>

            {/* Center Interactive Amap 2.0 WebGL Spatial Canvas (keep non-zero size on mobile to avoid AMap NaN projection crash) */}
            <section
              aria-hidden={pane !== "map"}
              className={`${
                pane === "map"
                  ? "relative z-10 visible opacity-100 pointer-events-auto"
                  : "absolute inset-0 z-0 invisible opacity-0 pointer-events-none"
              } isolate lg:relative lg:z-0 lg:visible lg:opacity-100 lg:pointer-events-auto hd-studio-stage h-full min-w-0 overflow-hidden`}
            >
              <StageErrorBoundary>
                <SpatialMapCanvas
                  key={`${mapRoomEpoch}:${mapPrivacyGeneration}`}
                  active={!showStory && view === "studio" && (isDesktop || pane === "map")}
                  computing={computing}
                  computeProgress={computeProgress}
                  hovered={hovered} onHover={setHover}
                  mapConfig={mapConfig}
                  mode={currentMode}
                  members={snapshot?.members ?? []}
                  result={simulated}
                  selectedHubId={activeId}
                  onSelectHub={id=>decision?showToast('本轮已定店，重新计算后可另选地点'):setSelectedHubId(id)}
                  focusPoint={focusPoint}
                  pickModeLabel={
                    pickTarget
                      ? pickTarget.type === "new"
                        ? "新同行人"
                        : pickTarget.label
                      : null
                  }
                  onPickCoord={(c) => void handleMapPicked(c)}
                  onCancelPick={() => {setPickTarget(null);setPane("members");}}
                />
              </StageErrorBoundary>

              {/* Live Computing Decision Chain Overlay (turns waiting time into watching it compute) */}
              {computing && !result && !showStory && (
                <div className="pointer-events-auto absolute inset-x-3 bottom-3 z-25 max-h-[62%] overflow-y-auto rounded-3xl border border-teal-200/90 bg-white/95 p-3.5 shadow-2xl backdrop-blur-md sm:inset-x-6 sm:bottom-6">
                  <DecisionChain
                    variant="full"
                    tourAnchor={false}
                    computing={computing}
                    computeProgress={computeProgress}
                    computeElapsedSec={computeElapsedSec}
                    result={result}
                  />
                </div>
              )}
            </section>

            {/* Right Fairness Charts, Qianyu Insights & MCP Personal Map Panel */}
            <aside className={`${pane === "results" ? "relative z-20 block" : "hidden"} lg:static lg:z-auto lg:block min-h-0 h-full overflow-hidden border-l border-slate-200/90 bg-[#FBFDFC]`}>
              <ResultsPanel
                snapshot={snapshot} ranked={ranked}
                refresh={async()=>{if(snapshot)await refreshRoomSnapshot(snapshot.room.roomId);}}
                pendingEdits={pendingEdits}
                roomTitle={snapshot?.room.title ?? "合点 AI 公平方案"}
                computing={computing}
                computeProgress={computeProgress}
                computeIssue={computeIssue}
                computeElapsedSec={computeElapsedSec}
                hovered={hovered} onHover={setHover} strategy={strategy} changeStrategy={changeStrategy}
                onFocusStop={(coord,label)=>{setFocusPoint({coord,label,key:Date.now()});setPane("map");showToast(`已定位至「${label}」`);}}
                mode={currentMode}
                members={snapshot?.members ?? []}
                result={simulated}
                originalResult={result}
                votes={snapshot?.votes ?? []}
                selectedHubId={activeId}
                onSelectHub={(id) => setSelectedHubId(id)}
                onVote={(cid) => void handleVote(cid)}
                onAddShop={poiId=>{if(snapshot)void triggerComputeForRoom(snapshot.room.roomId,{additionalPoiIds:[poiId]});}}
                onRelaxAndRecompute={id => void handleRelaxAndRecompute(id)}
                isoLoading={isoLoading}
                profileLoading={profileLoading}
                mapLoading={mapLoading}
                onTriggerQianyuIsochrone={() => void handleQianyuIsochrone()}
                onTriggerQianyuProfile={(cid) => void handleQianyuProfile(cid)}
                onTriggerPersonalMap={(cid) => void handlePersonalMap(cid)}
                onOpenPublishModal={() => setPublishOpen(true)}
                onRetryCompute={retryCompute}
                onRefreshCompute={() => void refreshCompute()}
              />
            </aside>
          </div>
        )}
      </main>
      </>}

      {/* Modals & Drawers */}
      {eco && <Ecosystem onClose={() => setEco(false)} />}
      {quotaOpen && (
        <QuotaDialog
          health={health}
          quota={quota}
          onRefresh={() => void refreshSystemStatus()}
          onClose={() => setQuotaOpen(false)}
        />
      )}
      {chainOpen && (
        <ToolDialog
          wide
          title="空间智能决策链 · 它是怎么算的"
          onClose={() => setChainOpen(false)}
        >
          <DecisionChain
            variant="full"
            tourAnchor
            result={simulated}
            computing={computing}
            computeProgress={computeProgress}
            computeElapsedSec={computeElapsedSec}
          />
        </ToolDialog>
      )}
      <Suspense fallback={null}>
      {evalOpen && <EvaluationPanel onClose={() => setEvalOpen(false)} />}
      {valueOpen && (
        <ValuePage
          onClose={() => setValueOpen(false)}
          onStartTour={handleStartTour}
          onEnterDemo={handleEnterBeijingDemo}
        />
      )}
      {createModalMode && (
        <CreateRoomModal
          defaultMode={createModalMode}
          initialDraft={initialDraft}
          onClose={() => {setCreateModalMode(null);setInitialDraft(null);}}
          onCreated={async (session, autoCompute, chosenTime,original) => {
            setCreateModalMode(null);
            setInitialDraft(null);
            setActivePresetId(null);
            activePresetIdRef.current = null;
            safeRemoveSession("hedian_room_preset");
            tourOriginRoomRef.current = null;
            setTourReturnRoomTitle(null);
            setResult(null);
            setDateTime(chosenTime);
            safeSetSession('hedian_room',session.room.roomId);
            window.history.replaceState({},'',`?room=${encodeURIComponent(session.room.roomId)}`);
            safeSetSession(`hedian_time:${session.room.roomId}`,chosenTime);
            if (session.shareToken) {
              safeSetSession(`hedian_share:${session.room.roomId}`,session.shareToken);
              setShareTokens((prev) => ({
                ...prev,
                [session.room.roomId]: session.shareToken!,
              }));
            }
            if (!await refreshRoomSnapshot(session.room.roomId, true).catch(()=>{
              setRestoreError('房间已创建，暂时无法同步，请刷新重试，无需重复建局。');return null;
            })) return;
            if(original)setVenueEdit({room:session.room.roomId,query:'',value:original});
            if (autoCompute) {
              await triggerComputeForRoom(session.room.roomId,{dateTime:chosenTime,original});
            } else {
              showToast("房间已创建！可继续添加同行人或复制邀请链接发给好友");
            }
          }}
        />
      )}

      {inviteJoin && (
        <JoinRoomModal
          roomId={inviteJoin.roomId}
          shareToken={inviteJoin.token}
          seat={inviteJoin.seat}
          onClose={() => {
            setInviteJoin(null);
            window.history.replaceState({}, "", "/");
          }}
          onJoined={async (session) => {
            setInviteJoin(null);
            safeSetSession('hedian_room',session.room.roomId);
            markStorySeen();
            window.history.replaceState({}, '', `?room=${encodeURIComponent(session.room.roomId)}`);
            setActivePresetId(null);
            activePresetIdRef.current = null;
            safeRemoveSession("hedian_room_preset");
            tourOriginRoomRef.current = null;
            setTourReturnRoomTitle(null);
            setResult(null);
            setSelectedHubId(null);
            const snap = await refreshRoomSnapshot(session.room.roomId, true).catch(()=>{setRestoreError('已接手，但房间暂时无法同步，请在本浏览器刷新重试。');return null;});
            if (!snap) return;
            setDateTime(nextMeetupSlot(snap.room.mode));
            await restoreJob(snap);
            showToast("已加入房间！你的位置只保留约 500 米网格");
          }}
        />
      )}

      {publishOpen && result && snapshot && (
        <PublishPlazaModal
          jobId={result.jobId}
          candidateId={activeId??undefined}
          placeName={(result.candidates.find((c) => c.candidateId === activeId) ?? result.candidates[0])?.center.name}
          defaultTitle={snapshot.room.title}
          defaultTags={
            snapshot.room.mode === "heju"
              ? ["跨区组局", "地铁友好", "公平会面"]
              : ["双人通勤", "15分钟生活圈", "合栖评估"]
          }
          onClose={() => setPublishOpen(false)}
          onPublished={() => {
            setPublishOpen(false);
            showToast("已分享到「同城宝藏局广场」（不含任何成员的出发位置）");
            setView("plaza");
          }}
        />
      )}
      </Suspense>

      {/* Narrative Story Home (replaces old 6s auto-skip 3D intro) */}
      {showStory && (
        <StoryHome
          onResume={snapshot?()=>{markStorySeen();setView('studio');}:undefined}
          onDraft={(text,value)=>{handleCreateFromStory();setInitialDraft({text,value});setCreateModalMode(value.mode??'heju');}}
          onStartTour={handleStartTour}
          onEnterDemo={handleEnterBeijingDemo}
          onCreateRoom={handleCreateFromStory}
          onOpenValue={() => setValueOpen(true)}
        />
      )}

      {/* 3-Minute Judge Guided Tour */}
      {tourOpen && (
        <Suspense fallback={null}>
          <JudgeTour
            open={tourOpen}
            onClose={handleCloseTour}
            returnRoomTitle={tourReturnRoomTitle}
            isDesktop={isDesktop}
            onSelectMobilePane={setPane}
            snapshot={snapshot}
            result={result}
            computing={computing}
            launchingPreset={launchingPreset}
            computeProgress={computeProgress}
            computeElapsedSec={computeElapsedSec}
            missingScenarioNotice={tourMissingNotice}
          />
        </Suspense>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`hd-safe-toast fixed left-1/2 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full px-4 py-2 text-center text-xs font-semibold text-white shadow-xl transition ${
            toast.tone === "err" ? "bg-rose-600" : "bg-slate-900"
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
