import { useEffect, useState } from "react";
import { HeartHandshake } from "lucide-react";
import { api } from "../../lib/api";
import {formatMinSec} from './beijingCaseMath';

/**
 * Care Evaluation Evidence Section (WP11 / B6).
 * Reads GET /api/v1/evaluation/care; if the endpoint does not exist (404) or returns empty data,
 * renders nothing (zero placeholder numbers, zero fabricated claims).
 * Matches CareEvaluationSchema from @hedian/contracts (gracefully tolerating missing/optional fields).
 */

interface CareWinnerLike {
  candidateId?: string;
  name?: string;
  elderTransfers?: number | null;
  elderJourneyMinutes?: number | null;
  elderCandidateSideWalkingMinutes?: number | null;
  otherMembersMinutes?: number | null;
}

interface CareGroupLike {
  id?: string;
  city?: string;
  status?: string;
  reason?: string | null;
  withCare?: CareWinnerLike | null;
  withoutCare?: CareWinnerLike | null;
  changedWinner?: boolean | null;
  elderTransfersDelta?: number | null;
  elderCandidateSideWalkingDeltaMinutes?: number | null;
  otherMembersDeltaMinutes?: number | null;
}

interface CareRuleLike {
  label?: string;
  maxWalk?: number;
  maxTransfers?: number;
}

interface CareSummaryNormalized {
  method: string | null;
  careRule: CareRuleLike | null;
  groupCount: number;
  pairedGroups: number;
  changedWinnerGroups: number;
  unchangedWinnerGroups: number;
  noFeasibleCareGroups: number;
  meanElderTransfersChange: number | null;
  meanElderCandidateSideWalkingChangeMinutes: number | null;
  meanOtherMembersDeltaMinutes: number | null;
  elderTransferBeforeMean: number | null;
  elderTransferAfterMean: number | null;
  transferPairedCount: number;
  elderWalkBeforeMean: number | null;
  elderWalkAfterMean: number | null;
  walkPairedCount: number;
  amapCalls: number | null;
  qianyuCredits: number | null;
  rows: Array<{
    label: string;
    status: string;
    changed: boolean | null;
    withCareName: string | null;
    withoutCareName: string | null;
    transferBefore: number | null;
    transferAfter: number | null;
    walkBefore: number | null;
    walkAfter: number | null;
    journeyBefore: number | null;
    journeyAfter: number | null;
    otherDelta: number | null;
  }>;
}

const shortCity = (city: string) => city.replace(/市$/, "");
const numOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const mean = (xs: number[]): number | null =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

