import type { TravelMode } from "@hedian/contracts";
import {
  BEIJING_ARCHIVES,
  BEIJING_NORTH_ARCHIVE,
  BEIJING1_ARCHIVE,
  DEFAULT_BEIJING_CASE_ID,
  V7_TRIALS_ARCHIVE,
  type ArchivedMember,
  type ArchivedTrialGroup,
  type Beijing1Archive,
  type BeijingArchive,
  type BeijingCaseId,
} from "./beijing1Archive.ts";

export const DETOUR_CAP_OPTIONS = [5, 8, 10, null] as const;
export type DetourCapOption = (typeof DETOUR_CAP_OPTIONS)[number];

export const BEIJING_CASE_IDS: readonly BeijingCaseId[] = ["beijing", "beijing-1"];

const CANONICAL_MODE_ORDER: readonly TravelMode[] = [
  "transit",
  "driving",
  "bicycling",
  "walking",
];

export const ARCHIVE_MODE_LABELS: Record<TravelMode, string> = {
  transit: "公共交通",
  driving: "驾车",
  bicycling: "骑行",
  walking: "步行",
};

export const ARCHIVE_MODE_SHORT: Record<TravelMode, string> = {
  transit: "公交",
  driving: "驾车",
  bicycling: "骑行",
  walking: "步行",
};

export interface BeijingCaseMeta {
  readonly id: BeijingCaseId;
  readonly datasetUid: string;
  readonly shortLabel: string;
  readonly switchSubLabel: string;
  readonly roleBadge: string;
  readonly polarity: "positive" | "counterexample";
  readonly headline: string;
}

export const BEIJING_CASE_META: Record<BeijingCaseId, BeijingCaseMeta> = {
  beijing: {
    id: "beijing",
    datasetUid: "v7-trials:beijing",
    shortLabel: "北城正例",
    switchSubLabel: "望京 · 国贸",
    roleBadge: "北京北城",
    polarity: "positive",
    headline: "让国贸的朋友少走近 10 分钟，其他人要多走多久？",
  },
  "beijing-1": {
    id: "beijing-1",
    datasetUid: "v7-trials:beijing-1",
    shortLabel: "南城反例",
    switchSubLabel: "六里桥 · 天宫院",
    roleBadge: "北京南城",
    polarity: "counterexample",
    headline: "最长行程缩短了，六里桥的朋友却要多骑近半小时。",
  },
};

export function getBeijingArchive(
  caseId: BeijingCaseId = DEFAULT_BEIJING_CASE_ID,
): BeijingArchive {
  return BEIJING_ARCHIVES[caseId] ?? BEIJING_NORTH_ARCHIVE;
}

export interface ModeCountItem {
  mode: TravelMode;
  label: string;
  short: string;
  count: number;
}

export interface MemberModeSummary {
  memberCount: number;
  distinctModeCount: number;
  items: ModeCountItem[];
  breakdownText: string;
  headlineText: string;
}

/**
 * Summarizes actual member travel modes from archived records so copy never
 * misstates "4 人 4 种交通" when 2 members share transit.
 */
export function summarizeMemberModes(
  members: readonly ArchivedMember[],
): MemberModeSummary {
  const counts = new Map<TravelMode, number>();
  for (const m of members) {
    counts.set(m.mode, (counts.get(m.mode) ?? 0) + 1);
  }
  const items: ModeCountItem[] = [];
  for (const mode of CANONICAL_MODE_ORDER) {
    const count = counts.get(mode) ?? 0;
    if (count > 0) {
      items.push({
        mode,
        label: ARCHIVE_MODE_LABELS[mode],
        short: ARCHIVE_MODE_SHORT[mode],
        count,
      });
    }
  }
  const breakdownText = items.map((item) => `${item.count} ${item.short}`).join(" / ");
  return {
    memberCount: members.length,
    distinctModeCount: items.length,
    items,
    breakdownText,
    headlineText: `${members.length} 人 ${items.length} 种交通（${breakdownText}）`,
  };
}

export function sumSeconds(values: readonly number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}

export function maxIndex(values: readonly number[]): number {
  let bestIdx = 0;
  for (let i = 1; i < values.length; i++) {
    if (values[i] > values[bestIdx]) bestIdx = i;
  }
  return bestIdx;
}

