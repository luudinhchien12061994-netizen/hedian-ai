import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  CopyPlus,
  Loader2,
  MapPin,
  Sparkles,
  Users,
} from "lucide-react";
import type { Card, Care, Mode, TravelMode } from "@hedian/contracts";
import { appointment, nextMeetupSlot } from "@hedian/contracts";
import { api } from "../../lib/api";
import { CARE_DISCLAIMER, CARE_META, POPULAR_CITIES, TRAVEL_MODE_META, plazaCloneLabel } from "../../lib/constants";
import { PlaceInput, resolvePlace, type PickedPlace } from "../places/PlaceInput";

// Clones plan the same kind of slot as the demos (next 18:30 dinner / weekday 08:30 commute), not "right now".
const cloneTime = (mode: Mode) => appointment(nextMeetupSlot(mode));

interface Props {
  onCloned: (roomId: string, time: string, shareToken?: string, jobId?: string) => void;
}

export function PlazaView({ onCloned }: Props) {
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [modeFilter, setModeFilter] = useState<"" | Mode>("");
  const [sort, setSort] = useState<"recent" | "fairness" | "popular">("popular");
  const [cloneTarget, setCloneTarget] = useState<Card | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One quick clone at a time: a double click must not create two rooms.
  const [quickBusy, setQuickBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    api
      .listPlazaCards({ mode: modeFilter || undefined, sort, limit: 30 })
      .then((page) => live && setCards(page.items))
      .catch((e) => {
        if (!live) return;
        setCards([]);
        setError(e instanceof Error && e.message ? `广场加载失败：${e.message}` : "广场加载失败，请稍后刷新");
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [modeFilter, sort]);

  const quickClone = async (card: Card) => {
    if (quickBusy) return;
    setQuickBusy(card.cardId);
    setError(null);
    try {
      const dateTime = cloneTime(card.mode);
      const out = await api.clonePlazaCard(card.cardId, {
        displayName: "体验官",
        replaceAnchors: [],
        dateTime,
      });
      onCloned(out.room.room.roomId, dateTime, out.room.shareToken, out.job?.jobId);
    } catch (e) {
      setError(e instanceof Error && e.message ? `复刻失败：${e.message}` : "复刻失败，请稍后再试");
    } finally {
      setQuickBusy(null);
    }
  };

  return (
    <div className="hd-safe-bottom mx-auto h-full max-w-6xl overflow-y-auto px-3.5 pt-4 pb-6 sm:px-6 sm:py-6">
      {/* Plaza Hero Banner */}
      <div className="rounded-3xl border border-slate-200/90 bg-gradient-to-r from-slate-900 via-slate-800 to-teal-900 p-4 text-white shadow-lg sm:p-6">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-medium text-teal-200 sm:text-xs">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>公开实测样板与复刻广场</span>
            </div>
            <h2 className="mt-2 text-xl font-bold tracking-tight sm:text-2xl">
              同城宝藏局地图广场
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-teal-100">
              带实测摘要的卡片都由高德真实路网逐人算得，零模拟数据；暂无摘要的模板如实标注，复刻次数为真实计数。点「按我的位置复刻重算」，即可用自己的出发地重新计算。
            </p>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-300">
              每张卡片只保留玩法主题、偏好和公共见面地点，不含任何成员的出发位置；复刻时填上你和朋友在任意城市的出发地即可。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl bg-white/10 p-1 text-xs">
              {(
                [
                  ["", "全部场景"],
                  ["heju", "合聚 · 组局"],
                  ["hexie", "合栖 · 通勤"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setModeFilter(val)}
                  className={`min-h-[44px] rounded-lg px-3 py-1.5 font-medium transition sm:min-h-0 ${
                    modeFilter === val
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-200 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as any)}
              className="min-h-[44px] rounded-xl border border-white/20 bg-slate-900/60 px-3 py-2 text-xs text-white outline-none sm:min-h-0"
            >
              <option value="popular">按复刻热度</option>
              <option value="fairness">按公平度最优</option>
              <option value="recent">按最新发布</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </p>
      )}

      {/* Cards Grid */}
      {loading ? (
        <div className="flex h-64 items-center justify-center text-sm text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-teal-600" />
          正在加载同城宝藏局图谱…
        </div>
      ) : cards.length === 0 ? (
        !error && (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            这个分类下还没有卡片。算完一次后，在结果页「带到高德」里点「发布为宝藏局模板卡片」，玩法就会出现在这里。
          </div>
        )
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <div
              key={card.cardId}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs transition hover:-translate-y-0.5 hover:border-teal-400 hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      card.mode === "heju"
                        ? "bg-teal-50 text-teal-700"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {card.mode === "heju" ? "✨ 合聚组局" : "🏡 合栖选片区"}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500" title="复刻次数为服务端真实计数">
                    {card.city} · {plazaCloneLabel(card.cloneCount)}
                  </span>
                </div>

                <h3 className="mt-3 text-base font-bold text-slate-900 group-hover:text-teal-700">
                  {card.title}
                </h3>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                  {card.description || "基于高德真实路网逐人核验的跨区公平方案"}
                </p>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {card.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                    >
                      #{t}
                    </span>
                  ))}
                </div>

                <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5 text-slate-400" />
                    {card.anchorCount} 人 · {card.showcase?"示范模板":"房间实算"}
                  </span>
                  {card.publicHub ? (
                    <span className="inline-flex items-center gap-1 truncate font-medium text-slate-800">
                      <MapPin className="h-3.5 w-3.5 text-teal-600" />
                      {card.publicHub.name}
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 text-xs text-slate-600">{card.fairnessSummary?`${new Date(card.createdAt).toLocaleDateString("zh-CN",{timeZone:"Asia/Shanghai"})} · ${card.showcase?"历史实测":"已发布结果"} · 最远的人用掉本人可接受时间的 ${(card.fairnessSummary.maxNormalizedBurden*100).toFixed(0)}%`:"本模板暂无可比较的实测摘要"}</p>
              </div>

              <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3.5">
                {card.showcase && (
                  <button
                    type="button"
                    disabled={quickBusy !== null}
                    onClick={() => void quickClone(card)}
                    className="flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-xl bg-teal-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-60 sm:min-h-0"
                  >
                    {quickBusy === card.cardId ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    ) : (
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{quickBusy === card.cardId ? "正在复刻…" : "原样实测一次"}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCloneTarget(card)}
                  className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold transition sm:min-h-0 ${
                    card.showcase
                      ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      : "w-full bg-teal-600 text-white hover:bg-teal-700"
                  }`}
                >
                  <CopyPlus className="h-3.5 w-3.5 shrink-0" />
                  <span>按我的位置复刻重算</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Clone with Custom Anchors Modal */}
      {cloneTarget && (
        <CloneCardModal
          card={cloneTarget}
          onClose={() => setCloneTarget(null)}
          onSuccess={(...args) => {
            setCloneTarget(null);
            onCloned(...args);
          }}
        />
      )}
    </div>
  );
}

function CloneCardModal({
  card,
  onClose,
  onSuccess,
}: {
  card: Card;
  onClose: () => void;
  onSuccess: Props['onCloned'];
}) {
  const [city, setCity] = useState(card.city || "北京市");
  const [displayName, setDisplayName] = useState("我");
  const [rows, setRows] = useState<Array<{ address: string; mode: TravelMode; care?: Care; picked?: PickedPlace }>>([
    { address: "", mode: "transit" },
    { address: "", mode: "driving" },
  ]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleSubmit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const filled = rows.filter((r) => r.address.trim());
      if (filled.length < 2) {
        setErr("请至少输入 2 个同城出发地点以直接启动公平重算");
        setBusy(false);
        return;
      }
      const resolvedList = await Promise.all(
        filled.map(async (r) => ({
          ...(await resolvePlace(r.address, city, r.picked)),
          travelMode: r.mode,
          ...(r.care ? { care: r.care } : {}),
        })),
      );
      const dateTime = cloneTime(card.mode);
      const out = await api.clonePlazaCard(card.cardId, {
        displayName: displayName.trim() || "发起人",
        replaceAnchors: resolvedList,
        dateTime,
      });
      onSuccess(out.room.room.roomId, dateTime, out.room.shareToken, out.job?.jobId);
    } catch (e: any) {
      setErr(e?.message ?? "地址解析或复刻失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4">
      <div className="hd-safe-bottom max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-6">
        <h3 className="text-base font-bold text-slate-900">
          复刻「{card.title}」并按新起点重算
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          支持切换全国任意城市，出发地会自动模糊到约 500 米范围，不暴露精确地址。
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div>
            <label className="text-[11px] font-semibold text-slate-600">所在城市</label>
            <input
              list="hd-plaza-cities"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="如：武汉市、广州市"
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-teal-500 sm:min-h-0 sm:text-xs"
            />
            <datalist id="hd-plaza-cities">
              {POPULAR_CITIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-slate-600">你的昵称</label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-teal-500 sm:min-h-0 sm:text-xs"
            />
          </div>
        </div>

        <div className="mt-3 space-y-2">
          <div className="text-[11px] font-semibold text-slate-600">
            输入各成员出发地标 / 地铁站
          </div>
          {rows.map((r, idx) => (
            <div key={idx} className="flex flex-wrap gap-2 sm:flex-nowrap">
              <PlaceInput
                value={r.address}
                city={city}
                onChange={(text, picked) =>
                  setRows((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, address: text, picked } : item,
                    ),
                  )
                }
                placeholder={`成员 ${idx + 1} 起点（如：光谷广场 / 珠江新城）`}
                ariaLabel={`成员 ${idx + 1} 起点`}
                wrapperClassName="w-full min-w-0 sm:w-auto sm:flex-1"
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-teal-500 sm:min-h-0 sm:text-xs"
              />
              <select
                value={r.mode}
                aria-label={`成员 ${idx + 1} 出行方式`}
                onChange={(e) =>
                  setRows((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, mode: e.target.value as TravelMode } : item,
                    ),
                  )
                }
                className="min-h-[44px] flex-1 rounded-xl border border-slate-200 px-2.5 py-2 text-xs outline-none sm:min-h-0 sm:flex-none"
              >
                {Object.entries(TRAVEL_MODE_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.short}
                  </option>
                ))}
              </select>
              <select
                value={r.care ?? ""}
                title={CARE_DISCLAIMER}
                aria-label={`成员 ${idx + 1} 出行关怀`}
                onChange={(e) =>
                  setRows((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, care: (e.target.value || undefined) as Care | undefined } : item,
                    ),
                  )
                }
                className={`min-h-[44px] flex-1 rounded-xl border px-2 py-2 text-xs outline-none sm:min-h-0 sm:flex-none ${r.care ? "border-rose-300 text-rose-700" : "border-slate-200 text-slate-500"}`}
              >
                <option value="">无关怀</option>
                {(Object.keys(CARE_META) as Care[]).map((k) => (
                  <option key={k} value={k}>
                    {CARE_META[k].short}
                  </option>
                ))}
              </select>
            </div>
          ))}
          {card.mode === "heju" && rows.length < 6 && (
            <button
              type="button"
              onClick={() => setRows((p) => [...p, { address: "", mode: "transit" }])}
              className="min-h-[44px] text-xs font-medium text-teal-600 hover:underline sm:min-h-0"
            >
              + 再加一位同行人起点
            </button>
          )}
        </div>

        {err && (
          <div className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {err}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 sm:min-h-0"
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSubmit}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 sm:min-h-0"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>立即复刻并开始计算</span>
          </button>
        </div>
      </div>
    </div>
  );
}
