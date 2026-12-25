import { useState } from "react";
import {
  Check,
  Coffee,
  CloudSun,
  Crosshair,
  Link2,
  Loader2,
  MapPin,
  Plus,
  Rocket,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
} from "lucide-react";
import type {
  Care,
  Coord,
  Member,
  Mode,
  Preset,
  RoomSnapshot,
  TravelMode,
} from "@hedian/contracts";
import { api } from "../../lib/api";
import { copyTextToClipboard } from "../../lib/copy";
import {
  CARE_DISCLAIMER,
  CARE_META,
  COMPUTE_STAGES,
  GRID_PRIVACY_NOTE,
  MEMBER_PALETTE,
  POPULAR_CITIES,
  REVEAL_META,
  SOLO_ROOM_HINT,
  TRAVEL_MODE_META,
  budgetHint,
  careRuleText,
  getCategoriesForMode,
} from "../../lib/constants";
import { BudgetField, BudgetHintNote } from "../../components/BudgetField";
import { SCENARIOS, scenarioOfPreset, TOUR_ANCHORS, type ScenarioId } from "../../content/story";
import { PlaceInput, resolvePlace, type PickedPlace } from "../places/PlaceInput";
import {SeatInvite} from './SeatInvite';

const PRESET_GROUP_ORDER = ["friends", "family", "home", "team"] as const satisfies readonly ScenarioId[];
const PRESET_GROUP_TONE: Record<(typeof PRESET_GROUP_ORDER)[number], string> = {
  friends: "text-teal-700",
  family: "text-rose-700",
  home: "text-sky-700",
  team: "text-indigo-700",
};
const scenarioShort = (id: ScenarioId) => SCENARIOS.find((s) => s.id === id)?.label.split(" · ")[0] ?? "";
const presetChipLabel = (p: Preset) =>
  p.presetId==='chengdu'?'成都 · 天府三街组':
  `${p.city.replace(/市$/, "")} · ${p.mode === "hexie" && p.anchorCount === 2 ? "双人" : `${p.anchorCount}人`}`;

interface Props {
  commandBar:React.ReactNode;
  hovered:string|null;
  onHover:(id:string|null)=>void;
  presets: Preset[];
  snapshot: RoomSnapshot | null;
  shareToken: string | null;
  activePresetId: string | null;
  computing: boolean;
  computeProgress: { stage: string; message: string; percent: number } | null;
  computeIssue?: { message: string; retryable: boolean; timedOut?: boolean } | null;
  weatherPolicy: "adaptive" | "ignore";
  durationMinutes: number;
  dateTime:string;
  onChangeDateTime:(value:string)=>void;
  onChangeWeatherPolicy: (p: "adaptive" | "ignore") => void;
  onChangeDuration: (m: number) => void;
  onLaunchPreset: (presetId: string) => void;
  onTeaDraft:()=>void;
  onOpenCreateModal: () => void;
  onRefreshRoom: () => Promise<void>;
  onStartCompute: () => void;
  onRetryCompute?: () => void;
  onRefreshCompute?: () => void;
  onRequestMapPick: (target: { type: "new" } | { type: "member"; memberId: string; label: string }) => void;
  pickedForNew: Coord | null;
  onClearPickedForNew: () => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function RoomPanel({
  commandBar,hovered,onHover,
  presets,
  snapshot,
  shareToken,
  activePresetId,
  computing,
  computeProgress,
  computeIssue = null,
  weatherPolicy,
  durationMinutes,
  dateTime,onChangeDateTime,
  onChangeWeatherPolicy,
  onChangeDuration,
  onLaunchPreset,
  onTeaDraft,
  onOpenCreateModal,
  onRefreshRoom,
  onStartCompute,
  onRetryCompute,
  onRefreshCompute,
  onRequestMapPick,
  pickedForNew,
  onClearPickedForNew,
  onToast,
}: Props) {
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [addingOpen, setAddingOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newAddress, setNewAddress] = useState("");
  const [newPicked, setNewPicked] = useState<PickedPlace | null>(null);
  const [newMode, setNewMode] = useState<TravelMode>("transit");
  const [newMaxMin, setNewMaxMin] = useState<number>(90);
  const [newCare, setNewCare] = useState<Care | "">("");
  const [addingBusy, setAddingBusy] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);