/** Exact archive formatting matching V8/V9 plan table (e.g. 4235 -> "70 分 35 秒"). */
export function formatMinSec(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins} 分 ${String(rem).padStart(2, "0")} 秒`;
}

/** Span formatting: under 1 minute prints "53 秒", otherwise "X 分 YY 秒". */
export function formatSpan(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s === 0) return "0 秒";
  if (s < 60) return `${s} 秒`;
  return formatMinSec(s);
}

/** Signed delta formatting (e.g. -1036 -> "少 17 分 16 秒", +1790 -> "多 29 分 50 秒"). */
export function formatSignedDelta(deltaSeconds: number): string {
  const d = Math.round(deltaSeconds);
  if (d === 0) return "持平";
  return d > 0 ? `多 ${formatSpan(d)}` : `少 ${formatSpan(Math.abs(d))}`;
}

export function detourCapLabel(cap: DetourCapOption): string {
  return cap === null ? "不限" : `${cap} 分钟`;
}

export interface EvaluatedMemberRow {
  index: number;
  station: string;
  mode: TravelMode;
  modeLabel: string;
  modeShort: string;
  limitMinutes: number;
  refSeconds: number;
  candidateSeconds: number;
  deltaSeconds: number;
  overCapSeconds: number;
  withinCap: boolean;
  withinHardLimit: boolean;
  isRefLongest: boolean;
  isCandidateLongest: boolean;
}

export interface EvaluatedCandidate {
  index: number;
  rank: number;
  name: string;
  seconds: readonly number[];
  isReference: boolean;
  isV7Top1: boolean;
  longestSeconds: number;
  longestMemberIndex: number;
  longestMemberStation: string;
  longestMemberMode: TravelMode;
  longestMemberModeShort: string;
  totalSeconds: number;
  longestDeltaSeconds: number;
  longestBearerChanged: boolean;
  totalDeltaSeconds: number;
  extraWalkers: EvaluatedMemberRow[];
  extraWalkersCount: number;
  extraWalkersTotalSeconds: number;
  timeSavers: EvaluatedMemberRow[];
  timeSaversCount: number;
  timeSaversTotalSeconds: number;
  maxPersonalExtraSeconds: number;
  maxPersonalExtraMemberStation: string;
  maxPersonalExtraModeShort: string;
  memberRows: EvaluatedMemberRow[];
  overCapMembers: EvaluatedMemberRow[];
  overCapCount: number;
  withinCap: boolean;
}

export interface MidpointSummary {
  seconds: readonly number[];
  longestSeconds: number;
  longestMemberStation: string;
  totalSeconds: number;
}

export interface CapCurvePoint {
  capMinutes: DetourCapOption;
  label: string;
  feasibleCount: number;
  baseFeasibleCount: number;
  recommendedIndex: number;
  recommendedName: string;
  isReferenceOnly: boolean;
}

export interface BeijingCaseEvaluation {
  caseId: string;
  datasetUid: string;
  capMinutes: DetourCapOption;
  capSeconds: number | null;
  checkedCount: number;
  baseFeasibleCount: number;
  modeSummary: MemberModeSummary;
  capCurve: CapCurvePoint[];
  defaultInspectedIndex: number;
  reference: EvaluatedCandidate;
  v7Top1: EvaluatedCandidate;
  inspected: EvaluatedCandidate;
  recommended: EvaluatedCandidate;
  candidates: EvaluatedCandidate[];
  feasibleCandidates: EvaluatedCandidate[];
  midpoint: MidpointSummary;
  decisionHeadline: string;
  decisionReason: string;
  axisMaxMinutes: number;
}

export function findMinTotalIndex(
  ranked: ReadonlyArray<{ seconds: readonly number[] }>,
): number {
  let bestIdx = 0;
  let bestTotal = Infinity;
  for (let i = 0; i < ranked.length; i++) {
    const total = sumSeconds(ranked[i].seconds);
    if (total < bestTotal) {
      bestTotal = total;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function evaluateBeijingCapCurve(
  trial: BeijingArchive = BEIJING_NORTH_ARCHIVE,
): CapCurvePoint[] {
  const refIdx = findMinTotalIndex(trial.ranked);
  const refSeconds = trial.ranked[refIdx].seconds;

  return DETOUR_CAP_OPTIONS.map((opt) => {
    const capSec = opt === null ? null : opt * 60;
    const passingIndices: number[] = [];
    for (let idx = 0; idx < trial.ranked.length; idx++) {
      const within = trial.ranked[idx].seconds.every((sec, mIdx) =>
        capSec === null ? true : sec - refSeconds[mIdx] <= capSec,
      );
      if (within) passingIndices.push(idx);
    }
    const recIdx = passingIndices[0] ?? refIdx;
    return {
      capMinutes: opt,
      label: detourCapLabel(opt),
      feasibleCount: passingIndices.length,
      baseFeasibleCount: trial.feasible,
      recommendedIndex: recIdx,
      recommendedName: trial.ranked[recIdx].name,
      isReferenceOnly: recIdx === refIdx,
    };
  });
}

export function evaluateBeijingCase(
  capMinutes: DetourCapOption,
  inspectedIndex = 0,
  trial: Beijing1Archive = BEIJING1_ARCHIVE,
): BeijingCaseEvaluation {
  const capSeconds = capMinutes === null ? null : capMinutes * 60;
  const refIdx = findMinTotalIndex(trial.ranked);
  const refRaw = trial.ranked[refIdx];
  const refLongestIdx = maxIndex(refRaw.seconds);
  const refLongestSeconds = refRaw.seconds[refLongestIdx];
  const refTotalSeconds = sumSeconds(refRaw.seconds);

  const candidates: EvaluatedCandidate[] = trial.ranked.map((cand, idx) => {
    const candLongestIdx = maxIndex(cand.seconds);
    const longestSeconds = cand.seconds[candLongestIdx];
    const totalSeconds = sumSeconds(cand.seconds);

    const memberRows: EvaluatedMemberRow[] = trial.members.map((m, mIdx) => {
      const refSeconds = refRaw.seconds[mIdx];
      const candidateSeconds = cand.seconds[mIdx];
      const deltaSeconds = candidateSeconds - refSeconds;
      const overCapSeconds =
        capSeconds === null ? 0 : Math.max(0, deltaSeconds - capSeconds);
      return {
        index: mIdx,
        station: m.station,
        mode: m.mode,
        modeLabel: ARCHIVE_MODE_LABELS[m.mode],
        modeShort: ARCHIVE_MODE_SHORT[m.mode],
        limitMinutes: m.limit,
        refSeconds,
        candidateSeconds,
        deltaSeconds,
        overCapSeconds,
        withinCap: overCapSeconds === 0,
        withinHardLimit: candidateSeconds <= m.limit * 60,
        isRefLongest: mIdx === refLongestIdx,
        isCandidateLongest: mIdx === candLongestIdx,
      };
    });

    const overCapMembers = memberRows.filter((r) => !r.withinCap);
    const extraWalkers = memberRows.filter((r) => r.deltaSeconds > 0);
    const extraWalkersTotalSeconds = extraWalkers.reduce(
      (acc, r) => acc + r.deltaSeconds,
      0,
    );
    const timeSavers = memberRows.filter((r) => r.deltaSeconds < 0);
    const timeSaversTotalSeconds = timeSavers.reduce(
      (acc, r) => acc + Math.abs(r.deltaSeconds),
      0,
    );

    let maxExtraRow = memberRows[0];
    for (let i = 1; i < memberRows.length; i++) {
      if (memberRows[i].deltaSeconds > maxExtraRow.deltaSeconds) {
        maxExtraRow = memberRows[i];
      }
    }

    const longestMember = trial.members[candLongestIdx];
    return {
      index: idx,
      rank: idx + 1,
      name: cand.name,
      seconds: cand.seconds,
      isReference: idx === refIdx,
      isV7Top1: idx === 0,
      longestSeconds,
      longestMemberIndex: candLongestIdx,
      longestMemberStation: longestMember.station,
      longestMemberMode: longestMember.mode,
      longestMemberModeShort: ARCHIVE_MODE_SHORT[longestMember.mode],
      totalSeconds,
      longestDeltaSeconds: longestSeconds - refLongestSeconds,
      longestBearerChanged: candLongestIdx !== refLongestIdx,
      totalDeltaSeconds: totalSeconds - refTotalSeconds,
      extraWalkers,
      extraWalkersCount: extraWalkers.length,
      extraWalkersTotalSeconds,
      timeSavers,
      timeSaversCount: timeSavers.length,
      timeSaversTotalSeconds,
      maxPersonalExtraSeconds: Math.max(0, maxExtraRow.deltaSeconds),
      maxPersonalExtraMemberStation: maxExtraRow.station,
      maxPersonalExtraModeShort: maxExtraRow.modeShort,
      memberRows,
      overCapMembers,
      overCapCount: overCapMembers.length,
      withinCap: overCapMembers.length === 0,
    };
  });

  const reference = candidates[refIdx];
  const v7Top1 = candidates[0];
  const feasibleCandidates = candidates.filter((c) => c.withinCap);
  const recommended = feasibleCandidates[0] ?? reference;
  const defaultInspectedIndex = recommended.isReference ? 0 : recommended.index;
  const safeInspectedIdx =
    inspectedIndex >= 0 && inspectedIndex < candidates.length ? inspectedIndex : 0;
  const inspected = candidates[safeInspectedIdx];

  const midLongestIdx = maxIndex(trial.midpoint);
  const midpoint: MidpointSummary = {
    seconds: trial.midpoint,
    longestSeconds: trial.midpoint[midLongestIdx],
    longestMemberStation: trial.members[midLongestIdx]?.station ?? "",
    totalSeconds: sumSeconds(trial.midpoint),
  };

  let decisionHeadline: string;
  let decisionReason: string;
  if (recommended.isReference) {
    decisionHeadline = `假设上限 ${detourCapLabel(capMinutes)}：建议保留合计最短参照「${reference.name}」`;
    const overDetail = v7Top1.overCapMembers
      .map((m) => `${m.station}超 ${formatSpan(m.overCapSeconds)}`)
      .join("、");
    decisionReason = `其余 ${candidates.length - 1} 处候选均有人超出 ${detourCapLabel(capMinutes)}假设个人上限；其中 #1「${v7Top1.name}」有 ${v7Top1.overCapCount} 人超限（${overDetail}）。`;
  } else if (capMinutes === null) {
    decisionHeadline = `假设不设额外个人上限：「${recommended.name}」等 ${feasibleCandidates.length}/${trial.feasible} 处在总上限内`;
    decisionReason = `较合计最短参照最长少 ${formatSpan(Math.abs(recommended.longestDeltaSeconds))}、合计净增 ${formatSpan(recommended.totalDeltaSeconds)}，但 ${recommended.extraWalkersCount} 人共多走 ${formatSpan(recommended.extraWalkersTotalSeconds)}（${recommended.maxPersonalExtraMemberStation}最多 +${formatSpan(recommended.maxPersonalExtraSeconds)}），不代表本人真实同意。`;
  } else if (recommended.index !== 0) {
    decisionHeadline = `假设上限 ${detourCapLabel(capMinutes)}：筛除 #1 后，「${recommended.name}」等 ${feasibleCandidates.length}/${trial.feasible} 处入围`;
    decisionReason = `首选「${v7Top1.name}」被排除，${v7Top1.overCapMembers.map(m=>`${m.station}超 ${formatSpan(m.overCapSeconds)}`).join('、')}。换到下一家，个人最多多走 ${formatSpan(recommended.maxPersonalExtraSeconds)}。`;
  } else {
    decisionHeadline = `假设上限 ${detourCapLabel(capMinutes)}：「${recommended.name}」等 ${feasibleCandidates.length}/${trial.feasible} 处进入可协商范围`;
    decisionReason = `全员个人增量均 ≤ ${detourCapLabel(capMinutes)}（最多 ${recommended.maxPersonalExtraMemberStation} +${formatSpan(recommended.maxPersonalExtraSeconds)}）：最长少 ${formatSpan(Math.abs(recommended.longestDeltaSeconds))}，合计净增 ${formatSpan(recommended.totalDeltaSeconds)}，多走者共多走 ${formatSpan(recommended.extraWalkersTotalSeconds)}（仅作试算假设，非本人真实同意）。`;
  }

  const maxMemberLimit = Math.max(...trial.members.map((m) => m.limit), 80);
  const axisMaxMinutes = Math.ceil(maxMemberLimit / 10) * 10;

  return {
    caseId: trial.id,
    datasetUid: `v7-trials:${trial.id}`,
    capMinutes,
    capSeconds,
    checkedCount: trial.checked,
    baseFeasibleCount: trial.feasible,
    modeSummary: summarizeMemberModes(trial.members),
    capCurve: evaluateBeijingCapCurve(trial),
    defaultInspectedIndex,
    reference,
    v7Top1,
    inspected,
    recommended,
    candidates,
    feasibleCandidates,
    midpoint,
    decisionHeadline,
    decisionReason,
    axisMaxMinutes,
  };
}

