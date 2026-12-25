import { useEffect, useState } from "react";
import { CheckCircle2, ChevronDown, HeartHandshake, Loader2, TriangleAlert } from "lucide-react";
import type { CareEvaluation, Evaluation, EvaluationGroup } from "@hedian/contracts";
import { savingVerdict } from "@hedian/contracts";
import { api } from "../../lib/api";
import { CARE_META, TRAVEL_MODE_META } from "../../lib/constants";
import { ToolDialog } from "../../components/WorkspaceTools";
import { TOUR_ANCHORS, evaluationFacts } from "../../content/story";

// Five-city study: 15 seeded groups, every minute from real Amap routes (see apps/api/scripts/eval-fairness.ts).
// Care study: paired withCare vs withoutCare over identical routes (GET /api/v1/evaluation/care).
const min = (v: number | null | undefined) => (v === null || v === undefined ? "缺测" : v.toFixed(1));
const cityName = (c: string) => c.replace(/市$/, "");
const groupLabel = (g: { id: string; city: string }) => {
  const n = /(\d+)$/.exec(g.id)?.[1];
  return n ? `${cityName(g.city)} 第 ${n} 组` : cityName(g.city);
};
const beijingTime = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const fmtSigned = (v: number | null | undefined, unit: string) => {
  if (v == null || !Number.isFinite(v)) return "缺测";
  if (Math.abs(v) < 0.05) return `0.0 ${unit}`;
  return `${v > 0 ? "+" : "-"}${Math.abs(v).toFixed(1)} ${unit}`;
};

function verdict(g: EvaluationGroup): "better" | "tied" | "worse" | null {
  const a = g.top1?.maxMinutes,
    b = g.midpoint?.maxMinutes;
  if (a == null || b == null) return null;
  return savingVerdict(b - a);
}

function Tile({
  big,
  label,
  note,
  tone = "teal",
}: {
  big: string;
  label: string;
  note?: string;
  tone?: "teal" | "rose";
}) {
  return (
    <div
      className={`rounded-2xl border p-3 ${
        tone === "rose"
          ? "border-rose-100 bg-rose-50/55"
          : "border-teal-100 bg-teal-50/60"
      }`}
    >
      <div
        className={`text-xl font-bold tabular-nums ${
          tone === "rose" ? "text-rose-800" : "text-teal-800"
        }`}
      >
        {big}
      </div>
      <div className="mt-0.5 text-xs font-semibold text-slate-800">{label}</div>
      {note && <div className="mt-1 text-[11px] leading-relaxed text-slate-600">{note}</div>}
    </div>
  );
}

function Cell({ p, highlight = false }: { p: EvaluationGroup["top1"]; highlight?: boolean }) {
  if (!p)
    return (
      <td className={`px-2.5 py-2 text-slate-600 ${highlight ? "bg-teal-50/40" : ""}`}>缺测</td>
    );
  return (
    <td className={`px-2.5 py-2 align-top ${highlight ? "bg-teal-50/40" : ""}`}>
      <div className="whitespace-nowrap font-mono tabular-nums text-slate-800">
        {min(p.maxMinutes)} / {min(p.spreadMinutes)} / {min(p.totalMinutes)}
      </div>
      <div className="max-w-[9.5rem] truncate text-[11px] text-slate-500" title={p.name}>
        {p.name}
      </div>
      {!!p.overLimit && (
        <div className="text-[11px] font-semibold text-rose-600">{p.overLimit} 人超时</div>
      )}
    </td>
  );
}

function VerdictTag({ v }: { v: ReturnType<typeof verdict> }) {
  if (v === "better") {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        更好
      </span>
    );
  }
  if (v === "tied") {
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
        持平
      </span>
    );
  }
  if (v === "worse") {
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
        更差
      </span>
    );
  }
  return <span className="whitespace-nowrap text-[11px] text-slate-600">缺测</span>;
}

function CareStatusTag({ g }: { g: CareEvaluation["groups"][number] }) {
  if (g.status === "noFeasible" || !g.withCare) {
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
        关怀侧无可行解
      </span>
    );
  }
  if (g.status !== "completed" || !g.withoutCare) {
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
        {g.status === "insufficientData" ? "数据不足" : "未完成对照"}
      </span>
    );
  }
  if (g.changedWinner === true) {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
        <HeartHandshake className="h-3 w-3 shrink-0" />
        改变第一名
      </span>
    );
  }
  return (
    <span className="inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
      未改选（同地点）
    </span>
  );
}

