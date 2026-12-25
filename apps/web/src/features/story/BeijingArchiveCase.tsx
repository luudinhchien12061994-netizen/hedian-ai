import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Database,
  Info,
  RotateCcw,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import {
  type BeijingCaseId,
} from "./beijing1Archive.ts";
import {
  BEIJING_CASE_IDS,
  BEIJING_CASE_META,
  DETOUR_CAP_OPTIONS,
  detourCapLabel,
  evaluateArchiveSensitivity,
  evaluateBeijingCaseById,
  formatMinSec,
  formatSignedDelta,
  formatSpan,
  getBeijingArchive,
  type DetourCapOption,
} from "./beijingCaseMath.ts";

interface Props {
  caseId: BeijingCaseId;
  setCaseId: (value:BeijingCaseId)=>void;
  capMinutes: DetourCapOption;
  setCapMinutes: (value:DetourCapOption)=>void;
  hasMapKey: boolean;
  mapConfigReady: boolean;
  onEnterDemo: () => void;
}

export function BeijingArchiveCase({
  caseId,setCaseId,capMinutes,setCapMinutes,
  hasMapKey,
  mapConfigReady,
  onEnterDemo,
}: Props) {
  const [manualInspectedIdx, setManualInspectedIdx] = useState<number | null>(null);

  const activeArchive = getBeijingArchive(caseId);
  const caseMeta = BEIJING_CASE_META[caseId];

  const model = useMemo(
    () => evaluateBeijingCaseById(caseId, capMinutes, manualInspectedIdx),
    [caseId, capMinutes, manualInspectedIdx],
  );

  const sensitivityRows = useMemo(
    () => DETOUR_CAP_OPTIONS.map((opt) => evaluateArchiveSensitivity(opt)),
    [],
  );
  const activeSensitivity =
    sensitivityRows.find((row) => row.capMinutes === capMinutes) ?? sensitivityRows[2];

  const {
    reference,
    inspected,
    recommended,
    feasibleCandidates,
    candidates,
    midpoint,
    modeSummary,
    capCurve,
    defaultInspectedIndex,
  } = model;

  const showOfflineBadge = mapConfigReady && !hasMapKey;
  const isManualOverride =
    manualInspectedIdx !== null && inspected.index !== defaultInspectedIndex;
  const isNegotiable = !recommended.isReference;

  const pct = (seconds: number) =>
    Math.min(100, Math.max(0, (seconds / (model.axisMaxMinutes * 60)) * 100));

  const handleSelectCase = (nextCaseId: BeijingCaseId) => {
    setCaseId(nextCaseId);
    setManualInspectedIdx(null);
  };

  const handleSelectCap = (nextCap: DetourCapOption) => {
    setCapMinutes(nextCap);
    setManualInspectedIdx(null);
  };

  return (
    <section
      id="beijing-archive-case"
      data-testid="beijing-archive-case"
      data-active-case={caseId}
      data-demo-mode={showOfflineBadge ? "offline-archive" : "archive-with-live"}
      aria-label={`北京四人组 V7 增测留档案例（当前：${caseMeta.shortLabel} ${activeArchive.id}）`}
      className="border-b border-slate-200/90 bg-white"
    >
      <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
        {/* Top Header + North/South Case Switcher */}
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#0B2B32] px-2.5 py-0.5 text-[11px] font-extrabold text-teal-200">
                <Database className="h-3 w-3 shrink-0 text-teal-300" />
                <span>V7 增测留档 · {caseMeta.roleBadge}</span>
              </span>
              <span className="rounded-full border border-teal-200/80 bg-teal-50/70 px-2.5 py-0.5 text-[11px] font-bold text-teal-900">
                {showOfflineBadge?'离线复算':'留档复算'}
              </span>
              <span
                data-testid="beijing-mode-summary"
                className="hidden rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 sm:inline"
              >
                {modeSummary.headlineText}
              </span>
            </div>

            <h2 className="mt-2 text-base leading-snug font-extrabold text-balance text-slate-900 sm:text-xl">
              {caseMeta.headline}
            </h2>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:shrink-0">
            <div
              role="group"
              aria-label="切换北京北城正例与南城反例"
              data-testid="beijing-case-switcher"
              className="grid w-full grid-cols-2 gap-1 rounded-2xl border border-teal-900/15 bg-[#E7F2F0] p-1 sm:inline-grid sm:w-auto"
            >
              {BEIJING_CASE_IDS.map((id) => {
                const meta = BEIJING_CASE_META[id];
                const active = caseId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-case-id={id}
                    aria-pressed={active}
                    onClick={() => handleSelectCase(id)}
                    className={`flex min-h-[42px] flex-col items-start justify-center rounded-xl px-3 py-1 text-left transition ${
                      active
                        ? "bg-[#0B2B32] text-white shadow-xs"
                        : "text-slate-700 hover:bg-white/70 hover:text-[#0B2B32]"
                    }`}
                  >
                    <span className="text-xs font-extrabold leading-tight">
                      {meta.shortLabel}
                    </span>
                    <span
                      className={`font-mono text-[10px] leading-tight tabular-nums ${
                        active ? "text-teal-200" : "text-slate-500"
                      }`}
                    >
                      {meta.switchSubLabel}
                    </span>
                  </button>
                );
              })}
            </div>

            {hasMapKey && (
              <button
                type="button"
                onClick={onEnterDemo}
                className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0B2B32] px-3.5 py-2 text-xs font-bold text-teal-100 transition hover:bg-teal-900"
              >
                <span>进入工作台实算</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-teal-300" />
              </button>
            )}
          </div>
        </div>

        {/* Provenance & Boundary Strip: Explicit 3-point distinction visible at a glance */}
        <div
          data-testid="beijing-provenance-strip"
          className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-snug text-slate-600 sm:rounded-lg sm:bg-teal-50 sm:px-3 sm:py-2"
        >
          <span className="hidden items-center gap-1 font-bold text-[#0B2B32] sm:inline-flex">
            <Info className="h-3.5 w-3.5 shrink-0 text-teal-700" />
            <span>来源与边界：</span>
          </span>
          <span className="hidden sm:inline">
            {caseMeta.datasetUid} · 增测 8 组，<strong className="text-slate-900">与固定评测 15 组独立区分</strong>
          </span>
          <span className="hidden text-slate-300 sm:inline">|</span>
          <span>
            以<strong className="text-slate-900">合计最短</strong>「{reference.name}」作参照（
            <strong className="text-slate-900">非群友原店</strong>）
          </span>
          <span className="hidden text-slate-300 sm:inline">|</span>
          <span>
            上限为假设，<strong className="text-slate-900">不是本人真实同意</strong>
          </span>
        </div>

        {/* Main Compact Interactive Card */}
        <div className="mt-3 border-t border-teal-900/12 pt-3 sm:pt-4">
          {/* Cap Switcher Bar */}
          <div className="flex flex-col justify-between gap-2.5 lg:flex-row lg:items-center">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0B2B32]">
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                <span>假设每人最多比参照多走：</span>
              </span>

              <div
                role="group"
                aria-label="假设每人绕行上限"
                className="grid w-full grid-cols-4 gap-1.5 sm:inline-grid sm:w-auto"
              >
                {capCurve.map((pt) => {
                  const active = capMinutes === pt.capMinutes;
                  return (
                    <button
                      key={String(pt.capMinutes)}
                      type="button"
                      data-detour-cap={
                        pt.capMinutes === null ? "unlimited" : String(pt.capMinutes)
                      }
                      aria-pressed={active}
                      onClick={() => handleSelectCap(pt.capMinutes)}
                      className={`flex min-h-[44px] flex-col items-center justify-center rounded-xl px-2 py-1 text-center transition tabular-nums sm:px-3.5 ${
                        active
                          ? "bg-[#0D3840] text-white shadow-xs ring-1 ring-teal-400/50"
                          : "border border-slate-200/90 bg-white text-slate-700 hover:border-teal-300 hover:text-[#0B2B32]"
                      }`}
                    >
                      <span className="text-xs font-extrabold leading-tight">
                        {pt.label}
                      </span>
                      <span
                        className={`mt-0.5 font-mono text-[10px] font-bold leading-tight ${
                          active ? "text-teal-200" : "text-teal-800/80"
                        }`}
                      >
                        {pt.feasibleCount}/{pt.baseFeasibleCount} 处
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                data-testid="beijing-feasible-count"
                className="inline-flex items-center gap-1 rounded-full border border-teal-300/80 bg-[#DDF7F1] px-3 py-1 font-extrabold text-[#0B2B32] tabular-nums"
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                <span>
                  假设可选：{feasibleCandidates.length} / {model.baseFeasibleCount} 处
                </span>
              </span>

              {isManualOverride && (
                <button
                  type="button"
                  onClick={() => setManualInspectedIdx(null)}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>回本档默认对比</span>
                </button>
              )}
            </div>
          </div>

          {/* Decision Conclusion Banner */}
          <div
            aria-live="polite"
            data-testid="beijing-decision-banner"
            className={`mt-2.5 rounded-2xl border px-3.5 py-2.5 ${
              isNegotiable
                ? "border-teal-800/30 bg-[#0B282F] text-slate-100"
                : "border-amber-300/85 bg-amber-50/85 text-slate-900"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold sm:text-sm">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                    isNegotiable
                      ? "bg-teal-400/20 text-teal-200"
                      : "bg-amber-200/80 text-amber-950"
                  }`}
                >
                  {isNegotiable ? "可协商" : "保留参照"}
                </span>
                <span>{model.decisionHeadline}</span>
              </div>
              <span
                className={`text-[11px] font-semibold ${
                  isNegotiable ? "text-teal-200/90" : "text-amber-900/85"
                }`}
              >
                对比：{reference.name}（参照） → #{inspected.rank} {inspected.name}
              </span>
            </div>
            <p
              className={`mt-1 text-xs leading-relaxed ${
                isNegotiable ? "text-slate-200/95" : "text-slate-700"
              }`}
            >
              {model.decisionReason}
            </p>
          </div>

          {/* 3 Separate Trade-off Cards: 最长承担者 / 全组合计净增 / 多走者合计 */}
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {/* 1. 最长承担者 */}
            <div
              data-metric="longest-bearer"
              className="rounded-2xl border border-slate-200/90 bg-white p-2.5 sm:p-3"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-slate-500">
                <span>最长承担者</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                    inspected.longestBearerChanged
                      ? "bg-amber-100 text-amber-900"
                      : "bg-teal-50 text-teal-800"
                  }`}
                >
                  {inspected.longestBearerChanged ? "承担者换人" : "同承担者"}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span
                  className={`font-mono text-sm font-black tabular-nums sm:text-base ${
                    inspected.longestDeltaSeconds < 0
                      ? "text-teal-800"
                      : inspected.longestDeltaSeconds > 0
                        ? "text-rose-700"
                        : "text-slate-800"
                  }`}
                >
                  {formatSignedDelta(inspected.longestDeltaSeconds)}
                </span>
                <span className="font-mono text-[11px] font-bold text-slate-600 tabular-nums">
                  {formatMinSec(reference.longestSeconds)} →{" "}
                  {formatMinSec(inspected.longestSeconds)}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600">
                {reference.longestMemberStation}({reference.longestMemberModeShort}) →{" "}
                <strong className="font-bold text-slate-800">
                  {inspected.longestMemberStation}({inspected.longestMemberModeShort})
                </strong>
              </div>
            </div>

            {/* 2. 全组合计净增 */}
            <div
              data-metric="net-total-delta"
              className="rounded-2xl border border-slate-200/90 bg-white p-2.5 sm:p-3"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-slate-500">
                <span>全组合计净增</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  省时与多走相抵
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span
                  className={`font-mono text-sm font-black tabular-nums sm:text-base ${
                    inspected.totalDeltaSeconds > 0
                      ? "text-slate-900"
                      : "text-teal-800"
                  }`}
                >
                  {formatSignedDelta(inspected.totalDeltaSeconds)}
                </span>
                <span className="font-mono text-[11px] font-bold text-slate-600 tabular-nums">
                  {formatMinSec(reference.totalSeconds)} →{" "}
                  {formatMinSec(inspected.totalSeconds)}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600">
                {inspected.timeSaversCount > 0
                  ? `已抵消 ${inspected.timeSaversCount} 人省下的 ${formatSpan(inspected.timeSaversTotalSeconds)}`
                  : "4 人总耗时与参照持平"}
              </div>
            </div>

            {/* 3. 多走者合计 */}
            <div
              data-metric="extra-walkers-total"
              className="rounded-2xl border border-slate-200/90 bg-white p-2.5 sm:p-3"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-slate-500">
                <span>多走者合计</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                    inspected.withinCap
                      ? "bg-[#DDF7F1] text-[#0B2B32]"
                      : "bg-rose-50 text-rose-700"
                  }`}
                >
                  {inspected.withinCap
                    ? "符合假设上限"
                    : `${inspected.overCapCount} 人超限`}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-mono text-sm font-black text-slate-900 tabular-nums sm:text-base">
                  {inspected.extraWalkersCount > 0
                    ? `多 ${formatSpan(inspected.extraWalkersTotalSeconds)}`
                    : "0 秒（无人多走）"}
                </span>
                <span className="text-[11px] font-bold text-slate-600">
                  {inspected.extraWalkersCount > 0
                    ? `${inspected.extraWalkersCount} 人承担增加`
                    : "即合计最短参照"}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600 tabular-nums">
                {inspected.maxPersonalExtraSeconds > 0
                  ? `单人最多：${inspected.maxPersonalExtraMemberStation}(${inspected.maxPersonalExtraModeShort}) +${formatSpan(inspected.maxPersonalExtraSeconds)}`
                  : "无人额外绕行（不与省时相抵）"}
              </div>
            </div>
          </div>

          {/* Mobile-Clear 4-Member Quick Glance Chips (2x2 on mobile, 4-col on desktop) */}
          <div
            aria-label="四人各自增减快览"
            className="mt-2.5 grid grid-cols-2 gap-1.5 lg:grid-cols-4"
          >
            {inspected.memberRows.map((row) => (
              <div
                key={row.station}
                data-quick-member={row.station}
                className="flex flex-col justify-between rounded-xl border border-slate-200/85 bg-white px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-extrabold text-slate-900">
                    {row.station}
                  </span>
                  <span className="shrink-0 text-[10px] font-semibold text-slate-500">
                    {row.modeShort}
                    {row.isCandidateLongest ? " · 最久" : ""}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-1">
                  <span
                    className={`font-mono text-[11px] font-extrabold tabular-nums ${
                      row.deltaSeconds < 0
                        ? "text-teal-800"
                        : row.deltaSeconds > 0
                          ? "text-slate-900"
                          : "text-slate-500"
                    }`}
                  >
                    {formatSignedDelta(row.deltaSeconds)}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      !row.withinCap
                        ? "bg-rose-50 text-rose-700"
                        : row.deltaSeconds < 0
                          ? "bg-[#DDF7F1] text-[#0B2B32]"
                          : capMinutes === null && row.deltaSeconds > 0
                            ? "bg-amber-50 text-amber-900"
                            : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {!row.withinCap
                      ? `超 ${formatSpan(row.overCapSeconds)}`
                      : row.deltaSeconds < 0
                        ? "省时"
                        : capMinutes === null && row.deltaSeconds > 0
                          ? "待确认"
                          : "≤上限"}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Collapsible Drawer 1: Per-member full bars + 6 candidates switcher + midpoint */}
          <details
            data-testid="beijing-detail-drawer"
            className="group mt-2.5 rounded-2xl border border-slate-200/90 bg-white"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-extrabold text-[#0B2B32] select-none">
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                <span>展开逐人前后耗时条与全部 6 处候选切换</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <span className="hidden sm:inline">
                  正在对比 #{inspected.rank} {inspected.name}
                </span>
                <span className="rounded-full bg-teal-50 px-2 py-0.5 font-mono text-[10px] font-bold text-teal-900 tabular-nums">
                  {feasibleCandidates.length}/{model.baseFeasibleCount} 达标
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
              </span>
            </summary>

            <div className="border-t border-slate-100 px-3.5 pt-3 pb-3.5">
              {/* 6-Candidate Interactive Grid */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-600">
                  <span className="font-extrabold text-slate-800">
                    本轮 6 处存档候选（点击任一地点切换对比）
                  </span>
                  <span className="tabular-nums">
                    假设上限 {detourCapLabel(capMinutes)} · 通过 {feasibleCandidates.length} 处
                  </span>
                </div>

                <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {candidates.map((cand) => {
                    const selected = cand.index === inspected.index;
                    const isRecommended = cand.index === recommended.index;
                    return (
                      <button
                        key={cand.name}
                        type="button"
                        data-candidate-rank={cand.rank}
                        data-candidate-feasible={cand.withinCap ? "true" : "false"}
                        aria-pressed={selected}
                        onClick={() => setManualInspectedIdx(cand.index)}
                        className={`flex min-h-[58px] flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                          selected
                            ? "border-[#0D3840] bg-[#F2FAF8] ring-2 ring-teal-500/25"
                            : cand.withinCap
                              ? "border-teal-200/90 bg-white hover:border-teal-500"
                              : "border-slate-200/80 bg-slate-50/60 opacity-90 hover:opacity-100"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="min-w-0">
                            <span className="font-mono text-[11px] font-black text-slate-500">
                              #{cand.rank}{" "}
                            </span>
                            <span className="text-xs font-extrabold text-slate-900">
                              {cand.name}
                            </span>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold whitespace-nowrap ${
                              isRecommended
                                ? "bg-[#0B2B32] text-teal-200"
                                : cand.withinCap
                                  ? "bg-[#DDF7F1] text-[#0B2B32]"
                                  : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {isRecommended
                              ? "本档首选"
                              : cand.withinCap
                                ? "符合上限"
                                : `${cand.overCapCount} 人超限`}
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 font-mono text-[11px] text-slate-600 tabular-nums">
                          <span>最长 {formatMinSec(cand.longestSeconds)}</span>
                          <span>多走共 +{formatSpan(cand.extraWalkersTotalSeconds)}</span>
                          {cand.isReference ? (
                            <span className="font-sans text-[10px] font-bold text-teal-800">
                              合计最短参照
                            </span>
                          ) : cand.withinCap ? (
                            <span className="inline-flex items-center gap-0.5 font-sans text-[10px] font-bold text-teal-800">
                              <CheckCircle2 className="h-3 w-3" />
                              入围
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 font-sans text-[10px] font-bold text-rose-700">
                              <AlertTriangle className="h-3 w-3" />
                              单人+{formatSpan(cand.maxPersonalExtraSeconds)}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Per-Member Dual-Marker Visual Bars */}
              <div className="mt-3.5 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span className="font-extrabold text-slate-800">
                    逐人路线耗时：{reference.name}（● 参照） → {inspected.name}（◆ 对比）
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block h-2.5 w-2.5 rounded-full bg-teal-700" />
                      <span>合计最短参照</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block h-2.5 w-2.5 rotate-45 bg-amber-500" />
                      <span>对比候选</span>
                    </span>
                  </div>
                </div>

                <div
                  role="list"
                  aria-label="北京四人组逐人用时与绕行变化"
                  className="mt-2 divide-y divide-slate-100"
                >
                  {inspected.memberRows.map((row) => {
                    const refPos = pct(row.refSeconds);
                    const candPos = pct(row.candidateSeconds);
                    const segLeft = Math.min(refPos, candPos);
                    const segWidth = Math.abs(candPos - refPos);

                    return (
                      <div
                        key={row.station}
                        role="listitem"
                        data-member-station={row.station}
                        className="py-2 first:pt-1 last:pb-0.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-extrabold text-slate-900">
                              {row.station}
                            </span>
                            <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                              {row.modeLabel} · 总上限 {row.limitMinutes} 分
                            </span>
                            {row.isRefLongest && (
                              <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-900">
                                参照最久
                              </span>
                            )}
                            {row.isCandidateLongest && (
                              <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                对比最久
                              </span>
                            )}
                          </div>

                          <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                            {formatMinSec(row.refSeconds)} →{" "}
                            {formatMinSec(row.candidateSeconds)}（
                            {formatSignedDelta(row.deltaSeconds)}）
                          </span>
                        </div>

                        <div
                          aria-hidden="true"
                          className="relative mt-1.5 h-3.5 rounded-full bg-slate-100"
                        >
                          <div
                            className={`absolute top-1.25 h-1 rounded-full ${
                              !row.withinCap
                                ? "bg-rose-400"
                                : row.deltaSeconds <= 0
                                  ? "bg-teal-400"
                                  : "bg-amber-400"
                            }`}
                            style={{
                              left: `${segLeft}%`,
                              width: `${Math.max(segWidth, 0.8)}%`,
                            }}
                          />
                          <span
                            className="absolute top-0.5 h-2.5 w-2.5 -translate-x-1/2 rounded-full border-2 border-white bg-teal-700"
                            style={{ left: `${refPos}%` }}
                          />
                          <span
                            className={`absolute top-0.5 h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-2 border-white ${
                              !row.withinCap ? "bg-rose-600" : "bg-amber-500"
                            }`}
                            style={{ left: `${candPos}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-2.5 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600 tabular-nums">
                  几何直线中点坐标对照（非实体门店）：最长{" "}
                  <strong className="text-slate-800">
                    {formatMinSec(midpoint.longestSeconds)}
                  </strong>
                  （{midpoint.longestMemberStation}） · 4 人总时{" "}
                  <strong className="text-slate-800">
                    {formatMinSec(midpoint.totalSeconds)}
                  </strong>{" "}
                  · 预约出发 {activeArchive.dateTime.slice(0,16).replace('T',' ')}（北京时间，千舆 {activeArchive.qianyuCredits} 积分）
                </div>
              </div>
            </div>
          </details>

          {/* Collapsible Drawer 2: Provenance boundaries & V7 8-group sensitivity */}
          <details
            data-testid="beijing-methodology-drawer"
            className="group mt-2 rounded-2xl border border-slate-200/90 bg-white"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-extrabold text-[#0B2B32] select-none">
              <span className="inline-flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                <span>展开数据口径说明与 V7 增测 8 组敏感度复算</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <span className="hidden sm:inline">
                  当前档 {activeSensitivity.changedFromV7Top1Count}/
                  {activeSensitivity.totalGroups} 组改选
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                  非固定 15 组
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
              </span>
            </summary>

            <div className="space-y-2.5 border-t border-slate-100 px-3.5 pt-3 pb-3.5 text-[11px] leading-relaxed text-slate-600">
              <ul className="space-y-1.5">
                <li>
                  <strong className="text-slate-800">与固定 15 组评测区分：</strong>
                  本组件北城（<code className="font-mono">v7-trials:beijing</code>）与南城（
                  <code className="font-mono">v7-trials:beijing-1</code>）均取自 V7 增测 8 组留档（34 人次 / 43 处可行），与主评测面板的固定 5 城 15 组（54 人次）分属两套独立样本，同名编号亦不混并统计。
                </li>
                <li>
                  <strong className="text-slate-800">合计最短参照（非群友原店）：</strong>
                  V7 增测未录入群友原提议门店，故统一取同批候选中全员总耗时最短处作比较参照；正式组局工作台若无原店基线，不会伪造原店绕行许可。
                </li>
                <li>
                  <strong className="text-slate-800">假设试算（非本人真实同意）：</strong>
                  页面 5 / 8 / 10 分钟与不限四档仅用于演示规则边界，不代表参与者本人已回复同意；真实成局须由受影响成员独立确认。
                </li>
              </ul>

              <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full min-w-[420px] text-left text-[11px] tabular-nums">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-2.5 py-1.5 font-semibold">
                        V7 增测 8 组假设个人上限
                      </th>
                      <th className="px-2.5 py-1.5 font-semibold">较 #1 改选组数</th>
                      <th className="px-2.5 py-1.5 font-semibold">比合计最短最长均少</th>
                      <th className="px-2.5 py-1.5 font-semibold">全组合计均净增</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sensitivityRows.map((row) => {
                      const active = row.capMinutes === capMinutes;
                      return (
                        <tr
                          key={String(row.capMinutes)}
                          className={
                            active ? "bg-[#EAF7F4] font-bold text-[#0B2B32]" : "bg-white"
                          }
                        >
                          <td className="px-2.5 py-1.5">
                            {detourCapLabel(row.capMinutes)}
                            {active ? "（当前）" : ""}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono">
                            {row.changedFromV7Top1Count}/{row.totalGroups}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono">
                            {row.meanLongestSavedMinutes.toFixed(2)} 分
                          </td>
                          <td className="px-2.5 py-1.5 font-mono">
                            +{row.meanTotalExtraMinutes.toFixed(2)} 分
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        </div>
      </div>
    </section>
  );
}