/**
 * Evaluates either Beijing case ("beijing" default North positive case, or
 * "beijing-1" South restraint counterexample). When manualInspectedIndex is null,
 * inspects the active cap's recommended candidate (or #1 V7 Top-1 when restrained
 * to the reference so the blocked conflict remains visible).
 */
export function evaluateBeijingCaseById(
  caseId: BeijingCaseId = DEFAULT_BEIJING_CASE_ID,
  capMinutes: DetourCapOption = 10,
  manualInspectedIndex: number | null = null,
): BeijingCaseEvaluation {
  const archive = getBeijingArchive(caseId);
  const initial = evaluateBeijingCase(capMinutes, 0, archive);
  const targetIdx =
    manualInspectedIndex !== null ? manualInspectedIndex : initial.defaultInspectedIndex;
  return targetIdx === 0 ? initial : evaluateBeijingCase(capMinutes, targetIdx, archive);
}

export interface ArchiveSensitivitySummary {
  capMinutes: DetourCapOption;
  totalGroups: number;
  totalMembers: number;
  totalFeasible: number;
  changedFromV7Top1Count: number;
  meanLongestSavedMinutes: number;
  meanTotalExtraMinutes: number;
}

/**
 * Recomputes the V8 plan 8-group archive sensitivity row directly from archived trial seconds:
 * Each group uses its minimum-total feasible candidate as reference, keeps candidates whose
 * per-member extra seconds <= cap, and picks the first in V7 rank order.
 */
