import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import type {
  Evaluation,
  Profile,
  RoomSnapshot,
  SpatialComputeResult,
} from "@hedian/contracts";
import {
  TOUR_ANCHORS,
  TOUR_STEPS as ALL_STEPS, DECISION_TOUR,
  dispatchTourAction,
  evaluationClaims,
  evaluationFacts,
  fillTemplate,
  type TourAnchor,
  type TourChapter,
  type TourFacts,
} from "../../content/story";
import { loadEvaluationOnce } from "../evaluation/evalCache";
import { useBaseline } from "../spatial/BaselineCard";
import { firstStepIndexOfChapter } from "../story/beijingCaseMath";

interface Props {
  open: boolean;
  onClose: () => void;
  returnRoomTitle?: string | null;
  isDesktop: boolean;
  onSelectMobilePane: (pane: "members" | "map" | "results") => void;
  snapshot: RoomSnapshot | null;
  result: SpatialComputeResult | null;
  computing?: boolean;
  launchingPreset?: boolean;
  computeProgress?: { stage: string; message: string; percent: number } | null;
  computeElapsedSec?: number;
  missingScenarioNotice?: string | null;
}

const CHAPTERS: TourChapter[] = ["看懂问题", "看懂证据", "看懂平台", "看懂价值"];
const ANCHOR_WAIT_TIMEOUT_MS = 28_000;
const STEP_SETTLE_GRACE_MS = 1200;
const POST_COMPUTE_GRACE_MS = 750;

const MOBILE_PANE_FOR_ANCHOR: Partial<Record<TourAnchor, "members" | "map" | "results">> = {
  [TOUR_ANCHORS.presets]: "members",
  [TOUR_ANCHORS.members]: "members",
  [TOUR_ANCHORS.decision]: 'results',
  [TOUR_ANCHORS.consent]: 'results',
  [TOUR_ANCHORS.mapMidpoint]: "map",
  [TOUR_ANCHORS.trajectory]: "map",
  [TOUR_ANCHORS.qianyuIso]: "map",
  [TOUR_ANCHORS.top1]: "results",
  [TOUR_ANCHORS.bill]: "results",
  [TOUR_ANCHORS.baseline]: "results",
  [TOUR_ANCHORS.frontier]: "results",
  [TOUR_ANCHORS.evaluation]: "results",
  [TOUR_ANCHORS.tabQianyu]: "results",
  [TOUR_ANCHORS.shopfinder]: "results",
  [TOUR_ANCHORS.tabExport]: "results",
  [TOUR_ANCHORS.care]: "results",
  [TOUR_ANCHORS.report]: "results",
};

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

function extractProfileDevices(profile: Profile | null | undefined): string | undefined {
  if (!profile) return undefined;
  const overview = profile.profile?.["总览"] as Record<string, unknown> | undefined;
  const raw = overview?.["总设备数"] ?? profile.profile?.deviceCount;
  if (raw == null) return undefined;
  const n = Number(String(raw).replaceAll(",", ""));
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.round(n).toLocaleString("zh-CN");
}

