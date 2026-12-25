import type {Evaluation,EvaluationGroup} from '@hedian/contracts';
import {savingVerdict} from '@hedian/contracts';

export function summarize(groups:EvaluationGroup[]):Evaluation['summary']{
  const savings:number[]=[];
  let minTotalPairs=0,extra=0,max=0,spread=0,top1=0,minTotal=0,midpoint=0,pairedMembers=0;
  for(const g of groups){
    const a=g.top1,b=g.minTotal,c=g.midpoint;
    if(a?.maxMinutes==null)continue;
    if(c?.maxMinutes!=null)savings.push(c.maxMinutes-a.maxMinutes);
    if(b?.maxMinutes!=null&&a.totalMinutes!=null&&b.totalMinutes!=null&&a.spreadMinutes!=null&&b.spreadMinutes!=null){
      minTotalPairs++;extra+=a.totalMinutes-b.totalMinutes;max+=b.maxMinutes-a.maxMinutes;spread+=b.spreadMinutes-a.spreadMinutes;
    }
    if(a.overLimit!=null&&b?.overLimit!=null&&c?.overLimit!=null){top1+=a.overLimit;minTotal+=b.overLimit;midpoint+=c.overLimit;pairedMembers+=g.members.length;}
  }
  savings.sort((a,b)=>a-b);const n=savings.length;
  const counts = {better:0, tied:0, worse:0};
  for (const saving of savings) counts[savingVerdict(saving)]++;
  return {midpointPairs:n,...counts,
    meanMaxSaving:n?savings.reduce((a,b)=>a+b,0)/n:null,medianMaxSaving:n?(savings[(n-1)>>1]+savings[n>>1])/2:null,
    minTotalPairs,extraTotalMinutes:minTotalPairs?extra:null,maxSavingMinutes:minTotalPairs?max:null,spreadSavingMinutes:minTotalPairs?spread:null,
    overLimit:{top1,minTotal,midpoint,pairedMembers}};
}
