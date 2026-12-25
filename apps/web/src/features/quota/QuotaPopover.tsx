import { useEffect, useState } from "react";
import { Activity, Database, RefreshCw, ShieldCheck, X, Zap } from "lucide-react";
import type { Health, Quota } from "@hedian/contracts";
import { ToolDialog } from "../../components/WorkspaceTools";

interface Props {
  health: Health | null;
  quota: Quota | null;
  onRefresh: () => void;
}

type QianyuQuotaV5 = Quota["providers"]["qianyu"] & {
  dailyConsumed?: number;
  dailyLimit?: number | null;
  dailyRemaining?: number | null;
};

function renderAdapterStateLabel(state?: string) {
  if (state === "ok") return "● 已连通";
  if (state === "degraded") return "● 降级备用";
  if (state === "unconfigured") return "未配置";
  return "检测中";
}

function DailyGuardrailNote({ qy }: { qy: QianyuQuotaV5 }) {
  if (qy.dailyLimit == null) return null;
  const used = qy.dailyConsumed ?? 0;
  const rem = qy.dailyRemaining ?? Math.max(0, qy.dailyLimit - used);
  return (
    <div className="mt-2 flex items-center justify-between rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[10px] text-slate-600">
      <span>今日防刷日限额</span>
      <span className="font-mono font-semibold text-slate-800">
        已用 {used.toLocaleString()} / {qy.dailyLimit.toLocaleString()}（余 {rem.toLocaleString()}）
      </span>
    </div>
  );
}

