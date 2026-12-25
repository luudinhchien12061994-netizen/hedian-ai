import {useEffect,useState} from 'react';
import {Copy,QrCode} from 'lucide-react';
import {api} from '../../lib/api';
import {copyTextToClipboard} from '../../lib/copy';

type Props={room:string;member:string;name:string;pending?:string;refresh:()=>Promise<void>;transfer?:boolean};

export function SeatInvite({room,member,name,pending,refresh,transfer}:Props){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(!pending){setInvite(undefined);return;}
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[pending]);
  const seconds=pending?Math.ceil((Date.parse(pending)-now)/1000):0;
  const [invite,setInvite]=useState<{url:string;qr:string;expiresAt:string}>();
  const [busy,setBusy]=useState(false),[note,setNote]=useState('');
  async function update(revoke:boolean){
    setBusy(true);setNote('');setInvite(undefined);
    try{
      if(revoke)await api.revokeSeat(room,member);
      else{
        const {token,expiresAt}=await api.inviteSeat(room,member);
        const url=`${location.origin}/?join=${encodeURIComponent(room)}#seat=${encodeURIComponent(token)}`;
        const qr=await import('qrcode').then(m=>m.default.toDataURL(url,{width:200,margin:2})).catch(()=>'');
        setInvite({url,qr,expiresAt});
      }
    }catch(e){setNote(e instanceof Error?e.message:'邀请未完成');}
    finally{await refresh().catch(()=>setNote('房间同步失败，请刷新'));setBusy(false);}
  }
  return <div className="px-1 text-xs text-slate-600">
    <div className="flex flex-wrap items-center gap-x-3">
      <span>{transfer?'本人管理':pending?'待接手':'房主代填'} · 最长 15 分钟有效</span>
      <button disabled={busy} aria-label={transfer?'换设备接手':`邀请${name}接手`} onClick={()=>void update(false)} className="inline-flex min-h-10 items-center gap-1 font-bold text-teal-700"><QrCode size={15}/>{pending?'换新邀请':transfer?'换设备接手':'邀请本人接手'}</button>
      {pending&&<button disabled={busy} onClick={()=>void update(true)} className="min-h-10 font-semibold">撤销邀请</button>}
    </div>
    {pending&&<p className="mb-2 text-amber-800">{seconds<=0?'链接已失效':seconds<=120?`剩余 ${seconds} 秒`:`${new Date(pending).toLocaleTimeString('zh-CN',{hour12:false})} 链接失效`}，未接手请撤销或重发。</p>}
    {invite&&seconds>0&&pending===invite.expiresAt&&<div className="space-y-1 pb-3 text-center">
      {invite.qr&&<img className="mx-auto w-44 max-w-full" src={invite.qr} alt={`${name}的专属接手二维码`}/>}
      <p className="break-all">{transfer?'仅用自己的新设备扫码，接手后原设备将退出。':`仅私发给${name}，持链接者可接手一次。`}</p>
      {['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&<p className="text-amber-800">本机地址仅限本机其他浏览器访问。</p>}
      <button className="inline-flex min-h-10 items-center gap-1 font-bold text-teal-700" onClick={async()=>setNote(await copyTextToClipboard(invite.url)?'专属邀请已复制':'请手动复制下方链接')}><Copy size={14}/>复制专属邀请</button>
      {note==='请手动复制下方链接'&&<input aria-label="专属邀请链接" readOnly className="w-full rounded border p-2" value={invite.url} onFocus={e=>e.target.select()}/>}
    </div>}
    {note&&<p role="status">{note}</p>}
  </div>;
}
