import {setTimeout as sleep} from "node:timers/promises";
import { type Area,type Coord,type SpatialComputeResult,type TravelMode,type XY } from "@hedian/contracts";
import { grid,type Place } from "@hedian/spatial-core";
import { ApiFault,fail,now,Store,uid } from "./store.ts";
import {meter} from "./compute-audit.ts";

export const location=(p:Coord)=>`${p.lon.toFixed(6)},${p.lat.toFixed(6)}`;
export type HttpFetch=typeof fetch;
export function isoScope(members:{memberId:string}[],individual:{memberId:string;area:Area|null}[],intersection:Area|null){
  const targetMemberIds=members.map(m=>m.memberId),coveredMemberIds=individual.filter(i=>i.area).map(i=>i.memberId);
  const complete=targetMemberIds.every(id=>coveredMemberIds.includes(id));
  const state=!intersection?"unknown":!complete?"subset":intersection.coordinates.length?"overlap":"empty";
  return {targetMemberIds,coveredMemberIds,complete,state,direction:"fromAnchor"} as const;
}
export function parsePolygon(input:unknown):Area {
  const invalid=()=>fail(502,"INVALID_POLYGON","千舆返回的边界无法解析");
  function parse(value:any):XY[][][] {
    if(typeof value==="string"){
      if(value.trim().startsWith("{")||value.trim().startsWith("["))return parse(JSON.parse(value));
      return parse(value.split(";").filter(Boolean).map(p=>p.trim().split(",").map(Number)));
    }
    if(value && !Array.isArray(value)&&typeof value==="object"){
      if(value.type==="FeatureCollection")return value.features.flatMap((f:unknown)=>parse(f));
      for(const key of ["geometry","polygon","polygons","coordinates","boundary","result","data"])if(value[key]!=null)return parse(value[key]);
      return invalid();
    }
    if(!Array.isArray(value)||!value.length)return invalid();
    if(typeof value[0]?.[0]==="number"){
      const ring:XY[]=value.map((p:any)=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90?[p[0],p[1]]:invalid());
      if(new Set(ring.map(String)).size<3)return invalid();
      if(String(ring[0])!==String(ring.at(-1)))ring.push([...ring[0]]);
      return [[ring]];
    }
    if(typeof value[0]?.[0]?.[0]==="number")return [value.map(r=>parse(r)[0][0])];
    return value.flatMap(parse);
  }
  return {type:"MultiPolygon",coordinates:parse(input)};
}
export const profileWindow=(time=Date.now())=>{
  const date=(days:number)=>new Date(time+8*3600000-days*86400000).toISOString().slice(0,10).replaceAll("-","");
  return {startTime:date(3),endTime:date(2)};
};
export class QianyuAdapter {
  store:Store;http:HttpFetch;key:string;base:string;
  constructor(store:Store,http:HttpFetch=fetch,key=process.env.QIANYU_API_KEY??"",base=process.env.QIANYU_BASE_URL||"https://aicloud.amap.com"){
    this.store=store;this.http=http;this.key=key;this.base=new URL(base).origin;
  }
  async call(path:string,request:Record<string,unknown>,cost:number,job?:string,resource:"qianyu"|"lbs"|"basicSearch"="qianyu",requestId=uid("qy"),taskDigest?:string){
    if(!this.key)fail(503,"QIANYU_UNAVAILABLE","千舆服务未配置");
    const url=new URL(`/rest/api/qianyu/${path}`,this.base);
    if(!cost)for(const [k,v] of Object.entries(request))url.searchParams.set(k,String(v));
    return this.store.physical(resource,job,async()=>{
      meter(`qianyu/${path.split("/")[0]}`,"sent");
      const reservation=cost?this.store.reserve(requestId,cost,path,taskDigest):null;
      const res=await this.http(url,{method:cost?"POST":"GET",redirect:"error",headers:{key:this.key,"content-type":"application/json"},body:cost?JSON.stringify({requestId,request}):undefined,signal:AbortSignal.timeout(10000)});
      const json=await res.json() as any;
      if(!res.ok||json.code!==0){
        if(reservation&&Number.isInteger(json.code)&&json.code!==0)this.store.settle(reservation,"release");
        fail(502,"QIANYU_UNAVAILABLE","千舆暂时无法完成请求");
      }
      if(reservation && !path.startsWith("task/submit"))this.store.settle(reservation,"consume");
      return {data:json.data,reservation};
    });
  }
  private requestId(kind:string,digest:string,request:Record<string,unknown>){
    const reason=`task/submit/${kind}`;
    const unsettled=this.store.all(`SELECT r.* FROM qianyu_ledger r WHERE r.reason=? AND r.action='reserve'
      AND (r.task_digest=? OR r.task_digest IS NULL) AND NOT EXISTS
      (SELECT 1 FROM qianyu_ledger s WHERE s.reservation_id=r.reservation_id AND s.action IN ('release','consume'))
      AND NOT EXISTS (SELECT 1 FROM qianyu_tasks t WHERE t.reservation=r.reservation_id)`,reason,digest);
    const period=30*86400000;
    for(const row of unsettled){
      if(row.task_digest===digest)return row.request_id as string;
      // Older reserves had only a blinded request ID. Reconstruct their possible original salt before submitting.
      const time=Date.parse(row.created_at),bucket=Math.floor(time/period);
      const limit=this.store.one("SELECT count(*) n FROM qianyu_ledger WHERE reason=? AND action='release' AND id<?",reason,row.id).n;
      const requests=kind==="traffic-profile"?[request,...[time,time-86400000].map(t=>({...request,...profileWindow(t)}))]:[request];
      for(const legacy of requests){
        const oldDigest=this.store.digest([kind,legacy]);
        for(let n=0;n<=limit;n++)for(const b of [bucket,bucket-1]){
          if(this.store.digest([oldDigest,b,n])===row.request_id)return row.request_id as string;
        }
      }
    }
    const bucket=Math.floor(Date.now()/period);
    for(let n=0;;n++){
      const id=this.store.digest([digest,bucket,n]);
      if(!this.store.one("SELECT 1 FROM qianyu_ledger WHERE request_id=? AND action='release'",id))return id;
    }
  }
  private async taskStatus(row:Record<string,any>,job?:string){
    return this.store.coalesce("task/status:"+row.reservation,async()=>{
      const {data}=await this.call("task/status",JSON.parse(row.receipt),0,job);
      if(Number(data.status)===3||/FAIL/.test(data.phase)){
        this.store.tx(()=>{
          this.store.settle(row.reservation,"release");
          this.store.run("DELETE FROM qianyu_tasks WHERE reservation=?",row.reservation);
        });
        return "failed" as const;
      }
      if(Number(data.status)===2||data.phase==="DONE"){
        this.store.settle(row.reservation,"consume");
        return "done" as const;
      }
      return "running" as const;
    });
  }
  async reconcileTasks(time=Date.now()){
    if(!this.key)return;
    const rows=this.store.all(`SELECT t.* FROM qianyu_tasks t JOIN qianyu_ledger r ON r.reservation_id=t.reservation
      WHERE r.action='reserve' AND r.created_at<=? AND NOT EXISTS
      (SELECT 1 FROM qianyu_ledger s WHERE s.reservation_id=t.reservation AND s.action IN ('consume','release'))`,new Date(time-120000).toISOString());
    for(const row of rows){
      try{await this.taskStatus(row);}catch{ /* An inconclusive free status check leaves the receipt for the next sweep. */ }
    }
  }
  async task<T=unknown>(kind:string,request:Record<string,unknown>,cost:number,job?:string,validate?:(raw:unknown,submitted:Record<string,unknown>)=>T,stableKey?:unknown):Promise<T>{
    // Keep accepted receipts across timeouts/restarts/parse errors so free polling can resume without a new submission.
    const digest=this.store.digest(stableKey??[kind,request]);
    let row=this.store.one("SELECT * FROM qianyu_tasks WHERE key=?",digest);
    if(!row){
      const stableId=this.requestId(kind,digest,request);
      const accepted=await this.call(`task/submit/${kind}`,request,cost,job,"qianyu",stableId,digest);
      if(!accepted.data?.taskId)fail(502,"INVALID_RECEIPT","千舆任务回执缺少编号");
      const receipt=JSON.stringify({taskId:accepted.data.taskId,taskType:accepted.data.taskType});
      const request_json=JSON.stringify(request);
      this.store.run("INSERT INTO qianyu_tasks(key,receipt,reservation,request_json) VALUES(?,?,?,?)",digest,receipt,accepted.reservation,request_json);
      row={receipt,reservation:accepted.reservation,request_json};
    }
    const receipt=JSON.parse(row.receipt);
    const deadline=Date.now()+Math.min(65000,Math.max(1000,Number(process.env.QIANYU_TASK_POLL_MAX_MS)||65000));
    let poll=0;
    while(Date.now()<deadline){
      const state=this.store.one("SELECT 1 FROM qianyu_ledger WHERE reservation_id=? AND action='consume'",row.reservation)?"done":await this.taskStatus(row,job);
      if(state==="failed")fail(502,"QIANYU_TASK_FAILED","千舆分析失败");
      if(state==="done"){
        const result=(await this.call("task/result",receipt,0,job)).data.result;
        if(!result)fail(502,"QIANYU_EMPTY","千舆尚未提供分析结果");
        const parsed=validate?validate(result,row.request_json?JSON.parse(row.request_json):request):(result as T);
        this.store.run("DELETE FROM qianyu_tasks WHERE reservation=?",row.reservation);return parsed;
      }
      const delay=Math.min(3000,1000+Math.floor(poll++/5)*500);
      await sleep(Math.min(delay,Math.max(0,deadline-Date.now())));
    }
    fail(503,"QIANYU_PENDING","任务仍在运行，请稍后继续查询");
  }
  isoShape(coord:Coord,mode:TravelMode,minutes:number){return [grid(coord).gridKey,mode,Math.max(1,Math.min(60,Math.round(minutes)))];}
  submitIsochrone(coord:Coord,mode:TravelMode,minutes:number,job:string){
    const shape=this.isoShape(coord,mode,minutes);
    return this.store.cached("qianyu-isochrone",shape,async()=>{
      const request={location:location(grid(coord).coord),travelTimeMinutes:shape[2],transportModeCode:{walking:2,bicycling:3,driving:5,transit:6}[mode],smooth:true,excludeWater:true};
      // Legacy submissions used several methods. Resume their exact request hash before choosing a new one.
      const methods=[2,1,3].map(calculateMethod=>({location:request.location,travelTimeMinutes:request.travelTimeMinutes,transportModeCode:request.transportModeCode,calculateMethod,smooth:true,excludeWater:true}));
      const receipt=methods.find(args=>this.store.one("SELECT 1 FROM qianyu_tasks WHERE key=?",this.store.digest(["isochrone",args])));
      const args=receipt??methods[0],failureKey=["failed-method",[shape,args.calculateMethod]];
      if(!receipt&&this.store.peek("qianyu-isochrone",failureKey))fail(502,"QIANYU_TASK_FAILED","千舆未能生成此方式的官方等时圈");
      try{return {area:await this.task("isochrone",args,250,job,parsePolygon),observedAt:now()};}
      catch(e){
        if(e instanceof ApiFault&&e.code==="QIANYU_TASK_FAILED")await this.store.cached("qianyu-isochrone",failureKey,async()=>true);
        throw e;
      }
    });
  }
  peekProfile(coord:Coord){
    type Profile=Omit<SpatialComputeResult["qianyuProfiles"][number],"candidateId">;
    const cell=grid(coord),shape=[cell.gridKey,500];
    const existing=this.store.peek<Profile>("qianyu-profile",shape);
    if(existing)return existing;
    // Old keys included the observed dates. Confirm the keyed digest before migrating a live row.
    const rows=this.store.all("SELECT cache_key,response_json FROM cache_entries WHERE endpoint='qianyu-profile' AND expires_at>? ORDER BY observed_at DESC",now());
    for(const row of rows){
      const profile=JSON.parse(row.response_json) as Profile;
      const legacy=[...shape,{startTime:profile.startTime,endTime:profile.endTime}];
      if(row.cache_key!=="qianyu-profile:"+this.store.digest(legacy))continue;
      const digest=this.store.digest(shape);
      this.store.run("UPDATE cache_entries SET cache_key=?,request_shape_hash=? WHERE cache_key=?","qianyu-profile:"+digest,digest,row.cache_key);
      return profile;
    }
  }
  submitTrafficProfile(coord:Coord,job:string){
    const dates=profileWindow(),cell=grid(coord);
    const existing=this.peekProfile(coord);
    if(existing)return Promise.resolve(existing);
    const stableKey=["traffic-profile",cell.gridKey,500];
    const request={area:{location:location(cell.coord),radius:500},...dates,profileKeys:["sex","age","occupation"]};
    return this.store.cached("qianyu-profile",[cell.gridKey,500],async()=>{
      // Migrate dated receipts by verifying the original hash. The request can precede dispatch across midnight.
      for(const row of this.store.all(`SELECT t.key,r.created_at FROM qianyu_tasks t JOIN qianyu_ledger r ON r.reservation_id=t.reservation
        WHERE t.request_json IS NULL AND r.action='reserve' AND r.reason='task/submit/traffic-profile'`)){
        const time=Date.parse(row.created_at);
        const original=[time,time-86400000].map(t=>({...request,...profileWindow(t)})).find(r=>this.store.digest(["traffic-profile",r])===row.key);
        if(original){
          this.store.run("UPDATE OR IGNORE qianyu_tasks SET key=?,request_json=? WHERE key=?",this.store.digest(stableKey),JSON.stringify(original),row.key);
          break;
        }
      }
      return this.task("traffic-profile",request,500,job,(raw,submitted)=>{
        if(!raw||typeof raw!=="object"||Array.isArray(raw))fail(502,"INVALID_PROFILE","千舆客群画像格式无法解析");
        return {provider:"qianyu" as const,radius:500 as const,startTime:String(submitted.startTime),endTime:String(submitted.endTime),profile:raw as Record<string,any>,observedAt:now()};
      },stableKey);
    });
  }
  mapRequest(title:string,stops:Place[]){
    const points=stops.filter(p=>p.poiId&&/^[A-Za-z0-9_-]+$/.test(p.poiId)).map(p=>({name:p.name,poiId:p.poiId!,lon:p.coord.lon,lat:p.coord.lat}));
    return {orgName:title,sceneType:2,lineList:[{title,pointInfoList:points}]};
  }
  async personalMap(title:string,stops:Place[],job:string){
    const request=this.mapRequest(title,stops);
    if(!request.lineList[0].pointInfoList.length)fail(422,"POI_ID_REQUIRED","专属地图需要经过高德验证的公共地点");
    return this.store.cached("personal-map",request,async()=>{
      const {data}=await this.call("lbs/personal-map",request,1,job);
      const url=new URL(data.schemaUrl);
      if(url.protocol!=="amapuri:"||url.hostname.toLowerCase()!=="workinamap"||url.pathname!=="/createWithToken"||!url.searchParams.get("polymericId")?.startsWith("mcp_"))throw new ApiFault(502,"INVALID_MAP","千舆专属地图链接无效");
      let qrCodeUrl=null;
      if(data.qrCodeUrl){const qr=new URL(data.qrCodeUrl);if(qr.protocol==="https:"&&/(^|\.)(amap\.com|autonavi\.com|gaode\.com)$/.test(qr.hostname))qrCodeUrl=qr.href;}
      return {schemaUrl:data.schemaUrl as string,qrCodeUrl,lineList:request.lineList,observedAt:now()};
    });
  }
  async direction(mode:TravelMode,origin:Coord,destination:Coord,city:string,job?:string){return (await this.call("lbs/direction",{mode,origin:location(origin),destination:location(destination),city},1,job,"lbs")).data;}
  async geo(address:string,city?:string){return (await this.call("lbs/geo",{address,city},15,undefined,"lbs")).data;}
  async regeocode(p:Coord,job?:string){return (await this.call("lbs/regeocode",{longitude:p.lon,latitude:p.lat},15,job,"lbs")).data;}
  async textSearch(keywords:string,city?:string,job?:string){return (await this.call("lbs/text-search",{keywords,city},15,job,"basicSearch")).data.result;}
  async ipLocation(ip:string){return (await this.call("lbs/ip-location",{ip},1)).data;}
}
export class AmapMcpAdapter {
  navigation(p:Place,mode:TravelMode){return `https://uri.amap.com/navigation?to=${location(p.coord)},${encodeURIComponent(p.name)}&mode=${{walking:"walk",driving:"car",transit:"bus",bicycling:"ride"}[mode]}&callnative=1`;}
  taxi(p:Place){return `https://uri.amap.com/marker?position=${location(p.coord)}&name=${encodeURIComponent(p.name)}&callnative=1`;}
  personalMap(q:QianyuAdapter,title:string,points:Place[],job:string){return q.personalMap(title,points,job);}
}
