import { useMemo } from "react";
import { Loader2 } from "lucide-react";
import type { Evaluation, EvaluationGroup } from "@hedian/contracts";
import { MEMBER_PALETTE, TRAVEL_MODE_META } from "../../lib/constants";

interface Props {
  evaluation: Evaluation | null;
  loading: boolean;
}

const shortCity = (city: string) => city.replace(/市$/, "");

function formatGroupTitle(g: EvaluationGroup): string {
  const n = /(\d+)$/.exec(g.id)?.[1];
  return n ? `${shortCity(g.city)}第 ${n} 组` : shortCity(g.city);
}

function getPairedMidpointGroups(evaluation: Evaluation | null): EvaluationGroup[] {
  if (!evaluation) return [];
  return evaluation.groups.filter(
    (g) =>
      g.status === "completed" &&
      g.top1?.maxMinutes != null &&
      g.midpoint?.maxMinutes != null &&
      g.members.length >= 2,
  );
}

/**
 * Deterministic, non-cherry-picked selection rule:
 * Among completed paired groups in /api/v1/evaluation, pick the group whose
 * farthest-person saving vs. geometric midpoint is closest to the overall median.
 */
export function selectMidpointTrapGroup(evaluation: Evaluation | null): EvaluationGroup | null {
  const paired = getPairedMidpointGroups(evaluation);
  if (!paired.length || !evaluation) return null;

  const savings = paired.map((g) => g.midpoint!.maxMinutes! - g.top1!.maxMinutes!);
  let target = evaluation.summary.medianMaxSaving;
  if (target == null) {
    const sorted = [...savings].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    target = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < paired.length; i++) {
    const dist = Math.abs(savings[i] - target);
    if (dist < bestDist - 1e-9) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return paired[bestIdx];
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function estimatePillWidth(text: string): number {
  let w = 14;
  for (const ch of text) {
    w += /[\u4e00-\u9fff]/.test(ch) ? 10.6 : 6.2;
  }
  return Math.ceil(w);
}

function starPath(cx: number, cy: number, outerR: number, innerR: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return pts.join(" ");
}

function diamondPath(cx: number, cy: number, r: number): string {
  return [
    `${cx.toFixed(1)},${(cy - r).toFixed(1)}`,
    `${(cx + r).toFixed(1)},${cy.toFixed(1)}`,
    `${cx.toFixed(1)},${(cy + r).toFixed(1)}`,
    `${(cx - r).toFixed(1)},${cy.toFixed(1)}`,
  ].join(" ");
}

/** Build a gently bowed quadratic Bezier path so dashed midpoint rays never overlap solid HeDian rays. */
function bowedRayPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  avoidX: number,
  avoidY: number,
  bowPx = 14,
): string {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  // Normal unit vector
  let nx = -dy / len;
  let ny = dx / len;
  // Bend away from avoidPoint (topPt) so the two families of lines visually separate
  const dot = (avoidX - mx) * nx + (avoidY - my) * ny;
  if (dot > 0) {
    nx = -nx;
    ny = -ny;
  }
  const cx = mx + nx * bowPx;
  const cy = my + ny * bowPx;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

interface PlacedLabelBox {
  x: number; // left of pill rect
  y: number; // top of pill rect
  w: number;
  h: number;
  textX: number;
  textY: number;
}

function placeLabelBox(
  px: number,
  py: number,
  text: string,
  W: number,
  H: number,
  placed: PlacedLabelBox[],
  dots: Array<{ x: number; y: number; r?: number }>,
  preferDirs: Array<[number, number]>,
): PlacedLabelBox {
  const w = estimatePillWidth(text);
  const h = 20;
  const margin = 8;

  const candidates: PlacedLabelBox[] = [];
  for (const [ox, oy] of preferDirs) {
    const rawX = ox >= 0 ? px + ox : px + ox - w;
    const rawY = oy >= 0 ? py + oy : py + oy - h;
    const x = clamp(rawX, margin, W - margin - w);
    const y = clamp(rawY, margin, H - margin - h);
    candidates.push({ x, y, w, h, textX: x + w / 2, textY: y + 13.5 });
  }
  // Centered above & below, plus further vertical offsets if crowded near central cluster
  for (const dy of [-32, 14, -48, 28]) {
    const x = clamp(px - w / 2, margin, W - margin - w);
    const y = clamp(py + dy, margin, H - margin - h);
    candidates.push({ x, y, w, h, textX: x + w / 2, textY: y + 13.5 });
  }
  // Left & right centered vertically
  for (const ox of [14, -14]) {
    const rawX = ox >= 0 ? px + ox : px + ox - w;
    const x = clamp(rawX, margin, W - margin - w);
    const y = clamp(py - h / 2, margin, H - margin - h);
    candidates.push({ x, y, w, h, textX: x + w / 2, textY: y + 13.5 });
  }

  let best = candidates[0];
  let bestPenalty = Infinity;
  for (const c of candidates) {
    let penalty = 0;
    // Penalize overlap with already placed labels
    for (const p of placed) {
      const ox = Math.max(0, Math.min(c.x + c.w + 4, p.x + p.w + 4) - Math.max(c.x - 4, p.x - 4));
      const oy = Math.max(0, Math.min(c.y + c.h + 4, p.y + p.h + 4) - Math.max(c.y - 4, p.y - 4));
      if (ox > 0 && oy > 0) penalty += ox * oy + 1200;
    }
    // Penalize overlap with ANY map dot (member dots, midpoint diamond, HeDian star)
    for (const d of dots) {
      const r = d.r ?? 12;
      const ox = Math.max(0, Math.min(c.x + c.w + 2, d.x + r) - Math.max(c.x - 2, d.x - r));
      const oy = Math.max(0, Math.min(c.y + c.h + 2, d.y + r) - Math.max(c.y - 2, d.y - r));
      if (ox > 0 && oy > 0) penalty += ox * oy + 1500;
    }
    // Slight preference to stay close to anchor point
    const distToDot = Math.hypot(c.textX - px, c.y + c.h / 2 - py);
    penalty += distToDot * 0.45;

    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      best = c;
    }
  }
  placed.push(best);
  return best;
}

export function MidpointTrapDiagram({ evaluation, loading }: Props) {
  const group = useMemo(() => selectMidpointTrapGroup(evaluation), [evaluation]);

  const geometry = useMemo(() => {
    if (!group || !group.midpoint || !group.top1) return null;
    const W = 440;
    const H = 276;
    const padX = 56;
    const padTop = 40;
    const padBottom = 40;

    const allCoords = [
      ...group.members.map((m) => m.coord),
      group.midpoint.coord,
      group.top1.coord,
    ];
    const meanLat = allCoords.reduce((s, c) => s + c.lat, 0) / allCoords.length;
    const cosLat = Math.cos((meanLat * Math.PI) / 180);

    const xs = allCoords.map((c) => c.lon * cosLat);
    const ys = allCoords.map((c) => c.lat);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const spanX = Math.max(1e-4, maxX - minX);
    const spanY = Math.max(1e-4, maxY - minY);
    const availW = W - padX * 2;
    const availH = H - padTop - padBottom;
    const scale = Math.min(availW / spanX, availH / spanY);
    const offsetX = padX + (availW - spanX * scale) / 2;
    const offsetY = padTop + (availH - spanY * scale) / 2;

    const project = (lon: number, lat: number) => ({
      x: offsetX + (lon * cosLat - minX) * scale,
      y: offsetY + (maxY - lat) * scale,
    });

    const midPt = project(group.midpoint.coord.lon, group.midpoint.coord.lat);
    const topPt = project(group.top1.coord.lon, group.top1.coord.lat);
    const memberPts = group.members.map((m, idx) => {
      const pt = project(m.coord.lon, m.coord.lat);
      return {
        ...m,
        ...pt,
        num: idx + 1,
        color: MEMBER_PALETTE[idx % MEMBER_PALETTE.length],
        modeShort: TRAVEL_MODE_META[m.travelMode]?.short ?? m.travelMode,
      };
    });

    const topShortName =
      group.top1.name.length > 8 ? `${group.top1.name.slice(0, 8)}…` : group.top1.name;
    const topLabelText = `★ 合点 · ${topShortName}`;
    const midLabelText = "◇ 直线中点";

    // Place labels in priority order (HeDian Top-1 -> Geometric Midpoint -> Member Stations)
    // with strict viewport clamping, dot exclusion, and non-overlap collision avoidance.
    const placed: PlacedLabelBox[] = [];
    const allDots = [
      { x: topPt.x, y: topPt.y, r: 14 },
      { x: midPt.x, y: midPt.y, r: 12 },
      ...memberPts.map((m) => ({ x: m.x, y: m.y, r: 12 })),
    ];
    const dx = topPt.x - midPt.x;
    const dy = topPt.y - midPt.y;

    const topLabel = placeLabelBox(topPt.x, topPt.y, topLabelText, W, H, placed, allDots, [
      dx >= 0 ? [12, -26] : [-12, -26],
      dx >= 0 ? [12, 12] : [-12, 12],
      dx >= 0 ? [-12, -26] : [12, -26],
      dx >= 0 ? [-12, 12] : [12, 12],
    ]);

    const midLabel = placeLabelBox(midPt.x, midPt.y, midLabelText, W, H, placed, allDots, [
      dx >= 0 ? [-12, dy <= 0 ? 12 : -26] : [12, dy <= 0 ? 12 : -26],
      dx >= 0 ? [-12, dy <= 0 ? -26 : 12] : [12, dy <= 0 ? -26 : 12],
      [12, 12],
      [-12, -26],
    ]);

    const cx = memberPts.reduce((s, p) => s + p.x, 0) / memberPts.length;
    const cy = memberPts.reduce((s, p) => s + p.y, 0) / memberPts.length;

    const labeledMembers = memberPts.map((m) => {
      const text = `${m.num}. ${m.station}·${m.modeShort}`;
      // Prefer placing toward the side with more interior room to prevent edge clipping
      const nearRight = m.x > W * 0.68;
      const nearLeft = m.x < W * 0.32;
      const belowCenter = m.y > cy;
      const dirs: Array<[number, number]> = nearRight
        ? [
            [-12, belowCenter ? 12 : -26],
            [-12, belowCenter ? -26 : 12],
            [12, belowCenter ? 12 : -26],
          ]
        : nearLeft
          ? [
              [12, belowCenter ? 12 : -26],
              [12, belowCenter ? -26 : 12],
              [-12, belowCenter ? 12 : -26],
            ]
          : [
              [m.x >= cx ? 12 : -12, belowCenter ? 12 : -26],
              [m.x >= cx ? -12 : 12, belowCenter ? 12 : -26],
              [m.x >= cx ? 12 : -12, belowCenter ? -26 : 12],
            ];
      const box = placeLabelBox(m.x, m.y, text, W, H, placed, allDots, dirs);
      return { ...m, labelText: text, box };
    });

    return {
      W,
      H,
      midPt,
      topPt,
      topLabelText,
      midLabelText,
      midLabel,
      topLabel,
      members: labeledMembers,
    };
  }, [group]);

  if (loading) {
    return (
      <div className="flex min-h-[280px] flex-col items-center justify-center gap-2 rounded-3xl border border-slate-200/90 bg-[#08161E] p-6 text-xs text-teal-200 shadow-sm">
        <Loader2 className="h-5 w-5 animate-spin text-teal-300" />
        <span>正在读取高德实测组局坐标…</span>
      </div>
    );
  }

  if (!group || !geometry || !group.midpoint || !group.top1) {
    return (
      <div className="flex min-h-[240px] flex-col justify-between rounded-3xl border border-slate-200/90 bg-[#08161E] p-5 text-slate-200 shadow-sm">
        <div className="flex items-center justify-between text-[11px] font-semibold text-teal-200">
          <span>地图中点 ≠ 路上中点</span>
          <span className="text-slate-400">实测数据暂不可用</span>
        </div>
        <p className="my-6 text-xs leading-relaxed text-slate-300">
          当前未能从 <code className="font-mono text-teal-300">/api/v1/evaluation</code> 读取实测组局坐标，因此不展示示意数字。你可以直接进入工作台查看实时路线对照。
        </p>
        <div className="text-[11px] text-slate-400">零编造原则：示意图仅使用接口返回的真实坐标与分钟数</div>
      </div>
    );
  }

  const midMax = group.midpoint.maxMinutes!;
  const topMax = group.top1.maxMinutes!;
  const saving = midMax - topMax;
  const groupTitle = formatGroupTitle(group);
  const pairedGroupsCount = getPairedMidpointGroups(evaluation).length;

  return (
    <figure
      data-testid="midpoint-trap-diagram"
      className="rounded-3xl border border-slate-200/90 bg-[#08161E] p-4 text-slate-100 shadow-md sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-bold text-teal-200">直线中点陷阱 · 固定路线样本</span>
        <span className="inline-flex items-center gap-1 rounded-full border border-teal-400/35 bg-teal-500/15 px-2.5 py-0.5 text-[11px] font-bold text-teal-200">
          {groupTitle} · 高德实测
        </span>
      </div>

      {/* Real-Coordinate SVG Projection (colorblind-safe shapes + non-overlapping curved rays + clamped pills) */}
      <svg
        viewBox={`0 0 ${geometry.W} ${geometry.H}`}
        className="mt-3 h-auto w-full"
        role="img"
        aria-label={`${groupTitle}真实站点、直线中点与合点推荐地点对比：最远的人从直线中点 ${midMax.toFixed(1)} 分钟变为合点 ${topMax.toFixed(1)} 分钟`}
      >
        <defs>
          <pattern id="trap-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(94,234,212,0.08)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={geometry.W} height={geometry.H} rx="14" fill="url(#trap-grid)" />

        {/* Bowed dashed rays to geometric midpoint (visually separated from solid HeDian rays) */}
        <g fill="none" stroke="#FDA4AF" strokeWidth="1.4" strokeDasharray="5 4" strokeOpacity="0.65">
          {geometry.members.map((m, idx) => (
            <path
              key={`mid-ray-${idx}`}
              d={bowedRayPath(
                m.x,
                m.y,
                geometry.midPt.x,
                geometry.midPt.y,
                geometry.topPt.x,
                geometry.topPt.y,
                16,
              )}
            />
          ))}
        </g>

        {/* Solid links from each real member station to HeDian Top-1 recommendation */}
        <g stroke="#2DD4BF" strokeWidth="2.2" strokeOpacity="0.88" strokeLinecap="round">
          {geometry.members.map((m, idx) => (
            <line
              key={`top-ray-${idx}`}
              x1={m.x}
              y1={m.y}
              x2={geometry.topPt.x}
              y2={geometry.topPt.y}
            />
          ))}
        </g>

        {/* Offset vector between geometric midpoint and HeDian Top-1 */}
        <line
          x1={geometry.midPt.x}
          y1={geometry.midPt.y}
          x2={geometry.topPt.x}
          y2={geometry.topPt.y}
          stroke="#FDE68A"
          strokeWidth="2"
          strokeDasharray="2 3"
          strokeOpacity="0.92"
        />

        {/* Member Station Dots (numbered badges for colorblind distinction) */}
        {geometry.members.map((m) => (
          <g key={`mem-dot-${m.num}`}>
            <circle cx={m.x} cy={m.y} r="10.5" fill={m.color} fillOpacity="0.22" />
            <circle cx={m.x} cy={m.y} r="7.5" fill={m.color} stroke="#08161E" strokeWidth="1.6" />
            <text
              x={m.x}
              y={m.y + 3.4}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="9.5"
              fontWeight="800"
            >
              {m.num}
            </text>
          </g>
        ))}

        {/* Geometric Midpoint Marker: Hollow Diamond + Cross (colorblind-safe distinct shape) */}
        <g>
          <polygon
            points={diamondPath(geometry.midPt.x, geometry.midPt.y, 8.5)}
            fill="#4C0519"
            stroke="#FDA4AF"
            strokeWidth="2"
          />
          <g stroke="#FFE4E6" strokeWidth="1.6" strokeLinecap="round">
            <line
              x1={geometry.midPt.x - 3}
              y1={geometry.midPt.y - 3}
              x2={geometry.midPt.x + 3}
              y2={geometry.midPt.y + 3}
            />
            <line
              x1={geometry.midPt.x + 3}
              y1={geometry.midPt.y - 3}
              x2={geometry.midPt.x - 3}
              y2={geometry.midPt.y + 3}
            />
          </g>
        </g>

        {/* HeDian Top-1 Hub Marker: 5-point Star with Gold Halo */}
        <g>
          <circle cx={geometry.topPt.x} cy={geometry.topPt.y} r="14" fill="#2DD4BF" fillOpacity="0.2" />
          <polygon
            points={starPath(geometry.topPt.x, geometry.topPt.y, 10, 4.8)}
            fill="#14B8A6"
            stroke="#FDE68A"
            strokeWidth="1.8"
          />
        </g>

        {/* Member Station Pill Labels (rendered on top of lines, strictly clamped inside viewBox) */}
        {geometry.members.map((m) => (
          <g key={`mem-lbl-${m.num}`}>
            <rect
              x={m.box.x}
              y={m.box.y}
              width={m.box.w}
              height={m.box.h}
              rx="6"
              fill="rgba(8,22,30,0.9)"
              stroke="rgba(148,163,184,0.38)"
              strokeWidth="1"
            />
            <text
              x={m.box.textX}
              y={m.box.textY}
              textAnchor="middle"
              fill="#F1F5F9"
              fontSize="10.2"
              fontWeight="700"
            >
              {m.labelText}
            </text>
          </g>
        ))}

        {/* Geometric Midpoint Pill Label */}
        <g>
          <rect
            x={geometry.midLabel.x}
            y={geometry.midLabel.y}
            width={geometry.midLabel.w}
            height={geometry.midLabel.h}
            rx="6"
            fill="rgba(76,5,25,0.94)"
            stroke="#FDA4AF"
            strokeWidth="1.1"
          />
          <text
            x={geometry.midLabel.textX}
            y={geometry.midLabel.textY}
            textAnchor="middle"
            fill="#FFE4E6"
            fontSize="10.5"
            fontWeight="800"
          >
            {geometry.midLabelText}
          </text>
        </g>

        {/* HeDian Top-1 Pill Label */}
        <g>
          <rect
            x={geometry.topLabel.x}
            y={geometry.topLabel.y}
            width={geometry.topLabel.w}
            height={geometry.topLabel.h}
            rx="6"
            fill="rgba(13,148,136,0.95)"
            stroke="#FDE68A"
            strokeWidth="1.2"
          />
          <text
            x={geometry.topLabel.textX}
            y={geometry.topLabel.textY}
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="10.5"
            fontWeight="800"
          >
            {geometry.topLabelText}
          </text>
        </g>
      </svg>

      {/* Colorblind-Safe Shape + Line Style Legend */}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-rose-300" aria-hidden="true" />
          <span className="font-bold text-rose-200">◇ 直线中点（虚线）</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-teal-300" aria-hidden="true" />
          <span className="font-bold text-amber-200">★ 合点推荐（实线）</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-teal-600 text-[10px] font-bold text-white" aria-hidden="true">1</span>
          <span>成员出发站</span>
        </span>
      </div>

      {/* Real Measured Comparison Readout */}
      <div className="mt-2.5 rounded-2xl border border-teal-400/25 bg-white/6 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-white">
            最远的人：直线中点{" "}
            <span className="font-mono text-rose-300 tabular-nums">{midMax.toFixed(1)} 分钟</span>
            <span className="mx-1.5 text-slate-400">→</span>
            合点{" "}
            <span className="font-mono text-teal-300 tabular-nums">{topMax.toFixed(1)} 分钟</span>
          </div>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-extrabold tabular-nums ${
              saving > 0
                ? "bg-teal-400/20 text-teal-200"
                : saving < 0
                  ? "bg-amber-400/20 text-amber-200"
                  : "bg-white/10 text-slate-200"
            }`}
          >
            {saving > 0
              ? `少 ${saving.toFixed(1)} 分钟`
              : saving < 0
                ? `多 ${Math.abs(saving).toFixed(1)} 分钟`
                : "持平"}
          </span>
        </div>

        {group.midpoint.overLimit != null &&
          group.top1.overLimit != null &&
          (group.midpoint.overLimit > 0 || group.top1.overLimit > 0) && (
            <div className="mt-1 text-[11px] text-slate-300">
              超出本人时间上限：直线中点{" "}
              <strong className="font-mono text-rose-300">{group.midpoint.overLimit} 人</strong> → 合点推荐{" "}
              <strong className="font-mono text-teal-300">{group.top1.overLimit} 人</strong>
            </div>
          )}
      </div>

      {/* Legend & Selection Rule Caption */}
      <figcaption className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] leading-relaxed text-slate-400">
        <span>
          样本：{groupTitle}（取 {pairedGroupsCount} 组中节省最接近中位数的一组，不挑极值）· 推荐「{group.top1.name}」
        </span>
        <span className="shrink-0 text-teal-300/90">数据来源：/api/v1/evaluation · 高德实测</span>
      </figcaption>
    </figure>
  );
}