  const room = snapshot?.room ?? null;
  const members = snapshot?.members ?? [];
  const isOwner =
    members.find((m) => m.memberId === snapshot?.selfMemberId)?.role === "owner";
  const roomCity =
    members.find((m) => m.anchor?.city)?.anchor?.city ?? "北京市";

  const copyInviteUrl = async () => {
    if (!room || !shareToken) {
      onToast("当前会话为受邀成员视角，请联系房主获取分享链接", "err");
      return;
    }
    const url = `${window.location.origin}/?join=${encodeURIComponent(
      room.roomId,
    )}&token=${encodeURIComponent(shareToken)}`;
    const ok = await copyTextToClipboard(url);
    if (!ok) {
      window.prompt('请复制以下群邀请链接，仅发给同行人',url);
      return;
    }
    setCopiedInvite(true);
    onToast("邀请链接已复制：发到群里，朋友打开就能填自己的出发地并投票");
    setTimeout(() => setCopiedInvite(false), 2200);
  };

  const handleQuickAddMember = async () => {
    if (!room) return;
    setAddingBusy(true);
    try {
      let anchorPayload: {
        label: string;
        coord: Coord;
        city?: string;
        district?: string;
        adcode?: string;
      };

      if (pickedForNew) {
        anchorPayload = {
          label: newAddress.trim() || "地图点选位置",
          coord: pickedForNew,
          city: roomCity,
        };
      } else {
        if (!newAddress.trim()) {
          onToast("请输入出发地标/地铁站，或点击「图上点选」", "err");
          setAddingBusy(false);
          return;
        }
        anchorPayload = await resolvePlace(newAddress, roomCity, newPicked);
      }

      await api.addMember(room.roomId, {
        displayName: newName.trim() || `同行人 ${members.length + 1}`,
        anchor: anchorPayload,
        travelMode: newMode,
        maxMinutes: newMaxMin,
        revealLevel: "grid",
        preferences: {
          categories: room.mode === "heju" ? ["food", "cafe"] : ["market", "park"],
          avoid: [],
          ...(newCare ? { care: newCare } : {}),
        },
      });
      setNewName("");
      setNewAddress("");
      setNewPicked(null);
      setNewCare("");
      onClearPickedForNew();
      setAddingOpen(false);
      await onRefreshRoom();
      onToast("已添加成员（位置只保留约 500 米网格）");
    } catch (e: any) {
      onToast(e?.message ?? "添加成员失败", "err");
    } finally {
      setAddingBusy(false);
    }
  };

  const categoriesMeta = getCategoriesForMode(room?.mode ?? "heju");
  const presetGroups = PRESET_GROUP_ORDER.map((id) => ({
    id,
    label: scenarioShort(id),
    items: presets.filter((p) => scenarioOfPreset(p) === id),
  })).filter((g) => g.items.length > 0);
  const presetCityCount = new Set(presets.map((p) => p.city)).size;

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="min-h-0 flex-1 overflow-y-auto lg:flex lg:flex-col lg:overflow-hidden">
      {/* 1. Showcase presets grouped by scenario (one scrollable row on mobile, one row per scenario on desktop) */}
      <div data-tour={TOUR_ANCHORS.presets} className="border-b border-slate-100 bg-[#F8F9F6] px-3 py-2 lg:shrink-0 lg:px-3.5 lg:py-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold tracking-wide text-slate-600">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal-600" />
            一键看示范{presetCityCount ? ` · ${presetCityCount} 城真实路网` : ""}
          </span>
          <button
            type="button"
            onClick={onOpenCreateModal}
            className="hd-tap inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-teal-700 lg:min-h-0"
          >
            <Plus className="h-3 w-3" />
            <span>新建我的组局</span>
          </button>
        </div>

