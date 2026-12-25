import { useEffect, useMemo, useState } from "react";
import { FileText, Printer, X } from "lucide-react";
import type { BaselineComparison, Hub, Member, Mode, RoomSnapshot, SpatialComputeResult } from "@hedian/contracts";
import { CARE_RULES,compareTrips,type Agreement } from "@hedian/contracts";
import { api } from "../../lib/api";
import { CARE_DISCLAIMER, CARE_META, CATEGORY_LABELS, TRAVEL_MODE_META, candidateSideWalkLabel, carePlanText } from "../../lib/constants";
import { BRAND } from "../../content/story";

const m1 = (v: number) => v.toFixed(1);
const bj = (iso: string) => new Date(iso).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
const WEIGHT_LABELS: Record<keyof SpatialComputeResult["weights"], string> = {
  tMax: "最远者负担",
  variance: "负担方差",
  range: "成员差距",
  tMean: "平均负担",
  weather: "天气暴露",
  vibrancy: "周边人气（千舆）",
  preference: "偏好匹配",
  livingCircle15: "15 分钟生活圈",
};

const PRINT_CSS = `
@media print {
  @page { size: A4; margin: 14mm; }
  body * { visibility: hidden !important; }
  .hd-report-print, .hd-report-print * { visibility: visible !important; }
  .hd-report-print { position: absolute !important; inset: 0 auto auto 0 !important; width: 100% !important; box-shadow: none !important; border: 0 !important; }
  .hd-report-noprint { display: none !important; }
  .hd-report-scroll { overflow: visible !important; max-height: none !important; }
}`;

/**
 * 团队出行公平报告：把一次计算整理成可交付给行政 / 组织者的文档（浏览器打印即可另存 PDF）。
 * 所有数字取自当次计算结果与三种选法对照接口；拿不到的数据不写。
 */
