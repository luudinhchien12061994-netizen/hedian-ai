import { useEffect, useMemo, useRef } from "react";
import * as echarts from "echarts/core";
import {BarChart} from "echarts/charts";
import {GridComponent,LegendComponent,TooltipComponent} from "echarts/components";
import {CanvasRenderer} from "echarts/renderers";
import type { Hub, Member, Profile } from "@hedian/contracts";
import { MEMBER_PALETTE, TRAVEL_MODE_META } from "../lib/constants";
echarts.use([BarChart,GridComponent,LegendComponent,TooltipComponent,CanvasRenderer]);

export function FairnessComparisonChart({
  hub,
  members,
}: {
  hub: Hub;
  members: Member[];
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  const rows = useMemo(() => {
    return hub.members.map((leg, idx) => {
      const m = members.find((x) => x.memberId === leg.memberId);
      const modeLabel = TRAVEL_MODE_META[leg.route.mode]?.short ?? leg.route.mode;
      return {
        label: `${m?.displayName ?? `成员${idx + 1}`} (${modeLabel})`,
        raw: Number(leg.rawMinutes.toFixed(1)),
        burden: Number(leg.burdenMinutes.toFixed(1)),
        ratioPct: Math.round(leg.normalizedBurden * 100),
        km: (leg.route.distanceMeters / 1000).toFixed(1),
        transfers: leg.route.transfers,
        color: MEMBER_PALETTE[idx % MEMBER_PALETTE.length],
      };
    });
  }, [hub, members]);

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current);
    chart.setOption({
      animationDuration: 450,
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "rgba(15, 23, 42, 0.94)",
        borderWidth: 0,
        textStyle: { color: "#f8fafc", fontSize: 12 },
        formatter: (params: any) => {
          const i = params?.[0]?.dataIndex ?? 0;
          const r = rows[i];
          if (!r) return "";
          const wrap = document.createElement("div");
          const title = document.createElement("div");
          title.style.fontWeight = "600";
          title.style.marginBottom = "4px";
          title.textContent = r.label;
          wrap.appendChild(title);
          const tr = r.transfers != null ? ` · 换乘 ${r.transfers} 次` : "";
          const lines = [
            `实际通行：${r.raw} 分钟（${r.km} 公里${tr}）`,
            `体感负担：${r.burden} 分钟`,
            `占本人可接受时间：${r.ratioPct}%`,
          ];
          for (const line of lines) {
            const div = document.createElement("div");
            div.textContent = line;
            wrap.appendChild(div);
          }
          return wrap;
        },
      },
      legend: {
        top: 0,
        right: 0,
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { fontSize: 11, color: "#475569" },
        data: ["实际路线分钟", "折算体感负担"],
      },
      grid: { left: 8, right: 38, top: 28, bottom: 6, containLabel: true },
      xAxis: {
        type: "value",
        name: "分钟",
        nameTextStyle: { fontSize: 10, color: "#94a3b8" },
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: { fontSize: 10, color: "#64748b" },
      },
      yAxis: {
        type: "category",
        inverse: true,
        data: rows.map((r) => r.label),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { fontSize: 11, color: "#1e293b", fontWeight: 500 },
      },
      series: [
        {
          name: "实际路线分钟",
          type: "bar",
          barMaxWidth: 12,
          itemStyle: { color: "#0D9488", borderRadius: [0, 6, 6, 0] },
          data: rows.map((r) => r.raw),
        },
        {
          name: "折算体感负担",
          type: "bar",
          barMaxWidth: 12,
          itemStyle: { color: "#F59E0B", borderRadius: [0, 6, 6, 0] },
          label: {
            show: true,
            position: "right",
            fontSize: 10,
            color: "#64748b",
            formatter: (p: any) => `${rows[p.dataIndex]?.ratioPct ?? 0}%`,
          },
          data: rows.map((r) => r.burden),
        },
      ],
    });

    const onResize = () => chart.resize();
    const observer=new ResizeObserver(onResize);observer.observe(ref.current);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [rows]);

  const height = Math.max(150, rows.length * 46 + 44);
  return <div ref={ref} style={{ height }} className="w-full" />;
}

interface ParsedBucket {
  name: string;
  value: number;
}

function extractDimensionBuckets(raw: unknown): ParsedBucket[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .map((item: any) => {
        if (!item || typeof item !== "object") return null;
        const name = String(
          item.label ?? item.name ?? item.key ?? item.tag ?? item.category ?? "",
        );
        const val = Number(
          item.ratio ?? item.percent ?? item.percentage ?? item.count ?? item.value ?? NaN,
        );
        return name && Number.isFinite(val) ? { name, value: Number(val.toFixed(2)) } : null;
      })
      .filter((x): x is ParsedBucket => Boolean(x));
  }
  if (typeof raw === "object") {
    const entries = Object.entries(raw as Record<string, unknown>);
    const direct = entries
      .map(([k, v]) => {
        const num = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
        return Number.isFinite(num) ? { name: k, value: Number(num.toFixed(2)) } : null;
      })
      .filter((x): x is ParsedBucket => Boolean(x));
    if (direct.length) return direct;
    for (const [, v] of entries) {
      const nested = extractDimensionBuckets(v);
      if (nested.length) return nested;
    }
  }
  return [];
}

