import { SlidersHorizontal } from "lucide-react";
import type { Hub, Member, Profile, SpatialComputeResult, Weights } from "@hedian/contracts";
import { ToolDialog } from "../../components/WorkspaceTools";

export const balanced = { tMax: 1, weather: 1, vibrancy: 1 };
type Strategy = typeof balanced;
const names: Record<keyof Strategy, string> = {
  tMax: "更照顾最远的人",
  weather: "天气影响",
  vibrancy: "周边人气（千舆）",
};

export function simulate(source: SpatialComputeResult, strategy: Strategy) {
  if (Object.values(strategy).every((v) => v === 1)) return source;
  const weights = { ...source.weights };
  for (const k of Object.keys(strategy) as (keyof Strategy)[]) weights[k] *= strategy[k];
  const sum = Object.values(weights).reduce((a, b) => a + b, 0);
  for (const k of Object.keys(weights) as (keyof Weights)[]) weights[k] /= sum;
  const candidates = source.candidates
    .map((h) => {
      const s = h.score,
        w = weights;
      const total =
        w.tMax * s.tMax +
        w.range * s.range +
        w.variance * s.variance +
        w.tMean * s.tMean +
        w.weather * (s.weatherPenalty ?? 0) +
        w.vibrancy * (1 - (s.vibrancy ?? 0)) +
        w.preference * (1 - (s.preferenceMatch ?? 0)) +
        w.livingCircle15 * (1 - (s.livingCircle15 ?? 0));
      return { ...h, score: { ...s, total } };
    })
    .sort((a, b) => a.score.total - b.score.total || a.rank - b.rank)
    .map((h, i) => ({ ...h, rank: i + 1 }));
  return { ...source, weights, candidates };
}

