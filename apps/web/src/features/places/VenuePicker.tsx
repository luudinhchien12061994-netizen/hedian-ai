import {useState} from 'react';
import {ChevronDown,MapPin,Search,X} from 'lucide-react';
import type {Venue} from '@hedian/contracts';
import {api} from '../../lib/api';

export function VenuePicker({city,query,changeQuery,value,choose,collapsible=false}:{city:string;query:string;changeQuery:(q:string)=>void;value?:Venue;choose:(v?:Venue)=>void;collapsible?:boolean}){
  const [matches,setMatches]=useState<Venue[]>([]);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [expanded,setExpanded]=useState(false);
  const open=!collapsible||expanded||Boolean(value)||Boolean(query.trim());
  async function search(){
    setBusy(true);setMessage('');setMatches([]);
    try{
      const places=await api.venues(city.trim(),query.trim());
      setMatches(places);
      setMessage(places.length?'请选择具体分店':'未找到匹配的公共场所，请核对城市或换个店名');
    }catch(e){setMessage(e instanceof Error?e.message:'地点查询失败，请重试');}
    finally{setBusy(false);}
  }
  if(!open){
    return <button type="button" onClick={()=>setExpanded(true)} className="flex w-full items-center justify-between gap-2 rounded-xl border border-dashed border-teal-200/90 bg-teal-50/35 px-2.5 py-1.5 text-left text-[11px] font-semibold text-teal-800 transition hover:border-teal-400 hover:bg-teal-50/80">
      <span className="inline-flex items-center gap-1.5"><MapPin size={13} className="shrink-0 text-teal-600"/><span>指定群里原提议店作对照</span><span className="font-normal text-slate-500">（选填）</span></span>
      <ChevronDown size={13} className="shrink-0 text-teal-600"/>
    </button>;
  }
  return <div className="rounded-xl border border-teal-100 bg-teal-50/25 px-2.5 py-2 text-xs">
    <div className="mb-1.5 flex items-center justify-between gap-1.5">
      <div className="flex items-center gap-1.5 font-bold text-teal-800"><MapPin size={14}/>群里提的地点 <span className="font-normal text-slate-500">选填</span></div>
      {collapsible&&!value&&<button type="button" onClick={()=>{setExpanded(false);changeQuery('');setMessage('');setMatches([]);}} className="text-[11px] font-medium text-slate-500 hover:text-slate-700">收起</button>}
    </div>
    {value?<div className="flex items-center justify-between gap-2"><div><strong>{value.name}</strong><p className="mt-1 text-slate-600">{value.address || value.city}</p></div>
      <button className="min-h-10 min-w-10" title="移除原店" aria-label="移除原店" onClick={()=>{choose();changeQuery('');setMessage('');setMatches([]);}}><X size={17}/></button></div>:
      <><div className="flex gap-1.5"><input aria-label="原定地点" value={query} disabled={busy} maxLength={80} onChange={e=>{changeQuery(e.target.value);setMatches([]);setMessage('');}}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&city.trim()&&query.trim().length>=2){e.preventDefault();void search();}}}
        placeholder="店名或公共场所" className="min-h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-sm lg:min-h-[32px] lg:text-xs"/>
        <button type="button" disabled={busy||!city.trim()||query.trim().length<2} onClick={search} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-teal-700 px-2.5 font-semibold text-white disabled:opacity-50 lg:min-h-[32px]"><Search size={13}/>{busy?'查询中':'查分店'}</button></div>
      {message&&<p className="mt-1.5 text-slate-600" role="status">{message}</p>}
      <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">{matches.map(p=><button key={p.poiId} className="block w-full py-2 text-left hover:bg-teal-50" onClick={()=>choose(p)}><strong>{p.name}</strong><span className="mt-1 block text-slate-500">{p.city} {p.address}</span></button>)}</div></>}
  </div>;
}
