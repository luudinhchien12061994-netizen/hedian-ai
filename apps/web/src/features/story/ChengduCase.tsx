import { useState } from 'react';
import { ArrowRight, CheckCircle2, RotateCcw, TrainFront } from 'lucide-react';
import { chengduCaps, chengduCase, type ChengduCap } from './chengduCaseMath';
import { formatSignedDelta, formatSpan } from './beijingCaseMath';

const action = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 py-2 font-bold';
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function ChengduCase({onDraft}: {onDraft: () => void}) {
  const [changed, setChanged] = useState(false);
  const [cap, setCap] = useState<ChengduCap>(12);
  const [declined, setDeclined] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const data = chengduCase(changed, cap);
  const over = data.rows.find(row => row.excess > 0);
  function reset(next: boolean, limit: ChengduCap) {
    setChanged(next);
    setCap(limit);
    setDeclined(false);
    setConfirmed(false);
  }
  return <section data-testid="chengdu-case" className="mx-auto max-w-6xl px-4 py-3 text-sm sm:px-6 sm:py-6 lg:px-8">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-base font-bold text-balance text-slate-950 sm:text-xl">{changed?'小周改乘公交后，三人都省时了':'为了最远的人，阿陈要多骑多久？'}</h2>
      <button title="重置案例" aria-label="重置案例" className="inline-flex min-h-11 min-w-10 shrink-0 items-center justify-center gap-1 font-semibold text-teal-800" onClick={()=>reset(false,12)}><RotateCcw size={16}/><span className="hidden sm:inline">重置案例</span></button>
    </div>
    <p className="mb-3 text-xs leading-5 text-slate-600">高德路线留档 · 预约出发 {data.departure.slice(0,16).replace('T',' ')}（北京时间）。人物与表态为模拟，不写入房间。</p>
    <div className="grid gap-4 lg:grid-cols-[1.18fr_1fr] lg:gap-12">
      <div>
        <p className="font-bold">{data.original} → {data.candidate}</p>
        <div className="mt-3 flex items-center gap-4 text-xs text-slate-600"><span>原店 / 新店（分:秒）</span><span className="ml-auto text-teal-800">省时</span><span className="text-amber-800">多走</span></div>
        {data.rows.map(row=><div key={row.name} className="border-b border-slate-200 py-1.5 sm:py-3">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1"><b>{row.name}</b><span className="text-xs text-slate-500">{row.station} · {row.mode}</span>
            <strong className={`ml-auto tabular-nums ${row.delta>0?'text-amber-800':'text-teal-800'}`}>{formatSignedDelta(row.delta)}</strong></div>
          {[row.before,row.seconds].map((seconds,index)=><div key={index} className="mt-1 flex items-center gap-2"><span className="w-10 text-xs tabular-nums">{clock(seconds)}</span>
            <div className="flex-1"><div className={`h-2 rounded-sm motion-safe:transition-[width] ${!index?'bg-slate-300':row.delta>0?'bg-amber-500':'bg-teal-600'}`} style={{width:`${100*seconds/4800}%`}}/></div></div>)}
        </div>)}
        <p className="mt-3 text-xs leading-6">最长行程{formatSignedDelta(data.longest)}，全组合计{formatSignedDelta(data.net)}。{data.extra>0&&`多走的人合计增加 ${formatSpan(data.extra)}。`}</p>
      </div>
      <div className="space-y-2 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><b>假设每人绕行上限</b><span className="text-xs text-slate-600">全组净增上限 10 分钟</span></div>
        <div role="group" aria-label="成都绕行上限" className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
          {chengduCaps.map(value=><button key={value} aria-pressed={cap===value} onClick={()=>{if(cap!==value)reset(changed,value);}} className={`${action} ${cap===value?'bg-teal-900 text-white':'text-slate-800'}`}>{value} 分钟</button>)}
        </div>
        <div role="status" className={`border-l-4 px-4 py-3 ${declined||!data.eligible?'border-amber-500 bg-amber-50 text-amber-950':'border-teal-600 bg-teal-50 text-teal-950'}`}>
          <p className="text-xs">符合约定 {data.count} / {data.feasible} 处</p>
          <p className="my-1 text-base font-bold">{confirmed?'模拟定案 · '+data.candidate:changed?'全员省时，无需额外绕行许可':over?`${over.name}超出 ${formatSpan(over.excess)}，保留原店`:declined?'阿陈暂不接受，房主不能定案':'已通过上限，仍需小周和阿陈本人接受'}</p>
          <p className="text-xs leading-5">{changed?'旧表态失效。比较对象已更新为改乘后去尚东茶楼的路线。':over?'别人的节省不能抵扣个人超出的时间。':'上限只说明可以协商。沉默或投票不会自动变成同意。'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!changed&&data.eligible&&<button className={`${action} border border-rose-300 text-rose-800`} onClick={()=>setDeclined(!declined)}>{declined?'撤回模拟表态':'模拟阿陈拒绝'}</button>}
          {!changed?<button className={`${action} bg-teal-700 text-white`} onClick={()=>reset(true,cap)}><TrainFront size={16}/>小周改乘公交</button>:
            !confirmed&&<button className={`${action} bg-teal-700 text-white`} onClick={()=>setConfirmed(true)}><CheckCircle2 size={16}/>模拟确认地点</button>}
          <button className={`${action} border border-teal-300 text-teal-800`} onClick={onDraft}>用原始需求建局<ArrowRight size={16}/></button>
        </div>
        <details className="text-xs leading-6 text-slate-600"><summary className="cursor-pointer">路线来源与时间</summary>
          <p>chengdu-run · {changed?'changed':'first'} · 完成于 {new Date(data.observed).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})} 北京时间。该轮高德 LBS 实调 {data.calls} 次，千舆 {data.credits} 积分。</p>
          <p>本页按存档秒数复算。驾车和骑行取查询时估计，现场路线可能不同。</p></details>
      </div>
    </div>
  </section>;
}
