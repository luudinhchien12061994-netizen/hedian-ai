import type {FastifyReply,FastifyRequest} from "fastify";
import {BaselineComparisonSchema,EventSchema, type Area,type BaselineComparison,type Job,type OfficialIsochrones,type SpatialComputeResult,type Submit} from "@hedian/contracts";
import {budgets,grid,intersectAreas,rankScores} from "@hedian/spatial-core";
import {AgentOrchestrator,profileVibrancy,publicPlace,type Snapshot} from "./engine.ts";
import {Rooms,type Actor} from "./rooms.ts";
import {careForSelection} from "@hedian/contracts";
import {paretoFront} from "@hedian/spatial-core";
import {securityHeaders} from "./security.ts";
import {isoScope} from "./qianyu.ts";
import {ApiFault,fail,hash,now,uid} from "./store.ts";

export class Jobs {
  rooms:Rooms;engine:AgentOrchestrator;
  running=new Set<Promise<void>>();
  streams=new Set<()=>void>();
  constructor(rooms:Rooms,engine:AgentOrchestrator){this.rooms=rooms;this.engine=engine;}
  get store(){return this.rooms.store;}
  emit(stream:string,event:string,payload:unknown,requestId:string){
    this.store.run("INSERT INTO sse_events SELECT ?,coalesce(max(seq),0)+1,?,?,? FROM sse_events WHERE stream_id=?",stream,event,JSON.stringify({requestId,payload}),now(),stream);
  }
  lookup(id:string){
    const j=this.store.one("SELECT * FROM compute_jobs WHERE job_id=?",id);
    if(!j)fail(404,"JOB_NOT_FOUND","计算任务不存在");
    return j;
  }
  job(id:string):Job{
    return {jobId:id,requestId:this.lookup(id).request_id,status:"queued",eventsUrl:`/api/v1/spatial-computations/${id}/events`};
  }
  start(roomId:string,submit:Submit,requestId:string):Job{
    const room=this.rooms.get(roomId),members=this.rooms.rows(roomId).map(r=>this.rooms.member(r));
    if(room.status==="computing")fail(409,"COMPUTE_ACTIVE","房间已有计算在进行");
    if(members.length<2||members.some(m=>!m.anchor?.coord))fail(422,"ANCHORS_REQUIRED","至少两位成员，且所有人都需要模糊锚点");
    const snapshot:Snapshot={mode:room.mode,members,version:room.version,
      submit:submit.additionalPoiIds?.length?{...submit,fullComparison:true}:submit};
    if(submit.originalPoiId){
      const place=this.store.peek<Snapshot["original"]>("poi",["venue",submit.originalPoiId]);
      if(!place||room.mode!=="heju")fail(422,"VENUE_REQUIRED","请重新搜索并选定原定地点的具体分店");
      snapshot.original=place;
    }
    if(submit.additionalPoiIds?.length){
      if(room.mode!=="heju")fail(422,"INVALID_CANDIDATE","仅多人聚会支持加入门店候选");
      if(submit.additionalPoiIds.includes(submit.originalPoiId??""))fail(422,"DUPLICATE_CANDIDATE","原定地点不能重复作为新增候选");
      snapshot.additionalVenues=submit.additionalPoiIds.map(poiId=>{
        const place=this.store.peek<NonNullable<Snapshot["additionalVenues"]>[number]>("poi",["venue",poiId]);
        if(!place)fail(422,"VENUE_REQUIRED","请先通过本轮 AI 找店核验具体分店");
        if(!publicPlace(place))fail(422,"INVALID_CANDIDATE","新增地点不是可用于组局的公共场所");
        return place;
      });
    }
    const jobId=uid("job");
    this.store.tx(()=>{
      this.store.run("INSERT INTO compute_jobs(job_id,room_id,request_id,input_json,status,created_at) VALUES(?,?,?,?,'queued',?)",jobId,roomId,requestId,JSON.stringify(snapshot),now());
      this.store.run("UPDATE rooms SET status='computing',current_job_id=?,version=version+1 WHERE room_id=?",jobId,roomId);
      this.emit(roomId,"room.compute_started",{jobId},requestId);
      this.emit(jobId,"compute.accepted",{stage:"accepted",message:"任务已入队",percent:0,completed:0,total:100},requestId);
    });
    setImmediate(()=>{if(!this.store.one("SELECT 1 FROM compute_jobs WHERE job_id=?",jobId))return;const p=this.execute(jobId);this.running.add(p);void p.finally(()=>this.running.delete(p));});
    return this.job(jobId);
  }
  async execute(id:string){
    const j=this.lookup(id);
    const {room_id:roomId,request_id:requestId}=j;
    this.store.run("UPDATE compute_jobs SET status='running',started_at=? WHERE job_id=?",now(),id);
    try{
      const result=await this.engine.compute(id,JSON.parse(j.input_json),(stage,message,percent)=>{
        const payload={stage,message,percent,completed:percent,total:100};
        this.store.run("UPDATE compute_jobs SET progress_json=? WHERE job_id=?",JSON.stringify(payload),id);
        this.emit(id,"compute."+stage,payload,requestId);
      });
      const json=JSON.stringify(result);
      this.store.tx(()=>{
        this.store.run("INSERT INTO compute_results(job_id,result_json,result_hash,data_status_json,created_at) VALUES(?,?,?,?,?)",id,json,hash(json),JSON.stringify(result.dataStatus),now());
        this.store.run("UPDATE compute_jobs SET status=?,finished_at=? WHERE job_id=?",result.status,now(),id);
        this.store.run("UPDATE rooms SET status=?,version=version+1 WHERE room_id=? AND current_job_id=?",result.candidates.length?"voting":"collecting",roomId,id);
        this.emit(id,"compute.final",{jobId:id},requestId);
        this.emit(roomId,"room.compute_finished",{jobId:id},requestId);
      });
    }catch(e){
      const error={error:{code:e instanceof ApiFault?e.code:"COMPUTE_FAILED",message:e instanceof ApiFault?e.message:"空间计算暂时不可用",retryable:true,requestId}};
      this.store.tx(()=>{
        this.store.run("UPDATE compute_jobs SET status='failed',error_json=?,finished_at=? WHERE job_id=?",JSON.stringify(error),now(),id);
        this.store.run("UPDATE rooms SET status='collecting',version=version+1 WHERE room_id=? AND current_job_id=?",roomId,id);
        this.emit(id,"compute.failed",error,requestId);
        this.emit(roomId,"room.compute_finished",{jobId:id},requestId);
      });
    }
  }
  result(id:string):SpatialComputeResult {
    const row=this.store.one("SELECT * FROM compute_results WHERE job_id=?",id);
    if(!row)fail(409,"RESULT_PENDING","计算结果尚未生成");
    const result:SpatialComputeResult=JSON.parse(row.result_json);
    if(row.qianyu_isochrones_json)result.qianyuIsochrones=JSON.parse(row.qianyu_isochrones_json);
    // An older attachment may contain an intersection computed after dropping an unfinished member.
    if(result.qianyuIsochrones&&!result.qianyuIsochrones.pendingMemberIds&&!result.qianyuIsochrones.failedMemberIds){
      const targets=(JSON.parse(this.lookup(id).input_json) as Snapshot).members.slice(0,3);
      if(targets.some(m=>!result.qianyuIsochrones!.individual.some(i=>i.memberId===m.memberId&&i.area)))result.qianyuIsochrones.intersection=null;
    }
    if(result.qianyuIsochrones){
      const iso=result.qianyuIsochrones;
      iso.scope=isoScope((JSON.parse(this.lookup(id).input_json) as Snapshot).members,iso.individual,iso.intersection);
    }
    const profiles:SpatialComputeResult["qianyuProfiles"]=Object.values(JSON.parse(row.qianyu_profiles_json));
    result.qianyuProfiles=[...new Map([...result.qianyuProfiles,...profiles].map(p=>[p.candidateId,p])).values()];
    const maps:SpatialComputeResult["personalMaps"]=Object.values(JSON.parse(row.personal_maps_json));
    result.personalMaps=[...new Map([...result.personalMaps,...maps].map(m=>[m.candidateId,m])).values()];
    result.personalMaps=result.personalMaps.filter(m=>Date.parse(m.observedAt)+86400000>Date.now());
    if(result.qianyuIsochrones?.individual.some(entry=>entry.area)||result.qianyuProfiles.length)result.dataStatus.qianyu="fresh";
    const vibrancies=result.candidates.map(c=>{
      const profile=result.qianyuProfiles.find(p=>p.candidateId===c.candidateId);
      return profileVibrancy(profile?.profile);
    });
    if(result.candidates.length&&vibrancies.every((v):v is number=>v!==null)&&
      (result.weights.vibrancy===0||result.candidates.some(c=>c.score.vibrancy===null))){
      const observations=result.candidates.map((c,i)=>({
        normalized:c.members.map(m=>m.normalizedBurden),
        vibrancy:vibrancies[i],
        weather:c.score.weatherPenalty,
        preference:c.score.preferenceMatch,
        livingCircle15:c.score.livingCircle15,
      }));
      const ranked=rankScores(observations,result.mode);
      result.candidates.forEach((c,i)=>{
        c.score=ranked.scores[i];
        c.explanation.evidence=[...c.explanation.evidence.filter(s=>!s.includes("暂无千舆画像")&&!s.startsWith("千舆活力 ")&&!s.startsWith("与下一候选的目标分差 ")),
          `千舆活力 ${c.score.vibrancy!.toFixed(3)}，按设备数的常用对数除以 6 归一，仅在同组均有数据时计权`];
        if(c.explanation.deterministic)c.explanation.summary=c.explanation.summary.replace(/综合目标值 [\d.]+/,`综合目标值 ${c.score.total.toFixed(3)}`);
      });
      const front=paretoFront(result.candidates.map(h=>h.members.map(m=>m.normalizedBurden)));
      const primary=new Set(result.candidates.filter((_,i)=>!result.audit?.fullComparison||front[i]).map(h=>h.candidateId));
      result.candidates.sort((a,b)=>Number(primary.has(b.candidateId))-Number(primary.has(a.candidateId))||a.score.total-b.score.total||a.candidateId.localeCompare(b.candidateId));
      result.candidates.forEach((c,i)=>{
        c.rank=i+1;
        const next=result.candidates[i+1];
        if(next)c.explanation.evidence.push(`与下一候选的目标分差 ${(next.score.total-c.score.total).toFixed(4)}`);
      });
      result.weights=ranked.weights;
      if(result.careComparison)result.careComparison=careForSelection(result,result.candidates[0],(JSON.parse(this.lookup(id).input_json) as Snapshot).members);
    }
    const count=result.candidates.filter(c=>result.qianyuProfiles.some(p=>p.candidateId===c.candidateId)).length;
    if(result.confidenceNote?.match(/已缓存\s*\d+\s*个候选/))result.confidenceNote=result.confidenceNote.replace(/已缓存\s*\d+\s*个候选/,`已缓存 ${count} 个候选`);
    else if(count)result.confidenceNote=`${result.confidenceNote??""}千舆画像已缓存 ${count} 个候选。`;
    for(const c of result.candidates){
      c.deeplinks.personalMapUrl=result.personalMaps.find(m=>m.candidateId===c.candidateId)?.schemaUrl??null;
      const profile=result.qianyuProfiles.find(p=>p.candidateId===c.candidateId);
      if(profile&&!c.explanation.evidence.some(s=>s.includes("千舆画像观测窗口")))c.explanation.evidence=[...c.explanation.evidence.filter(s=>!s.includes("尚无千舆画像")),`千舆画像观测窗口 ${profile.startTime} ~ ${profile.endTime}，半径 500 米`];
    }
    return result;
  }
  baseline(id:string):BaselineComparison|undefined{
    const row=this.store.one("SELECT baseline_json FROM compute_results WHERE job_id=?",id);
    return row?.baseline_json?BaselineComparisonSchema.parse(JSON.parse(row.baseline_json)):undefined;
  }
  async measureMidpoint(id:string,defaultCity=""){
    const snapshot:Snapshot=JSON.parse(this.lookup(id).input_json);
    const members=snapshot.members.map(m=>({member:m,coord:grid(m.anchor!.coord!).coord}));
    const midpoint={
      lon:members.reduce((sum,m)=>sum+m.coord.lon,0)/members.length,
      lat:members.reduce((sum,m)=>sum+m.coord.lat,0)/members.length,
      crs:"GCJ-02" as const,
    };
    const city=members.find(m=>m.member.anchor?.city)?.member.anchor?.city
      ||this.store.peek<{city:string}>("regeo",grid(members[0].coord).gridKey)?.city||defaultCity;
    const budget={key:"baseline:"+id,remaining:Math.min(12,members.length)};
    const route=(m:typeof members[number])=>{
      const from=snapshot.mode==="heju"?m.coord:midpoint;
      const to=snapshot.mode==="heju"?midpoint:m.coord;
      return this.engine.lbs.route(from,to,m.member.travelMode,city,snapshot.submit.dateTime,budget,false);
    };
    const routes=await Promise.all(members.map(route));
    const memberResults=routes.map((route,i)=>({
      memberId:members[i].member.memberId,
      rawMinutes:route.status==="ok"?route.rawMinutes:null,
      status:route.status,
    } as const));
    const known=routes.flatMap(r=>r.status==="ok"?[r.rawMinutes]:[]);
    const complete=known.length===members.length;
    return {coord:midpoint,members:memberResults,maxRawMinutes:complete?Math.max(...known):null,
      rawRangeMinutes:complete?Math.max(...known)-Math.min(...known):null,totalMinutes:complete?known.reduce((sum,v)=>sum+v,0):null,
      observedAt:routes.flatMap(r=>r.status==="ok"?[r.observedAt]:[]).sort()[0]??now()};
  }
  private async computeBaseline(id:string):Promise<BaselineComparison>{
    const result=this.result(id),chosen=result.candidates[0];
    if(!chosen)fail(409,"BASELINE_UNAVAILABLE","暂无可核验的首选候选");
    const measurement=await this.measureMidpoint(id,chosen.center.adcode);
    return this.alignBaseline(id,measurement);
  }
  private alignBaseline(id:string,measurement:Omit<BaselineComparison["midpoint"],"offsetMetersToTop1">){
    const result=this.result(id),chosen=result.candidates[0],midpoint=measurement.coord;
    const candidates=result.candidates.map(c=>({
      candidateId:c.candidateId,
      name:c.center.name,
      maxRawMinutes:c.maxRawMinutes,
      rawRangeMinutes:c.rawRangeMinutes,
      totalMinutes:c.members.reduce((sum,m)=>sum+m.rawMinutes,0),
    }));
    const minTotal=result.audit?.minTotal??[...candidates].sort((a,b)=>a.totalMinutes-b.totalMinutes||a.candidateId.localeCompare(b.candidateId))[0]??null;
    const out=BaselineComparisonSchema.parse({
      midpoint:{
        ...measurement,
        offsetMetersToTop1:midpoint?Math.hypot(
          (midpoint.lon-chosen.center.coord.lon)*111320*Math.cos((midpoint.lat+chosen.center.coord.lat)*Math.PI/360),
          (midpoint.lat-chosen.center.coord.lat)*110540,
        ):null,
      },
      minTotal,
      minTotalScope:result.audit?.minTotal?"allFeasible":"displayed",
      timeComparable:result.candidates.every(c=>c.members.every(m=>m.route.mode!=="transit"||m.route.timeBasis==="requested")),
      chosen:candidates[0],
    });
    if(!measurement.members.some(member=>member.status==="unknown"))this.store.run("UPDATE compute_results SET baseline_json=? WHERE job_id=?",JSON.stringify(out),id);
    return out;
  }
  async baselineResult(id:string):Promise<BaselineComparison>{
    this.lookup(id);
    const stored=this.baseline(id);
    if(stored){
      if(!stored.midpoint.members.some(member=>member.status==="unknown")){
        if(this.result(id).candidates[0]?.candidateId!==stored.chosen.candidateId)return this.alignBaseline(id,stored.midpoint);
        return stored.minTotalScope?stored:{...stored,minTotalScope:"displayed",timeComparable:false};
      }
      this.store.run("UPDATE compute_results SET baseline_json=NULL WHERE job_id=?",id);
    }
    return this.store.coalesce("baseline:"+id,()=>this.computeBaseline(id));
  }
  async enrich(id:string,kind:string,candidateId?:string){
    const result=this.result(id),snapshot:Snapshot=JSON.parse(this.lookup(id).input_json),q=this.engine.lbs.q;
    if(kind==="qianyu-isochrone"){
      const targets=snapshot.members.slice(0,3);
      const previous=result.qianyuIsochrones;
      const settled=await Promise.allSettled(targets.map(async m=>{
        const minutes=Math.min(60,m.hardMaxMinutes??m.maxMinutes??budgets[m.travelMode]);
        const archived=previous?.individual.find(i=>i.memberId===m.memberId);
        if(archived?.area)return {...archived,area:archived.area,observedAt:previous!.observedAt};
        if(previous?.failedMemberIds?.includes(m.memberId))fail(502,"QIANYU_TASK_FAILED","千舆未能生成此成员的官方等时圈");
        const entry=await q.submitIsochrone(m.anchor!.coord!,m.travelMode,minutes,id);
        return {memberId:m.memberId,travelMode:m.travelMode,minutes,area:entry.area,observedAt:entry.observedAt};
      }));
      const individual:OfficialIsochrones["individual"]=[],areas:Area[]=[],stamps:string[]=[];
      const pendingMemberIds:string[]=[],failedMemberIds:string[]=[];
      for(const [i,s] of settled.entries()){
        if(s.status==="fulfilled"){
          const {observedAt,...entry}=s.value;
          stamps.push(observedAt);areas.push(entry.area);individual.push(entry);
        }else if(s.reason instanceof ApiFault&&s.reason.code==="QIANYU_PENDING")pendingMemberIds.push(targets[i].memberId);
        else if(s.reason instanceof ApiFault&&s.reason.code==="QIANYU_TASK_FAILED")failedMemberIds.push(targets[i].memberId);
        else throw s.reason;
      }
      const out:OfficialIsochrones={provider:"qianyu",geometryCrs:"GCJ-02",observedAt:stamps.sort()[0]??now(),individual,
        ...(pendingMemberIds.length?{pendingMemberIds}:{}),...(failedMemberIds.length?{failedMemberIds}:{}),
        intersection:areas.length===targets.length?intersectAreas(areas):null};
      out.scope=isoScope(snapshot.members,individual,out.intersection);
      this.store.run("UPDATE compute_results SET qianyu_isochrones_json=? WHERE job_id=?",JSON.stringify(out),id);
      return out;
    }
    const hub=result.candidates.find(c=>c.candidateId===candidateId);
    if(!hub)fail(422,"INVALID_CANDIDATE","候选不属于此任务");
    if(kind==="qianyu-profile"){
      const out={...await q.submitTrafficProfile(hub.center.coord,id),candidateId};
      this.store.run("UPDATE compute_results SET qianyu_profiles_json=json_set(qianyu_profiles_json,?,json(?)) WHERE job_id=?","$."+candidateId,JSON.stringify(out),id);return out;
    }
    const p={...hub.center,category:hub.center.category??"region"};
    const points=[...new Map([p,...hub.microItinerary].filter(s=>s.poiId).map(s=>[s.poiId,s])).values()];
    const out={...await this.engine.links.personalMap(q,hub.center.name,points,id),candidateId,navigationUrl:this.engine.links.navigation(p,"walking"),taxiUrl:this.engine.links.taxi(p)};
    this.store.run("UPDATE compute_results SET personal_maps_json=json_set(personal_maps_json,?,json(?)) WHERE job_id=?","$."+candidateId,JSON.stringify(out),id);return out;
  }
  listen(req:FastifyRequest,reply:FastifyReply,stream:string,roomId:string,actor:Actor){
    let seq=Number(req.headers["last-event-id"]??0);
    if(!Number.isSafeInteger(seq)||seq<0)fail(422,"INVALID_CURSOR","无效事件序号");
    reply.headers(securityHeaders);
    reply.hijack();
    for(const [name,value] of Object.entries(reply.getHeaders()))if(value!==undefined)reply.raw.setHeader(name,value);
    reply.raw.writeHead(200,{"content-type":"text/event-stream; charset=utf-8","cache-control":"no-cache, no-transform","x-accel-buffering":"no",connection:"keep-alive"});
    reply.raw.write(": connected\n\n");
    const close=()=>{clearInterval(timer);clearInterval(heartbeat);this.streams.delete(close);if(!reply.raw.destroyed)reply.raw.end();};
    const send=(event:string,payload:unknown,requestId:string,serverTime:string)=>{
      const envelope=EventSchema.parse({event,seq,requestId,serverTime,payload});
      reply.raw.write(`id: ${seq}\nevent: ${event}\ndata: ${JSON.stringify(envelope)}\n\n`);
    };
    const tick=()=>{
      try{
        this.rooms.actor(req,roomId);
        const rows=this.store.all("SELECT * FROM sse_events WHERE stream_id=? AND seq>? ORDER BY seq LIMIT 32",stream,seq);
        for(const r of rows){
          const v=JSON.parse(r.payload_json);
          seq=r.seq;
          send(r.event_type,r.event_type==="compute.final"?this.rooms.projectResult(roomId,actor,this.result(stream)):v.payload,v.requestId,r.created_at);
          if(["compute.failed","compute.final"].includes(r.event_type)){close();break;}
        }
        if(!rows.length && roomId!==stream && !["queued","running"].includes(this.lookup(stream).status))close();
      }catch{close();}
    };
    const timer=setInterval(tick,200),heartbeat=setInterval(()=>reply.raw.write(": heartbeat\n\n"),15000);
    this.streams.add(close);reply.raw.once("close",close);
    const last=this.store.one("SELECT max(seq) AS n FROM sse_events WHERE stream_id=?",stream).n??0;
    if(seq>last){seq=Math.max(1,last);send("stream.reset",{snapshotUrl:`/api/v1/${stream===roomId?"rooms":"spatial-computations"}/${stream}`},req.id,now());close();}
    else tick();
  }
}