export function StrategyBar({
  value,
  change,
  weights,
}: {
  value: Strategy;
  change: (s: Strategy) => void;
  weights: Weights;
}) {
  const presets: [string, Strategy][] = [
    ["均衡公平", balanced],
    ["更照顾最远的人", { ...balanced, tMax: 4 }],
    ["雨天优先室内", { ...balanced, weather: 6 }],
    ["更看重人气", { ...balanced, vibrancy: 6 }],
  ];
  const isCustom = !Object.values(value).every((v) => v === 1);

  return (
    <details className="rounded-2xl border border-slate-200/90 bg-white p-3">
      <summary className="flex cursor-pointer items-center justify-between gap-2 text-xs font-bold text-slate-800">
        <span className="inline-flex items-center gap-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5 text-teal-600" />
          <span>换个侧重看看（What-If）</span>
        </span>
        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700">
          {isCustom ? "已调侧重" : "0 请求秒重排"}
        </span>
      </summary>
      <p className="mt-1.5 text-[11px] text-slate-500">
        只用已核验的真实路线与千舆数据即时重排，不会重新调用外部接口。
      </p>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {presets.map(([name, s]) => {
          const active =
            value.tMax === s.tMax &&
            value.weather === s.weather &&
            value.vibrancy === s.vibrancy;
          return (
            <button
              key={name}
              type="button"
              onClick={() => change(s)}
              className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition ${
                active
                  ? "border-teal-600 bg-teal-600 text-white shadow-2xs"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-400 hover:bg-teal-50/60"
              }`}
            >
              {name}
            </button>
          );
        })}
      </div>

      <div className="mt-3 space-y-2">
        {(Object.keys(names) as (keyof Strategy)[]).map((k) => {
          const enabled = Boolean(weights[k]);
          return (
            <label
              key={k}
              className="flex items-center justify-between gap-2 rounded-xl bg-slate-50/80 px-2.5 py-1.5 text-xs"
            >
              <span className="min-w-0 font-medium text-slate-700">{names[k]}</span>
              <div className="flex shrink-0 items-center gap-2">
                <input
                  type="range"
                  aria-label={names[k]}
                  min=".25"
                  max="6"
                  step=".25"
                  disabled={!enabled}
                  value={value[k]}
                  onChange={(e) => change({ ...value, [k]: +e.target.value })}
                  className="w-24 cursor-pointer accent-teal-600 disabled:cursor-not-allowed disabled:opacity-40 sm:w-28"
                />
                <output className="w-16 text-right font-mono text-[11px] text-slate-600">
                  {enabled ? `${value[k]}×` : "本次无数据"}
                </output>
              </div>
            </label>
          );
        })}
      </div>
    </details>
  );
}

function audience(p?: Profile) {
  if (!p) return "暂无画像";
  const raw = p.profile,
    overview = raw["总览"] as Record<string, unknown> | undefined,
    age = raw["年龄"] as Record<string, unknown> | undefined;
  const lead = Object.entries(age ?? {})
    .filter(([, v]) => Number.isFinite(Number(v)))
    .sort((a, b) => Number(b[1]) - Number(a[1]))[0];
  const total = Number(overview?.["总设备数"] ?? raw.count);
  const countText = Number.isFinite(total) ? `${total.toLocaleString("zh-CN")} 台设备` : "未知";
  return lead ? `${countText} · ${lead[0].replace("占比", "")}居多` : countText;
}

function audienceParts(p?: Profile): { count: string; lead: string | null } {
  if (!p) return { count: "暂无画像", lead: null };
  const raw = p.profile,
    overview = raw["总览"] as Record<string, unknown> | undefined,
    age = raw["年龄"] as Record<string, unknown> | undefined;
  const lead = Object.entries(age ?? {})
    .filter(([, v]) => Number.isFinite(Number(v)))
    .sort((a, b) => Number(b[1]) - Number(a[1]))[0];
  const total = Number(overview?.["总设备数"] ?? raw.count);
  return {
    count: Number.isFinite(total) ? `${total.toLocaleString("zh-CN")} 台设备` : "未知",
    lead: lead ? `${lead[0].replace("占比", "")}居多` : null,
  };
}

export function Compare({
  hubs,
  profiles,
  members,
  onClose,
}: {
  hubs: Hub[];
  profiles: Profile[];
  members: Member[];
  onClose: () => void;
}) {
  const [a, b] = hubs;
  const min = (d: number) => `${d.toFixed(1)} 分钟`;
  const delta = (d: number) => `${d > 0 ? "+" : ""}${d.toFixed(1)} 分钟`;
  const deltaTone = (d: number) =>
    d > 0.2 ? "text-rose-600" : d < -0.2 ? "text-emerald-700" : "text-slate-500";

  const memberRows = a.members.map((leg) => {
    const other = b.members.find((l) => l.memberId === leg.memberId);
    const name = members.find((m) => m.memberId === leg.memberId)?.displayName ?? "成员";
    const diff = other ? other.rawMinutes - leg.rawMinutes : null;
    return {
      id: leg.memberId,
      name,
      aText: min(leg.rawMinutes),
      bText: other ? min(other.rawMinutes) : "—",
      diff,
      diffText: diff != null ? delta(diff) : "—",
    };
  });

  const rangeDiff = b.rawRangeMinutes - a.rawRangeMinutes;

  return (
    <ToolDialog title="前两名逐人对比" onClose={onClose}>
      {/* Hub header pills */}
      <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
        {[a, b].map((h, idx) => (
          <div
            key={h.candidateId}
            className={`rounded-2xl border p-2.5 ${
              idx === 0
                ? "border-teal-200 bg-teal-50/70"
                : "border-slate-200 bg-slate-50/80"
            }`}
          >
            <div className="flex items-center gap-1.5">
              <span
                className={`shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                  idx === 0 ? "bg-teal-600 text-white" : "bg-slate-200 text-slate-700"
                }`}
              >
                第 {h.rank} 名
              </span>
              <span className="truncate font-bold text-slate-900">{h.center.name}</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-600">
              最远 {Math.round(h.maxRawMinutes)} 分钟 · 差距 {Math.round(h.rawRangeMinutes)} 分钟
            </div>
          </div>
        ))}
      </div>

      {/* Mobile card-per-row view (O8: crisp and readable at 390px, zero character breaks) */}
      <div className="space-y-2 sm:hidden">
        {memberRows.map((row) => (
          <div
            key={row.id}
            className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-2.5 text-xs"
          >
            <div className="font-bold text-slate-900">{row.name}</div>
            <div className="mt-1.5 grid grid-cols-3 gap-2 text-[11px]">
              <div>
                <div className="text-[10px] text-slate-500">第 1 名</div>
                <div className="font-mono font-semibold whitespace-nowrap text-teal-800">{row.aText}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">第 2 名</div>
                <div className="font-mono font-semibold whitespace-nowrap text-slate-700">{row.bText}</div>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-slate-500">第2−第1</div>
                <div className={`font-mono font-semibold whitespace-nowrap ${row.diff != null ? deltaTone(row.diff) : "text-slate-500"}`}>
                  {row.diffText}
                </div>
              </div>
            </div>
          </div>
        ))}

        <div className="rounded-xl border border-slate-200/80 bg-white p-2.5 text-xs">
          <div className="font-bold text-slate-900">快慢差距</div>
          <div className="mt-1.5 grid grid-cols-3 gap-2 text-[11px]">
            <div>
              <div className="text-[10px] text-slate-500">第 1 名</div>
              <div className="font-mono font-semibold whitespace-nowrap text-teal-800">{min(a.rawRangeMinutes)}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">第 2 名</div>
              <div className="font-mono font-semibold whitespace-nowrap text-slate-700">{min(b.rawRangeMinutes)}</div>
            </div>
            <div className="text-right">
              <div className="text-[10px] text-slate-500">第2−第1</div>
              <div className={`font-mono font-semibold whitespace-nowrap ${deltaTone(rangeDiff)}`}>{delta(rangeDiff)}</div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          {[a, b].map((h) => (
            <div key={h.candidateId} className="rounded-xl border border-slate-200/80 bg-white p-2.5">
              <div className="font-bold text-slate-700">第 {h.rank} 名顺路行程</div>
              <div className="mt-1 space-y-0.5 text-slate-600">
                {h.microItinerary.map((s) => (
                  <div key={s.order}>• {s.name}</div>
                ))}
              </div>
              <div className="mt-2 border-t border-slate-100 pt-1.5 text-[10px] text-slate-500">
                千舆人群：{audience(profiles.find((p) => p.candidateId === h.candidateId))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Desktop balanced comparison table */}
      <div className="hidden overflow-hidden rounded-2xl border border-slate-200/90 sm:block">
        <table className="w-full table-fixed text-xs">
          <thead>
            <tr className="bg-slate-50 text-slate-600">
              <th className="w-[22%] px-3 py-2.5 text-left font-semibold">对比项</th>
              <th className="w-[28%] px-3 py-2.5 text-left font-semibold text-teal-800">
                第 {a.rank} 名 · {a.center.name}
              </th>
              <th className="w-[28%] px-3 py-2.5 text-left font-semibold text-slate-800">
                第 {b.rank} 名 · {b.center.name}
              </th>
              <th className="w-[22%] px-3 py-2.5 text-right font-semibold">第 2 名 − 第 1 名</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {memberRows.map((row) => (
              <tr key={row.id} className="hover:bg-slate-50/70">
                <th className="px-3 py-2 text-left font-semibold text-slate-800">{row.name}</th>
                <td className="bg-teal-50/30 px-3 py-2 font-mono whitespace-nowrap text-teal-900">{row.aText}</td>
                <td className="px-3 py-2 font-mono whitespace-nowrap text-slate-700">{row.bText}</td>
                <td className={`px-3 py-2 text-right font-mono font-semibold whitespace-nowrap ${row.diff != null ? deltaTone(row.diff) : "text-slate-500"}`}>
                  {row.diffText}
                </td>
              </tr>
            ))}
            <tr className="bg-slate-50/40">
              <th className="px-3 py-2 text-left font-semibold text-slate-800">快慢差距</th>
              <td className="bg-teal-50/30 px-3 py-2 font-mono font-semibold whitespace-nowrap text-teal-900">{min(a.rawRangeMinutes)}</td>
              <td className="px-3 py-2 font-mono whitespace-nowrap text-slate-700">{min(b.rawRangeMinutes)}</td>
              <td className={`px-3 py-2 text-right font-mono font-semibold whitespace-nowrap ${deltaTone(rangeDiff)}`}>
                {delta(rangeDiff)}
              </td>
            </tr>
            <tr>
              <th className="px-3 py-2 text-left font-semibold text-slate-800">顺路行程</th>
              {[a, b].map((h, i) => (
                <td key={h.candidateId} className={`${i === 0 ? "bg-teal-50/30" : ""} px-3 py-2 text-[11px] leading-relaxed text-slate-700`}>
                  {h.microItinerary.map((s) => (
                    <div key={s.order}>• {s.name}</div>
                  ))}
                </td>
              ))}
              <td className="px-3 py-2 text-right font-mono whitespace-nowrap text-slate-600">
                {b.microItinerary.length - a.microItinerary.length > 0 ? "+" : ""}
                {b.microItinerary.length - a.microItinerary.length} 站
              </td>
            </tr>
            <tr>
              <th className="whitespace-nowrap px-3 py-2 text-left font-semibold text-slate-800">周边人群（千舆）</th>
              {[a, b].map((h, i) => {
                const info = audienceParts(profiles.find((p) => p.candidateId === h.candidateId));
                return (
                  <td key={h.candidateId} className={`${i === 0 ? "bg-teal-50/30" : ""} px-3 py-2 text-[11px] leading-relaxed text-slate-700`}>
                    <div className="whitespace-nowrap font-medium">{info.count}</div>
                    {info.lead && <div className="whitespace-nowrap text-[10px] text-slate-500">{info.lead}</div>}
                  </td>
                );
              })}
              <td className="px-3 py-2 text-right text-slate-500">—</td>
            </tr>
            {a.score.vibrancy !== null && b.score.vibrancy !== null && (
              <tr>
                <th className="px-3 py-2 text-left font-semibold text-slate-800">到访活力</th>
                {[a, b].map((h, i) => (
                  <td key={h.candidateId} className={`${i === 0 ? "bg-teal-50/30" : ""} px-3 py-2`}>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-teal-600"
                        style={{ width: `${Math.round(h.score.vibrancy! * 100)}%` }}
                      />
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-600">
                      {h.score.vibrancy!.toFixed(3)}
                    </div>
                  </td>
                ))}
                <td className="px-3 py-2 text-right font-mono text-slate-600">
                  {(b.score.vibrancy - a.score.vibrancy).toFixed(3)}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ToolDialog>
  );
}