export function QianyuProfileCharts({ profile }: { profile: Profile }) {
  const dataObj = (profile.profile ?? {}) as Record<string, any>;
  const overviewObj = dataObj["总览"] ?? dataObj.overview ?? null;

  const normalizeBuckets = (raw: unknown): ParsedBucket[] => {
    const base = extractDimensionBuckets(raw);
    return base.map((b) => ({
      name: b.name.replace(/占比$/, ""),
      value: b.value > 0 && b.value <= 1 ? Number((b.value * 100).toFixed(1)) : b.value,
    }));
  };

  const sexBuckets = useMemo(
    () =>
      normalizeBuckets(
        dataObj["性别"] ?? dataObj.sex ?? dataObj.gender ?? dataObj.profiles?.sex,
      ),
    [dataObj],
  );
  const ageBuckets = useMemo(
    () => normalizeBuckets(dataObj["年龄"] ?? dataObj.age ?? dataObj.profiles?.age),
    [dataObj],
  );
  const occBuckets = useMemo(
    () =>
      normalizeBuckets(
        dataObj["职业"] ??
          dataObj.occupation ??
          dataObj.job ??
          dataObj.profiles?.occupation,
      ),
    [dataObj],
  );

  const scalarMetrics = useMemo(() => {
    const out: Array<{ k: string; v: string }> = [];
    if (overviewObj && typeof overviewObj === "object") {
      for (const [k, v] of Object.entries(overviewObj)) {
        const num = Number(v);
        out.push({
          k,
          v: Number.isFinite(num) ? num.toLocaleString() : String(v),
        });
      }
    }
    for (const [k, v] of Object.entries(dataObj)) {
      if (typeof v === "number" || (typeof v === "string" && v.length < 32)) {
        out.push({ k, v: String(v) });
      }
    }
    return out.slice(0, 6);
  }, [dataObj, overviewObj]);

  const barRef = useRef<HTMLDivElement | null>(null);
  const activeBars = ageBuckets.length ? ageBuckets : occBuckets;

  useEffect(() => {
    if (!barRef.current || !activeBars.length) return;
    const chart = echarts.init(barRef.current);
    chart.setOption({
      tooltip: { trigger: "axis" },
      grid: { left: 8, right: 16, top: 14, bottom: 8, containLabel: true },
      xAxis: {
        type: "category",
        data: activeBars.map((b) => b.name),
        axisLabel: { fontSize: 10, color: "#475569", interval: 0, rotate: activeBars.length > 5 ? 20 : 0 },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: { fontSize: 10, color: "#94a3b8" },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 22,
          itemStyle: { color: "#0D9488", borderRadius: [6, 6, 0, 0] },
          data: activeBars.map((b) => b.value),
        },
      ],
    });
    const onResize = () => chart.resize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      chart.dispose();
    };
  }, [activeBars]);

  const hasVolumeMetric = scalarMetrics.some((m) => /设备|人数|客流|总量/.test(m.k));

  const fmtDay = (s: string) =>
    /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-xl bg-teal-50/80 px-3 py-2 text-xs text-teal-900">
        <span className="min-w-0 leading-relaxed">
          {fmtDay(profile.startTime)} 至 {fmtDay(profile.endTime)} · 半径 {profile.radius} 米 ·{" "}
          {hasVolumeMetric ? "真实到访设备聚合" : "暂未返回覆盖总量"}
        </span>
        <span className="shrink-0 whitespace-nowrap rounded-full bg-white/85 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
          高德千舆官方实测
        </span>
      </div>

      {scalarMetrics.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {scalarMetrics.map((m) => (
            <div key={m.k} className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2">
              <div className="text-[11px] text-slate-500">{m.k}</div>
              <div className="mt-0.5 text-sm font-bold text-slate-800">{m.v}{m.k.includes("设备")?" 台":""}</div>
            </div>
          ))}
        </div>
      )}

      {sexBuckets.length > 0 && (
        <div className="rounded-xl border border-slate-200/80 bg-white p-3">
          <div className="mb-2 text-xs font-semibold text-slate-700">到访人群性别构成</div>
          <div className="flex flex-wrap gap-2">
            {sexBuckets.map((b) => (
              <span
                key={b.name}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700"
              >
                <span>{b.name}</span>
                <strong className="text-teal-700">{b.value}%</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      {activeBars.length > 0 && (
        <div className="rounded-xl border border-slate-200/80 bg-white p-3">
          <div className="mb-1 text-xs font-semibold text-slate-700">
            {ageBuckets.length ? "年龄段活跃度分布" : "职业结构特征"}
          </div>
          <div ref={barRef} className="h-40 w-full" />
        </div>
      )}

      {occBuckets.length > 0 && ageBuckets.length > 0 && (
        <div className="rounded-xl border border-slate-200/80 bg-white p-3">
          <div className="mb-2 text-xs font-semibold text-slate-700">职业画像标签</div>
          <div className="flex flex-wrap gap-1.5">
            {occBuckets.map((b) => (
              <span
                key={b.name}
                className="rounded-lg border border-indigo-100 bg-indigo-50/70 px-2.5 py-1 text-[11px] text-indigo-800"
              >
                {b.name} · <strong>{b.value}%</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      {!sexBuckets.length && !activeBars.length && (
        <pre className="max-h-44 overflow-auto rounded-xl bg-slate-900 p-3 text-[11px] text-slate-100">
          {JSON.stringify(profile.profile, null, 2)}
        </pre>
      )}
    </div>
  );
}