        <div className="mt-1.5 flex flex-nowrap gap-3 overflow-x-auto pb-0.5 lg:mt-1.5 lg:block lg:space-y-1 lg:overflow-visible lg:pb-0">
          {presetGroups.map((g) => (
            <div key={g.id} className="flex shrink-0 items-center gap-1.5 lg:items-start">
              <span className={`shrink-0 text-[10px] font-bold lg:w-[54px] lg:pt-1 ${PRESET_GROUP_TONE[g.id]}`}>{g.label}</span>
              <div className="flex shrink-0 gap-1 lg:min-w-0 lg:flex-1 lg:flex-wrap">
              {g.id==='friends'&&<button type="button" disabled={computing} onClick={onTeaDraft} className="inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-teal-200 bg-teal-50 px-2 text-[11px] font-bold text-teal-800 hover:bg-teal-100 disabled:opacity-50 lg:min-h-0 lg:py-0.5"><Coffee size={12}/>成都茶局建局</button>}
              {g.items.map((p) => {
                const active = activePresetId === p.presetId;
                return (
                  <button
                    key={p.presetId}
                    type="button"
                    disabled={computing}
                    title={`${p.title}｜${p.description}`}
                    onClick={() => onLaunchPreset(p.presetId)}
                    className={`hd-tap shrink-0 whitespace-nowrap rounded-lg border px-2 py-0.5 text-[11px] font-medium transition ${
                      active
                        ? "border-teal-600 bg-teal-600 text-white shadow-2xs"
                        : "border-slate-200/90 bg-white text-slate-700 hover:border-teal-400 hover:text-teal-700"
                    }`}
                  >
                    {presetChipLabel(p)}
                  </button>
                );
              })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Scrollable Collaborative Room Body */}
      <div className="space-y-2 px-3 pt-2 pb-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {commandBar}
        {!room ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center">
            <MapPin className="mx-auto h-7 w-7 text-teal-600" />
            <div className="mt-2 text-sm font-bold text-slate-800">
              点上方任一城市看示范，或新建自己的组局
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              全国任意城市可用（如武汉、广州、南京、西安）：用高德路网逐人核对路线时间，并参考天气和千舆周边人气。
            </p>
          </div>
        ) : (
          <>
            {/* Room Header & Invite Link */}
            <div className="rounded-2xl border border-slate-200/90 bg-gradient-to-br from-slate-50 via-white to-teal-50/40 p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    <span className="text-[11px] font-semibold text-teal-700">
                      {room.mode === "heju" ? "合聚 · 多人组局" : "合栖 · 双人选片区"}
                    </span>
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700" title={`成员位置${GRID_PRIVACY_NOTE}`}>
                      位置已模糊到 500 米
                    </span>
                  </div>
                  <h3 className="mt-0.5 text-sm font-bold text-slate-900">
                    {room.title}
                  </h3>
                </div>

                {shareToken && (
                  <button
                    type="button"
                    onClick={copyInviteUrl}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-teal-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 shadow-2xs transition hover:bg-teal-50 lg:min-h-0 lg:px-2.5 lg:text-[11px]"
                  >
                    {copiedInvite ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedInvite ? "已复制链接" : "邀请好友"}</span>
                  </button>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  {roomCity} · {members.length}/{room.settings.maxMembers} 人
                </span>
                <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />多人实时同步</span>
              </div>
            </div>

            {/* Members List */}
            <div data-tour={TOUR_ANCHORS.members} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  成员与出发地（{members.length}）
                </span>
                {isOwner && members.length < room.settings.maxMembers && (
                  <button
                    type="button"
                    onClick={() => {if(!addingOpen)setNewMaxMin(room.mode==='heju'?90:75);setAddingOpen((v) => !v);}}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-100 lg:min-h-0 lg:px-2.5 lg:py-1 lg:text-[11px]"
                  >
                    <UserPlus className="h-3.5 w-3.5 lg:h-3 lg:w-3" />
                    <span>{addingOpen ? "收起" : "添加成员"}</span>
                  </button>
                )}
              </div>

              {/* Quick-Add Member Form */}
              {addingOpen && isOwner && (
                <div ref={el=>{if(el&&!el.dataset.shown){el.dataset.shown='1';el.scrollIntoView({block:'nearest'});}}} className="rounded-lg border border-teal-200 bg-teal-50/40 p-3 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder={`昵称（默认 同行人 ${members.length + 1}）`}
                      className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-base outline-none focus:border-teal-500 lg:min-h-0 lg:text-xs"
                    />
                    <select
                      value={newMode}
                      onChange={(e) => setNewMode(e.target.value as TravelMode)}
                      className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-base outline-none lg:min-h-0 lg:text-xs"
                    >
                      {Object.entries(TRAVEL_MODE_META).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex gap-1.5">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute top-3.5 left-2.5 z-10 h-3.5 w-3.5 text-slate-400 lg:top-2" />
                      <PlaceInput
                        value={
                          pickedForNew
                            ? `图上点选 (${pickedForNew.lon.toFixed(3)}, ${pickedForNew.lat.toFixed(3)})`
                            : newAddress
                        }
                        readOnly={Boolean(pickedForNew)}
                        city={roomCity}
                        onChange={(text, p) => { setNewAddress(text); setNewPicked(p ?? null); }}
                        placeholder={`输入${roomCity}地铁站/商圈地标`}
                        ariaLabel="新成员出发地"
                        wrapperClassName="w-full"
                        className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white py-1.5 pr-2 pl-8 text-base outline-none focus:border-teal-500 lg:min-h-0 lg:text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        pickedForNew
                          ? onClearPickedForNew()
                          : onRequestMapPick({ type: "new" })
                      }
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-500 hover:text-teal-700 lg:min-h-0 lg:px-2.5 lg:text-[11px]"
                    >
                      <Crosshair className="h-3.5 w-3.5 text-teal-600" />
                      <span>{pickedForNew ? "重输文字" : "图上点选"}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <BudgetField label="时间上限：" value={newMaxMin} onChange={setNewMaxMin} showHint={false} />
                      <label className="text-xs text-slate-600 lg:text-[11px]" title={CARE_DISCLAIMER}>
                        出行关怀：
                        <select
                          value={newCare}
                          onChange={(e) => setNewCare(e.target.value as Care | "")}
                          className="ml-1 min-h-[44px] rounded-lg border border-slate-200 bg-white px-2 py-1 text-base lg:min-h-0 lg:py-0.5 lg:text-xs"
                        >
                          <option value="">不需要</option>
                          {(Object.keys(CARE_META) as Care[]).map((k) => (
                            <option key={k} value={k}>
                              {CARE_META[k].label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                  </div>
                  <div className="sticky bottom-0 flex justify-end gap-3 bg-white py-1">
                    <button type="button" className="min-h-11 px-2 text-xs" disabled={addingBusy} onClick={()=>setAddingOpen(false)}>取消</button>
                    <button
                      type="button"
                      disabled={addingBusy}
                      onClick={handleQuickAddMember}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 lg:min-h-0 lg:px-3"
                    >
                      {addingBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>确认加入</span>
                    </button>
                  </div>
                  {budgetHint(newMaxMin) && <BudgetHintNote text={budgetHint(newMaxMin)!} />}
                  <p className="text-[10px] text-slate-500">出发地{GRID_PRIVACY_NOTE}。</p>
                </div>
              )}

              {/* Member Cards */}
              {members.map((m, idx) => {
                const color = MEMBER_PALETTE[idx % MEMBER_PALETTE.length];
                const managed=snapshot?.managedSeats?.includes(m.memberId);
                const pending=snapshot?.pendingSeats?.[m.memberId];
                const canManage = m.memberId === snapshot?.selfMemberId || (isOwner && !!managed && !pending);
                const expanded = canManage && editingMemberId === m.memberId;

                return (
                  <div
                    key={m.memberId}
                    onMouseEnter={()=>onHover(m.memberId)} onMouseLeave={()=>onHover(null)}
                    style={hovered===m.memberId?{outline:"2px solid #24a995"}:undefined}
                  ><MemberCard
                    member={m}
                    index={idx}
                    color={color}
                    mode={room.mode}
                    roomCity={roomCity}
                    canManage={canManage}
                    canRemove={isOwner && m.role !== "owner"}
                    expanded={expanded}
                    categoriesMeta={categoriesMeta}
                    onToggleExpand={() =>
                      setEditingMemberId(expanded ? null : m.memberId)
                    }
                    onPatch={async (patch) => {
                      try {
                        await api.patchMember(room.roomId, m.memberId, patch);
                        await onRefreshRoom();
                      } catch (e: any) {
                        onToast(e?.message ?? "更新成员设置失败", "err");
                      }
                    }}
                    onRemove={async () => {
                      if(!window.confirm(`确定移除「${m.displayName}」？该成员的行程和表态将移除，原邀请失效，需重新计算。此操作无法撤销。`))return;
                      try {
                        await api.removeMember(room.roomId, m.memberId);
                        await onRefreshRoom();
                      } catch (e: any) {
                        onToast(e?.message ?? "移除成员失败", "err");
                      }
                    }}
                    onMapPick={() =>
                      onRequestMapPick({
                        type: "member",
                        memberId: m.memberId,
                        label: m.displayName,
                      })
                    }
                  />
                  {room.mode==='heju'&&m.role==='member'&&((managed&&isOwner||m.memberId===snapshot?.selfMemberId)&&!snapshot?.decision?
                    <SeatInvite transfer={!managed} room={room.roomId} member={m.memberId} name={m.displayName} pending={pending} refresh={onRefreshRoom}/>:
                    <p className="px-2 py-1 text-xs text-slate-600">{managed?'房主代填':'独立加入 · 本人管理'}</p>)}
                  {isOwner&&room.mode==='heju'&&m.role==='member'&&!managed&&!snapshot?.decision&&<div className="flex flex-wrap gap-2 px-2 text-xs text-teal-800">
                    <button className="min-h-10 font-bold" onClick={async()=>{
                      const url=`${location.origin}/?room=${encodeURIComponent(room.roomId)}`;
                      if(await copyTextToClipboard(url))onToast('已复制回房链接，请用原浏览器打开。换机需由成员本人发起。');
                      else window.prompt('请用原浏览器打开',url);
                    }}>复制回房链接</button>
                    {pending&&<button className="min-h-10" onClick={async()=>{try{await api.revokeSeat(room.roomId,m.memberId);await onRefreshRoom();}catch{onToast('撤销失败，请刷新房间','err');}}}>撤销换机邀请</button>}
                  </div>}
                  </div>
                );
              })}

              {/* A room needs at least two members before the fairness computation can start. */}
              {members.length < 2 && (
                <div className="flex items-start gap-2 rounded-2xl border border-teal-300 bg-teal-50 px-3 py-2.5 text-[11px] leading-relaxed text-teal-900">
                  <Link2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
                  <div className="min-w-0 flex-1">
                    <p>{SOLO_ROOM_HINT}</p>
                    {shareToken && (
                      <button
                        type="button"
                        onClick={copyInviteUrl}
                        className="mt-1.5 inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700 lg:min-h-0"
                      >
                        {copiedInvite ? <Check className="h-3 w-3" /> : <Link2 className="h-3 w-3" />}
                        <span>{copiedInvite ? "已复制邀请链接" : "复制邀请链接"}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
      </div>

      {/* 3. Sticky Bottom Compute Control & Live SSE Stepper (collapsible options on mobile to free vertical space) */}
      {room && (
        <div className="hd-safe-bottom shrink-0 border-t border-slate-200/90 bg-[#FBFDFC] px-3.5 pt-2 space-y-2 shadow-[0_-4px_14px_rgba(15,23,42,0.04)] lg:pt-2.5">
          {/* Mobile 1-line compact summary toggle */}
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 lg:hidden">
            <span className="truncate">
              {dateTime.replace("T", " ").slice(5)} ·{" "}
              {weatherPolicy === "adaptive" ? "考虑天气" : "忽略天气"}
              {room.mode === "heju" ? ` · 聚${durationMinutes / 60}小时` : ""}
            </span>
            <button
              type="button"
              onClick={() => setMobileOptionsOpen((v) => !v)}
              className="hd-tap shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-0.5 font-semibold text-teal-700"
            >
              {mobileOptionsOpen ? "收起条件" : "改时间/天气"}
            </button>
          </div>

          <div className={`${mobileOptionsOpen ? "space-y-2" : "hidden"} lg:block lg:space-y-2`}>
            <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
              <span className="shrink-0">出发时间（北京时间）</span>
              <input
                type="datetime-local"
                value={dateTime}
                disabled={!isOwner}
                onChange={(e) => onChangeDateTime(e.target.value)}
                className="min-h-[38px] min-w-0 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-800 outline-none focus:border-teal-500 disabled:opacity-60 lg:min-h-[30px] lg:text-xs"
              />
            </label>
            <div className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  onChangeWeatherPolicy(
                    weatherPolicy === "adaptive" ? "ignore" : "adaptive",
                  )
                }
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition lg:min-h-0 ${
                  weatherPolicy === "adaptive"
                    ? "border-sky-200 bg-sky-50 text-sky-800"
                    : "border-slate-200 bg-slate-50 text-slate-500"
                }`}
              >
                <CloudSun className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {weatherPolicy === "adaptive" ? "考虑天气（下雨更偏室内）" : "不考虑天气"}
                </span>
              </button>

              {room.mode === "heju" && (
                <select
                  value={durationMinutes}
                  onChange={(e) => onChangeDuration(Number(e.target.value))}
                  className="min-h-[36px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 outline-none lg:min-h-0"
                >
                  <option value={120}>聚 2 小时</option>
                  <option value={180}>聚 3 小时</option>
                  <option value={240}>聚半天（4 小时）</option>
                </select>
              )}
            </div>
          </div>

          {/* Live SSE Progress Stepper */}
          {computing && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-2.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-teal-900">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" />
                  {computeProgress?.message ?? "正在用高德路网逐人核对路线…"}
                </span>
                <span className="font-mono">{computeProgress?.percent ?? 8}%</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-teal-100">
                <div
                  className="h-full rounded-full bg-teal-600 transition-all duration-300"
                  style={{ width: `${Math.max(8, computeProgress?.percent ?? 8)}%` }}
                />
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {COMPUTE_STAGES.map((st) => {
                  const active = computeProgress?.stage === st.key;
                  return (
                    <span
                      key={st.key}
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        active
                          ? "bg-teal-600 font-semibold text-white"
                          : "text-teal-700/70"
                      }`}
                    >
                      {st.label}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {computeIssue && !computing && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-950">
              <div className="font-bold">本轮计算未完成，结果没有被静默丢弃</div>
              <p className="mt-1 leading-relaxed text-rose-800">{computeIssue.message}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {computeIssue.retryable && onRetryCompute && (
                  <button type="button" onClick={onRetryCompute} className="min-h-9 rounded-lg bg-rose-700 px-3 font-bold text-white hover:bg-rose-800">
                    按原条件重试
                  </button>
                )}
                {onRefreshCompute && (
                  <button type="button" onClick={onRefreshCompute} className="min-h-9 rounded-lg border border-rose-300 bg-white px-3 font-semibold text-rose-800 hover:bg-rose-100">
                    刷新任务状态
                  </button>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={computing || !isOwner || members.length < 2}
            onClick={onStartCompute}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-teal-600 to-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-md shadow-teal-600/20 transition hover:from-teal-700 hover:to-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {computing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在逐人核对路线…</span>
              </>
            ) : !isOwner ? (
              <span>等房主开始计算（你可以先改自己的出发地和偏好）</span>
            ) : members.length < 2 ? (
              <span>还差 {2 - members.length} 人 · 邀请好友加入后即可计算</span>
            ) : (
              <>
                <Rocket className="h-4 w-4" />
                <span>
                  {room.mode === "heju" ? "找一个对每个人都公平的地点" : "比较两人通勤和生活圈"}
                </span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}

function MemberCard({
  member,
  index,
  color,
  mode,
  roomCity,
  canManage,
  canRemove,
  expanded,
  categoriesMeta,
  onToggleExpand,
  onPatch,
  onRemove,
  onMapPick,
}: {
  member: Member;
  index: number;
  color: string;
  mode: Mode;
  roomCity: string;
  canManage: boolean;
  canRemove: boolean;
  expanded: boolean;
  categoriesMeta: ReadonlyArray<{ id: string; label: string }>;
  onToggleExpand: () => void;
  onPatch: (patch: any) => Promise<void>;
  onRemove: () => Promise<void>;
  onMapPick: () => void;
}) {
  const [addrInput, setAddrInput] = useState("");
  const [addrPicked, setAddrPicked] = useState<PickedPlace | null>(null);
  const [resolving, setResolving] = useState(false);
  const modeInfo = TRAVEL_MODE_META[member.travelMode];

  const handleResolveUpdate = async () => {
    if (!addrInput.trim()) return;
    setResolving(true);
    try {
      await onPatch({ anchor: await resolvePlace(addrInput, roomCity, addrPicked) });
      setAddrInput("");
      setAddrPicked(null);
    } finally {
      setResolving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white px-3 py-2.5 transition hover:border-slate-300">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white shadow-2xs"
            style={{ backgroundColor: color }}
          >
            M{index + 1}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-bold text-slate-900">
                {member.displayName}
              </span>
              {member.role === "owner" && (
                <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-medium text-slate-600">
                  房主
                </span>
              )}
            </div>
            <div
              className="truncate text-[11px] text-slate-500"
              title={member.anchor?.gridKey ? `${GRID_PRIVACY_NOTE}（网格编号 ${member.anchor.gridKey}）` : undefined}
            >
              {member.anchor?.label ?? "已隐藏位置"}
              {member.anchor?.gridKey ? " · 模糊 500 米" : ""}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {member.preferences.care && (
            <span
              className={`rounded-lg border px-1.5 py-0.5 text-[10px] font-semibold ${CARE_META[member.preferences.care].badge}`}
              title={`${CARE_META[member.preferences.care].label}：${careRuleText(member.preferences.care, mode)}。${CARE_DISCLAIMER}`}
            >
              {CARE_META[member.preferences.care].short}
            </span>
          )}
          <span
            className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold lg:px-1.5 ${modeInfo.badgeBg}`}
          >
            {modeInfo.short}
          </span>
          {canManage && (
            <button
              type="button"
              onClick={onToggleExpand}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 lg:min-h-0 lg:min-w-0 lg:px-2 lg:py-0.5 lg:text-[11px]"
            >
              {expanded ? "收起" : "调整"}
            </button>
          )}
          {canRemove && (
            <button
              type="button"
              onClick={onRemove}
              title="移除该同行人"
              aria-label={`移除 ${member.displayName}`}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 lg:min-h-0 lg:min-w-0"
            >
              <Trash2 className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
            </button>
          )}
        </div>
      </div>

      {expanded && canManage && (
        <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-2.5 text-xs">
          {/* Update Anchor */}
          <div className="flex gap-1.5">
            <PlaceInput
              value={addrInput}
              city={roomCity}
              onChange={(text, p) => { setAddrInput(text); setAddrPicked(p ?? null); }}
              placeholder={`改换出发地标（如：${roomCity}某地铁站）`}
              ariaLabel={`${member.displayName}的新出发地`}
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-slate-200 px-2.5 py-1.5 text-base outline-none focus:border-teal-500 lg:min-h-0 lg:text-xs"
            />
            <button
              type="button"
              disabled={resolving || !addrInput.trim()}
              onClick={handleResolveUpdate}
              className="min-h-[44px] shrink-0 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 lg:min-h-0 lg:px-2.5 lg:text-[11px]"
            >
              {resolving ? "解析中" : "更新"}
            </button>
            <button
              type="button"
              onClick={onMapPick}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-700 lg:min-h-0 lg:px-2.5 lg:text-[11px]"
            >
              <Crosshair className="h-3.5 w-3.5 lg:h-3 lg:w-3" />
              图上选
            </button>
          </div>

          {/* Mode + Budget + Privacy */}
          <div className="flex flex-wrap items-center gap-1.5 [&>select]:min-w-0 [&>select]:flex-1">
            <select
              value={member.travelMode}
              onChange={(e) => {
                const nextMode = e.target.value as TravelMode;
                void onPatch({
                  travelMode: nextMode,
                  ...(nextMode !== "transit"
                    ? {
                        preferences: {
                          ...member.preferences,
                          avoid: [],
                        },
                      }
                    : {}),
                });
              }}
              className="min-h-[44px] rounded-xl border border-slate-200 px-2 py-1.5 text-xs lg:min-h-0 lg:text-[11px]"
            >
              {Object.entries(TRAVEL_MODE_META).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>

            <BudgetField
              label="最多"
              value={member.maxMinutes ?? (mode==='heju'?90:75)}
              onChange={(m) => void onPatch({ maxMinutes: m })}
              commitOnBlur
              showHint={false}
              className="flex items-center"
            />

            <select
              value={member.revealLevel}
              onChange={(e) => void onPatch({ revealLevel: e.target.value })}
              className="min-h-[44px] rounded-xl border border-slate-200 px-2 py-1.5 text-xs lg:min-h-0 lg:text-[11px]"
            >
              {Object.entries(REVEAL_META).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          {budgetHint(member.maxMinutes) && <BudgetHintNote text={budgetHint(member.maxMinutes)!} />}
          <p className="text-[10px] text-slate-500">出发地{GRID_PRIVACY_NOTE}；「{REVEAL_META[member.revealLevel].label}」决定其他成员能看到多少。</p>

          {/* Category Preferences */}
          <div className="flex flex-wrap items-center gap-1.5">
            {categoriesMeta.map((cat) => {
              const selected = member.preferences.categories.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    const next = selected
                      ? member.preferences.categories.filter((c) => c !== cat.id)
                      : [...member.preferences.categories, cat.id];
                    void onPatch({
                      preferences: {
                        ...member.preferences,
                        categories: next,
                      },
                    });
                  }}
                  className={`min-h-[44px] rounded-full border px-3 py-1 text-xs font-medium transition lg:min-h-0 lg:px-2.5 lg:py-0.5 lg:text-[11px] ${
                    selected
                      ? "border-teal-600 bg-teal-600 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}

            {mode === "heju" && (
              <button
                type="button"
                onClick={() =>
                  void onPatch({
                    preferences: {
                      ...member.preferences,
                      indoorRequired: !member.preferences.indoorRequired,
                    },
                  })
                }
                className={`min-h-[44px] rounded-full border px-3 py-1 text-xs font-medium transition lg:min-h-0 lg:px-2.5 lg:py-0.5 lg:text-[11px] ${
                  member.preferences.indoorRequired
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600"
                }`}
              >
                仅限室内综合体
              </button>
            )}

            {member.travelMode === "transit" && (
              <button
                type="button"
                onClick={() => {
                  const has = member.preferences.avoid.includes("tooManyTransfers");
                  void onPatch({
                    preferences: {
                      ...member.preferences,
                      avoid: has ? [] : ["tooManyTransfers"],
                    },
                  });
                }}
                className={`min-h-[44px] rounded-full border px-3 py-1 text-xs font-medium transition lg:min-h-0 lg:px-2.5 lg:py-0.5 lg:text-[11px] ${
                  member.preferences.avoid.includes("tooManyTransfers")
                    ? "border-amber-600 bg-amber-600 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600"
                }`}
              >
                少换乘 (≤1次)
              </button>
            )}
          </div>

          {/* Care profile: limits walking and transfers using the real transit plan */}
          <div className="rounded-xl border border-rose-100 bg-rose-50/40 px-2.5 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-rose-800">出行关怀</span>
              {([null, ...(Object.keys(CARE_META) as Care[])] as (Care | null)[]).map((k) => {
                const selected = (member.preferences.care ?? null) === k;
                return (
                  <button
                    key={k ?? "none"}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      if (selected) return;
                      void onPatch({ preferences: { ...member.preferences, care: k } });
                    }}
                    className={`min-h-[44px] rounded-full border px-3 py-1 text-xs font-medium transition lg:min-h-0 lg:px-2.5 lg:py-0.5 lg:text-[11px] ${
                      selected
                        ? "border-rose-600 bg-rose-600 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:border-rose-300"
                    }`}
                  >
                    {k ? CARE_META[k].label : "不需要"}
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
              {member.preferences.care && (member.travelMode === "driving" || member.travelMode === "bicycling")
                ? "驾车、骑行不检查步行与换乘；改为公交或步行时生效。"
                : member.preferences.care
                  ? `${CARE_META[member.preferences.care].hint}：${careRuleText(member.preferences.care, mode)}（按高德公交方案逐段核对，从家到车站那段不限制），超限的地点会写明原因。${CARE_DISCLAIMER}`
                  : "带长辈、带娃或行动不便时开启：按高德公交方案限制换乘次数和下车后的步行，并给出开启前后的对照。"}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
