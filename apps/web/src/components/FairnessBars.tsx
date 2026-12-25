import { useMemo } from "react";
import type { Hub, Member } from "@hedian/contracts";
import { MEMBER_PALETTE, TRAVEL_MODE_META } from "../lib/constants";
import { barPercent } from '../lib/projection';

/**
 * Lightweight zero-dependency fairness bar comparison chart for the first-screen verdict.
 * Avoids pulling the ~474 KB echarts chunk on initial load while preserving full clarity
 * (actual route minutes vs perceived burden minutes + personal time-budget percentage).
 */
export function FairnessBars({
  hub,
  members,
  hovered,
  onHover,
}: {
  hub: Hub;
  members: Member[];
  hovered?: string | null;
  onHover?: (id: string | null) => void;
}) {
  const { rows, axisMax } = useMemo(() => {
    const list = hub.members.map((leg, idx) => {
      const m = members.find((x) => x.memberId === leg.memberId);
      const modeLabel = TRAVEL_MODE_META[leg.route.mode]?.short ?? leg.route.mode;
      return {
        memberId: leg.memberId,
        name: m?.displayName ?? `成员 ${idx + 1}`,
        modeLabel,
        raw: leg.rawMinutes,
        burden: leg.burdenMinutes,
        ratioPct: Math.round(leg.normalizedBurden * 100),
        km: (leg.route.distanceMeters / 1000).toFixed(1),
        transfers: leg.route.transfers,
        color: MEMBER_PALETTE[idx % MEMBER_PALETTE.length],
      };
    });
    const peak = Math.max(15, ...list.flatMap((r) => [r.raw, r.burden]));
    const niceMax = Math.ceil(peak / 10) * 10;
    return { rows: list, axisMax: niceMax };
  }, [hub, members]);

  const ticks = useMemo(() => [0, Math.round(axisMax / 2), axisMax], [axisMax]);

  if (!rows.length) return null;

  return (
    <div className="space-y-2" aria-label="逐人实际路程与体感负担对比图">
      {/* Legend */}
      <div className="flex flex-wrap items-center justify-end gap-3 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-teal-600" />
          <span>实际路程分钟</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-amber-500" />
          <span>折算体感负担</span>
        </span>
      </div>

      {/* Horizontal Grouped Bars */}
      <div className="space-y-2">
        {rows.map((r) => {
          const rawPct = barPercent(r.raw, axisMax);
          const burdenPct = barPercent(r.burden, axisMax);
          const isHovered = hovered === r.memberId;
          const transferNote = r.transfers != null ? ` · 换乘 ${r.transfers} 次` : "";
          return (
            <div
              key={r.memberId}
              onMouseEnter={() => onHover?.(r.memberId)}
              onMouseLeave={() => onHover?.(null)}
              title={`${r.name}（${r.modeLabel}）\n实际通行：${r.raw.toFixed(1)} 分钟（${r.km} 公里${transferNote}）\n体感负担：${r.burden.toFixed(1)} 分钟\n体感负担占本人时间预算：${r.ratioPct}%`}
              className={`rounded-xl px-2 py-1.5 transition ${
                isHovered ? "bg-teal-50/70 ring-1 ring-teal-400" : "hover:bg-slate-50"
              }`}
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: r.color }}
                  />
                  <span className="truncate font-semibold text-slate-800">{r.name}</span>
                  <span className="shrink-0 text-[10px] text-slate-500">({r.modeLabel})</span>
                </div>
                <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-slate-600">
                  {Math.round(r.raw)} 分
                  <span className="ml-1.5 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-medium text-slate-500">
                    体感占预算 {r.ratioPct}%
                  </span>
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-teal-600 transition-all duration-300"
                      style={{ width: `${rawPct}%` }}
                    />
                  </div>
                  <span className="w-11 shrink-0 text-right font-mono text-[10px] tabular-nums text-teal-700">
                    {r.raw.toFixed(1)} 分
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-amber-500 transition-all duration-300"
                      style={{ width: `${burdenPct}%` }}
                    />
                  </div>
                  <span className="w-11 shrink-0 text-right font-mono text-[10px] tabular-nums text-amber-700">
                    {r.burden.toFixed(1)} 分
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Axis scale ticks */}
      <div className="flex items-center justify-between pr-13 pl-2 font-mono text-[10px] text-slate-500">
        {ticks.map((t) => (
          <span key={t}>{t} 分钟</span>
        ))}
      </div>
    </div>
  );
}