function normalizeCareEvaluation(raw: unknown): CareSummaryNormalized | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const rawGroups = Array.isArray(obj.groups) ? (obj.groups as CareGroupLike[]) : [];
  if (rawGroups.length === 0) return null;

  const summaryObj =
    obj.summary && typeof obj.summary === "object"
      ? (obj.summary as Record<string, unknown>)
      : null;

  const careRule =
    obj.careRule && typeof obj.careRule === "object"
      ? (obj.careRule as CareRuleLike)
      : null;

  let pairedGroups = 0;
  let changedWinnerGroups = 0;
  let unchangedWinnerGroups = 0;
  let noFeasibleCareGroups = 0;

  const tBeforeList: number[] = [];
  const tAfterList: number[] = [];
  const tDeltaList: number[] = [];
  const wBeforeList: number[] = [];
  const wAfterList: number[] = [];
  const wDeltaList: number[] = [];
  const otherDeltaList: number[] = [];

  const rows: CareSummaryNormalized["rows"] = [];

  for (let i = 0; i < rawGroups.length; i++) {
    const g = rawGroups[i];
    const withCare = g.withCare ?? null;
    const withoutCare = g.withoutCare ?? null;
    const changed = typeof g.changedWinner === "boolean" ? g.changedWinner : null;
    const otherDelta = numOrNull(g.otherMembersDeltaMinutes);

    if (withCare && withoutCare) {
      pairedGroups++;
      if (changed === true) changedWinnerGroups++;
      else unchangedWinnerGroups++;
    } else if (g.status==='noFeasible') {
      noFeasibleCareGroups++;
    }

    const tBefore = numOrNull(withoutCare?.elderTransfers);
    const tAfter = numOrNull(withCare?.elderTransfers);
    const tDelta = numOrNull(g.elderTransfersDelta) ?? (tBefore != null && tAfter != null ? tAfter - tBefore : null);
    if (tBefore != null && tAfter != null) {
      tBeforeList.push(tBefore);
      tAfterList.push(tAfter);
    }
    if (tDelta != null) tDeltaList.push(tDelta);

    // Strictly candidate-side (egress) walking minutes, never whole-trip walkingMinutes
    const wBefore = numOrNull(withoutCare?.elderCandidateSideWalkingMinutes);
    const wAfter = numOrNull(withCare?.elderCandidateSideWalkingMinutes);
    const wDelta =
      numOrNull(g.elderCandidateSideWalkingDeltaMinutes) ??
      (wBefore != null && wAfter != null ? wAfter - wBefore : null);
    if (wBefore != null && wAfter != null) {
      wBeforeList.push(wBefore);
      wAfterList.push(wAfter);
    }
    if (wDelta != null) wDeltaList.push(wDelta);
    if (otherDelta != null) otherDeltaList.push(otherDelta);

    const idPart = g.id ? /(\d+)$/.exec(g.id)?.[1] : null;
    const label = g.city
      ? idPart
        ? `${shortCity(g.city)}第 ${idPart} 组`
        : shortCity(g.city)
      : g.id ?? `第 ${i + 1} 组`;

    rows.push({
      label,
      status: g.status ?? "completed",
      changed,
      withCareName: withCare?.name ?? null,
      withoutCareName: withoutCare?.name ?? null,
      transferBefore: tBefore,
      transferAfter: tAfter,
      walkBefore: wBefore,
      walkAfter: wAfter,
      journeyBefore:numOrNull(withoutCare?.elderJourneyMinutes),
      journeyAfter:numOrNull(withCare?.elderJourneyMinutes),
      otherDelta,
    });
  }

  return {
    method: typeof obj.method === "string" ? obj.method : null,
    careRule,
    groupCount: numOrNull(summaryObj?.groupCount) ?? rawGroups.length,
    pairedGroups: numOrNull(summaryObj?.pairedGroups) ?? pairedGroups,
    changedWinnerGroups: numOrNull(summaryObj?.changedWinnerGroups) ?? changedWinnerGroups,
    unchangedWinnerGroups: numOrNull(summaryObj?.unchangedWinnerGroups) ?? unchangedWinnerGroups,
    noFeasibleCareGroups: numOrNull(summaryObj?.noFeasibleCareGroups) ?? noFeasibleCareGroups,
    meanElderTransfersChange:
      numOrNull(summaryObj?.meanElderTransfersChange) ?? mean(tDeltaList),
    meanElderCandidateSideWalkingChangeMinutes:
      numOrNull(summaryObj?.meanElderCandidateSideWalkingChangeMinutes) ?? mean(wDeltaList),
    meanOtherMembersDeltaMinutes:
      numOrNull(summaryObj?.meanOtherMembersDeltaMinutes) ?? mean(otherDeltaList),
    elderTransferBeforeMean: mean(tBeforeList),
    elderTransferAfterMean: mean(tAfterList),
    transferPairedCount: tBeforeList.length,
    elderWalkBeforeMean: mean(wBeforeList),
    elderWalkAfterMean: mean(wAfterList),
    walkPairedCount: wBeforeList.length,
    amapCalls: numOrNull(obj.amapCalls),
    qianyuCredits: numOrNull(obj.qianyuCredits),
    rows,
  };
}

const fmt1 = (v: number) => v.toFixed(1);
const fmtSigned = (v: number, unit: string) => {
  if (Math.abs(v) < 0.05) return `0.0 ${unit}`;
  return `${v > 0 ? "+" : "-"}${Math.abs(v).toFixed(1)} ${unit}`;
};

