import {useEffect,useState} from 'react';
import {ArrowRight,Check,Copy,FileText,Navigation,Send,ThumbsDown,ThumbsUp,Users} from 'lucide-react';
import {appointment,beijingClock,reference,totalMinutes,type Hub,type RoomSnapshot,type SpatialComputeResult} from '@hedian/contracts';
import {api} from '../../lib/api';
import {copyTextToClipboard} from '../../lib/copy';
import {AgreementPanel} from './AgreementPanel';

type Props={room:RoomSnapshot;result:SpatialComputeResult;hub:Hub;refresh:()=>Promise<void>;select:(id:string)=>void;pending:boolean;openReport:()=>void};
const duration=(minutes:number)=>{
  const seconds=Math.round(Math.abs(minutes)*60);
  return `${Math.floor(seconds/60)}分${seconds%60?`${seconds%60}秒`:''}`;
};
const delta=(minutes:number)=>Math.abs(minutes)*60<.5?'不变':`${minutes>0?'多':'少'}${duration(minutes)}`;
const time=(iso:string)=>beijingClock(Date.parse(iso)).replace('T',' ');
const reasons={overLimit:'超时',noRoute:'无路线',careLimit:'超关怀上限',excluded:'不符合要求',unknown:'待核验'};
const outcomes={chosen:'去了确认地点',original:'去了原店',alternative:'去了其他备选',other:'另选地点',cancelled:'活动取消'};
const why={travel:'路程',walk:'步行与换乘',location:'位置',price:'价格',atmosphere:'氛围',other:'其他'};
const primary='inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50';