export function QuotaPopover({ health, quota, onRefresh }: Props) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const qy = (quota?.providers.qianyu ?? null) as QianyuQuotaV5 | null;
  const isLocked = qy ? qy.limit === 0 : false;
  const qyRemaining = qy?.remaining ?? null;
  const searchUsed = quota?.providers.basicSearch.monthUsed ?? 0;
  const searchLimit = quota?.providers.basicSearch.monthLimit ?? 5000;

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label="配额与算力守护"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) onRefresh();
        }}
        className="hd-tap flex min-h-[36px] items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-teal-400 sm:min-h-0 sm:gap-2 sm:px-3 sm:py-1.5"
      >
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
        <span className="hidden sm:inline">配额守护</span>
        {qy !== null && (
          isLocked ? (
            <span className="rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800 sm:px-2 sm:text-[11px]">
              <span className="sm:hidden">只读</span>
              <span className="hidden sm:inline">千舆只读护盾</span>
            </span>
          ) : qyRemaining !== null ? (
            <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 sm:px-2 sm:text-[11px]">
              <span className="sm:hidden">余</span>
              <span className="hidden sm:inline">千舆余 </span>
              {qyRemaining.toLocaleString()}
            </span>
          ) : null
        )}
      </button>

      {open && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 bg-slate-900/20 sm:bg-transparent"
          />
          <div
            role="dialog"
            aria-label="服务状态与额度守护"
            className="fixed inset-x-3 top-15 z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto whitespace-normal rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-2xl sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-80"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div className="flex min-w-0 items-center gap-1.5 font-bold text-slate-900">
                <Activity className="h-4 w-4 shrink-0 text-teal-600" />
                <span className="truncate">服务状态与额度守护</span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={onRefresh}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 sm:min-h-0 sm:min-w-0"
                  title="刷新实时计数"
                  aria-label="刷新实时计数"
                >
                  <RefreshCw className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 sm:min-h-0 sm:min-w-0"
                  title="关闭配额面板"
                  aria-label="关闭配额面板"
                >
                  <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                </button>
              </div>
            </div>

            {/* Adapter Status */}
            <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
              {[
                { label: "高德 LBS", state: health?.adapters.amapLbs },
                { label: "高德 MCP", state: health?.adapters.amapMcp },
                { label: "高德千舆", state: health?.adapters.qianyu },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-slate-100 bg-slate-50/70 px-2 py-1.5"
                >
                  <div className="text-[10px] text-slate-500">{item.label}</div>
                  <div
                    className={`mt-0.5 text-[11px] font-semibold ${
                      item.state === "ok"
                        ? "text-emerald-600"
                        : item.state === "degraded"
                          ? "text-amber-600"
                          : "text-slate-500"
                    }`}
                  >
                    {renderAdapterStateLabel(item.state)}
                  </div>
                </div>
              ))}
            </div>

            {quota && (
              <div className="mt-3 space-y-2.5">
                <MeterRow
                  title="地点搜索额度（每次最多 3 次）"
                  used={searchUsed}
                  limit={searchLimit}
                  unit="次/月"
                />
                <MeterRow
                  title="高德路线规划额度"
                  used={quota.providers.lbs.monthUsed}
                  limit={quota.providers.lbs.monthLimit}
                  unit="次/月"
                />
                {/* Dedicated 3-column Qianyu Credit Ledger (O9) */}
                {qy && (
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-slate-800">
                        高德千舆积分账本
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-slate-500">
                        总池 {qy.contestBudget.toLocaleString()}
                      </span>
                    </div>

                    <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
                      <div className="rounded-lg border border-slate-200/70 bg-white px-1.5 py-1.5">
                        <div className="text-[10px] text-slate-500">已消费</div>
                        <div className="mt-0.5 font-mono text-xs font-bold text-slate-800">
                          {qy.consumed.toLocaleString()}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200/70 bg-white px-1.5 py-1.5">
                        <div className="text-[10px] text-slate-500">预留中</div>
                        <div className="mt-0.5 font-mono text-xs font-bold text-amber-700">
                          {qy.reserved.toLocaleString()}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200/70 bg-white px-1.5 py-1.5">
                        <div className="text-[10px] text-slate-500">剩余</div>
                        <div className={`mt-0.5 font-mono text-xs font-bold ${isLocked ? "text-teal-700" : "text-emerald-700"}`}>
                          {isLocked ? "已锁定" : qy.remaining.toLocaleString()}
                        </div>
                      </div>
                    </div>

                    {isLocked ? (
                      <div className="mt-2 rounded-lg border border-teal-200/80 bg-teal-50/80 px-2.5 py-1.5 text-[10px] leading-relaxed text-teal-900">
                        演示防扣费护盾已开启（上限锁为 0）：已缓存画像与等时圈照常免费展示，新增扣费严格为 0。
                      </div>
                    ) : (
                      <div className="mt-2">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                          <div
                            className={`h-full rounded-full transition-all ${
                              (qy.consumed + qy.reserved) / Math.max(1, qy.limit) > 0.8
                                ? "bg-rose-500"
                                : "bg-teal-600"
                            }`}
                            style={{
                              width: `${Math.max(2, Math.min(100, Math.round(((qy.consumed + qy.reserved) / Math.max(1, qy.limit)) * 100)))}%`,
                            }}
                          />
                        </div>
                        <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                          <span>安全上限 {qy.limit.toLocaleString()} 积分</span>
                          <span>失败自动退回预留</span>
                        </div>
                      </div>
                    )}
                    <DailyGuardrailNote qy={qy} />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <Zap className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    请求限速：<strong>≤ {quota.providers.lbs.qps} 次/秒</strong>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Database className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                    全端点 24h 缓存命中：
                    <strong>
                      {quota.cache.hitRate24h != null
                        ? `${Math.round(quota.cache.hitRate24h * 100)}%`
                        : "预热中"}
                    </strong>
                  </span>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function MeterRow({
  title,
  used,
  limit,
  unit,
}: {
  title: string;
  used: number;
  limit: number;
  unit: string;
}) {
  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-[11px]">
        <span className="font-medium text-slate-700">{title}</span>
        <span className="shrink-0 font-mono text-slate-500">
          {used.toLocaleString()} / {limit.toLocaleString()} {unit}
        </span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all ${
            pct > 80 ? "bg-rose-500" : pct > 50 ? "bg-amber-500" : "bg-teal-600"
          }`}
          style={{ width: `${Math.max(2, pct)}%` }}
        />
      </div>
    </div>
  );
}

/** Standalone modal variant of the Quota & Qianyu ledger (opened from the slim "更多" menu). */
export function QuotaDialog({
  health,
  quota,
  onRefresh,
  onClose,
}: Props & { onClose: () => void }) {
  const qy = (quota?.providers.qianyu ?? null) as QianyuQuotaV5 | null;
  const isLocked = qy ? qy.limit === 0 : false;
  const searchUsed = quota?.providers.basicSearch.monthUsed ?? 0;
  const searchLimit = quota?.providers.basicSearch.monthLimit ?? 5000;

  return (
    <ToolDialog title="服务状态与千舆积分账本" onClose={onClose}>
      <div className="space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-slate-500">实时读取 /api/v1/health 与 /api/v1/health/quota</span>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className="h-3 w-3" />
            <span>刷新</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            { label: "高德 LBS", state: health?.adapters.amapLbs },
            { label: "高德 MCP", state: health?.adapters.amapMcp },
            { label: "高德千舆", state: health?.adapters.qianyu },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-slate-100 bg-slate-50/70 px-2 py-2"
            >
              <div className="text-[10px] text-slate-500">{item.label}</div>
              <div
                className={`mt-0.5 text-[11px] font-semibold ${
                  item.state === "ok"
                    ? "text-emerald-600"
                    : item.state === "degraded"
                      ? "text-amber-600"
                      : "text-slate-500"
                }`}
              >
                {renderAdapterStateLabel(item.state)}
              </div>
            </div>
          ))}
        </div>

        {quota && (
          <div className="space-y-3">
            <MeterRow
              title="地点搜索额度（每次最多 3 次）"
              used={searchUsed}
              limit={searchLimit}
              unit="次/月"
            />
            <MeterRow
              title="高德路线规划额度"
              used={quota.providers.lbs.monthUsed}
              limit={quota.providers.lbs.monthLimit}
              unit="次/月"
            />
            {qy && (
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-800">高德千舆积分账本</span>
                  <span className="shrink-0 font-mono text-[10px] text-slate-500">
                    总池 {qy.contestBudget.toLocaleString()}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-slate-200/70 bg-white px-2 py-2">
                    <div className="text-[10px] text-slate-500">已消费</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-800">
                      {qy.consumed.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200/70 bg-white px-2 py-2">
                    <div className="text-[10px] text-slate-500">预留中</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-amber-700">
                      {qy.reserved.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200/70 bg-white px-2 py-2">
                    <div className="text-[10px] text-slate-500">剩余</div>
                    <div className={`mt-0.5 font-mono text-sm font-bold ${isLocked ? "text-teal-700" : "text-emerald-700"}`}>
                      {isLocked ? "已锁定" : qy.remaining.toLocaleString()}
                    </div>
                  </div>
                </div>
                {isLocked ? (
                  <div className="mt-2 rounded-lg border border-teal-200/80 bg-teal-50/80 px-2.5 py-1.5 text-[11px] text-teal-900">
                    演示防扣费护盾已开启（上限锁为 0）：已缓存画像与等时圈照常免费展示，新增扣费严格为 0。
                  </div>
                ) : (
                  <div className="mt-2">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className={`h-full rounded-full transition-all ${
                          (qy.consumed + qy.reserved) / Math.max(1, qy.limit) > 0.8
                            ? "bg-rose-500"
                            : "bg-teal-600"
                        }`}
                        style={{
                          width: `${Math.max(2, Math.min(100, Math.round(((qy.consumed + qy.reserved) / Math.max(1, qy.limit)) * 100)))}%`,
                        }}
                      />
                    </div>
                    <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                      <span>安全上限 {qy.limit.toLocaleString()} 积分</span>
                      <span>失败自动退回预留</span>
                    </div>
                  </div>
                )}
                <DailyGuardrailNote qy={qy} />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1">
                <Zap className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                请求限速：<strong>≤ {quota.providers.lbs.qps} 次/秒</strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Database className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                全端点 24h 缓存命中：
                <strong>
                  {quota.cache.hitRate24h != null
                    ? `${Math.round(quota.cache.hitRate24h * 100)}%`
                    : "预热中"}
                </strong>
              </span>
            </div>
          </div>
        )}
      </div>
    </ToolDialog>
  );
}