export function evaluateArchiveSensitivity(
  capMinutes: DetourCapOption,
  trials: readonly ArchivedTrialGroup[] = V7_TRIALS_ARCHIVE,
): ArchiveSensitivitySummary {
  const capSeconds = capMinutes === null ? null : capMinutes * 60;
  let changedFromV7Top1Count = 0;
  let sumLongestSavedSec = 0;
  let sumTotalExtraSec = 0;
  let totalMembers = 0;
  let totalFeasible = 0;

  for (const group of trials) {
    totalMembers += group.memberCount;
    totalFeasible += group.feasible;
    const refIdx = findMinTotalIndex(group.ranked);
    const ref = group.ranked[refIdx];
    const refLongest = Math.max(...ref.seconds);
    const refTotal = sumSeconds(ref.seconds);

    const chosenIdx = group.ranked.findIndex((cand) =>
      cand.seconds.every((sec, i) =>
        capSeconds === null ? true : sec - ref.seconds[i] <= capSeconds,
      ),
    );
    const picked = group.ranked[chosenIdx >= 0 ? chosenIdx : refIdx];
    if (picked.name !== group.ranked[0].name) {
      changedFromV7Top1Count += 1;
    }
    sumLongestSavedSec += refLongest - Math.max(...picked.seconds);
    sumTotalExtraSec += sumSeconds(picked.seconds) - refTotal;
  }

  const groupCount = trials.length || 1;
  return {
    capMinutes,
    totalGroups: trials.length,
    totalMembers,
    totalFeasible,
    changedFromV7Top1Count,
    meanLongestSavedMinutes: sumLongestSavedSec / 60 / groupCount,
    meanTotalExtraMinutes: sumTotalExtraSec / 60 / groupCount,
  };
}

export function hasLiveMapKey(
  cfg: { amapConfigured?: boolean | null; jsKey?: string | null } | null | undefined,
): boolean {
  return Boolean(cfg?.amapConfigured);
}

export function firstStepIndexOfChapter<Ch extends string>(
  steps: ReadonlyArray<{ chapter: Ch }>,
  chapter: Ch,
): number {
  const idx = steps.findIndex((s) => s.chapter === chapter);
  return idx >= 0 ? idx : 0;
}