export function CareEvidenceCard() {
  const [data, setData] = useState<CareSummaryNormalized | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .getCareEvaluation()
      .then((json) => {
        if (!alive) return;
        setData(normalizeCareEvaluation(json));
      })
      .catch(() => {
        if (alive) setData(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Requirement B6: hide entire block if endpoint does not exist or returns empty
  if (!data) return null;
  const trade=data.rows.find(r=>r.changed&&r.walkBefore!=null&&r.walkAfter!=null&&r.walkAfter<r.walkBefore&&r.journeyBefore!=null&&r.journeyAfter!=null&&r.journeyAfter>r.journeyBefore&&r.transferBefore!=null&&r.transferAfter!=null);
  const insufficient=data.rows.filter(r=>r.status==='insufficientData').length;

  return (
    <div
      data-testid="care-evidence-card"
      className="mt-6 rounded-3xl border border-rose-200/85 bg-gradient-to-br from-rose-50/70 via-white to-teal-50/35 p-5 shadow-2xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
            <HeartHandshake className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[11px] font-bold text-rose-700">
              家庭团圆 · 关怀出行真实对照评测
            </div>
            <h3 className="text-sm font-extrabold text-slate-900 sm:text-base">
              同一批候选路线：开启关怀 vs 不考虑关怀（{data.groupCount} 组实测）
            </h3>
          </div>
        </div>
        <span className="rounded-full border border-rose-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
          固定路线存档 · 不代表无障碍实勘
        </span>
      </div>

      {trade&&<section className="mt-4 border-l-2 border-rose-400 pl-3 text-sm text-slate-800" data-testid="care-tradeoff">
        <h4 className="font-bold">{trade.label} · 长辈少走路，但更晚到</h4>
        <p className="mt-1 text-xs">{trade.withoutCareName} → {trade.withCareName}</p>
        <dl className="mt-2 grid gap-2 sm:grid-cols-3">
          <div><dt className="text-xs">出站步行</dt><dd className="font-semibold text-teal-800">{formatMinSec(trade.walkBefore!*60)} → {formatMinSec(trade.walkAfter!*60)}</dd></div>
          <div><dt className="text-xs">换乘</dt><dd className="font-semibold">{trade.transferBefore} 次 → {trade.transferAfter} 次</dd></div>
          <div><dt className="text-xs">长辈全程</dt><dd className="font-semibold text-rose-800">{formatMinSec(trade.journeyBefore!*60)} → {formatMinSec(trade.journeyAfter!*60)}</dd></div>
        </dl>
      </section>}
      {/* Summary KPI Grid */}
      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5">
          <div className="text-[11px] text-slate-500">关怀改变第一名 / 可对照组数</div>
          <div className="mt-1 font-mono text-xl font-black text-slate-900 tabular-nums">
            {data.changedWinnerGroups}{" "}
            <span className="text-sm font-semibold text-slate-500">/ {data.pairedGroups} 组</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            未改选 {data.unchangedWinnerGroups} 组
            {` · 另有无解 ${data.noFeasibleCareGroups} 组、数据不足 ${insufficient} 组`}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5">
          <div className="text-[11px] text-slate-500">
            长辈换乘变化（
            {data.elderTransferBeforeMean != null && data.elderTransferAfterMean != null
              ? `${data.transferPairedCount} 组均值`
              : `可比 ${data.pairedGroups} 组均值`}
            ）
          </div>
          <div className="mt-1 font-mono text-xl font-black text-rose-700 tabular-nums">
            {data.elderTransferBeforeMean != null && data.elderTransferAfterMean != null
              ? `${fmt1(data.elderTransferBeforeMean)} → ${fmt1(data.elderTransferAfterMean)} 次`
              : data.meanElderTransfersChange != null
                ? fmtSigned(data.meanElderTransfersChange, "次")
                : "缺测"}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {data.meanElderTransfersChange != null
              ? `平均变化 ${fmtSigned(data.meanElderTransfersChange, "次")}（含未改善组）`
              : "统计含未改善组在内的全部可比组"}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5">
          <div className="text-[11px] text-slate-500">
            长辈出站步行变化（
            {data.elderWalkBeforeMean != null && data.elderWalkAfterMean != null
              ? `${data.walkPairedCount} 组均值`
              : `可比 ${data.pairedGroups} 组均值`}
            ）
          </div>
          <div className="mt-1 font-mono text-xl font-black text-teal-700 tabular-nums">
            {data.elderWalkBeforeMean != null && data.elderWalkAfterMean != null
              ? `${fmt1(data.elderWalkBeforeMean)} → ${fmt1(data.elderWalkAfterMean)} 分`
              : data.meanElderCandidateSideWalkingChangeMinutes != null
                ? fmtSigned(data.meanElderCandidateSideWalkingChangeMinutes, "分钟")
                : "缺测"}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {data.meanElderCandidateSideWalkingChangeMinutes != null
              ? `平均变化 ${fmtSigned(data.meanElderCandidateSideWalkingChangeMinutes, "分钟")}（仅计出站步行）`
              : "仅计出站步行，不补零"}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5">
          <div className="text-[11px] text-slate-500">其他成员合计时间变化（均值）</div>
          <div className="mt-1 font-mono text-xl font-black text-slate-900 tabular-nums">
            {data.meanOtherMembersDeltaMinutes != null
              ? fmtSigned(data.meanOtherMembersDeltaMinutes, "分钟")
              : "缺测"}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">正数表示其余成员合计多花的时间</div>
        </div>
      </div>

      {/* Per-group honest breakdown (including unchanged / no-improvement / noFeasible groups) */}
      <details className="mt-3.5 rounded-2xl border border-slate-200/80 bg-white/85 px-3.5 py-2.5 text-xs">
        <summary className="cursor-pointer font-bold text-slate-800">
          展开全部 {data.rows.length} 组明细（含未改选 / 未改善 / 无解组）
        </summary>
        <div className="mt-2.5 overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-[11px]">
            <thead>
              <tr className="border-b border-slate-100 text-slate-500">
                <th className="py-1.5 pr-3 font-medium">组别</th>
                <th className="py-1.5 pr-3 font-medium">对照结果</th>
                <th className="py-1.5 pr-3 font-medium">长辈换乘</th>
                <th className="py-1.5 pr-3 font-medium">长辈出站步行</th>
                <th className="py-1.5 font-medium">其他人合计变化</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.rows.map((r, idx) => (
                <tr key={idx}>
                  <td className="py-1.5 pr-3 font-semibold text-slate-800">{r.label}</td>
                  <td className="py-1.5 pr-3">
                    {r.changed === true ? (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                        改变第一名
                      </span>
                    ) : r.changed === false ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        未改选（同地点）
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                        {r.status === "noFeasible" ? "关怀侧无可行解" : r.status==='insufficientData'?'数据不足':'缺双侧解'}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums text-slate-700">
                    {r.transferBefore != null && r.transferAfter != null
                      ? `${r.transferBefore} → ${r.transferAfter} 次`
                      : "缺测"}
                  </td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums text-slate-700">
                    {r.walkBefore != null && r.walkAfter != null
                      ? `${fmt1(r.walkBefore)} → ${fmt1(r.walkAfter)} 分`
                      : "缺测"}
                  </td>
                  <td className="py-1.5 font-mono tabular-nums text-slate-700">
                    {r.otherDelta != null ? fmtSigned(r.otherDelta, "分") : "缺测"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500">
        {data.careRule?.maxWalk != null && data.careRule?.maxTransfers != null
          ? `${data.careRule.label ?? "长辈"}产品参数：出站步行 ≤ ${data.careRule.maxWalk} 分钟、换乘 ≤ ${data.careRule.maxTransfers} 次；`
          : ""}
        只控制步行时长与换乘次数，不代表已核验电梯或无障碍设施。
        {data.amapCalls != null ? ` · 高德请求 ${data.amapCalls} 次` : ""}
        {data.qianyuCredits != null ? ` · 千舆 ${data.qianyuCredits} 积分` : ""}
      </p>
    </div>
  );
}