export function MeetupDecision({room,result,hub,refresh,select,pending,openReport}:Props){
  const original=result.audit?.original,base=reference(result),decision=room.decision?.jobId===result.jobId?room.decision:null;
  const owner=room.members.find(m=>m.memberId===room.selfMemberId)?.role==='owner';
  const [confirming,setConfirming]=useState(false),[busy,setBusy]=useState(false),[note,setNote]=useState('');
  const [meet,setMeet]=useState('');
  const departure=Date.parse(result.audit!.dateTime);
  const minMeet=beijingClock((Math.floor(departure/60000)+1)*60000);
  const maxMeet=beijingClock(Date.parse(room.room.expiresAt)-1);
  const suggested=beijingClock(Math.ceil(departure/60000+Math.max(1,hub.maxRawMinutes))*60000);
  const validMeet=meet>=minMeet&&meet<=maxMeet;
  useEffect(()=>{setConfirming(false);setNote('');},[hub.candidateId,room.agreement?.revision,result.jobId,pending]);
  const [outcome,setOutcome]=useState<keyof typeof outcomes>(room.feedback?.outcome??'chosen');
  const [reason,setReason]=useState<keyof typeof why|''>(room.feedback?.reason??'');
  const isOriginal=original?.candidateId===hub.candidateId;
  const referenceRows=original?.members??base.members.map(m=>({memberId:m.memberId,rawMinutes:m.rawMinutes,overLimit:false,reason:null,walking:m.route.candidateSideWalkingMinutes,transfers:m.route.transfers}));
  const known=referenceRows.every(r=>r.rawMinutes!==null&&r.reason!=='unknown');
  const over=referenceRows.filter(r=>r.overLimit).length;
  const beforeMax=Math.max(...referenceRows.map(r=>r.rawMinutes??0)),beforeTotal=referenceRows.reduce((s,r)=>s+(r.rawMinutes??0),0);
  const diffs=hub.members.map(leg=>{
    const previous=referenceRows.find(r=>r.memberId===leg.memberId);
    return {leg,previous,diff:previous?.rawMinutes==null?null:leg.rawMinutes-previous.rawMinutes};
  });
  const consent=room.agreement?.jobId===result.jobId?room.decisionConsents?.find(item=>item.candidateId===hub.candidateId):undefined;
  const unanswered=consent?Math.max(0,consent.required-consent.accepted-consent.declined):0;
  const awaitingSeats=Object.keys(room.pendingSeats??{}).length;
  const proposal=room.agreement?.jobId===result.jobId?result.candidates.find(c=>c.candidateId===room.proposalId):null;
  const blocked=awaitingSeats>0||!consent||unanswered>0||consent.declined>0||(!isOriginal&&!known);
  const currentMaxDetour=known?Math.max(0,...diffs.map(d=>d.diff??0)):0;
  const currentTotal=totalMinutes(hub);
  const alternatives=consent?.declined?result.candidates.flatMap(other=>{
    if(!other.feasible||other.candidateId===hub.candidateId||!room.agreement?.allowedCandidateIds?.includes(other.candidateId))return [];
    const reply=room.decisionConsents?.find(item=>item.candidateId===other.candidateId);
    if(!reply||reply.declined)return [];
    const otherDiffs=other.members.map(leg=>{
      const previous=referenceRows.find(r=>r.memberId===leg.memberId);
      return {memberId:leg.memberId,diff:previous?.rawMinutes==null?null:leg.rawMinutes-previous.rawMinutes};
    });
    const maxDetour=known?Math.max(0,...otherDiffs.map(d=>d.diff??0)):0;
    const detourDrop=known?currentMaxDetour-maxDetour:0;
    const totalDiffVsHub=totalMinutes(other)-currentTotal;
    const ownDiff=otherDiffs.find(d=>d.memberId===room.selfMemberId)?.diff??null;
    return [{other,waiting:reply.required-reply.accepted,original:other.candidateId===original?.candidateId,maxDetour,detourDrop,totalDiffVsHub,ownDiff}];
  }).sort((a,b)=>a.waiting-b.waiting||a.maxDetour-b.maxDetour||Number(b.original)-Number(a.original)||a.other.maxRawMinutes-b.other.maxRawMinutes).slice(0,3):[];
  const personal=diffs.find(d=>d.leg.memberId===room.selfMemberId);
  const trade=diffs.some(d=>d.diff!==null&&d.diff>0)&&diffs.some(d=>d.diff!==null&&d.diff<0);
  const title=decision?'已确认集合地点':!original?'本轮可行地点':isOriginal?'可以保留原店':!known?'原店未核实，先看已核验方案':!original.eligible?'原店未通过，建议换到':trade?'有人省时，也有人要多走':hub.maxRawMinutes<beforeMax?'换到这里，最长行程更短':'这家未缩短最长行程，可保留原店';
  const [preview,setPreview]=useState(false);
  useEffect(()=>{setPreview(false);},[room.agreement?.revision,pending]);
  const added=diffs.reduce((sum,d)=>sum+Math.max(0,d.diff??0),0);
  const own=personal?.leg;
  const link=`https://uri.amap.com/marker?position=${hub.center.coord.lon},${hub.center.coord.lat}&name=${encodeURIComponent(hub.center.name)}&callnative=1`;
  const notice=decision?`集合时间 ${time(decision.meetAt)}（北京时间）\n${hub.center.name}\n${hub.center.address??''}\n${link}`:'';
  const action=decision?{jobId:result.jobId,candidateId:decision.candidateId,confirmedAt:decision.confirmedAt}:null;
  async function run(task:()=>Promise<unknown>,message:string){
    setBusy(true);setNote('');
    try{await task();await refresh();setNote(message);}
    catch(e){setNote(e instanceof Error?e.message:'暂时无法完成，请重试');await refresh().catch(()=>{});}
    finally{setBusy(false);}
  }
  function respond(choice:'accept'|'decline'|'withdraw'){
    if(!room.agreement||!consent?.ownRequired)return;
    const payload={jobId:result.jobId,candidateId:hub.candidateId,revision:room.agreement.revision,choice};
    void run(()=>api.decisionConsent(room.room.roomId,payload),choice==='withdraw'?'已撤回表态':'已同步你的选择');
  }
  return <section className="space-y-3 border-b border-slate-200 pb-4 text-xs leading-relaxed text-slate-700" data-testid="meetup-decision">
    {!decision&&!pending&&!preview&&proposal&&<div role="status" className="flex flex-wrap items-center justify-between gap-x-2 border-l-2 border-teal-600 bg-teal-50 px-2 py-1 font-semibold text-teal-900">
      <span>房主征询 · {proposal.center.name}</span>
      {proposal.candidateId!==hub.candidateId&&<button className="inline-flex min-h-10 items-center gap-1 font-bold" onClick={()=>select(proposal.candidateId)}>查看提议<ArrowRight size={14}/></button>}
    </div>}
    <div data-tour="decision"><div className="flex items-center gap-1.5 font-bold text-teal-700"><Users size={16}/>{title}</div>
      <h2 className="mt-1 text-lg leading-snug font-extrabold text-slate-950">{hub.center.name}</h2>
      {hub.center.address&&<p className="mt-1 text-slate-500">{hub.center.address}</p>}
    </div>
    {pending?<p role="status" className="rounded-md bg-amber-50 p-2 font-bold text-amber-900">当前显示旧路线。重算后旧表态失效，需按新方案重新确认。</p>:decision&&action?<div className="space-y-2.5 rounded-2xl border border-teal-300/90 bg-gradient-to-br from-teal-50 via-white to-emerald-50/70 p-3.5 text-teal-950 shadow-2xs" data-testid="final-meetup">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-200/70 pb-2">
        <span className="inline-flex items-center rounded-full bg-teal-800 px-2 py-0.5 text-[10px] font-bold tracking-wide text-teal-50">集合凭证 · 已定案</span>
        <span className="text-[11px] font-semibold text-teal-800">{(consent?.required??0)>0?'这次，见面地点一起定了':'集合地点已定，路上见'}</span>
      </div>
      <div>
        <strong className="block text-base tracking-tight text-slate-950">{time(decision.meetAt)} 集合</strong>
        <p className="mt-0.5 text-slate-700">北京时间 · 你的预计行程 <strong className="font-mono text-teal-900">{own?duration(own.rawMinutes):'待核验'}</strong></p>
        <p className="mt-0.5 text-[11px] text-slate-600">需本人许可 {consent?.required??0} 人 · 已接受 {consent?.accepted??0} 人 · 房主已定案（不含成员出发地）</p>
      </div>
      <div className="flex flex-wrap gap-2"><button className={primary} onClick={()=>copyTextToClipboard(notice).then(ok=>setNote(ok?'集合通知已复制':notice))}><Copy size={14}/>复制集合通知</button>
        <a className="order-first inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-teal-800 text-base font-bold text-white hover:bg-teal-900" target="_blank" rel="noreferrer" href={own?.navigationDeeplink??link} onClick={()=>void api.navigate(room.room.roomId,action).catch(()=>{})}><Navigation size={18}/>高德导航</a>
        <button className={primary} onClick={openReport}><FileText size={14}/>团队报告</button></div>
    </div>:preview?<p role="status" className="text-amber-900">试算尚未同步，表态前请同步或撤销。</p>:!consent?<div role="status">许可状态尚未同步。<button className={primary} onClick={()=>void run(refresh,'已刷新')} disabled={busy}>刷新房间</button></div>:!isOriginal&&!known?<p role="status">原店路线未核实，暂不能确认换店。</p>:<div data-testid="decision-consent" className={`space-y-2 rounded-lg border p-3 ${blocked?'border-amber-200 bg-amber-50 text-amber-950':'border-teal-200 bg-teal-50 text-teal-950'}`}>
      <strong data-tour="consent" role="status" className="block text-sm">{consent.declined?'有人暂不接受，不能定案':awaitingSeats?`等待 ${awaitingSeats} 人接手席位`:unanswered?`等待 ${unanswered} 人本人回复`:owner?'可确认集合地点':'等待房主定案'}</strong>
      {awaitingSeats>0&&<p>专属邀请尚未处理，定案已暂停。{owner?'可在成员列表撤销邀请。':''}</p>}
      {consent.required>0?<p>需本人许可 {consent.required} 人 · 已接受 {consent.accepted} · 暂不接受 {consent.declined} · 未回复 {unanswered}</p>:<p>没有独立加入的成员需要额外表态。</p>}
      {consent.ownRequired&&personal&&<>
        <p className="font-bold">你的行程 · {personal.previous?.rawMinutes==null?'待核验':duration(personal.previous.rawMinutes)} → {duration(personal.leg.rawMinutes)}{personal.diff!=null&&`（${delta(personal.diff)}）`}</p>
        <p>{consent.ownChoice==='accept'?'你已接受':consent.ownChoice==='decline'?'你暂不接受':'你还未回复'} · 仅对本轮此地点有效</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy||consent.ownChoice==='accept'} aria-pressed={consent.ownChoice==='accept'} className={`${primary} min-h-11`} onClick={()=>respond('accept')}><ThumbsUp size={14}/>接受增加</button>
          <button type="button" disabled={busy||consent.ownChoice==='decline'} aria-pressed={consent.ownChoice==='decline'} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 font-bold text-rose-800 disabled:opacity-50" onClick={()=>respond('decline')}><ThumbsDown size={14}/>暂不接受</button>
          {consent.ownChoice&&<button type="button" disabled={busy} className="min-h-11 px-2 font-semibold text-slate-700" onClick={()=>respond('withdraw')}>撤回表态</button>}
        </div>
      </>}
      {owner&&<p>房主代填 {room.managedSeats?.length??0} 人，不计入本人许可。投票不能替代接受。</p>}
      {owner&&room.agreement&&proposal?.candidateId!==hub.candidateId&&<button type="button" className="inline-flex min-h-10 items-center gap-1 font-bold text-teal-900" disabled={busy} onClick={()=>void run(()=>api.propose(room.room.roomId,{jobId:result.jobId,candidateId:hub.candidateId,revision:room.agreement!.revision}),'提议已同步至房间')}><Send size={14}/>向成员征询这家</button>}
    </div>}
    {!decision&&!pending&&!preview&&!!consent?.declined&&<div data-testid="decision-alternatives" className="space-y-1.5 rounded-xl border border-teal-200/80 bg-teal-50/40 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <strong className="text-slate-900">僵局最小让步备选</strong>
        <span className="text-[10px] font-medium text-slate-600">仅复用本轮已核验候选 · 切换后须重新征询，不泄露拒绝者</span>
      </div>
      {alternatives.length?alternatives.map(({other,waiting,original,maxDetour,detourDrop,totalDiffVsHub,ownDiff})=><button key={other.candidateId} type="button" onClick={()=>select(other.candidateId)} className="flex min-h-12 w-full items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 text-left text-teal-900 transition hover:border-teal-400">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <b className="text-slate-900">{original?'保留原店 · ':''}{other.center.name}</b>
            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${waiting?'bg-amber-100 text-amber-900':'bg-teal-100 text-teal-900'}`}>
              {waiting?`还需 ${waiting} 人回复`:'免补许可'}
            </span>
          </span>
          <span className="mt-0.5 block text-[11px] text-slate-600">
            最长 {duration(other.maxRawMinutes)}
            {known&&maxDetour>0.08?` · 最高单人多走 ${duration(maxDetour)}`:known?' · 无人较参照多走':''}
            {known&&detourDrop>0.08?`（较当前压降 ${duration(detourDrop)}）`:''}
            {` · 全员较当前${delta(totalDiffVsHub)}`}
          </span>
          {consent.ownChoice==='decline'&&personal?.diff!=null&&ownDiff!=null&&(
            <span className="mt-0.5 block text-[11px] font-semibold text-teal-800">
              对你个人：{delta(personal.diff)} → {delta(ownDiff)}
            </span>
          )}
        </span>
        <ArrowRight className="shrink-0 text-teal-700" size={16}/>
      </button>):<p className="text-slate-700">
        当前无其他已核验可行备选。{known&&currentMaxDetour>0.08?`本候选最高单人增量为 ${duration(currentMaxDetour)}，`:''}可保留原店、调整出行方式或出发时间后重算，旧表态不会沿用。
      </p>}
    </div>}
    {note&&<p role="status" className="break-all whitespace-pre-line font-medium text-teal-800">{note}</p>}
    <div className="grid grid-cols-3 divide-x divide-teal-200 rounded-lg bg-teal-50 py-2 text-center text-teal-950">
      {[["最长行程",hub.maxRawMinutes,beforeMax],["全员合计",totalMinutes(hub),beforeTotal],["超限人数",0,over]].map(([label,current,prev],i)=><div key={label}>
        <p>{label}</p><strong className="block text-base tabular-nums">{i===2?'0 人':duration(Number(current))}</strong>
        <span className="text-[11px] text-teal-800">{known?`${original?'原店':'参照'} ${i===2?prev+'人':duration(Number(prev))}`:'原店待核验'}</span>
      </div>)}
    </div>
    <div><p className="font-semibold">{original?'原店':'合计最短参照'} · {original?.place.name??base.center.name}</p>
      {known&&!isOriginal&&<p>最长行程{delta(hub.maxRawMinutes-beforeMax)}，全员合计{delta(totalMinutes(hub)-beforeTotal)}。</p>}
      {!known&&<p>原店路线或条件不完整，暂不计算整体节省。</p>}
      {original?.eligible&&!isOriginal&&!decision&&!consent?.declined&&<button className="min-h-9 font-bold text-teal-700" onClick={()=>select(original.candidateId)}>查看原店方案</button>}
      {known&&added>0&&<p className="font-semibold text-amber-800">{diffs.filter(d=>Number(d.diff)>0).length} 人合计多走 {duration(added)}，未扣除其他人的节省。</p>}
      <details className="mt-1" open={!!original&&(!original.eligible||trade)}><summary className="cursor-pointer py-1 font-bold text-teal-800">逐人对比 · {diffs.length} 人</summary>
        {diffs.map(({leg,previous,diff})=>{
          const person=room.members.find(m=>m.memberId===leg.memberId);
          return <div key={leg.memberId} className="border-t border-slate-100 py-2"><div className="flex justify-between gap-2"><strong>{person?.displayName}</strong><span>{previous?.rawMinutes==null?'未知':duration(previous.rawMinutes)} → {duration(leg.rawMinutes)}</span><b className={diff&&diff>0?'text-amber-800':'text-teal-700'}>{diff===null?'待核验':delta(diff)}</b></div>
            {previous?.reason&&<p className="text-amber-800">原店{reasons[previous.reason]}</p>}
            {leg.route.mode==='transit'&&<p>出站步行 {previous?.walking==null?'未知':duration(previous.walking)} → {leg.route.candidateSideWalkingMinutes==null?'未知':duration(leg.route.candidateSideWalkingMinutes)} · 换乘 {previous?.transfers??'未知'} → {leg.route.transfers??'未知'} 次</p>}
          </div>;
        })}</details>
    </div>
    {!decision&&!pending&&room.agreement?.jobId===result.jobId&&<AgreementPanel key={room.agreement.revision} room={room} result={result} refresh={refresh} onPreview={setPreview}/>}
    {preview||pending?null:decision&&action?<>
      {owner&&<details><summary className="cursor-pointer font-bold text-teal-700">活动回访（自愿）{room.feedback?' · 已记录':''}</summary>
        <p className="my-2">集合后由房主自报，导航点击不计入到店。</p>
        <div className="flex flex-wrap gap-2"><select className="rounded-md border p-2" aria-label="最终去了哪里" value={outcome} onChange={e=>setOutcome(e.target.value as typeof outcome)}>{Object.entries(outcomes).filter(([k])=>k!=='original'||(original&&!isOriginal)).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
        <select className="rounded-md border p-2" aria-label="选择原因" value={reason} onChange={e=>setReason(e.target.value as typeof reason)}><option value="">原因选填</option>{Object.entries(why).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
        <button className={primary} disabled={busy} onClick={()=>run(()=>api.feedback(room.room.roomId,{...action,outcome,reason:reason||undefined}),'已记录活动反馈')}>提交回访</button></div></details>}
    </>:owner?<>{suggested>maxMeet?<p role="alert" className="font-bold text-amber-900">房间于 {time(room.room.expiresAt)} 到期，无法留足行程时间。请提前出发并重算，或按新日期重新建局。</p>:!confirming?<button disabled={blocked||busy} className={primary+' w-full'} onClick={()=>{setMeet(suggested);setConfirming(true);}}>选定这里，设置集合时间</button>:<div className="space-y-2">
      <label className="block font-bold">集合时间（北京时间）<input className="mt-1 block min-h-10 w-full rounded-md border bg-white px-2" type="datetime-local" min={minMeet} max={maxMeet} value={meet} onChange={e=>setMeet(e.target.value)}/></label>
      {!validMeet&&<p role="alert">请选择 {minMeet.replace('T',' ')} 至 {maxMeet.replace('T',' ')} 之间的时间。</p>}
      <p>按 {time(result.audit!.dateTime)} 出发估算，请预留余量。确认后结束投票，回访截至 {time(room.room.expiresAt)}。</p>
      <button className={primary} disabled={busy||!validMeet||blocked} onClick={()=>run(()=>api.decide(room.room.roomId,{jobId:result.jobId,revision:room.agreement?.revision,version:room.room.version,candidateId:hub.candidateId,meetAt:appointment(meet)}),'已同步至房间')}><Check size={16}/>确认集合地点</button>
      <button className="px-4" onClick={()=>setConfirming(false)}>取消</button></div>}</>:null}
  </section>;
}
