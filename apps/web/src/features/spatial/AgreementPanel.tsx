import {useEffect,useMemo,useState} from 'react';
import {SlidersHorizontal, Users} from 'lucide-react';
import {checkLimits,compareTrips,type RoomSnapshot,type Result} from '@hedian/contracts';
import {api} from '../../lib/api';

const seconds=(n:number)=>`${Math.floor(n/60)||''}${n>=60?'分':''}${n%60?`${n%60}秒`:''}`;
type Props={room:RoomSnapshot;result:Result;refresh:()=>Promise<void>;expanded?:boolean;onPreview?:(dirty:boolean)=>void};

export function AgreementPanel({room,result,refresh,expanded,onPreview}:Props){
  const rule=room.agreement!;
  const [limits,setLimits]=useState(rule.limits),[group,setGroup]=useState(rule.group);
  const [busy,setBusy]=useState(false),[note,setNote]=useState('');
  const [serverAllowed,setServerAllowed]=useState<string[]|null>(rule.allowedCandidateIds??null);
  const [previewBusy,setPreviewBusy]=useState(false),[previewError,setPreviewError]=useState(false);
  const owner=room.members.find(m=>m.memberId===room.selfMemberId)?.role==='owner';
  const original=result.audit?.original;
  const editable=rule.editable.filter(id=>original?.members.some(m=>m.memberId===id&&m.rawMinutes!=null));
  const changes=useMemo(()=>rule.editable.filter(id=>limits[id]!==rule.limits[id]).map(memberId=>({memberId,minutes:limits[memberId]??null})),[rule.editable,rule.limits,limits]);
  const dirty=changes.length>0||group!==rule.group;
  useEffect(()=>onPreview?.(dirty),[dirty,onPreview]);
  useEffect(()=>{
    let live=true;
    if(!dirty){setServerAllowed(rule.allowedCandidateIds??null);setPreviewBusy(false);setPreviewError(false);return;}
    setPreviewBusy(true);setPreviewError(false);setServerAllowed(null);
    api.agreementPreview(room.room.roomId,{jobId:rule.jobId,revision:rule.revision,changes,...(group===rule.group?{}:{group})})
      .then(preview=>{if(live)setServerAllowed(preview.allowedCandidateIds);})
      .catch(()=>{if(live){setServerAllowed([]);setPreviewError(true);}})
      .finally(()=>{if(live)setPreviewBusy(false);});
    return ()=>{live=false;};
  },[dirty,room.room.roomId,rule.jobId,rule.revision,rule.allowedCandidateIds,rule.group,changes,group]);
  const checked=result.candidates.map(h=>({h,...checkLimits(result,h.members,{limits,group})}));
  const allowedIds=serverAllowed??(dirty?[]:checked.filter(c=>c.ok).map(c=>c.h.candidateId));
  const allowed=checked.filter(c=>c.ok&&allowedIds.includes(c.h.candidateId)),blocked=checked.filter(c=>!c.ok||!allowedIds.includes(c.h.candidateId));
  const savedCount=rule.allowedCandidateIds?.length??result.candidates.filter(h=>checkLimits(result,h.members,rule).ok).length;
  const title=allowed[0]?`${compareTrips(result,allowed[0].h)} · ${allowed[0].h.center.name}`:'暂无符合约定的地点';
  const name=(id:string)=>room.members.find(m=>m.memberId===id)?.displayName;
  const update=(ids:string[],value:string)=>{
    const next={...limits};
    for(const id of ids)if(value==='')delete next[id];else next[id]=Number(value);
    setLimits(next);
  };
  async function save(){
    if(!dirty||busy||previewBusy||previewError)return;
    setBusy(true);setNote('');
    try{
      await api.agree(room.room.roomId,{jobId:rule.jobId,revision:rule.revision,changes,...(group===rule.group?{}:{group})});
      await refresh();
    }catch(e){setNote(e instanceof Error?e.message:'同步失败');await refresh().catch(()=>{});}
    finally{setBusy(false);}
  }
  const input='w-20 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-right tabular-nums';
  return <details open={expanded||undefined} className="border-y border-slate-200 py-2 text-xs leading-relaxed text-slate-700" data-testid="agreement">
    <summary className="cursor-pointer py-1 font-bold text-teal-800"><SlidersHorizontal className="mr-1 inline" size={14}/>绕行协商 · {rule.revision?`已同步 ${savedCount}/${result.candidates.length} 处可选`:'个人与全组上限'}{dirty?' · 待同步':''}</summary>
    <form className="mt-2 space-y-2" onSubmit={e=>{e.preventDefault();void save();}}>
      {original&&<><div className="flex flex-wrap items-center justify-between gap-1"><strong>比原店最多多走（分钟）</strong>
        {editable.length>1&&<button type="button" className="inline-flex items-center gap-1 font-bold text-teal-700" onClick={()=>update(editable,'10')}><Users size={14}/>可代填者均设 10 分</button>}
      </div>
      {room.members.map(m=>{
        const id=m.memberId,canEdit=rule.editable.includes(id),known=editable.includes(id);
        return <label key={id} className="flex items-center justify-between gap-2"><span className="min-w-0 break-all">{m.displayName}{id===room.selfMemberId?'（我）':!canEdit?' · 本人设置':''}{m.maxMinutes?` · 行程上限 ${m.maxMinutes} 分`:''}</span>
          {canEdit&&(known||limits[id]!=null)?<input className={input} type="number" min={0} max={240} aria-label={`${m.displayName}绕行上限`} placeholder="不限" value={limits[id]??''} onChange={e=>update([id],e.target.value)}/>:<b className="shrink-0">{canEdit?'原店待核验':'仅本人可见'}</b>}
        </label>;
      })}</>}
      <label className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2"><span><strong>全组净增上限（分钟）</strong><br/>相对{original?.eligible?'原店':'合计最短可行地点'}</span>
        {owner?<input className={input} type="number" min={0} max={2880} aria-label="全组净增上限" placeholder="不限" value={group??''} onChange={e=>setGroup(e.target.value===''?null:Number(e.target.value))}/>:<b>{group===null?'未设置':`${group} 分`}</b>}
      </label>
      {!previewBusy&&!previewError&&<><div role="status" className="rounded-md bg-teal-50 px-2 py-2 text-teal-950"><b>{dirty?'试算':'当前'} {allowed.length}/{checked.length} 处可选</b><p>{title}</p></div>
      {blocked.length>0&&<div className="max-h-32 overflow-y-auto text-amber-900">{blocked.map(({h,excess,groupOver})=><p key={h.candidateId} className="py-1">{h.center.name} · {[...excess.map(d=>`${name(d.memberId)}${d.seconds===null?'原店待核验':`超 ${seconds(d.seconds)}`}`),...(groupOver?[`全组超 ${seconds(groupOver)}`]:[])].join('，')||'未通过其他成员的个人约定'}</p>)}</div>}</>}
      {dirty&&<div className="space-y-2">
        <p role="status" className={previewError?'text-rose-700':'text-slate-500'}>{previewBusy?'正在核对全员约定…':previewError?'核验暂不可用，请撤销后重试。':'同步将清空本轮已有表态，受影响成员需重新回复。'}</p>
        <div className="flex flex-wrap items-center gap-3"><button className="min-h-11 rounded-md bg-teal-700 px-3 font-bold text-white disabled:opacity-50" disabled={busy||previewBusy||previewError}>同步至房间</button><button type="button" className="min-h-11 px-2" disabled={busy} onClick={()=>{setGroup(rule.group);setLimits(rule.limits);}}>撤销试算</button></div>
      </div>}
      {note&&<p role="alert">{note}</p>}
    </form>
  </details>;
}
