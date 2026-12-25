import { useEffect, useState } from "react";
import { Info, Loader2, X } from "lucide-react";
import type { Care, Mode, Session, TravelMode } from "@hedian/contracts";
import {appointment,nextMeetupSlot,proposedVenue,meetupHours,beijingClock,type Venue} from "@hedian/contracts";
import {VenuePicker} from '../features/places/VenuePicker';
import { api } from "../lib/api";
import {
  CARE_DISCLAIMER,
  CARE_META,
  GRID_PRIVACY_NOTE,
  POPULAR_CITIES,
  REVEAL_META,
  SOLO_ROOM_HINT,
  TRAVEL_MODE_META,
  careRuleText,
} from "../lib/constants";
import { PlaceInput, resolvePlace, type PickedPlace } from "../features/places/PlaceInput";
import { BudgetField } from "./BudgetField";

export { BudgetField, BudgetHintNote } from "./BudgetField";

const limitReviewRequired=(messages:string[])=>messages.some(message=>
  /行程上限|出行上限/.test(message)
);

// Every modal here closes on Escape, like the other dialogs in the workspace.
function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

export function CreateRoomModal({
  defaultMode,
  initialDraft,
  onClose,
  onCreated,
}: {
  defaultMode: Mode;
  initialDraft?:{text:string;value:Awaited<ReturnType<typeof api.draft>>}|null;
  onClose: () => void;
  onCreated: (session: Session, autoCompute: boolean, dateTime:string,original?:Venue) => void;
}) {
  useEscape(onClose);
  const [mode, setModeRaw] = useState<Mode>(defaultMode);
  const [city, setCity] = useState(initialDraft?.value.city??"北京市");
  const [title, setTitle] = useState("");
  const [sentence,setSentence]=useState(initialDraft?.text??"");
  const [query,setQuery]=useState(proposedVenue(initialDraft?.text??'')??'');
  const [venue,setVenue]=useState<Venue>();
  const [preferences,setPreferences]=useState(initialDraft?.value.preferences);
  const [feedback,setFeedback]=useState(initialDraft?[initialDraft.value.source==="model"?"模型草稿":"规则草稿",...initialDraft.value.feedback].join(" · "):"");
  const [needsLimitReview,setNeedsLimitReview]=useState(()=>limitReviewRequired(initialDraft?.value.feedback??[]));
  const [drafted,setDrafted]=useState(!!initialDraft);
  // Until the user picks a time, follow the mode: dinner at the next 18:30, or the next weekday 08:30 commute.
  const [timeTouched,setTimeTouched]=useState(!!initialDraft?.value.dateTime);
  const [dateTime,setDateTimeRaw]=useState(()=>initialDraft?.value.dateTime||nextMeetupSlot(defaultMode));
  const setDateTime=(v:string)=>{setTimeTouched(true);setDateTimeRaw(v);};
  const setMode=(m:Mode)=>{setModeRaw(m);if(!timeTouched)setDateTimeRaw(nextMeetupSlot(m));};
  const [rows, setRows] = useState<
    Array<{ name: string; address: string; travelMode: TravelMode; care?: Care | null; picked?: PickedPlace;maxMinutes?:number }>
  >(initialDraft?Array.from({length:Math.max(2,initialDraft.value.rows.length)},(_,i)=>initialDraft.value.rows[i]??{name:`朋友 ${i+1}`,address:"",travelMode:"transit"}):[
    { name: "发起人", address: "", travelMode: "transit" },
    { name: "朋友 2", address: "", travelMode: "driving" },
  ]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Shared starting limit for the initial members (each member can change their own later); follows the mode until touched.
  const [budgetRaw, setBudget] = useState<number | null>(initialDraft?.value.defaultMaxMinutes??null);
  const budget = budgetRaw ?? (mode === "heju" ? 90 : 75);

  const activeRows = mode === "hexie" ? rows.slice(0, 2) : rows;
  const filledCount = activeRows.filter((row) => row.address.trim()).length;
  const previewDraft=async()=>{
    setBusy(true);setErr(null);
    try{
      const draft=await api.draft(sentence);
      setVenue(undefined);setQuery(proposedVenue(sentence)??'');
      if(draft.mode)setMode(draft.mode);
      setPreferences(draft.preferences);
      setBudget(draft.defaultMaxMinutes??null);
      setDrafted(true);setCity(draft.city);if(draft.dateTime)setDateTime(draft.dateTime);
      const next=[...draft.rows];
      while(next.length<2)next.push({name:`朋友 ${next.length+1}`,address:"",travelMode:"transit"});
      setRows(next);setFeedback([draft.source==="rules"?"规则草稿":"模型草稿",...draft.feedback].join(" · "));
      setNeedsLimitReview(limitReviewRequired(draft.feedback));
    }catch(e){setErr(e instanceof Error?e.message:"解析失败");}finally{setBusy(false);}
  };

  const handleSubmit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const firstAddr = activeRows[0]?.address.trim();
      if (!firstAddr) {
        setErr("请至少填写第一位成员的出发地点（支持全国任意城市地标或地铁站）");
        setBusy(false);
        return;
      }

      const departureAt=appointment(dateTime);
      if(mode==='heju'&&meetupHours(departureAt)>168)throw Error(`最晚可选 ${beijingClock(Date.now()+164*3600000).replace('T',' ')} 出发，请调整时间或稍后建局`);
      if(needsLimitReview)throw Error("识别到行程上限冲突或无法对应成员，请修改原句后重新生成草稿再创建");
      if(drafted&&!timeTouched)throw Error('请确认出发时间（北京时间）');
      if(mode==='heju'&&query.trim()&&!venue)throw Error('请先查分店并选中原地点，或清空店名');
      if(activeRows.some(r=>r.maxMinutes!==undefined&&(!Number.isInteger(r.maxMinutes)||r.maxMinutes<1||r.maxMinutes>240)))throw Error('出行上限范围为 1 至 240 分钟');
      if(!city.trim()||(drafted&&activeRows.some(row=>!row.address.trim())))throw Error("请补齐城市及每位成员的出发地");
      const addresses=activeRows.filter(row=>row.address.trim());
      const resolved=await Promise.all(addresses.map(row=>resolvePlace(row.address,city,row.picked)));
      if(resolved.some(r=>(r.city??"").replace(/市$/,"")!==city.trim().replace(/市$/,"")))throw Error("出发地分属不同城市，请修改地点后确认");
      const resolvedFirst = resolved[0];
      const session = await api.createRoom({
        ...(mode==='heju'?{departureAt}:{}),
        title:
          title.trim() ||
          `${(resolvedFirst.city ?? city).replace("市", "")} · ${
            mode === "heju" ? "跨区公平组局" : "双人通勤选片区"
          }`,
        mode,
        creator: {
          displayName: activeRows[0].name.trim() || "发起人",
          anchor: resolvedFirst,
          travelMode: activeRows[0].travelMode,
          maxMinutes: activeRows[0].maxMinutes??budget,
          revealLevel: "grid",
          preferences: {
            ...(preferences??{
              categories: mode === "heju" ? ["food", "cafe"] : ["market", "park"],
              avoid: [],
            }),
            care: activeRows[0].care ?? undefined,
          },
        },
        initialMembers:addresses.slice(1).map((extra,index)=>({
          displayName: extra.name.trim() || `朋友 ${index + 2}`,
          anchor: resolved[index+1],
          travelMode: extra.travelMode,
          maxMinutes: extra.maxMinutes??budget,
          revealLevel: "grid",
          preferences: {
            ...(preferences??{
              categories: mode === "heju" ? ["food", "culture"] : ["pharmacy", "transport"],
              avoid: [],
            }),
            care: extra.care ?? undefined,
          },
        })),
      });

      onCreated(session, addresses.length >= 2,dateTime,mode==='heju'?venue:undefined);
    } catch (e: any) {
      setErr(e?.message ?? "创建房间失败，请检查城市与地名是否匹配");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4">
      <div className="hd-safe-bottom max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">
            核对组局需求
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 sm:min-h-0 sm:min-w-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 space-y-2 text-xs">
          <label className="block font-semibold">一句话组局
            <textarea className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-base sm:text-xs" value={sentence} onChange={e=>setSentence(e.target.value)} placeholder="武汉市，明天下午三点，小林从光谷广场坐地铁，小周从江汉路开车"/>
          </label>
          <div className="flex justify-end">
            <button type="button" className="min-h-[44px] px-2 font-bold text-teal-700 sm:min-h-0 sm:px-0" disabled={busy||!sentence.trim()} onClick={previewDraft}>生成可编辑草稿</button></div>
          {feedback&&<p role="status">{feedback}</p>}
          {drafted&&!timeTouched&&<button onClick={()=>setTimeTouched(true)} className="min-h-10 font-bold text-teal-700">使用下方建议出发时间</button>}
          <label className="flex flex-wrap items-center justify-between gap-2">
            <span>出发时间（北京时间）</span>
            <input
              type="datetime-local"
              value={dateTime}
              onChange={e=>setDateTime(e.target.value)}
              className="min-h-[44px] rounded-xl border border-slate-200 px-2.5 py-1 text-base sm:min-h-0 sm:text-xs"
            />
          </label>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {(
            [
              ["heju", "✨ 合聚 · 多人公平组局", "2–12人聚会/约饭/看展/团建"],
              ["hexie", "🏡 合栖 · 双人选片区", "双人异区通勤交集+15分钟生活圈"],
            ] as const
          ).map(([m, label, sub]) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded-2xl border p-3 text-left transition ${
                mode === m
                  ? "border-teal-600 bg-teal-50/70"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div className="text-xs font-bold text-slate-900">{label}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>
            </button>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label className="text-[11px] font-semibold text-slate-600">
              所在城市（支持全国任意城市）
            </label>
            <input
              list="hd-all-cities"
              value={city}
              onChange={(e) => {setCity(e.target.value);setVenue(undefined);setRows(prev=>prev.map(r=>({...r,picked:undefined})));}}
              placeholder="如：武汉市、南京市、广州市"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-500 sm:min-h-0 sm:text-xs"
            />
            <datalist id="hd-all-cities">
              {POPULAR_CITIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-slate-600">
              房间标题（选填）
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="如：周五下班老友局"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-500 sm:min-h-0 sm:text-xs"
            />
          </div>
        </div>

        {mode==='heju'&&<VenuePicker key={city} city={city} query={query} changeQuery={setQuery} value={venue} choose={setVenue}/>}
        <div className="mt-3.5 space-y-2">
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-semibold text-slate-600">
              {mode==='heju'?'第一位是房主，其余为代填。建局后可私邀本人接手，代填不算本人同意。':'初始成员出发地'}
            </span>
            <span className="text-[10px] text-slate-500">出发地{GRID_PRIVACY_NOTE}。</span>
          </div>

          {activeRows.map((row, idx) => (
            <div
              key={idx}
              className="flex flex-col gap-1.5 rounded-lg border border-slate-100 bg-slate-50/70 p-2"
            >
              <div className="flex flex-wrap gap-1.5">
                <input
                  value={row.name}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)),
                    )
                  }
                  aria-label={`成员${idx+1}姓名`}
                  placeholder={`朋友 ${idx + 1}`}
                  className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-teal-500 sm:min-h-0 sm:w-24 sm:flex-none sm:text-xs"
                />
                <select
                  value={row.travelMode}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r, i) =>
                        i === idx
                          ? { ...r, travelMode: e.target.value as TravelMode }
                          : r,
                      ),
                    )
                  }
                  className="min-h-[40px] shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none sm:order-3 sm:min-h-0"
                >
                  {Object.entries(TRAVEL_MODE_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.short}
                    </option>
                  ))}
                </select>
                <select
                  value={row.care ?? ""}
                  title={CARE_DISCLAIMER}
                  aria-label={`成员${idx+1}出行关怀`}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, care: (e.target.value || null) as Care | null } : r,
                      ),
                    )
                  }
                  className={`min-h-[40px] shrink-0 rounded-xl border bg-white px-2 py-1.5 text-xs outline-none sm:order-4 sm:min-h-0 ${row.care ? "border-rose-300 text-rose-700" : "border-slate-200 text-slate-500"}`}
                >
                  <option value="">无关怀</option>
                  {(Object.keys(CARE_META) as Care[]).map((k) => (
                    <option key={k} value={k}>
                      {CARE_META[k].short}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1.5">
              <PlaceInput
                value={row.address}
                city={city}
                onChange={(text, picked) =>
                  setRows((prev) =>
                    prev.map((r, i) =>
                      i === idx ? { ...r, address: text, picked } : r,
                    ),
                  )
                }
                placeholder={`输入${city}地铁站 / 写字楼 / 商圈`}
                ariaLabel={`成员${idx+1}出发地`}
                wrapperClassName="min-w-0 flex-1"
                className="min-h-[40px] w-full min-w-0 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-teal-500 sm:min-h-0 sm:text-xs"
              />
              <label className="flex items-center gap-1 text-xs text-slate-600"><span>个人上限</span><input type="number" min="1" max="240" aria-label={`成员${idx+1}个人最长路上时间`} className="min-h-10 w-14 rounded-md border border-slate-200 bg-white px-1 text-center" value={row.maxMinutes??''} placeholder={String(budget)} onChange={e=>setRows(prev=>prev.map((r,i)=>i===idx?{...r,maxMinutes:e.target.value?Number(e.target.value):undefined}:r))}/>分</label>
              {idx>=2&&<button aria-label={`移除成员${idx+1}`} title="移除成员" onClick={()=>setRows(prev=>prev.filter((_,i)=>i!==idx))}><X size={17}/></button>}
              </div>
            </div>
          ))}

          {mode === "heju" && rows.length < 12 && (
            <button
              type="button"
              onClick={() =>
                setRows((prev) => [
                  ...prev,
                  {
                    name: `朋友 ${prev.length + 1}`,
                    address: "",
                    travelMode: "transit",
                  },
                ])
              }
              className="min-h-[44px] text-xs font-semibold text-teal-600 hover:underline sm:min-h-0"
            >
              + 再加一位朋友
            </button>
          )}

          <BudgetField
            label="每人最长路上时间（默认）"
            value={budget}
            onChange={setBudget}
            className="pt-1"
          />
          <p className="text-[11px] text-slate-500">这是绝对行程时间上限，不是比原店多走的时间；个人上限优先，成员建房后仍可自行调整。</p>
        </div>

        <div
          className={`mt-3 flex items-start gap-1.5 rounded-xl border px-3 py-2 text-[11px] leading-relaxed ${
            filledCount < 2 ? "border-teal-300 bg-teal-50 text-teal-900" : "border-slate-200 bg-slate-50 text-slate-600"
          }`}
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{SOLO_ROOM_HINT}</span>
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
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50 sm:min-h-0"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>创建房间并进入沙盘</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function JoinRoomModal({
  roomId,
  shareToken,
  seat,
  onClose,
  onJoined,
}: {
  roomId: string;
  shareToken: string;
  seat?:boolean;
  onClose: () => void;
  onJoined: (session: Session) => void;
}) {
  useEscape(onClose);
  const [displayName, setDisplayName] = useState("");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [picked, setPicked] = useState<PickedPlace | null>(null);
  const [travelMode, setTravelMode] = useState<TravelMode>("transit");
  const [care, setCare] = useState<Care | "">("");
  const [budget, setBudget] = useState(80);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [preview,setPreview]=useState<Awaited<ReturnType<typeof api.previewSeat>>>();
  useEffect(()=>{
    if(!seat)return;
    let live=true;
    api.previewSeat(roomId,shareToken).then(p=>{if(live)setPreview(p);}).catch(e=>{if(live)setErr(e.message);});
    return ()=>{live=false;};
  },[roomId,shareToken,seat]);
  if(seat)return <div role="dialog" aria-modal="true" aria-label="接手我的席位" className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4">
    <div className="max-h-[90dvh] w-full max-w-sm space-y-4 overflow-auto rounded-lg bg-white p-5 text-sm text-slate-700">
      <h2 className="text-lg font-bold text-slate-950">接手我的席位</h2>
      {preview?<><p className="break-all font-semibold text-teal-800">{preview.displayName} · {TRAVEL_MODE_META[preview.travelMode].label}</p>
        <p>{REVEAL_META[preview.revealLevel].desc}。接手后，只有你能修改这份行程、回应绕行请求。接手不等于接受绕行。</p></>:!err&&<p role="status">正在核对邀请…</p>}
      {err&&<p role="alert" className="text-rose-700">{err}</p>}
      <div className="flex gap-2"><button className="min-h-11 flex-1 rounded-lg bg-teal-700 font-semibold text-white disabled:opacity-50" disabled={!preview||busy} onClick={async()=>{
        setBusy(true);setErr(null);
        try{onJoined(await api.claimSeat(roomId,shareToken));}catch(e){setErr(e instanceof Error?e.message:'接手失败');}finally{setBusy(false);}
      }}>{busy?'正在接手':'确认是我，接手席位'}</button><button disabled={busy} className="px-2" onClick={onClose}>不是我</button></div>
    </div>
  </div>;

  const handleJoin = async () => {
    if (!displayName.trim() || !address.trim()) {
      setErr("请填写你的昵称与出发地标");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const anchor = await resolvePlace(address, city, picked);
      const session = await api.joinRoom(roomId, {
        shareToken,
        displayName: displayName.trim(),
        anchor,
        travelMode,
        maxMinutes: budget,
        revealLevel: "grid",
        preferences: { categories: ["food", "cafe"], avoid: [], ...(care ? { care } : {}) },
      });
      onJoined(session);
    } catch (e: any) {
      setErr(e?.message ?? "加入房间失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-xs sm:p-4">
      <div className="hd-safe-bottom max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-6">
        <h3 className="text-base font-bold text-slate-900">
          受邀加入多人空间公平协作房间
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          你的出发地{GRID_PRIVACY_NOTE}，只用于公平计算。
        </p>

        <div className="mt-4 space-y-2.5 text-xs">
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="你的昵称（如：阿泽）"
            className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-teal-500 sm:min-h-0 sm:text-xs"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="城市（同房主城市）"
              className="min-h-[44px] rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-teal-500 sm:min-h-0 sm:text-xs"
            />
            <PlaceInput
              value={address}
              city={city}
              onChange={(text, p) => { setAddress(text); setPicked(p ?? null); }}
              placeholder="出发地铁站 / 街区"
              ariaLabel="你的出发地"
              wrapperClassName="min-w-0 sm:col-span-2"
              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-teal-500 sm:min-h-0 sm:text-xs"
            />
          </div>
          <select
            value={travelMode}
            onChange={(e) => setTravelMode(e.target.value as TravelMode)}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:min-h-0 sm:text-xs"
          >
            {Object.entries(TRAVEL_MODE_META).map(([k, v]) => (
              <option key={k} value={k}>
                出行方式：{v.label}
              </option>
            ))}
          </select>
          <select
            value={care}
            title={CARE_DISCLAIMER}
            onChange={(e) => setCare(e.target.value as Care | "")}
            className={`min-h-[44px] w-full rounded-xl border px-3 py-2 text-base sm:min-h-0 sm:text-xs ${care ? "border-rose-300 text-rose-700" : "border-slate-200"}`}
          >
            <option value="">出行关怀：不需要</option>
            {(Object.keys(CARE_META) as Care[]).map((k) => (
              <option key={k} value={k}>
                出行关怀：{CARE_META[k].label}（{careRuleText(k)}）
              </option>
            ))}
          </select>
          <BudgetField label="我能接受的最长路上时间" value={budget} onChange={setBudget} />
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
            className="min-h-[44px] rounded-xl border border-slate-200 px-4 py-2 text-xs text-slate-600 sm:min-h-0"
          >
            稍后
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleJoin}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50 sm:min-h-0"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>以模糊位置加入</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function PublishPlazaModal({
  jobId,
  candidateId,
  placeName,
  defaultTitle,
  defaultTags,
  onClose,
  onPublished,
}: {
  jobId: string;
  /** The place the user is looking at; omitted means the server publishes the computed first place. */
  candidateId?: string;
  placeName?: string;
  defaultTitle: string;
  defaultTags: string[];
  onClose: () => void;
  onPublished: () => void;
}) {
  useEscape(onClose);
  const [title, setTitle] = useState(defaultTitle);
  const [desc, setDesc] = useState("基于高德真实路线逐人核验的公平见面方案");
  const [tagsInput, setTagsInput] = useState(defaultTags.join(" "));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const tags = tagsInput
        .split(/[\s,，]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 8);
      await api.publishPlazaCard(
        {
          jobId,
          ...(candidateId ? { candidateId } : {}),
          title: title.trim(),
          description: desc.trim() || undefined,
          tags: tags.length ? tags : ["跨区公平局"],
          visibility: "public",
        },
        `pub_${jobId}_${candidateId ?? "top1"}`,
      );
      onPublished();
    } catch (e: any) {
      setErr(e?.message ?? "发布失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4">
      <div className="hd-safe-bottom max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-6">
        <h3 className="text-base font-bold text-slate-900">
          分享到「同城宝藏局广场」
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          只公开主题、标签和公共见面地点；所有成员的出发位置和个人路线都不会公开。
        </p>
        {placeName && (
          <p className="mt-2 rounded-xl bg-teal-50 px-3 py-2 text-xs text-teal-900">
            将公开的见面地点：<strong>{placeName}</strong>
          </p>
        )}

        <div className="mt-4 space-y-2.5 text-xs">
          <div>
            <label className="font-semibold text-slate-600">宝藏局标题</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-teal-500 sm:min-h-0 sm:text-xs"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-600">玩法与避坑说明</label>
            <textarea
              rows={3}
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-teal-500 sm:text-xs"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-600">标签（空格分隔）</label>
            <input
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-teal-500 sm:min-h-0 sm:text-xs"
            />
          </div>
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
            className="min-h-[44px] rounded-xl border border-slate-200 px-4 py-2 text-xs text-slate-600 sm:min-h-0"
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={submit}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50 sm:min-h-0"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>确认发布至广场</span>
          </button>
        </div>
      </div>
    </div>
  );
}
