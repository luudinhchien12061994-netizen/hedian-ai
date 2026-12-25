import type {Agreement,Hub,Member,SpatialComputeResult} from './index.ts';

export const totalMinutes=(hub:Hub)=>hub.members.reduce((sum,m)=>sum+m.rawMinutes,0);
export function reference(result:SpatialComputeResult){
  const id=result.audit?.original?.candidateId;
  return (id&&result.candidates.find(h=>h.candidateId===id))||result.candidates.slice().sort((a,b)=>totalMinutes(a)-totalMinutes(b))[0];
}
export function withinAllowance(result:SpatialComputeResult,extra:number){
  const base=reference(result);
  if(!base)return [];
  const limit=totalMinutes(base)+extra;
  return result.candidates.filter(h=>totalMinutes(h)<=limit+1e-8);
}

export type Limits = Pick<Agreement,'limits'|'group'>;
type Times = Pick<Hub['members'][number], 'memberId'|'rawMinutes'>[];

// Personal detours always compare with the original, even when that venue failed a different constraint.
export function checkLimits(result:SpatialComputeResult, times:Times, rule:Limits){
  const original=result.audit?.original;
  const base=reference(result);
  return checkRouteLimits(original?.members,base?totalMinutes(base):null,times,rule);
}
export function checkRouteLimits(original:ReadonlyArray<{memberId:string;rawMinutes:number|null}>|undefined,baseTotal:number|null,times:Times,rule:Limits){
  const excess=Object.entries(rule.limits).flatMap(([memberId,limit])=>{
    const before=original?.find(m=>m.memberId===memberId)?.rawMinutes;
    const after=times.find(m=>m.memberId===memberId)?.rawMinutes;
    if(before==null||after==null)return [{memberId,seconds:null as number|null}];
    const delta=(after-before-limit)*60;
    return delta>1e-6?[{memberId,seconds:Math.ceil(delta-1e-6)}]:[];
  });
  const groupOver=rule.group===null?0:baseTotal===null?Infinity:
    Math.max(0,Math.ceil((times.reduce((s,m)=>s+m.rawMinutes,0)-baseTotal-rule.group)*60-1e-6));
  return {excess,groupOver,ok:!excess.length&&!groupOver};
}

export function compareTrips(result:SpatialComputeResult,hub:Hub){
  const original=result.audit?.original;
  if(!original)return '符合出行条件';
  if(hub.candidateId===original.candidateId)return '保留原店';
  const deltas=hub.members.map(m=>{
    const before=original.members.find(r=>r.memberId===m.memberId)?.rawMinutes;
    return before==null?null:Math.round((m.rawMinutes-before)*60);
  });
  if(deltas.some(d=>d===null))return '原店时间待核验';
  const changes=deltas as number[];
  if(changes.every(d=>d<0))return '全员省时';
  if(changes.every(d=>d===0))return '与原店同耗时';
  if(!changes.some(d=>d>0))return '无人多走';
  if(!changes.some(d=>d<0))return original.eligible?'原店更省时':'原店未通过';
  return '值得协商';
}

export function timeAlternatives(result:SpatialComputeResult){
  return (result.audit?.checkedCandidates??[]).flatMap(c=>{
    const issues=result.diagnostics.filter(d=>d.candidateId===c.candidateId);
    if(c.status!=='infeasible'||!issues.length||issues.some(d=>!d.requiredMinutes))return [];
    return [{name:c.name,candidateId:c.candidateId,changes:issues.map(d=>({memberId:d.memberId,maxMinutes:d.requiredMinutes!})),
      cost:issues.reduce((s,d)=>s+Math.ceil(d.overByMinutes??0),0)}];
  }).sort((a,b)=>a.changes.length-b.changes.length||a.cost-b.cost);
}
export function careAt(hub:Hub,members:Member[]){
  return {candidateId:hub.candidateId,name:hub.center.name,maxRawMinutes:hub.maxRawMinutes,totalMinutes:totalMinutes(hub),
    careMembers:hub.members.flatMap(leg=>{
      const prefs=members.find(m=>m.memberId===leg.memberId)?.preferences;
      const care=prefs?.care??(prefs?.accessibility?'mobility' as const:null);
      const {walkingMinutes,candidateSideWalkingMinutes,transfers,planIndex,planCount}=leg.route;
      return care?[{memberId:leg.memberId,care,walkingMinutes:walkingMinutes??null,candidateSideWalkingMinutes,transfers,rawMinutes:leg.rawMinutes,planIndex,planCount}]:[];
    })};
}
export function careForSelection(result:SpatialComputeResult,hub:Hub,members:Member[]){
  if(!result.careComparison)return null;
  const withCare=careAt(hub,members),withoutCare=result.careComparison.withoutCare;
  const others=(v:typeof withoutCare)=>v?v.totalMinutes-v.careMembers.reduce((sum,m)=>sum+m.rawMinutes,0):0;
  return {withCare,withoutCare,changedWinner:withoutCare?hub.candidateId!==withoutCare.candidateId:null,
    otherMembersDeltaMinutes:withoutCare?others(withCare)-others(withoutCare):null};
}