function findVisibleAnchor(anchor: TourAnchor): HTMLElement | null {
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-tour="${anchor}"]`),
  );
  // Prefer the last visible match so an opened dialog takes precedence over a background button
  for (let i = nodes.length - 1; i >= 0; i--) {
    const el = nodes[i];
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      continue;
    }
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4) return el;
  }
  return null;
}

function clampRect(r: DOMRect, vw: number, vh: number): RectBox {
  const pad = 6;
  const top = Math.max(4, r.top - pad);
  const left = Math.max(4, r.left - pad);
  const right = Math.min(vw - 4, r.right + pad);
  const bottom = Math.min(vh - 4, r.bottom + pad);
  return {
    top,
    left,
    right,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

export function JudgeTour({
  open,
  onClose,
  returnRoomTitle = null,
  isDesktop,
  onSelectMobilePane,
  snapshot,
  result,
  computing = false,
  launchingPreset = false,
  computeProgress = null,
  computeElapsedSec = 0,
  missingScenarioNotice = null,
}: Props) {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<RectBox | null>(null);
  const [evalData, setEvalData] = useState<Evaluation | null>(null);
  const [settleGrace, setSettleGrace] = useState(true);
  const [postComputeGrace, setPostComputeGrace] = useState(false);
  const [waitTimedOut, setWaitTimedOut] = useState(false);
  const [waitElapsedSec, setWaitElapsedSec] = useState(0);
  const scrolledForStepRef = useRef<string | null>(null);
  const wasBusyRef = useRef(false);
  const nextBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  const [full,setFull]=useState(false);
  const TOUR_STEPS=full?ALL_STEPS:DECISION_TOUR;
  const step = TOUR_STEPS[stepIdx] ?? TOUR_STEPS[0];
  const isBusy = computing || launchingPreset;
  const baselineJobId =
    open && result?.status === "completed" && result.candidates.length > 0
      ? result.jobId
      : undefined;
  const baseline = useBaseline(baselineJobId, result?.permissionVersion);

  // Reset to step 0 when opened and move keyboard focus into tour controls
  useEffect(() => {
    if (open) {
      prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setStepIdx(0);
      scrolledForStepRef.current = null;
      void loadEvaluationOnce().then((d) => {
        if (d) setEvalData(d);
      });
      const focusTimer = window.setTimeout(() => nextBtnRef.current?.focus(), 60);
      return () => {
        window.clearTimeout(focusTimer);
        if (prevFocusRef.current && document.contains(prevFocusRef.current)) {
          prevFocusRef.current.focus();
        }
      };
    }
  }, [open]);

  // Reset per-step wait timers & timeout when step changes
  useEffect(() => {
    if (!open || !step) return;
    setSettleGrace(true);
    setPostComputeGrace(false);
    setWaitTimedOut(false);
    setWaitElapsedSec(0);

    const startedAt = Date.now();
    const graceTimer = window.setTimeout(() => setSettleGrace(false), STEP_SETTLE_GRACE_MS);
    const timeoutTimer = window.setTimeout(() => setWaitTimedOut(true), ANCHOR_WAIT_TIMEOUT_MS);
    const tick = window.setInterval(() => {
      setWaitElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    return () => {
      window.clearTimeout(graceTimer);
      window.clearTimeout(timeoutTimer);
      window.clearInterval(tick);
    };
  }, [open, step]);

  // Brief post-compute settle grace so newly rendered anchors mount before any fallback check
  useEffect(() => {
    if (!open) {
      wasBusyRef.current = false;
      return;
    }
    if (isBusy) {
      wasBusyRef.current = true;
      setPostComputeGrace(false);
      return;
    }
    if (wasBusyRef.current) {
      wasBusyRef.current = false;
      setPostComputeGrace(true);
      const t = window.setTimeout(() => setPostComputeGrace(false), POST_COMPUTE_GRACE_MS);
      return () => window.clearTimeout(t);
    }
  }, [open, isBusy]);

  // Trigger tour action & mobile pane switch on step change
  useEffect(() => {
    if (!open || !step) return;
    scrolledForStepRef.current = null;

    if (!isDesktop) {
      const targetPane = MOBILE_PANE_FOR_ANCHOR[step.anchor];
      if (targetPane) onSelectMobilePane(targetPane);
    }

    if (step.action) {
      dispatchTourAction(step.action);
    }
  }, [open, step, isDesktop, onSelectMobilePane]);

  // Measure target anchor element and keep it aligned
  const measureAnchor = useCallback(
    (allowScroll: boolean) => {
      if (!open || !step) {
        setRect(null);
        return;
      }
      const el = findVisibleAnchor(step.anchor);
      if (!el) {
        setRect(null);
        return;
      }
      const r0 = el.getBoundingClientRect();
      const bottomSafeMargin = isDesktop ? 80 : 250;
      const mostlyOffscreen =
        r0.top < 56 ||
        r0.bottom > window.innerHeight - bottomSafeMargin ||
        r0.left < 0 ||
        r0.right > window.innerWidth;
      const fitsViewport = r0.height < window.innerHeight * 0.78;
      const farOffscreenTall = !fitsViewport && (r0.top > window.innerHeight * 0.55 || r0.bottom < 120);
      if (allowScroll && (mostlyOffscreen && fitsViewport || farOffscreenTall)) {
        el.scrollIntoView({
          behavior: scrolledForStepRef.current === step.id ? "auto" : "smooth",
          block: fitsViewport && isDesktop ? "center" : "start",
          inline: "nearest",
        });
        scrolledForStepRef.current = step.id;
      }
      const box = clampRect(el.getBoundingClientRect(), window.innerWidth, window.innerHeight);
      if (box.width > 0 && box.height > 0) {
        setRect(box);
      } else {
        setRect(null);
      }
    },
    [open, step, isDesktop],
  );

  useEffect(() => {
    if (!open || !step) return;
    measureAnchor(true);

    const onUpdate = () => measureAnchor(false);
    window.addEventListener("resize", onUpdate);
    window.addEventListener("scroll", onUpdate, true);

    // Watch DOM mutations so newly mounted anchors (e.g. after cold compute finishes) auto-spotlight immediately
    let rafId: number | null = null;
    const observer =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            if (rafId != null) return;
            rafId = window.requestAnimationFrame(() => {
              rafId = null;
              measureAnchor(scrolledForStepRef.current !== step.id);
            });
          })
        : null;
    observer?.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-tour", "class"] });

    // Light settle checks while panels/presets/subtabs mount or animate
    const timers = [80, 220, 480, 900, 1500].map((ms) =>
      window.setTimeout(() => measureAnchor(ms <= 900), ms),
    );
    const interval = window.setInterval(() => measureAnchor(false), 600);

    return () => {
      window.removeEventListener("resize", onUpdate);
      window.removeEventListener("scroll", onUpdate, true);
      observer?.disconnect();
      if (rafId != null) window.cancelAnimationFrame(rafId);
      timers.forEach((t) => window.clearTimeout(t));
      window.clearInterval(interval);
    };
  }, [open, step, measureAnchor, result?.jobId, isBusy]);

  // Keyboard navigation: Left / Right / Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Escape") {
        if (e.defaultPrevented) return;
        const hasOtherModal = Array.from(
          document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'),
        ).some((el) => !el.closest('[data-tour-overlay="true"]'));
        if (hasOtherModal) return;
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setStepIdx((i) => (i < TOUR_STEPS.length - 1 ? i + 1 : i));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setStepIdx((i) => (i > 0 ? i - 1 : 0));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, TOUR_STEPS]);

  // Compute live TourFacts strictly from real API responses
  const facts: TourFacts = useMemo(() => {
    const out: TourFacts = {};
    const members = snapshot?.members ?? [];
    const memberName = (id: string) => members.find((m) => m.memberId === id)?.displayName;

    const cityRaw = members.find((m) => m.anchor?.city)?.anchor?.city;
    if (cityRaw) out.city = cityRaw.replace(/市$/, "");

    const top1 = result?.candidates?.[0];
    if (top1) {
      out.top1 = top1.center.name;
      out.memberCount = String(top1.members.length);
      out.farthestMinutes = String(Math.round(top1.maxRawMinutes));
      out.gapMinutes = String(Math.round(top1.rawRangeMinutes));

      const farthestLeg = [...top1.members].sort((a, b) => b.rawMinutes - a.rawMinutes)[0];
      const fName = farthestLeg ? memberName(farthestLeg.memberId) : undefined;
      if (fName) out.farthestName = fName;

      const profile = result?.qianyuProfiles?.find((p) => p.candidateId === top1.candidateId);
      const dev = extractProfileDevices(profile);
      if (dev) out.devices = dev;
    }

    if (baseline && baseline.midpoint.maxRawMinutes != null) {
      const midMax = Math.round(baseline.midpoint.maxRawMinutes);
      out.midpointFarthestMinutes = String(midMax);
      const worstMid = [...baseline.midpoint.members]
        .filter((m) => m.rawMinutes != null)
        .sort((a, b) => (b.rawMinutes ?? 0) - (a.rawMinutes ?? 0))[0];
      const wmName = worstMid ? memberName(worstMid.memberId) : undefined;
      if (wmName) out.midpointFarthestName = wmName;

      if (top1 && baseline.timeComparable !== false) {
        const saved = midMax - Math.round(top1.maxRawMinutes);
        if (saved >= 1) {
          out.savedVsMidpoint = String(saved);
        }
      }
    }

    const cc = result?.careComparison;
    if (cc?.withCare && cc.withoutCare) {
      const withMember = cc.withCare.careMembers.find(
        (m) => m.candidateSideWalkingMinutes != null,
      );
      const withoutMember = withMember
        ? cc.withoutCare.careMembers.find(
            (m) => m.memberId === withMember.memberId && m.candidateSideWalkingMinutes != null,
          )
        : undefined;
      const cName = withMember ? memberName(withMember.memberId) : undefined;
      const walkWith = withMember?.candidateSideWalkingMinutes ?? null;
      const walkWithout = withoutMember?.candidateSideWalkingMinutes ?? null;
      if (
        cName &&
        walkWith != null &&
        walkWithout != null &&
        cc.otherMembersDeltaMinutes != null
      ) {
        out.careName = cName;
        out.careWalkWith = String(Math.round(walkWith));
        out.careWalkWithout = String(Math.round(walkWithout));
        const d = Math.round(cc.otherMembersDeltaMinutes);
        out.othersDelta =
          d > 0 ? `多花 ${d} 分钟` : d < 0 ? `少花 ${Math.abs(d)} 分钟` : "几乎持平（0 分钟）";
      }
    }

    if (evalData) {
      const f = evaluationFacts(evalData);
      out.evalHeadline = evaluationClaims(f).headline;
    }

    return out;
  }, [snapshot, result, baseline, evalData]);

  if (!open || !step) return null;

  const liveCopy = step.live ? fillTemplate(step.live, facts) : null;
  const displayBody = liveCopy ?? step.body;
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === TOUR_STEPS.length - 1;
  const chapterIndex = CHAPTERS.indexOf(step.chapter);

  const jumpToChapter = (ch: TourChapter) => {
    const nextIdx = firstStepIndexOfChapter(TOUR_STEPS, ch);
    const nextStep = TOUR_STEPS[nextIdx];
    if (
      nextStep &&
      nextStep.action?.kind !== "launchPreset" &&
      !snapshot &&
      !result &&
      !isBusy
    ) {
      dispatchTourAction({ kind: "launchPreset", scenario: "friends", city: "北京" });
    }
    setStepIdx(nextIdx);
  };

  // When a step switches preset or opens a panel that is still computing/mounting, keep waiting non-blockingly
  // up to ANCHOR_WAIT_TIMEOUT_MS before falling back to centered degradation.
  const waitingForAnchor =
    !rect &&
    !waitTimedOut &&
    !missingScenarioNotice &&
    (isBusy ||
      postComputeGrace ||
      (settleGrace && (step.action?.kind === "launchPreset" || step.action?.kind === "open")));

  const degradedCentered = !rect && !waitingForAnchor;

  // Desktop floating card position
  const desktopCardStyle = (): React.CSSProperties => {
    const cardW = 376;
    const cardH = 264;
    const margin = 16;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
    const vh = typeof window !== "undefined" ? window.innerHeight : 900;

    // While waiting for cold compute, dock at bottom-right so the live workbench & calculation remain visible
    if (waitingForAnchor) {
      return {
        right: margin,
        bottom: margin,
        width: cardW,
      };
    }

    if (!rect) {
      return {
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        width: `min(${cardW}px, calc(100vw - 32px))`,
      };
    }

    // If spotlight covers most of the viewport (e.g., modal dialog), dock neatly at bottom-right
    if (rect.width > vw * 0.56 && rect.height > vh * 0.56) {
      return {
        right: margin,
        bottom: margin,
        width: cardW,
      };
    }

    // Try right of target
    if (rect.right + margin + cardW <= vw - margin) {
      const top = Math.max(margin + 52, Math.min(vh - cardH - margin, rect.top));
      return { left: rect.right + margin, top, width: cardW };
    }
    // Try left of target
    if (rect.left - margin - cardW >= margin) {
      const top = Math.max(margin + 52, Math.min(vh - cardH - margin, rect.top));
      return { left: rect.left - margin - cardW, top, width: cardW };
    }
    // Try below target
    if (rect.bottom + margin + cardH <= vh - margin) {
      const left = Math.max(margin, Math.min(vw - cardW - margin, rect.left));
      return { left, top: rect.bottom + margin, width: cardW };
    }
    // Try above target
    if (rect.top - margin - cardH >= margin) {
      const left = Math.max(margin, Math.min(vw - cardW - margin, rect.left));
      return { left, top: rect.top - margin - cardH, width: cardW };
    }
    // Fallback: bottom-right
    return { right: margin, bottom: margin, width: cardW };
  };

  const shownWaitSec = Math.max(waitElapsedSec, computeElapsedSec);

  return (
    <div
      role="region"
      aria-label="评委 3 分钟导览"
      data-tour-overlay="true"
      className="pointer-events-none fixed inset-0 z-[90]"
    >
      {/* Dimmed backdrop only when genuinely degraded to centered fallback (not while waiting for cold compute) */}
      {degradedCentered && (
        <div
          aria-hidden="true"
          className="pointer-events-auto fixed inset-0 bg-slate-950/42 backdrop-blur-[1px]"
        />
      )}

      {/* Spotlight Cutout Ring (allows seeing the highlighted area crisply) */}
      {rect && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-2xl border-2 border-teal-400 transition-all duration-200"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            boxShadow:
              "0 0 0 9999px rgba(7, 17, 24, 0.48), 0 0 0 4px rgba(45, 212, 191, 0.28), 0 12px 32px rgba(0,0,0,0.35)",
          }}
        />
      )}

      {/* Tour Card: Desktop floating card / Mobile bottom sheet */}
      <div
        data-testid="judge-tour-card"
        data-tour-state={rect ? "spotlight" : waitingForAnchor ? "waiting" : "fallback"}
        style={isDesktop ? desktopCardStyle() : undefined}
        className={
          isDesktop
            ? "pointer-events-auto fixed rounded-3xl border border-teal-300/40 bg-[#0A1922]/96 p-4 text-slate-100 shadow-2xl backdrop-blur-xl transition-all duration-200"
            : "pointer-events-auto fixed inset-x-2 bottom-2 rounded-3xl border border-teal-300/40 bg-[#0A1922]/96 p-3.5 text-slate-100 shadow-2xl backdrop-blur-xl hd-safe-bottom"
        }
      >
        {/* Top Row: Chapter Progress + Step Counter + Close */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-teal-400/20 px-2.5 py-0.5 text-[11px] font-bold text-teal-200">
              <Compass className="h-3 w-3 shrink-0" />
              <span>{step.chapter}</span>
            </span>
            <span className="font-mono text-[11px] font-semibold text-slate-400 tabular-nums">
              {stepIdx + 1} / {TOUR_STEPS.length}
            </span>
            <button type="button" aria-pressed={full} className="min-h-10 px-2 text-xs font-bold text-teal-200" onClick={()=>{setStepIdx(0);setFull(!full);}}>{full?'六步速览':'完整导览'}</button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="退出导览"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/8 text-slate-300 transition hover:bg-white/18 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 4-Chapter Jumpable Progress Strip */}
        <nav
          aria-label="导览四章跳转"
          className="mt-2.5 grid grid-cols-4 gap-1"
        >
          {CHAPTERS.map((ch, idx) => {
            const isActiveChapter = idx === chapterIndex;
            return (
              <button
                key={ch}
                type="button"
                data-tour-chapter={ch}
                aria-current={isActiveChapter ? "step" : undefined}
                onClick={() => jumpToChapter(ch)}
                className={`group min-h-[36px] rounded-xl px-1.5 py-1 text-left transition ${
                  isActiveChapter
                    ? "bg-white/10 ring-1 ring-teal-300/40"
                    : "hover:bg-white/8"
                }`}
              >
                <div
                  className={`h-1 rounded-full transition-colors ${
                    idx < chapterIndex
                      ? "bg-teal-400"
                      : isActiveChapter
                        ? "bg-amber-300"
                        : "bg-white/15 group-hover:bg-white/30"
                  }`}
                />
                <div
                  className={`mt-1 truncate text-[11px] ${
                    isActiveChapter
                      ? "font-bold text-teal-200"
                      : "text-slate-300 group-hover:text-white"
                  }`}
                >
                  {ch}
                </div>
              </button>
            );
          })}
        </nav>

        {/* Step Title & Body */}
        <h3 className="mt-3 text-sm leading-snug font-extrabold text-white sm:text-[15px]">
          {step.title}
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-200/95">
          {displayBody}
        </p>

        {/* Live Cold-Compute Waiting State */}
        {(waitingForAnchor || isBusy) && (
          <div className="mt-2.5 rounded-xl border border-teal-400/35 bg-teal-500/15 px-3 py-2 text-[11px] text-teal-100">
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-teal-300" />
                <span>正在实算示范路线…</span>
              </span>
              <span className="shrink-0 font-mono text-[11px] text-teal-200 tabular-nums">
                {computeProgress?.percent != null ? `${computeProgress.percent}%` : ""}
                {shownWaitSec > 0 ? `${computeProgress?.percent != null ? " · " : ""}${shownWaitSec}s` : ""}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-teal-200/85">
              {computeProgress?.message ?? "结果返回后将自动聚光高亮对应卡片"}
            </div>
          </div>
        )}

        {waitTimedOut && !rect && isBusy && (
          <div className="mt-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-2.5 py-1.5 text-[11px] text-amber-200">
            本次冷算耗时较长，结果仍在后台计算；可以先看讲解，完成后会自动刷新，或直接点「下一步」。
          </div>
        )}

        {missingScenarioNotice && (
          <div className="mt-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-2.5 py-1.5 text-[11px] text-amber-200">
            {missingScenarioNotice}
          </div>
        )}

        {/* Capability Badge */}
        {step.capability && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-300/35 bg-indigo-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-200">
              <Sparkles className="h-3 w-3 text-indigo-300" />
              <span>{step.capability}</span>
            </span>
          </div>
        )}

        {/* Footer Controls */}
        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={onClose}
            title={returnRoomTitle ? `退出导览并返回「${returnRoomTitle}」` : undefined}
            className="min-h-[40px] rounded-xl px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            {returnRoomTitle ? "返回我的房间" : "退出导览"}
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isFirst}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-semibold text-slate-100 transition hover:bg-white/15 disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>上一步</span>
            </button>
            <button
              ref={nextBtnRef}
              type="button"
              data-testid="tour-next-btn"
              onClick={() => {
                if (isLast) {
                  onClose();
                } else {
                  setStepIdx((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
                }
              }}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-teal-400 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 transition hover:bg-teal-300"
            >
              <span>{isLast ? "完成导览" : "下一步"}</span>
              {!isLast && <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