export function TeamReport({
  snapshot,
  agreement,
  consent,
  meetAt,
  result,
  hub,
  members,
  mode,
  roomTitle,
  onClose,
}: {
  snapshot?:RoomSnapshot;
  meetAt?:string;
  agreement?:Agreement;
  consent?:NonNullable<RoomSnapshot['decisionConsents']>[number];
  result: SpatialComputeResult;
  hub: Hub;
  members: Member[];
  mode: Mode;
  roomTitle: string;
  onClose: () => void;
}) {
  const [baseline, setBaseline] = useState<BaselineComparison | null>(null);
  const [baselineState, setBaselineState] = useState<"loading" | "ok" | "unavailable">("loading");
  const generatedAt = useMemo(() => new Date().toISOString(), []);

  useEffect(() => {
    let live = true;
    api
      .fetchBaseline(result.jobId)
      .then((b) => {
        if (!live) return;
        setBaseline(b);
        setBaselineState("ok");
      })
      .catch(() => live && setBaselineState("unavailable"));
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Mark it handled so the judge tour underneath does not close too.
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      live = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [result.jobId, onClose]);

  const [masked,setMasked]=useState(true);
  const name = (id: string) => masked?`成员 ${members.findIndex(m=>m.memberId===id)+1}`:members.find((m) => m.memberId === id)?.displayName ?? "成员";
  const elapsed=meetAt&&snapshot?.decision?Math.max(0,Math.round((Date.parse(snapshot.decision.confirmedAt)-Date.parse(snapshot.room.createdAt))/1000)):null;
  const outcomes={chosen:'去了确认地点',original:'去了原店',alternative:'去了其他备选',other:'另选地点',cancelled:'活动取消'};
  const managed=snapshot?.managedSeats?.length;
  const member = (id: string) => members.find((m) => m.memberId === id);
  const legs = [...hub.members].sort((a, b) => b.rawMinutes - a.rawMinutes);
  const farthest = legs[0];
  const total = hub.members.reduce((s, l) => s + l.rawMinutes, 0);
  const city = members.find((m) => m.anchor?.city)?.anchor?.city ?? "";
  // Same rule as BaselineCard / poster / tour: no headline saving when the two sides used different time bases.
  const midpointSaving =
    baseline &&
    baseline.timeComparable !== false &&
    baseline.midpoint.maxRawMinutes != null &&
    baseline.midpoint.members.length===hub.members.length
      ? baseline.midpoint.maxRawMinutes - hub.maxRawMinutes
      : null;
  const weights = (Object.keys(WEIGHT_LABELS) as (keyof typeof WEIGHT_LABELS)[]).filter((k) => result.weights[k] > 0);
  const timeBases = new Set(hub.members.map((l) => l.route.timeBasis));
  const careRows = hub.members.filter((l) => member(l.memberId)?.preferences.care);
  const cmp = result.careComparison ?? null;
  const observedAt = hub.sources.find((s) => s.provider === "amap-lbs")?.observedAt ?? null;

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-slate-900/60 p-2 sm:p-6" role="dialog" aria-modal="true" aria-label="出行公平报告">
      <style>{PRINT_CSS}</style>
      <article className="hd-report-print relative w-full max-w-[820px] rounded-2xl border border-slate-200 bg-white text-slate-800 shadow-2xl">
        <div className="hd-report-noprint sticky top-0 z-10 flex items-center justify-between gap-2 rounded-t-2xl border-b border-slate-100 bg-white/95 px-4 py-2.5 backdrop-blur">
          <span className="hidden items-center gap-1.5 text-xs font-bold text-slate-700 sm:inline-flex">
            <FileText className="h-4 w-4 text-teal-600" />
            出行公平报告（可打印 / 另存为 PDF）
          </span>
          <div className="flex items-center gap-1.5">
            <label className="flex min-h-10 items-center gap-1 text-xs"><input type="checkbox" checked={masked} onChange={e=>setMasked(e.target.checked)}/>隐藏昵称与房名</label>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <Printer className="h-3.5 w-3.5" />
              打印 / 存 PDF
            </button>
            <button type="button" onClick={onClose} aria-label="关闭报告" className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="hd-report-scroll space-y-5 px-5 py-5 text-[13px] leading-relaxed sm:px-8 sm:py-7">
          <header className="border-b-2 border-teal-600 pb-3">
            <div className="text-[11px] font-semibold tracking-wide text-teal-700">
              {BRAND.name} V9.2 · 出行公平报告
            </div>
            <h1 className="mt-1 break-all text-xl font-bold text-slate-900">{masked?'团队出行公平报告':roomTitle}</h1>
            <p className="mt-1 text-[12px] text-slate-500">
              {city ? `${city} · ` : ""}
              {hub.members.length} 人 · {mode === "heju" ? "多人见面选址" : "双人通勤选片区"}
              {result.audit?.dateTime ? ` · 出发时间 ${bj(result.audit.dateTime)}（北京时间）` : ""} · 生成于 {bj(generatedAt)}
            </p>
          </header>

          {mode==='heju'&&snapshot&&managed!=null&&<section className="border-l-2 border-teal-600 pl-3" data-testid="organizer-summary">
            <h2 className="font-bold text-slate-900">组织者摘要 · {meetAt?'已定案':'协商中'}</h2>
            <p>房主 1 人 · 独立加入 {members.length-1-managed} 人 · 房主代填 {managed} 人（其中待接手 {Object.keys(snapshot.pendingSeats??{}).length} 人）</p>
            {elapsed!==null&&<p>建局至定案 {Math.floor(elapsed/60)} 分 {elapsed%60} 秒（含等待） · {snapshot.feedback?`房主自报：${outcomes[snapshot.feedback.outcome]}`:'暂无可见回访'}。导航点击不代表到店。</p>}
          </section>}

          <section>
            <h2 className="text-sm font-bold text-slate-900">一、推荐结论</h2>
            <div className="mt-2 rounded-xl border border-teal-200 bg-teal-50/60 p-3">
              <p>
                {meetAt?'房主已确认':'当前选择'} <strong>「{hub.center.name}」</strong>
                （{CATEGORY_LABELS[hub.center.category ?? "other"] ?? "公共空间"}
                {hub.center.businessArea ? ` · ${hub.center.businessArea}` : ""}），第 {hub.rank} 名。
              </p>
              <p className="mt-1">
                最远的人是 {farthest ? name(farthest.memberId) : "—"}，路上 <strong>{m1(hub.maxRawMinutes)} 分钟</strong>；快慢相差{" "}
                <strong>{m1(hub.rawRangeMinutes)} 分钟</strong>；全员合计 <strong>{m1(total)} 分钟</strong>。
              </p>
              {hub.selectionSource==='assistant'&&<p className="mt-1">此具体门店由 AI 找店发现，已加入本轮并按当前成员、出发时间与行程条件重新核验；门店价格及现场接待条件仍以商家确认为准。</p>}
              {meetAt&&<p>集合时间 {bj(meetAt)}（北京时间） · {hub.center.address}</p>}
              {consent&&agreement&&<p>约定第 {agreement.revision} 版 · 需本人许可 {consent.required} 人，已接受 {consent.accepted} 人，暂不接受 {consent.declined} 人，未回复 {consent.required-consent.accepted-consent.declined} 人。仅统计独立加入且行程增加的成员。</p>}
              {!masked&&<p className="mt-1 break-all text-xs text-slate-500">任务 {result.jobId} · 地点 {hub.candidateId}</p>}
              {result.audit?.original&&<p>原店「{result.audit.original.place.name}」 · {result.audit.original.members.some(m=>m.rawMinutes===null||m.reason==='unknown')?'核验不完整':`最长 ${m1(Math.max(...result.audit.original.members.map(m=>m.rawMinutes!)))} 分钟，合计 ${m1(result.audit.original.members.reduce((s,m)=>s+m.rawMinutes!,0))} 分钟，${result.audit.original.members.filter(m=>m.overLimit).length} 人超限`}</p>}
              {midpointSaving != null && (
                <p className="mt-1">
                  对照直线中点：最远的人{midpointSaving >= 0 ? "少" : "多"} <strong>{m1(Math.abs(midpointSaving))} 分钟</strong>
                  {baseline?.midpoint.offsetMetersToTop1 != null ? `（直线中点距推荐点 ${Math.round(baseline.midpoint.offsetMetersToTop1)} 米）` : ""}。
                </p>
              )}
            </div>
          </section>

          <section>
            <h2 className="text-sm font-bold text-slate-900">二、时间 AA 账单（逐人路上时间）</h2>
            {agreement&&<div className="my-2 border-l-2 border-teal-600 pl-3 text-xs leading-relaxed">
              <strong>{compareTrips(result,hub)} · 全组净增上限 {agreement.group==null?'不限':`${agreement.group} 分钟`}</strong>
              <p>参照{result.audit?.original?.eligible?'原店':'合计最短可行地点'} · {result.candidates.length} 处符合当前约定</p>
              {result.audit?.original&&legs.map(l=>{
                const previous=result.audit?.original?.members.find(m=>m.memberId===l.memberId)?.rawMinutes;
                const delta=previous==null?null:Math.round((l.rawMinutes-previous)*60);
                return <p key={l.memberId}>{name(l.memberId)} · {delta===null?'原店待核验':delta===0?'与原店相同':`比原店${delta>0?'多':'少'} ${Math.floor(Math.abs(delta)/60)} 分 ${Math.abs(delta)%60} 秒`}</p>;
              })}
            </div>}
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[560px] border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-slate-300 text-left text-slate-500">
                    <th className="py-1.5 pr-2 font-semibold">成员</th>
                    <th className="py-1.5 pr-2 font-semibold">方式</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">路上（分钟）</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">体感负担 / 本人上限</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">换乘</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">步行</th>
                    <th className="py-1.5 font-semibold">关怀</th>
                  </tr>
                </thead>
                <tbody>
                  {legs.map((l) => {
                    const m = member(l.memberId);
                    const care = m?.preferences.care ?? null;
                    const walk = l.route.walkingMinutes;
                    return (
                      <tr key={l.memberId} className="border-b border-slate-100">
                        <td className="py-1.5 pr-2 font-semibold text-slate-900">{name(l.memberId)}</td>
                        <td className="py-1.5 pr-2">{TRAVEL_MODE_META[l.route.mode]?.short ?? l.route.mode}</td>
                        <td className="py-1.5 pr-2 text-right font-mono">{m1(l.rawMinutes)}</td>
                        <td className="py-1.5 pr-2 text-right font-mono">{Math.round(l.normalizedBurden * 100)}%</td>
                        <td className="py-1.5 pr-2 text-right font-mono">{l.route.transfers ?? "—"}</td>
                        <td className="py-1.5 pr-2 text-right font-mono">
                          {walk != null ? `${m1(walk)} 分` : l.route.walkingMeters != null ? `${Math.round(l.route.walkingMeters)} 米` : "—"}
                        </td>
                        <td className="py-1.5">{care ? CARE_META[care].short : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              体感负担 = 路线分钟 + 换乘与步行的折算（产品参数），再除以本人可接受的最长时间；排序优先压低其中最大的那一项。
            </p>
          </section>

          <section>
            <h2 className="text-sm font-bold text-slate-900">三、候选地点对比</h2>
            <table className="mt-2 w-full border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-slate-300 text-left text-slate-500">
                  <th className="py-1.5 pr-2 font-semibold">名次</th>
                  <th className="py-1.5 pr-2 font-semibold">地点</th>
                  <th className="py-1.5 pr-2 text-right font-semibold">最远者</th>
                  <th className="py-1.5 pr-2 text-right font-semibold">成员差距</th>
                  <th className="py-1.5 text-right font-semibold">全员合计</th>
                </tr>
              </thead>
              <tbody>
                {result.candidates.map((c) => (
                  <tr key={c.candidateId} className={`border-b border-slate-100 ${c.candidateId === hub.candidateId ? "bg-teal-50/60" : ""}`}>
                    <td className="py-1.5 pr-2">第 {c.rank} 名</td>
                    <td className="py-1.5 pr-2 font-semibold text-slate-900">{c.center.name}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{m1(c.maxRawMinutes)}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{m1(c.rawRangeMinutes)}</td>
                    <td className="py-1.5 text-right font-mono">{m1(c.members.reduce((s, l) => s + l.rawMinutes, 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {result.audit?.fullComparison&&result.audit.feasible>result.candidates.length&&<p className="mt-1 text-[11px] text-slate-500">路线和个人行程条件通过 {result.audit.feasible} 处，其中 {result.audit.feasible-result.candidates.length} 处超出本轮绕行约定。</p>}
            {!result.audit?.fullComparison&&!!result.audit?.dominatedCount && (
              <p className="mt-1 text-[11px] text-slate-500">另有 {result.audit.dominatedCount} 个地点被淘汰：总有别的地点让每个人都不更吃力。</p>
            )}
          </section>

          <section>
            <h2 className="text-sm font-bold text-slate-900">四、三种选法对照（同一组人、同一出发时间）</h2>
            {baselineState === "loading" && <p className="mt-2 text-[12px] text-slate-500">正在读取对照数据…</p>}
            {baselineState === "unavailable" && <p className="mt-2 text-[12px] text-slate-500">本次对照数据暂不可用，未列出。</p>}
            {baseline && baselineState === "ok" && (
              <>
                <table className="mt-2 w-full border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-slate-300 text-left text-slate-500">
                      <th className="py-1.5 pr-2 font-semibold">选法</th>
                      <th className="py-1.5 pr-2 font-semibold">地点</th>
                      <th className="py-1.5 pr-2 text-right font-semibold">最远者</th>
                      <th className="py-1.5 pr-2 text-right font-semibold">成员差距</th>
                      <th className="py-1.5 text-right font-semibold">全员合计</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-slate-100">
                      <td className="py-1.5 pr-2">直线中点</td>
                      <td className="py-1.5 pr-2">各人位置取平均</td>
                      <td className="py-1.5 pr-2 text-right font-mono">{baseline.midpoint.maxRawMinutes != null ? m1(baseline.midpoint.maxRawMinutes) : "缺测"}</td>
                      <td className="py-1.5 pr-2 text-right font-mono">{baseline.midpoint.rawRangeMinutes != null ? m1(baseline.midpoint.rawRangeMinutes) : "缺测"}</td>
                      <td className="py-1.5 text-right font-mono">{baseline.midpoint.totalMinutes != null ? m1(baseline.midpoint.totalMinutes) : "缺测"}</td>
                    </tr>
                    {baseline.minTotal && (
                      <tr className="border-b border-slate-100">
                        <td className="py-1.5 pr-2">只求总时最短</td>
                        <td className="py-1.5 pr-2">{baseline.minTotal.name}</td>
                        <td className="py-1.5 pr-2 text-right font-mono">{m1(baseline.minTotal.maxRawMinutes)}</td>
                        <td className="py-1.5 pr-2 text-right font-mono">{m1(baseline.minTotal.rawRangeMinutes)}</td>
                        <td className="py-1.5 text-right font-mono">{m1(baseline.minTotal.totalMinutes)}</td>
                      </tr>
                    )}
                    <tr className="border-b border-slate-100 bg-teal-50/60">
                      <td className="py-1.5 pr-2 font-semibold">{meetAt?'确认地点':'当前选择'}</td>
                      <td className="py-1.5 pr-2 font-semibold">{hub.center.name}</td>
                      <td className="py-1.5 pr-2 text-right font-mono">{m1(hub.maxRawMinutes)}</td>
                      <td className="py-1.5 pr-2 text-right font-mono">{m1(hub.rawRangeMinutes)}</td>
                      <td className="py-1.5 text-right font-mono">{m1(total)}</td>
                    </tr>
                  </tbody>
                </table>
                <p className="mt-1 text-[11px] text-slate-500">
                  直线中点的路线由高德实测（{bj(baseline.midpoint.observedAt)}）
                  {baseline.timeComparable === false ? "；与正式计算的时间口径不完全一致，仅作参考" : ""}。
                </p>
              </>
            )}
          </section>

          {(cmp || careRows.length > 0) && (
            <section>
              <h2 className="text-sm font-bold text-slate-900">五、关怀出行</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-[12px]">
                {careRows.map((l) => {
                  const care = member(l.memberId)!.preferences.care!;
                  const rule = CARE_RULES[care];
                  const side = l.route.candidateSideWalkingMinutes ?? null;
                  return (
                    <li key={l.memberId}>
                      {name(l.memberId)}（{CARE_META[care].label}，上限：换乘 {rule.maxTransfers} 次、{candidateSideWalkLabel(mode)} {rule.maxWalk} 分钟）：
                      {l.route.mode === "transit"
                        ? `${candidateSideWalkLabel(mode)} ${side != null ? `${m1(side)} 分钟` : "未知"}，换乘 ${l.route.transfers != null ? `${l.route.transfers} 次` : "未知"}，整趟步行 ${l.route.walkingMinutes != null ? `${m1(l.route.walkingMinutes)} 分钟` : "未知"}${carePlanText(l.route) ? `（${carePlanText(l.route)}）` : ""}。`
                        : `${TRAVEL_MODE_META[l.route.mode]?.short ?? l.route.mode}出行，不检查换乘与步行。`}
                    </li>
                  );
                })}
                {cmp?.withCare && cmp.withoutCare && (
                  <li>
                    {cmp.changedWinner
                      ? `开启关怀后第一名由「${cmp.withoutCare.name}」变为「${cmp.withCare.name}」`
                      : `开启与不开启关怀都选中「${cmp.withCare.name}」`}
                    {cmp.otherMembersDeltaMinutes != null && Math.abs(cmp.otherMembersDeltaMinutes) >= 0.05
                      ? `；其他成员合计${cmp.otherMembersDeltaMinutes > 0 ? "多花" : "少花"} ${m1(Math.abs(cmp.otherMembersDeltaMinutes))} 分钟`
                      : ""}
                    。
                  </li>
                )}
              </ul>
              <p className="mt-1 text-[11px] text-slate-500">{CARE_DISCLAIMER}</p>
            </section>
          )}

          <section>
            <h2 className="text-sm font-bold text-slate-900">{cmp || careRows.length > 0 ? "六" : "五"}、方法与口径</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[12px] text-slate-700">
              <li>
                先排除不满足硬约束的地点，再综合比较最大相对负担、方差、极差、平均负担和场景因素。本次权重：
                {weights.map((k) => `${WEIGHT_LABELS[k]} ${(result.weights[k] * 100).toFixed(1)}%`).join("、")}。
              </li>
              <li>
                路线来自高德 Web 服务{observedAt ? `（观测于 ${bj(observedAt)}）` : ""}；
                {timeBases.has("requested") ? "公交按预约时刻查询" : ""}
                {timeBases.has("requested") && timeBases.has("queryTime") ? "，" : ""}
                {timeBases.has("queryTime") ? "部分路线按查询时路况计算" : ""}。实际出行可能因路况变化而不同。
              </li>
              {result.audit && (
                <li>
                  本次实测 {result.audit.checked} 个候选，路线类调用 {result.audit.lbsCalls} 次
                  {result.audit.qianyu ? `，千舆积分新增消耗 ${result.audit.qianyu.creditsConsumed}` : ""}。
                </li>
              )}
              <li>成员位置只精确到约 500 米网格，本报告不含任何成员的精确住址。</li>
            </ul>
          </section>

          <footer className="border-t border-slate-200 pt-3 text-[11px] text-slate-500">
            {BRAND.name} · {BRAND.claim} · 本报告根据当次计算自动生成
          </footer>
        </div>
      </article>
    </div>
  );
}