function MobileMetricRow({
  label,
  p,
  highlight = false,
}: {
  label: string;
  p: EvaluationGroup["top1"];
  highlight?: boolean;
}) {
  return (
    <div
      className={`flex items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-[11px] ${
        highlight ? "bg-teal-50/70" : "bg-slate-50/80"
      }`}
    >
      <div className="min-w-0">
        <div className={`font-semibold ${highlight ? "text-teal-800" : "text-slate-700"}`}>
          {label}
        </div>
        {p && (
          <div className="truncate text-[11px] text-slate-500" title={p.name}>
            {p.name}
          </div>
        )}
      </div>
      <div className="shrink-0 text-right">
        {!p ? (
          <span className="text-slate-600">缺测</span>
        ) : (
          <>
            <div className="font-mono font-semibold whitespace-nowrap tabular-nums text-slate-800">
              {min(p.maxMinutes)} / {min(p.spreadMinutes)} / {min(p.totalMinutes)}
            </div>
            {!!p.overLimit && (
              <div className="text-[11px] font-semibold text-rose-600">{p.overLimit} 人超时</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function CareEvaluationView({ care }: { care: CareEvaluation }) {
  const [openCareId, setOpenCareId] = useState<string | null>(null);
  const s = care.summary;

  return (
    <div data-testid="care-evaluation-tab-panel" className="space-y-3 text-sm">
      <p className="text-xs leading-relaxed text-slate-600">
        按固定抽样规则在多组家庭/跨区场景中，对<strong>同一批候选、同一批高德路线</strong>同时算「开启关怀（
        {care.careRule.label}：出站步行 ≤ {care.careRule.maxWalk} 分钟、换乘 ≤{" "}
        {care.careRule.maxTransfers} 次）」与「不考虑关怀」两份排名，零额外路线调用。统一按北京时间{" "}
        {beijingTime(care.appointment)} 出发，共 {s.groupCount} 组（完成 {s.completedGroups}{" "}
        组、可比 {s.pairedGroups} 组），高德调用 {care.amapCalls} 次，千舆消费 {care.qianyuCredits}
        。只控制步行时长与换乘次数，不代表已核验电梯或无障碍设施。
      </p>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {(() => {
          const missingGroups = Math.max(
            0,
            s.groupCount - s.changedWinnerGroups - s.unchangedWinnerGroups - s.noFeasibleCareGroups,
          );
          return (
            <Tile
              tone="rose"
              big={`${s.changedWinnerGroups} / ${s.pairedGroups} 可比组`}
              label={`关怀改变第一名（共 ${s.groupCount} 组）`}
              note={`改选 ${s.changedWinnerGroups} · 同店 ${s.unchangedWinnerGroups}${s.noFeasibleCareGroups > 0 ? ` · 无解 ${s.noFeasibleCareGroups}` : ""}${missingGroups > 0 ? ` · 缺测 ${missingGroups}` : ""}（均如实保留）`}
            />
          );
        })()}
        <Tile
          tone="rose"
          big={fmtSigned(s.meanElderTransfersChange, "次")}
          label="长辈换乘平均变化"
          note={`可比 ${s.pairedGroups} 组均值（含未改选与未改善组）`}
        />
        <Tile
          tone="teal"
          big={fmtSigned(s.meanElderCandidateSideWalkingChangeMinutes, "分钟")}
          label="长辈出站步行平均变化"
          note="仅计出站步行，不含从家到车站段"
        />
        <Tile
          tone="teal"
          big={fmtSigned(s.meanOtherMembersDeltaMinutes, "分钟")}
          label="其他人合计时间变化"
          note={
            s.worseForOtherMembersGroups > 0
              ? `正数为多花 · ${s.worseForOtherMembersGroups} 组使他人多花`
              : "正数表示其他成员合计多花的时间"
          }
        />
      </div>

      {/* Paired Care Walking Reduction Visual Chart (strictly from frozen care JSON) */}
      <div
        data-testid="care-walk-chart"
        className="rounded-2xl border border-rose-200/80 bg-white p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-900">三城长辈出站步行对照图（开启关怀 vs 普通排序）</span>
          <span className="text-[11px] font-medium text-rose-800">虚线：8 分钟长辈步行硬上限 · 零额外路线请求</span>
        </div>
        <div className="mt-2.5 space-y-2">
          {care.groups.map((g) => {
            const wo = g.withoutCare?.elderCandidateSideWalkingMinutes ?? null;
            const wi = g.withCare?.elderCandidateSideWalkingMinutes ?? null;
            const maxBar = 16;
            const woPct = wo != null ? Math.min(100, (wo / maxBar) * 100) : 0;
            const wiPct = wi != null ? Math.min(100, (wi / maxBar) * 100) : 0;
            return (
              <div key={`chart-${g.id}`} className="grid grid-cols-12 items-center gap-2 text-[11px]">
                <div className="col-span-3 truncate font-semibold text-slate-800">{groupLabel(g)}</div>
                <div className="col-span-6 relative space-y-1">
                  <div className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-dashed border-rose-400/80" title="8分钟上限" />
                  {wo != null ? (
                    <div className="h-2.5 w-full rounded bg-slate-100 overflow-hidden">
                      <div className="h-full rounded bg-slate-400" style={{ width: `${woPct}%` }} />
                    </div>
                  ) : (
                    <div className="text-[10px] text-slate-600">普通侧缺测</div>
                  )}
                  {wi != null ? (
                    <div className="h-2.5 w-full rounded bg-rose-50 overflow-hidden">
                      <div className="h-full rounded bg-teal-600" style={{ width: `${wiPct}%` }} />
                    </div>
                  ) : (
                    <div className="text-[10px] font-medium text-amber-800">
                      {g.status === "noFeasible" ? "关怀侧无可行解（不填零）" : "数据不足（不填零）"}
                    </div>
                  )}
                </div>
                <div className="col-span-3 text-right font-mono tabular-nums text-slate-700">
                  {wo != null && wi != null ? (
                    <span className={wi < wo ? "font-bold text-teal-800" : "text-slate-700"}>
                      {wo.toFixed(1)}→{wi.toFixed(1)}分
                    </span>
                  ) : (
                    <span className="text-amber-800">{g.status === "noFeasible" ? "无解" : "缺测"}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-slate-600">
          <span className="inline-flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-xs bg-slate-400" />普通排序出站步行</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-xs bg-teal-600" />开启长辈关怀后出站步行</span>
        </div>
      </div>

      {/* Mobile card-per-group breakdown */}
      <div className="space-y-2 sm:hidden">
        {care.groups.map((g) => {
          const isExpanded = openCareId === g.id;
          return (
            <div key={g.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() => setOpenCareId(isExpanded ? null : g.id)}
                className="min-h-[44px] w-full p-3 text-left transition hover:bg-slate-50/70"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition ${
                        isExpanded ? "rotate-180" : ""
                      }`}
                    />
                    <span>{groupLabel(g)}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                      {g.members.length} 人
                    </span>
                  </span>
                  <CareStatusTag g={g} />
                </div>

                <div className="mt-2 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-rose-50/60 px-2.5 py-1.5">
                    <span className="font-semibold text-rose-800">开启关怀</span>
                    <span className="truncate font-medium text-slate-800">
                      {g.withCare ? g.withCare.name : "无可行方案"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50/80 px-2.5 py-1.5">
                    <span className="font-semibold text-slate-700">不考虑关怀</span>
                    <span className="truncate font-medium text-slate-700">
                      {g.withoutCare ? g.withoutCare.name : "缺测"}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 pt-0.5 font-mono tabular-nums text-[11px]">
                    <div className="rounded-lg bg-slate-50 px-2 py-1">
                      <div className="font-sans text-[11px] text-slate-500">换乘</div>
                      <div className="font-semibold text-slate-800">
                        {g.withoutCare?.elderTransfers != null && g.withCare?.elderTransfers != null
                          ? `${g.withoutCare.elderTransfers}→${g.withCare.elderTransfers}次`
                          : "缺测"}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-2 py-1">
                      <div className="font-sans text-[11px] text-slate-500">出站步行</div>
                      <div className="font-semibold text-slate-800">
                        {g.withoutCare?.elderCandidateSideWalkingMinutes != null &&
                        g.withCare?.elderCandidateSideWalkingMinutes != null
                          ? `${g.withoutCare.elderCandidateSideWalkingMinutes.toFixed(1)}→${g.withCare.elderCandidateSideWalkingMinutes.toFixed(1)}分`
                          : "缺测"}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-2 py-1">
                      <div className="font-sans text-[11px] text-slate-500">他人合计</div>
                      <div className="font-semibold text-slate-800">
                        {fmtSigned(g.otherMembersDeltaMinutes, "分")}
                      </div>
                    </div>
                  </div>
                </div>
                {g.reason && (
                  <p className="mt-2 text-[11px] leading-relaxed text-amber-800">{g.reason}</p>
                )}
              </button>

              {isExpanded && (
                <div className="border-t border-slate-100 bg-slate-50/80 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
                  出发：
                  {g.members
                    .map(
                      (m) =>
                        `${m.station}（${TRAVEL_MODE_META[m.travelMode]?.short ?? m.travelMode}${
                          m.care ? ` · ${CARE_META[m.care]?.short ?? m.care}` : ""
                        }，最多 ${m.maxMinutes} 分钟）`,
                    )
                    .join("、")}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Desktop table breakdown (balanced 6 columns fitting cleanly inside 840px dialog with zero clipping) */}
      <div className="hidden overflow-hidden rounded-2xl border border-slate-200 sm:block">
        <table className="w-full table-fixed text-left text-xs">
          <thead className="bg-slate-50 text-[11px] text-slate-500">
            <tr>
              <th className="w-[14%] px-2 py-2">组别</th>
              <th className="w-[26%] px-2 py-2 text-rose-800">开启关怀 / 不考虑关怀</th>
              <th className="w-[12%] px-2 py-2">长辈换乘</th>
              <th className="w-[15%] px-2 py-2">长辈出站步行</th>
              <th className="w-[12%] px-2 py-2">他人变化</th>
              <th className="w-[21%] px-2 py-2 text-right">结果</th>
            </tr>
          </thead>
          <tbody>
            {care.groups.map((g) => {
              const isExpanded = openCareId === g.id;
              return [
                <tr
                  key={g.id}
                  className="cursor-pointer border-t border-slate-100 hover:bg-rose-50/25"
                  onClick={() => setOpenCareId(isExpanded ? null : g.id)}
                >
                  <td className="px-2 py-2 align-top font-semibold text-slate-800">
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <ChevronDown
                        className={`h-3 w-3 shrink-0 transition ${isExpanded ? "rotate-180" : ""}`}
                      />
                      {groupLabel(g)}
                    </span>
                    <div className="pl-4 text-[11px] font-normal text-slate-500">
                      {g.members.length} 人
                    </div>
                  </td>
                  <td className="bg-rose-50/30 px-2 py-2 align-top">
                    <div
                      className="truncate font-semibold text-slate-900"
                      title={g.withCare?.name ?? "无可行方案"}
                    >
                      <span className="mr-1 text-[11px] font-normal text-rose-700">关</span>
                      {g.withCare ? g.withCare.name : "无可行方案"}
                    </div>
                    <div
                      className="mt-0.5 truncate text-[11px] text-slate-500"
                      title={g.withoutCare?.name ?? "缺测"}
                    >
                      <span className="mr-1 text-slate-500">普</span>
                      {g.withoutCare ? g.withoutCare.name : "缺测"}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 align-top font-mono tabular-nums text-slate-700">
                    {g.withoutCare?.elderTransfers != null && g.withCare?.elderTransfers != null
                      ? `${g.withoutCare.elderTransfers} → ${g.withCare.elderTransfers} 次`
                      : "缺测"}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 align-top font-mono tabular-nums text-slate-700">
                    {g.withoutCare?.elderCandidateSideWalkingMinutes != null &&
                    g.withCare?.elderCandidateSideWalkingMinutes != null
                      ? `${g.withoutCare.elderCandidateSideWalkingMinutes.toFixed(1)} → ${g.withCare.elderCandidateSideWalkingMinutes.toFixed(1)} 分`
                      : "缺测"}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 align-top font-mono tabular-nums text-slate-700">
                    {fmtSigned(g.otherMembersDeltaMinutes, "分")}
                  </td>
                  <td className="px-2 py-2 text-right align-top">
                    <CareStatusTag g={g} />
                    {g.reason && (
                      <p className="mt-1 whitespace-normal text-[11px] leading-snug text-amber-800">
                        {g.reason}
                      </p>
                    )}
                  </td>
                </tr>,
                isExpanded && (
                  <tr key={`${g.id}-detail`} className="bg-slate-50/70">
                    <td colSpan={6} className="px-3 py-2 text-[11px] leading-relaxed text-slate-600">
                      出发：
                      {g.members
                        .map(
                          (m) =>
                            `${m.station}（${TRAVEL_MODE_META[m.travelMode]?.short ?? m.travelMode}${
                              m.care ? ` · ${CARE_META[m.care]?.short ?? m.care}` : ""
                            }，最多 ${m.maxMinutes} 分钟）`,
                        )
                        .join("、")}
                    </td>
                  </tr>
                ),
              ];
            })}
          </tbody>
        </table>
      </div>

      <p className="text-[11px] text-slate-500">
        点任意一组可看出发站点、交通方式与关怀成员。未改选与无可行解的组均如实保留在统计中。
      </p>

      <details className="rounded-2xl border border-slate-200 bg-white p-3 text-[11px] leading-relaxed text-slate-600">
        <summary className="cursor-pointer text-xs font-semibold text-slate-800">
          关怀实测方法与局限
        </summary>
        <p className="mt-2">
          {care.method}。产品参数：{care.careRule.label}出站步行 ≤ {care.careRule.maxWalk}{" "}
          分钟、换乘 ≤ {care.careRule.maxTransfers} 次、换乘折算 {care.careRule.transferPenalty}{" "}
          分钟、步行权重 {care.careRule.walkWeight}。随机种子 {care.seed}，数据生成于{" "}
          {beijingTime(care.generatedAt)}。
        </p>
        <p className="mt-1.5">
          局限：只核验高德公交方案里的出站步行时长与换乘次数，不代表已核验电梯、坡道或无障碍设施；结论仅描述本批抽样与预约时段。
        </p>
      </details>
    </div>
  );
}

export function EvaluationPanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<"fairness" | "care">("fairness");
  const [data, setData] = useState<Evaluation | null>(null);
  const [careData, setCareData] = useState<CareEvaluation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .getEvaluation()
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e?.message ?? "评测数据读取失败"));
    api
      .getCareEvaluation()
      .then((c) => {
        if (!alive) return;
        if (c && c.groups.length > 0) setCareData(c);
      })
      .catch(() => {
        // Endpoint absent (404) or care study unavailable: keep care tab hidden silently
        if (alive) setCareData(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  const hasCareTab = Boolean(careData && careData.groups.length > 0);
  const activeTab = hasCareTab ? tab : "fairness";

  const s = data?.summary;
  const facts = data ? evaluationFacts(data) : null;
  const completed = data?.groups.filter((g) => g.status === "completed").length ?? 0;
  const worse = data?.groups.filter((g) => verdict(g) === "worse") ?? [];

  const cityCounts = new Map<string, number>();
  for (const g of data?.groups ?? []) {
    const c = cityName(g.city);
    cityCounts.set(c, (cityCounts.get(c) ?? 0) + 1);
  }
  const cityCountValues = [...cityCounts.values()];
  const minCityGroups = cityCountValues.length ? Math.min(...cityCountValues) : null;
  const maxCityGroups = cityCountValues.length ? Math.max(...cityCountValues) : null;
  const allBudgets = (data?.groups ?? []).flatMap((g) => g.members.map((m) => m.maxMinutes));
  const minBudget = allBudgets.length ? Math.min(...allBudgets) : null;
  const maxBudget = allBudgets.length ? Math.max(...allBudgets) : null;
  const modesText = [
    ...new Set(
      (data?.groups ?? []).flatMap((g) =>
        g.members.map((m) => TRAVEL_MODE_META[m.travelMode]?.short ?? m.travelMode),
      ),
    ),
  ].join("、");
  const totalMembers = facts?.members ?? 0;

  return (
    <ToolDialog
      wide
      tourAnchor={TOUR_ANCHORS.evaluation}
      title="五城固定路线评测"
      onClose={onClose}
    >
      {/* Tabs: only shown when GET /api/v1/evaluation/care returns valid non-empty data */}
      {hasCareTab && careData && (
        <div
          role="tablist"
          aria-label="实测评测分页"
          className="mb-3 inline-flex w-full rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "fairness"}
            onClick={() => setTab("fairness")}
            className={`min-h-[40px] flex-1 rounded-lg px-3.5 py-1.5 text-xs font-bold transition sm:min-h-[36px] sm:flex-none ${
              activeTab === "fairness"
                ? "bg-white text-teal-800 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {facts ? `${facts.cities.length} 城 ${facts.groups} 组实测` : "固定路线评测"}
          </button>
          <button
            type="button"
            role="tab"
            data-testid="eval-tab-care"
            aria-selected={activeTab === "care"}
            onClick={() => setTab("care")}
            className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition sm:min-h-[36px] sm:flex-none ${
              activeTab === "care"
                ? "bg-white text-rose-800 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <HeartHandshake className="h-3.5 w-3.5 shrink-0" />
            <span>关怀实测（{careData.groups.length} 组）</span>
          </button>
        </div>
      )}

      {activeTab === "care" && careData ? (
        <CareEvaluationView care={careData} />
      ) : (
        <>
          {!data && !error && (
            <p className="flex items-center gap-2 text-sm text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin" />
              读取评测数据…
            </p>
          )}
          {error && <p className="text-sm text-rose-700">{error}</p>}
          {data && s && (
            <div className="space-y-3 text-sm">
              <p className="text-xs leading-relaxed text-slate-600">
                {facts && facts.cities.length > 0 ? (
                  <>
                    在{facts.cities.join("、")}
                    {minCityGroups != null && maxCityGroups != null
                      ? minCityGroups === maxCityGroups
                        ? `各抽取 ${minCityGroups} 组路线样本`
                        : `共抽取 ${facts.groups} 组路线样本（每城 ${minCityGroups}–${maxCityGroups} 组）`
                      : `抽取 ${facts.groups} 组路线样本`}
                    （从公开地铁站出发
                    {modesText ? `，${modesText}混合` : ""}
                    {minBudget != null && maxBudget != null
                      ? `，每人可接受 ${minBudget === maxBudget ? `${minBudget}` : `${minBudget}–${maxBudget}`} 分钟`
                      : ""}
                    ），
                  </>
                ) : null}
                预约出发时间为北京时间 {beijingTime(data.appointment)}，用高德路线比较三种选法。共{" "}
                {completed === data.groups.length
                  ? `${data.groups.length} 组`
                  : `${data.groups.length} 组（完成 ${completed} 组）`}
                、{totalMembers} 人次，高德调用 {data.amapCalls} 次，千舆消费{" "}
                {data.qianyuCredits} 积分。固定样本 evaluation:v{data.version} 与 V7 增测分开统计，未采集真人到店记录。
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Tile
                  big={s.meanMaxSaving != null ? `${s.meanMaxSaving.toFixed(1)} 分钟` : "缺测"}
                  label="比直线中点，最远的人平均少花"
                  note={
                    s.medianMaxSaving != null
                      ? `中位数 ${s.medianMaxSaving.toFixed(1)} 分钟（${s.midpointPairs} 组可比）`
                      : undefined
                  }
                />
                <Tile
                  big={`${s.better} / ${s.tied} / ${s.worse}`}
                  label="组：更好 / 持平 / 更差"
                  note="以最远的人的分钟数判断，更差的组如实保留在下表"
                />
                <Tile
                  big={`${s.overLimit.top1} / ${s.overLimit.minTotal} / ${s.overLimit.midpoint}`}
                  label="超出本人上限的人次"
                  note={`合点 / 只求总时最短 / 直线中点，共 ${s.overLimit.pairedMembers} 人次`}
                />
              </div>

              {/* Five-City Midpoint Trap & Price of Fairness Dual Visual Chart (strictly from frozen evaluation.json) */}
              {(() => {
                const cityOrder = ["成都", "杭州", "北京", "深圳", "上海"];
                const byCity = new Map<string, number[]>();
                for (const g of data.groups) {
                  if (g.top1?.maxMinutes != null && g.midpoint?.maxMinutes != null) {
                    const c = cityName(g.city);
                    const arr = byCity.get(c) ?? [];
                    arr.push(g.midpoint.maxMinutes - g.top1.maxMinutes);
                    byCity.set(c, arr);
                  }
                }
                const cityBars = cityOrder
                  .filter((c) => byCity.has(c))
                  .map((c) => {
                    const arr = byCity.get(c)!;
                    return { city: c, mean: arr.reduce((a, b) => a + b, 0) / arr.length, count: arr.length };
                  });
                const maxMean = Math.max(18, ...cityBars.map((b) => Math.abs(b.mean)));
                const avg = s.meanMaxSaving ?? 0;
                const pairs = Math.max(1, s.minTotalPairs || 1);
                const pofMax = (s.maxSavingMinutes ?? 0) / pairs;
                const pofSpread = (s.spreadSavingMinutes ?? 0) / pairs;
                const pofExtra = (s.extraTotalMinutes ?? 0) / pairs;
                return (
                  <div
                    data-testid="eval-fivecity-charts"
                    className="grid grid-cols-1 gap-3 lg:grid-cols-2"
                  >
                    <div className="rounded-2xl border border-teal-200/80 bg-white p-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-900">五城「几何中点陷阱」组均节省（分钟）</span>
                        <span className="font-mono text-[11px] font-semibold text-teal-800">均值 {avg.toFixed(2)} 分</span>
                      </div>
                      <div className="mt-2.5 space-y-2">
                        {cityBars.map((b) => (
                          <div key={b.city} className="grid grid-cols-12 items-center gap-2 text-[11px]">
                            <span className="col-span-2 font-semibold text-slate-800">{b.city}</span>
                            <div className="col-span-7 relative h-3 rounded bg-slate-100 overflow-hidden">
                              <div
                                className="pointer-events-none absolute inset-y-0 border-l border-dashed border-amber-500"
                                style={{ left: `${Math.min(98, (avg / maxMean) * 100)}%` }}
                                title={`五城均值 ${avg.toFixed(2)} 分钟`}
                              />
                              <div
                                className="h-full rounded bg-gradient-to-r from-teal-700 to-teal-500"
                                style={{ width: `${Math.max(4, Math.min(100, (b.mean / maxMean) * 100))}%` }}
                              />
                            </div>
                            <span className="col-span-3 text-right font-mono font-bold tabular-nums text-teal-900">
                              +{b.mean.toFixed(2)} 分
                            </span>
                          </div>
                        ))}
                      </div>
                      <p className="mt-2 text-[10px] leading-relaxed text-slate-600">
                        跨城偏差近 3 倍（成都 16.84 分 vs 上海 6.19 分）；深圳第 1 组反例（−9.48 分）已如实计入均数。
                      </p>
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-900">公平代价（Price of Fairness · 较合计最短/组）</span>
                        <span className="text-[11px] font-medium text-slate-600">{s.minTotalPairs} 组配对</span>
                      </div>
                      <div className="mt-2.5 space-y-2.5 text-[11px]">
                        <div>
                          <div className="flex justify-between">
                            <span className="font-semibold text-slate-800">最远成员减负（越短越优）</span>
                            <span className="font-mono font-bold text-teal-800">−{pofMax.toFixed(2)} 分/组</span>
                          </div>
                          <div className="mt-1 h-2.5 w-full rounded bg-slate-100 overflow-hidden">
                            <div className="h-full rounded bg-teal-600" style={{ width: `${Math.min(100, (pofMax / 5.5) * 100)}%` }} />
                          </div>
                        </div>
                        <div>
                          <div className="flex justify-between">
                            <span className="font-semibold text-slate-800">快慢成员极差压缩</span>
                            <span className="font-mono font-bold text-sky-800">−{pofSpread.toFixed(2)} 分/组</span>
                          </div>
                          <div className="mt-1 h-2.5 w-full rounded bg-slate-100 overflow-hidden">
                            <div className="h-full rounded bg-sky-600" style={{ width: `${Math.min(100, (pofSpread / 5.5) * 100)}%` }} />
                          </div>
                        </div>
                        <div>
                          <div className="flex justify-between">
                            <span className="font-semibold text-slate-800">全组总时增量代价（不替绕路者慷慨）</span>
                            <span className="font-mono font-bold text-amber-800">+{pofExtra.toFixed(2)} 分/组</span>
                          </div>
                          <div className="mt-1 h-2.5 w-full rounded bg-slate-100 overflow-hidden">
                            <div className="h-full rounded bg-amber-500" style={{ width: `${Math.min(100, (pofExtra / 5.5) * 100)}%` }} />
                          </div>
                        </div>
                      </div>
                      <p className="mt-2 text-[10px] leading-relaxed text-slate-600">
                        明确呈现目标权衡：不把“总时最短”等同于公平，也不隐瞒照顾最远者带来的全组时间成本。
                      </p>
                    </div>
                  </div>
                );
              })()}

              {s.extraTotalMinutes != null &&
                s.maxSavingMinutes != null &&
                s.spreadSavingMinutes != null && (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3 text-xs leading-relaxed text-slate-700">
                    <strong>和「只求总时最短」比是有代价的：</strong>
                    {s.minTotalPairs} 组累计，大家合计多花 {s.extraTotalMinutes.toFixed(1)} 分钟，
                    换来最远的人少花 {s.maxSavingMinutes.toFixed(1)} 分钟、彼此差距缩小{" "}
                    {s.spreadSavingMinutes.toFixed(1)} 分钟。
                    合点的取舍是：不让某一个人为大家省下的几分钟买单。
                  </div>
                )}

              {worse.map((g) => (
                <div
                  key={g.id}
                  className="flex gap-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-900"
                >
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    <strong>{groupLabel(g)}合点更差：</strong>直线中点最远的人{" "}
                    {min(g.midpoint?.maxMinutes)} 分钟，合点推荐「{g.top1?.name}」要{" "}
                    {min(g.top1?.maxMinutes)} 分钟
                    {g.minTotal?.maxMinutes != null
                      ? `，只求总时最短的「${g.minTotal.name}」要 ${min(g.minTotal.maxMinutes)} 分钟`
                      : ""}
                    。中点只是一个坐标，附近不一定有能坐下来见面的地方，这一组它恰好落在交通便利处。我们把这一组如实保留在统计里。
                  </span>
                </div>
              ))}

              {/* Mobile card-per-group view (zero horizontal scrolling on 390px) */}
              <div className="space-y-2 sm:hidden">
                {data.groups.map((g) => {
                  const v = verdict(g);
                  const isExpanded = open === g.id;
                  return (
                    <div
                      key={g.id}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => setOpen(isExpanded ? null : g.id)}
                        className="min-h-[44px] w-full p-3 text-left transition hover:bg-slate-50/70"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                            <ChevronDown
                              className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition ${
                                isExpanded ? "rotate-180" : ""
                              }`}
                            />
                            <span>{groupLabel(g)}</span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                              {g.members.length} 人
                            </span>
                          </span>
                          <VerdictTag v={v} />
                        </div>

                        <div className="mt-2 space-y-1.5">
                          <MobileMetricRow label="合点推荐" p={g.top1} highlight />
                          <MobileMetricRow label="只求总时最短" p={g.minTotal} />
                          <MobileMetricRow label="直线中点" p={g.midpoint} />
                        </div>
                        {g.status !== "completed" && (
                          <p className="mt-2 text-xs text-slate-500">
                            {g.reason ?? "本组没有可比较的结果"}
                          </p>
                        )}
                      </button>

                      {isExpanded && (
                        <div className="border-t border-slate-100 bg-slate-50/80 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
                          出发：
                          {g.members
                            .map(
                              (m) =>
                                `${m.station}（${TRAVEL_MODE_META[m.travelMode]?.short ?? m.travelMode}，最多 ${m.maxMinutes} 分钟）`,
                            )
                            .join("、")}
                          <br />
                          实测候选 {g.checked} 个，其中 {g.feasible} 个全员在上限内。
                          {g.observedAt ? ` 路线采集于 ${beijingTime(g.observedAt)}。` : ""}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop balanced table (fits cleanly inside wide dialog with zero clipping) */}
              <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 sm:block">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] text-slate-500">
                    <tr>
                      <th className="whitespace-nowrap px-2.5 py-2">组别</th>
                      <th className="whitespace-nowrap px-2.5 py-2 text-teal-800">合点推荐</th>
                      <th className="whitespace-nowrap px-2.5 py-2">只求总时最短</th>
                      <th className="whitespace-nowrap px-2.5 py-2">直线中点</th>
                      <th className="whitespace-nowrap px-2.5 py-2 text-right">结果</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.groups.map((g) => {
                      const v = verdict(g);
                      return [
                        <tr
                          key={g.id}
                          className="cursor-pointer border-t border-slate-100 hover:bg-teal-50/30"
                          onClick={() => setOpen(open === g.id ? null : g.id)}
                        >
                          <td className="whitespace-nowrap px-2.5 py-2 align-top font-semibold text-slate-800">
                            <span className="inline-flex items-center gap-1">
                              <ChevronDown
                                className={`h-3 w-3 shrink-0 transition ${
                                  open === g.id ? "rotate-180" : ""
                                }`}
                              />
                              {groupLabel(g)}
                            </span>
                            <div className="pl-4 text-[11px] font-normal text-slate-500">
                              {g.members.length} 人
                            </div>
                          </td>
                          <>
                            <Cell p={g.top1} highlight />
                            <Cell p={g.minTotal} />
                            <Cell p={g.midpoint} />
                          </>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right align-top">
                            <VerdictTag v={v} />
                            {g.status !== "completed" && (
                              <p className="whitespace-normal text-slate-500">
                                {g.reason ?? "本组没有可比较的结果"}
                              </p>
                            )}
                          </td>
                        </tr>,
                        open === g.id && (
                          <tr key={g.id + "-detail"} className="bg-slate-50/70">
                            <td
                              colSpan={5}
                              className="px-3 py-2 text-[11px] leading-relaxed text-slate-600"
                            >
                              出发：
                              {g.members
                                .map(
                                  (m) =>
                                    `${m.station}（${TRAVEL_MODE_META[m.travelMode]?.short ?? m.travelMode}，最多 ${m.maxMinutes} 分钟）`,
                                )
                                .join("、")}
                              <br />
                              实测候选 {g.checked} 个，其中 {g.feasible} 个全员在上限内。
                              {g.observedAt ? ` 路线采集于 ${beijingTime(g.observedAt)}。` : ""}
                            </td>
                          </tr>
                        ),
                      ];
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500">
                每项依次为「最远的人 / 快慢差距 / 全员合计」分钟。点任意一组可看出发站点和交通方式。
              </p>

              <details className="rounded-2xl border border-slate-200 bg-white p-3 text-[11px] leading-relaxed text-slate-600">
                <summary className="cursor-pointer text-xs font-semibold text-slate-800">
                  方法与局限
                </summary>
                <p className="mt-2">
                  三种选法：合点推荐的第 1 名；在本次所有实测且全员不超时的候选里，全员合计最短的地点；成员出发网格坐标的算术平均点（直线中点），
                  同样按预约时刻实测路线。公交按预约时刻规划，驾车使用查询时的路况，骑行使用高德返回路线。随机种子{" "}
                  {data.seed}，数据生成于 {beijingTime(data.generatedAt)}。
                </p>
                <p className="mt-1.5">
                  局限：
                  {minCityGroups != null && maxCityGroups != null
                    ? minCityGroups === maxCityGroups
                      ? `每城只有 ${minCityGroups} 组，`
                      : `每城只有 ${minCityGroups}–${maxCityGroups} 组，`
                    : ""}
                  出发站点来自高德地铁站搜索结果，是便利样本；高德返回的是规划行程，不是实际到达时间；结论只描述这一批样本和这个时段。
                </p>
              </details>
            </div>
          )}
        </>
      )}
    </ToolDialog>
  );
}
