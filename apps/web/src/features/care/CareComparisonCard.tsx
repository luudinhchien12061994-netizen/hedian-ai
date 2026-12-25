import { HeartHandshake } from "lucide-react";
import type { Member, Mode, SpatialComputeResult } from "@hedian/contracts";
import { CARE_RULES } from "@hedian/contracts";
import { CARE_DISCLAIMER, CARE_META, candidateSideWalkLabel, carePlanText } from "../../lib/constants";
import { TOUR_ANCHORS } from "../../content/story";

type Comparison = NonNullable<SpatialComputeResult["careComparison"]>;
type Winner = NonNullable<Comparison["withCare"]>;
type CareLeg = Winner["careMembers"][number];

const min1 = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));
const minutesOrUnknown = (v: number | null | undefined) => (v == null ? "未知" : `${min1(v)} 分钟`);
const timesOrUnknown = (v: number | null | undefined) => (v == null ? "未知" : `${v} 次`);

/**
 * 关怀对照：同一批已核验候选、同一批路线，分别按「考虑关怀」与「不考虑关怀」排名（后端零额外调用）。
 * 关怀只约束约见地点能改变的部分：换乘次数和候选端步行（合聚为出站后步行）。只展示后端给出的真实数字。
 */
export function CareComparisonCard({ comparison, members, mode = "heju" }: { comparison: Comparison; members: Member[]; mode?: Mode }) {
  const { withCare, withoutCare, changedWinner, otherMembersDeltaMinutes } = comparison;
  const name = (id: string) => members.find((m) => m.memberId === id)?.displayName ?? "成员";
  const careIds = [...new Set([...(withCare?.careMembers ?? []), ...(withoutCare?.careMembers ?? [])].map((c) => c.memberId))];
  const sideLabel = candidateSideWalkLabel(mode);

  const winnerBox = (label: string, w: Winner | null, tone: string) => (
    <div className={`rounded-xl border px-2.5 py-2 ${tone}`}>
      <div className="text-[10px] font-semibold text-slate-500">{label}</div>
      {w ? (
        <>
          <div className="mt-0.5 truncate text-xs font-bold text-slate-900">第一名：{w.name}</div>
          <div className="mt-0.5 text-[11px] text-slate-600">
            最远的人 {min1(w.maxRawMinutes)} 分钟 · 全员合计 {min1(w.totalMinutes)} 分钟
          </div>
        </>
      ) : (
        <div className="mt-0.5 text-[11px] font-semibold text-amber-800">没有全员可行的地点</div>
      )}
    </div>
  );

  const careLine = (leg: CareLeg | null) =>
    leg
      ? `${sideLabel} ${minutesOrUnknown(leg.candidateSideWalkingMinutes)} · 换乘 ${timesOrUnknown(leg.transfers)} · 行程 ${min1(leg.rawMinutes)} 分钟${carePlanText(leg) ? ` · ${carePlanText(leg)}` : ""}`
      : "—";

  let verdict: string;
  if (!withCare && withoutCare) verdict = "按关怀上限，本轮核验的地点里没有能同时满足关怀成员的选择；可以改为驾车接送、换个时段，或调整关怀档位后重算。";
  else if (withCare && !withoutCare) verdict = "不考虑关怀时反而没有可行地点；本轮以关怀结果为准。";
  else if (!withCare && !withoutCare) verdict = "两种排法都没有全员可行的地点。";
  else if (changedWinner) verdict = "开启关怀改变了推荐：第一名换成了对关怀成员更友好的地点。";
  else verdict = "两种排法选中同一地点：这里本来就满足关怀成员的换乘和步行上限。";

  const delta =
    otherMembersDeltaMinutes == null
      ? null
      : Math.abs(otherMembersDeltaMinutes) < 0.05
        ? "其他成员合计用时不变"
        : otherMembersDeltaMinutes > 0
          ? `代价：其他成员合计多花 ${min1(otherMembersDeltaMinutes)} 分钟`
          : `其他成员合计还少花 ${min1(-otherMembersDeltaMinutes)} 分钟`;

  return (
    <div data-tour={TOUR_ANCHORS.care} className="rounded-2xl border border-rose-200/80 bg-gradient-to-br from-rose-50/70 via-white to-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <HeartHandshake className="h-4 w-4 text-rose-600" />
          关怀出行对照
        </span>
        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500" title="后端在同一批已核验路线上分别排名，不额外调用高德接口">
          同一批路线 · 零额外调用
        </span>
      </div>

      <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {winnerBox("开启关怀（当前推荐）", withCare, "border-rose-200 bg-white")}
        {winnerBox("不考虑关怀", withoutCare, "border-slate-200 bg-slate-50/70")}
      </div>

      {careIds.length > 0 && (
        <div className="mt-2 space-y-1">
          {careIds.map((id) => {
            const before = withoutCare?.careMembers.find((c) => c.memberId === id) ?? null;
            const after = withCare?.careMembers.find((c) => c.memberId === id) ?? null;
            const care = (after ?? before)!.care;
            const rule = CARE_RULES[care];
            return (
              <div key={id} className="rounded-xl bg-white/90 px-2.5 py-1.5 text-[11px] text-slate-700">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-900">{name(id)}</span>
                  <span className={`rounded border px-1 py-px text-[10px] font-semibold ${CARE_META[care].badge}`}>{CARE_META[care].short}</span>
                  <span className="text-[10px] text-slate-500">
                    上限：换乘 {rule.maxTransfers} 次、{sideLabel} {rule.maxWalk} 分钟
                  </span>
                </div>
                <div className="mt-0.5 text-slate-500">不考虑关怀：{careLine(before)}</div>
                <div className="mt-0.5 font-medium text-rose-800">开启关怀：{careLine(after)}</div>
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-slate-700">
        {verdict}
        {delta ? ` ${delta}。` : ""}
      </p>
      <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
        关怀只限制约见地点能改变的部分（换乘和{sideLabel}），从家走到车站那段不论约在哪都一样，只计入体感负担。比较只对本次已核验的路线有效。{CARE_DISCLAIMER}
      </p>
    </div>
  );
}
