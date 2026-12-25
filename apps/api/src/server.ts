import Fastify,{type FastifyRequest} from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import serveStatic from "@fastify/static";
import {existsSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {relative,resolve} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {randomBytes} from "node:crypto";
import {ZodError,z} from "zod";
import {llmConfigured,modelJson} from "./model.ts";
import {playground,playgroundTools} from "./mcp.ts";
import * as C from "@hedian/contracts";
import {AmapLbsAdapter} from "./amap.ts";
import {QianyuAdapter,type HttpFetch} from "./qianyu.ts";
import {AgentOrchestrator} from "./engine.ts";
import {warmPresets} from "./warmup.ts";
import {Jobs} from "./jobs.ts";
import {findShops} from "./assistant.ts";
import {Rooms,defaults,type Actor} from "./rooms.ts";
import {equalTokenHashes,installSecurity,mapProxyPath} from "./security.ts";
import {Plaza} from "./plaza.ts";
import {presets} from "./presets.ts";
import {ApiFault,fail,hash,now,Store,uid} from "./store.ts";

const root=fileURLToPath(new URL("../../../",import.meta.url));
if(!process.env.NODE_TEST_CONTEXT&&existsSync(resolve(root,".env")))process.loadEnvFile(resolve(root,".env"));
const origins=["http://localhost:5173","http://127.0.0.1:5173"];
type Options={dbPath?:string;cap?:number;http?:HttpFetch;spacing?:number;webKey?:string;qianyuKey?:string;webDist?:string;recoverJobs?:boolean;rateLimitDisabled?:boolean;careEvaluationPath?:string;startupMcpProbe?:boolean;autoWarmup?:boolean};
export async function buildApp(opts:Options={}){
  const app=Fastify({logger:false,trustProxy:true,bodyLimit:65536,genReqId:()=>uid("req")});
  installSecurity(app,opts.rateLimitDisabled);
  const store=new Store(opts.dbPath??process.env.HEDIAN_DB??resolve(root,"data","hedian.db"),opts.cap??Number(process.env.QIANYU_CREDIT_HARD_CAP??0),opts.spacing);
  const http=opts.http??fetch,q=new QianyuAdapter(store,http,opts.qianyuKey),lbs=new AmapLbsAdapter(store,q,http,opts.webKey);
  const rooms=new Rooms(store),jobs=new Jobs(rooms,new AgentOrchestrator(lbs)),plaza=new Plaza(jobs);
  let warmupRunning:Promise<void>|undefined,closing=false;
  const warmupEngine=new AgentOrchestrator(new AmapLbsAdapter(store,new QianyuAdapter(store,http,""),http,lbs.key,false));
  const warmup=async()=>{
    if(closing)return;
    if(warmupRunning)return warmupRunning;
    warmupRunning=warmPresets(warmupEngine,Date.now(),()=>closing).finally(()=>{warmupRunning=undefined;});
    return warmupRunning;
  };
  // A previous process may have stopped between recording a job and delivering its final event.
  if(opts.recoverJobs!==false)store.tx(()=>{
    for(const j of store.all("SELECT * FROM compute_jobs WHERE status IN ('running','queued')")){
      const error={error:{code:"SERVER_RESTARTED",message:"服务已重启，可重新发起计算",retryable:true,requestId:j.request_id}};
      store.run("UPDATE compute_jobs SET status='failed',error_json=?,finished_at=? WHERE job_id=?",JSON.stringify(error),now(),j.job_id);
      store.run("UPDATE rooms SET status='collecting',version=version+1 WHERE room_id=? AND current_job_id=?",j.room_id,j.job_id);
      jobs.emit(j.job_id,"compute.failed",error,j.request_id);
      jobs.emit(j.room_id,"room.compute_finished",{jobId:j.job_id},j.request_id);
    }
  });
  const cleanup=()=>store.tx(()=>{
    const cutoff=now();
    store.run("DELETE FROM sse_events WHERE stream_id IN (SELECT room_id FROM rooms WHERE expires_at<=?) OR stream_id IN (SELECT job_id FROM compute_jobs JOIN rooms USING(room_id) WHERE expires_at<=?)",cutoff,cutoff);
    store.run("DELETE FROM rooms WHERE expires_at<=? AND status!='computing'",cutoff);
    store.run("DELETE FROM cache_entries WHERE expires_at<=?",cutoff);
    store.run("DELETE FROM idempotency_keys WHERE expires_at<=?",cutoff);
  });
  let mcpState:"degraded"|"ok"|"unconfigured"=lbs.key?"ok":"unconfigured";
  // Keep expired rooms as tombstones for one hour so active clients can receive 410.
  const janitor=setInterval(cleanup,3600000).unref();
  let reconciliation:Promise<void>|undefined;
  let reconciliationTimer:NodeJS.Timeout|undefined;
  const reconcile=()=>{
    reconciliation??=q.reconcileTasks().catch(()=>app.log.error("Qianyu receipt reconciliation failed")).finally(()=>{reconciliation=undefined;});
  };
  app.addHook("onReady",async()=>{
    if(lbs.key){
      mcpState="ok";
      if(opts.startupMcpProbe??!opts.http){
        try{
          const endpoint=new URL("https://mcp.amap.com/mcp");
          endpoint.searchParams.set("key",lbs.key);
          const signal=AbortSignal.timeout(4000),headers={"content-type":"application/json",accept:"application/json, text/event-stream"};
          const init=await http(endpoint,{method:"POST",headers,body:JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2024-11-05",capabilities:{},clientInfo:{name:"hedian-health",version:"1"}}}),signal,redirect:"error"});
          if(!init.ok)throw Error("initialize failed");
          const sessionId=init.headers.get("mcp-session-id");
          const listHeaders={...headers,...(sessionId?{"mcp-session-id":sessionId}:{})};
          const listed=await http(endpoint,{method:"POST",headers:listHeaders,body:JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/list",params:{}}),signal,redirect:"error"});
          if(!listed.ok)throw Error("tools/list failed");
          mcpState="ok";
        }catch{mcpState="degraded";}
      }
    }
    reconcile();
    reconciliationTimer=setInterval(reconcile,600000).unref();
    if((opts.autoWarmup??(process.env.AUTO_WARMUP_PRESETS==="true"))&&lbs.key){
      const kickoff=setTimeout(()=>void warmup(),2500).unref();
      const inspection=setInterval(()=>void warmup(),4*3600_000).unref();
      warmupTimers.push(kickoff,inspection);
    }
  });
  const allowedOrigins=[...origins,...(process.env.PUBLIC_ORIGIN?[process.env.PUBLIC_ORIGIN.replace(/\/$/,"")]:[])];
  await app.register(cors,{origin:allowedOrigins,credentials:true});
  await app.register(cookie);
  app.addHook("onRequest",async req=>{
    const origin=req.headers.origin;
    const hostHttps=`https://${req.host}`,hostHttp=`http://${req.host}`;
    if(!["GET","HEAD","OPTIONS"].includes(req.method)&&origin&&!allowedOrigins.includes(origin)&&origin!==hostHttp&&origin!==hostHttps)fail(403,"ORIGIN_REJECTED","请求来源不匹配");
  });
  app.addHook("preClose",async()=>{for(const stop of jobs.streams)stop();});
  const warmupTimers:NodeJS.Timeout[]=[];
  app.addHook("onClose",async()=>{closing=true;clearInterval(janitor);clearInterval(reconciliationTimer);for(const timer of warmupTimers)clearTimeout(timer);await reconciliation;await warmupRunning;await Promise.allSettled(jobs.running);store.db.close();});
  app.setErrorHandler((e:Error&{statusCode?:number},req,reply)=>{
    const status=e instanceof ZodError?422:e instanceof ApiFault?e.status:e.statusCode??500;
    return reply.code(status).send({error:{code:e instanceof ApiFault?e.code:e instanceof ZodError?"INVALID_INPUT":"REQUEST_FAILED",message:e instanceof ApiFault?e.message:e instanceof ZodError?`字段不符合契约：${e.issues[0]?.path.join(".")}`:"暂时无法完成请求",retryable:status>=500,requestId:req.id}});
  });
  const base="/api/v1",params=(req:FastifyRequest)=>req.params as Record<string,string>;
  const careEvaluationPath=opts.careEvaluationPath??fileURLToPath(new URL("./evaluation-care.json",import.meta.url));
  const idempotent=<T>(req:FastifyRequest,actor:string,action:()=>T,resource:(v:T)=>string,replay:(id:string)=>T):T=>store.tx(()=>{
    const key=req.headers["idempotency-key"];
    if(!key)return action();
    if(typeof key!=="string"||!key.length||key.length>128)fail(422,"INVALID_KEY","无效幂等键");
    const path=req.url.split("?")[0],keyHash=hash(key),actorHash=hash(actor),bodyHash=store.digest(req.body);
    const args=[actorHash,path,keyHash];
    const row=store.one("SELECT * FROM idempotency_keys WHERE actor_hash=? AND endpoint=? AND key_hash=? AND expires_at>?",...args,now());
    if(row){if(row.body_hash!==bodyHash)fail(409,"IDEMPOTENCY_CONFLICT","相同幂等键已用于其他输入");return replay(row.resource_id);}
    const value=action();
    store.run("INSERT OR REPLACE INTO idempotency_keys VALUES(?,?,?,?,?,?)",...args,bodyHash,resource(value),new Date(Date.now()+86400000).toISOString());return value;
  });
  app.get(base+"/health",async()=>({status:"ok",version:"9.2.0",db:store.one("SELECT 1 ok").ok?"ok":"error",adapters:{amapLbs:lbs.key?"ok":"unconfigured",qianyu:q.key?"ok":"unconfigured",amapMcp:mcpState},serverTime:now()}));
  app.get(base+"/health/quota",async()=>store.quota());
  app.get(base+"/places/suggest",async req=>{
    const query=z.strictObject({q:z.string().trim().min(2).max(80),city:z.string().trim().max(80).optional()}).parse(req.query);
    return {items:await lbs.suggest(query.q,query.city??"")};
  });
  app.get(base+"/evaluation",async()=>C.EvaluationSchema.parse(JSON.parse(await readFile(new URL('./evaluation.json',import.meta.url),'utf8'))));
  app.get(base+"/evaluation/care",async(req,reply)=>{
    if(!existsSync(careEvaluationPath))fail(404,"EVALUATION_NOT_READY","关怀评测尚未生成");
    reply.header("cache-control","public, max-age=60");
    return C.CareEvaluationSchema.parse(JSON.parse(await readFile(careEvaluationPath,'utf8')));
  });
  app.get(base+"/config/map",async()=>({jsKey:process.env.AMAP_JS_KEY??"",securityProxyPath:"/_AMapService",amapConfigured:!!(process.env.AMAP_JS_KEY&&process.env.AMAP_JS_SECURITY_CODE&&lbs.key),qianyuConfigured:!!q.key,llmConfigured:llmConfigured()}));
  app.get("/_AMapService/*",async(req,reply)=>{
    const path=mapProxyPath(req,process.env.PUBLIC_ORIGIN),incoming=new URL(req.url,"http://localhost");
    if(!process.env.AMAP_JS_SECURITY_CODE)fail(404,"NOT_FOUND","地图资源不存在");
    const reqKey=incoming.searchParams.get("key");
    if(process.env.AMAP_JS_KEY&&reqKey&&reqKey!==process.env.AMAP_JS_KEY)fail(403,"INVALID_MAP_KEY","无效地图调用标识");
    const target=new URL(path.startsWith("/vdata/")?"https://vdata.amap.com":"https://restapi.amap.com");
    target.pathname=path.startsWith("/vdata/")?path.slice(6):path;target.search=incoming.search;
    target.searchParams.set("jscode",process.env.AMAP_JS_SECURITY_CODE!);
    const upstream=await http(target,{redirect:"error",signal:AbortSignal.timeout(10000)});
    if(!upstream.ok)fail(502,"MAP_PROXY_ERROR","底图资源暂不可用");
    const buf=Buffer.from(await upstream.arrayBuffer());
    if(buf.byteLength>5*1024*1024)fail(502,"MAP_PROXY_TOO_LARGE","底图响应超出上限");
    const rawType=upstream.headers.get("content-type")??"";
    const contentType=(!rawType||rawType.startsWith("application/octet-stream"))&&target.searchParams.has("callback")?"application/javascript; charset=utf-8":(rawType||"application/octet-stream");
    return reply.type(contentType).send(buf);
  });
  app.post(base+"/geo/resolve",async req=>{const body=C.ResolveSchema.parse(req.body);return lbs.resolve(body.address,body.city);});
  app.post(base+"/geo/venues",async req=>{
    const {keywords,city}=C.VenueSearchSchema.parse(req.body);
    const places=await lbs.textSearch(keywords,city);
    const matches=places.filter(p=>p.poiId&&p.city?.replace(/市$/,"")===city.replace(/市$/,"")&&
      ["food","cafe","culture","park","shopping"].includes(p.category)&&!/暂停营业|已闭店|停止营业/.test(p.name));
    return Promise.all(matches.map(p=>store.cached("poi",["venue",p.poiId],async()=>C.VenueSchema.parse(p))));
  });
  app.get(base+"/presets",async()=>({items:presets.map(({personas,...p})=>p)}));
  app.post(base+"/mcp/playground",async req=>playground(req.body));
  app.get(base+"/mcp/tools",async()=>({tools:playgroundTools}));
  const parseDraftRequest=async(req:FastifyRequest)=>{
    const {text,model}=z.strictObject({text:z.string().trim().min(1).max(1200),model:z.boolean().optional()}).parse(req.body);
    const rules=C.parseDraft(text);
    if(model??llmConfigured()){
      const prediction=await modelJson(http,`现在北京时间 ${C.beijingClock()}。你是空间聚会草稿提取器。仅返回严格 JSON 对象，不要多出任何未声明字段：{"city":"北京市","dateTime":"2026-12-07T19:30","rows":[{"name":"成员称呼","address":"出发地标","travelMode":"transit","care":"elder"}],"feedback":[],"mode":"heju","preferences":{"categories":["cafe"],"avoid":["tooManyTransfers"],"indoorRequired":true}}。关键规则：1) rows 放参与成员各自出发地（若出现多个出发地标但未写人名，如「武汉光谷广场和江汉路跨江约咖啡」，按「同行人 1」「同行人 2」提取为 rows，绝不漏掉出发地）；2) care 可选，仅限 elder/child/mobility，逐人提取关怀意图；3) city 用标准市名，缺失留 ""；4) dateTime 用 YYYY-MM-DDTHH:mm，缺失留 ""；5) travelMode 仅限 transit/driving/bicycling/walking；6) mode 仅限 heju（聚会）或 hexie（租房通勤）；7) categories 仅限 cafe/food/shopping/culture/park 子集；8) avoid 仅限 transfers（零换乘直达）/tooManyTransfers（少换乘）子集；9) indoorRequired 为布尔值（未提及可省略）；10) 缺失字段在 feedback 用简短中文提醒。`,text);
      const merged=C.mergeModelDraft(text,rules,prediction);
      if(merged)return merged;
      if(model===true)rules.feedback=[...rules.feedback.slice(0,11),"模型不可用，已使用规则草稿"];
    }
    return {...rules,source:"rules"};
  };
  app.post(base+"/draft",parseDraftRequest);
  app.post(base+"/drafts/parse",parseDraftRequest);
  app.post(base+"/presets/:presetId/launch",async(req,reply)=>{
    const p=presets.find(p=>p.presetId===params(req).presetId);
    if(!p)fail(404,"PRESET_NOT_FOUND","示范模板不存在");
    const body=C.LaunchSchema.parse(req.body??{}),out=store.tx(()=>plaza.launch(p,body.displayName));
    rooms.issue(req,reply,out.session.room.roomId,out.token);return reply.code(201).send(out.session);
  });
  app.post(base+"/rooms",async(req,reply)=>{
    const b=C.CreateRoomSchema.parse(req.body);
    let settings=b.settings;
    if(b.mode==='heju'&&b.departureAt){
      const hours=C.meetupHours(b.departureAt);
      if(hours>168)fail(422,'INVALID_TIME','房间最长保留 7 天，请在出发前 164 小时内建局');
      if(!settings)settings={...defaults,expiresInHours:hours};
      if(Date.parse(b.departureAt)+4*3600000>Date.now()+settings.expiresInHours*3600000)fail(422,'INVALID_TIME','请为出发后预留至少 4 小时');
    }
    const out=store.tx(()=>{
      const maxMembers=b.mode==="hexie"?2:(settings??defaults).maxMembers;
      const allMembers=[b.creator,...(b.initialMembers??[])];
      if(allMembers.length>maxMembers)fail(409,"ROOM_FULL","初始成员人数超过房间上限");
      const cityKey=(city:string,adcode?:string)=>{
        if(city.trim())return city.trim().replace(/市$/,"");
        if(adcode&&/^\d{6}$/.test(adcode))return ["11","12","31","50"].includes(adcode.slice(0,2))?adcode.slice(0,2):adcode.slice(0,4);
        return "";
      };
      const cities=allMembers.flatMap(member=>member.anchor?.city?[cityKey(member.anchor.city,member.anchor.adcode)]:[]);
      if(new Set(cities).size>1)fail(422,"CITY_MISMATCH","初始成员必须位于同一城市");
      const created=rooms.create(b.title,b.mode,b.creator,settings);
      const id=created.session.room.roomId;
      for(const member of b.initialMembers??[])rooms.add(id,member,'member',null);
      created.session.room=rooms.get(id);
      return created;
    });
    rooms.issue(req,reply,out.session.room.roomId,out.token);return reply.code(201).send(out.session);
  });
  const roomPath=base+"/rooms/:roomId",jobPath=base+"/spatial-computations/:jobId";
  function meetup(id:string){
    const room=rooms.get(id);
    const job=store.one("SELECT j.* FROM rooms r JOIN compute_jobs j ON r.current_job_id=j.job_id WHERE r.room_id=?",id);
    const input:import("./engine.ts").Snapshot|undefined=job&&JSON.parse(job.input_json);
    // Starting and finishing a job each advance the room version once. Further changes invalidate its decision.
    const needsRecompute=!!input&&room.status!=="computing"&&room.version!==input.version+2;
    const row=job&&!needsRecompute?store.one("SELECT * FROM meetup_decisions WHERE job_id=?",job.job_id):null;
    const decision=row?{jobId:row.job_id,candidateId:row.candidate_id,version:row.version,meetAt:row.meet_at,confirmedAt:row.confirmed_at}:null;
    return {job,input,needsRecompute,decision,feedback:row?.feedback_json?JSON.parse(row.feedback_json):null};
  }
  function agreement(id:string,state:ReturnType<typeof meetup>,actor:Actor):C.Agreement|undefined {
    if(state.needsRecompute||state.input?.mode!=="heju"||!['completed','noFeasible','insufficientData'].includes(state.job.status))return;
    const row=store.one('SELECT * FROM room_agreements WHERE room_id=? AND original_poi=?',id,state.input.original?.poiId??'');
    const members=rooms.rows(id),saved=JSON.parse(row?.limits_json??'{}');
    const limits=Object.fromEntries(members.filter(m=>saved[m.member_id]!=null).map(m=>[m.member_id,saved[m.member_id]]));
    const rule={jobId:state.job.job_id,revision:row?.revision??0,group:row?.group_minutes??null,limits,
      editable:members.filter(m=>rooms.manages(m,actor)).map(m=>m.member_id)};
    const result=jobs.result(rule.jobId);
    return {...rule,allowedCandidateIds:result.candidates.filter(h=>C.checkLimits(result,h.members,rule).ok).map(h=>h.candidateId)};
  }
  function visibleAgreement(rule:C.Agreement|undefined){
    if(!rule)return undefined;
    return {...rule,limits:Object.fromEntries(Object.entries(rule.limits).filter(([memberId])=>rule.editable.includes(memberId)))};
  }
  function requiredConsents(roomId:string,result:C.Result,hub:C.Hub){
    const original=result.audit?.original;
    if(original?.candidateId===hub.candidateId)return [];
    const baseline=original?.members??C.reference(result)?.members;
    if(!baseline)return [];
    // Only independently joined members can give a separate consent. The
    // owner and owner-managed invitees may be tried on the owner's behalf.
    const independent=new Set(rooms.rows(roomId)
      .filter(row=>row.role==='member'&&row.session_hash)
      .map(row=>row.member_id));
    return hub.members.flatMap(leg=>{
      const before=baseline.find(member=>member.memberId===leg.memberId)?.rawMinutes;
      return independent.has(leg.memberId)&&before!=null&&leg.rawMinutes>before+1e-8?[leg.memberId]:[];
    });
  }
  function consentSummary(id:string,state:ReturnType<typeof meetup>,actor:Actor,rule:C.Agreement|undefined){
    if(!rule||!state.job)return [];
    const result=jobs.result(rule.jobId),revision=rule.revision;
    return result.candidates.filter(h=>h.feasible).map(h=>{
      const required=requiredConsents(id,result,h);
      const responses=store.all('SELECT member_id,choice FROM decision_consents WHERE job_id=? AND candidate_id=? AND revision=?',rule.jobId,h.candidateId,revision)
        .filter(row=>required.includes(row.member_id));
      return {candidateId:h.candidateId,required:required.length,accepted:responses.filter(row=>row.choice==='accept').length,
        declined:responses.filter(row=>row.choice==='decline').length,ownRequired:required.includes(actor.memberId),
        ownChoice:(required.includes(actor.memberId)?responses.find(row=>row.member_id===actor.memberId)?.choice??null:null) as 'accept'|'decline'|null};
    });
  }
  function verifyChoice(result:C.Result,hub:C.Hub,rule:C.Agreement|undefined,revision=0){
    if(!rule)return;
    if(rule.revision!==revision)fail(409,'STALE_AGREEMENT','协商条件已更新，请刷新后核对');
    if(!C.checkLimits(result,hub.members,rule).ok)fail(422,'OUTSIDE_AGREEMENT','该地点超过个人绕行或全组净增上限');
  }
  app.patch(roomPath+'/agreement',async req=>store.tx(()=>{
    const id=params(req).roomId,actor=rooms.actor(req,id),body=C.AgreementEditSchema.parse(req.body);
    const state=meetup(id),rule=agreement(id,state,actor);
    if(!rule||state.decision||state.job.status!=='completed'||body.jobId!==rule.jobId||rule.revision!==body.revision)
      fail(409,'STALE_AGREEMENT','本轮或协商条件已变化，请刷新后核对');
    if(body.group!==undefined&&actor.role!=='owner')fail(403,'OWNER_REQUIRED','全组上限由房主设置');
    if(new Set(body.changes.map(c=>c.memberId)).size!==body.changes.length)fail(422,'DUPLICATE_MEMBER','同一成员只能设置一次');
    const result=jobs.result(rule.jobId);
    for(const {memberId,minutes} of body.changes){
      if(!rule.editable.includes(memberId))fail(403,'FORBIDDEN','独立加入的成员需本人设置绕行意愿');
      if(minutes===null)delete rule.limits[memberId];
      else {
        if(result.audit?.original?.members.find(m=>m.memberId===memberId)?.rawMinutes==null)fail(422,'NO_REFERENCE','没有可对照的个人原店路线');
        rule.limits[memberId]=minutes;
      }
    }
    if(body.group!==undefined)rule.group=body.group;
    rule.revision++;
    store.run('DELETE FROM decision_consents WHERE job_id=?',rule.jobId);
    store.run('INSERT OR REPLACE INTO room_agreements(room_id,original_poi,revision,group_minutes,limits_json) VALUES(?,?,?,?,?)',id,state.input?.original?.poiId??'',rule.revision,rule.group,JSON.stringify(rule.limits));
    rule.allowedCandidateIds=[];
    for(const hub of result.candidates){
      if(C.checkLimits(result,hub.members,rule).ok)rule.allowedCandidateIds.push(hub.candidateId);
      else store.run('DELETE FROM room_votes WHERE job_id=? AND candidate_id=?',rule.jobId,hub.candidateId);
    }
    jobs.emit(id,'room.agreement_changed',{jobId:rule.jobId},req.id);
    return visibleAgreement(rule);
  }));
  app.post(roomPath+'/agreement/preview',async req=>{
    const id=params(req).roomId,actor=rooms.actor(req,id),body=C.AgreementEditSchema.parse(req.body);
    const state=meetup(id),rule=agreement(id,state,actor);
    if(!rule||state.decision||state.job.status!=='completed'||body.jobId!==rule.jobId||rule.revision!==body.revision)
      fail(409,'STALE_AGREEMENT','本轮或协商条件已变化，请刷新后核对');
    if(body.group!==undefined&&actor.role!=='owner')fail(403,'OWNER_REQUIRED','全组上限由房主设置');
    if(new Set(body.changes.map(c=>c.memberId)).size!==body.changes.length)fail(422,'DUPLICATE_MEMBER','同一成员只能设置一次');
    const result=jobs.result(rule.jobId),preview={...rule,limits:{...rule.limits},group:body.group===undefined?rule.group:body.group};
    for(const {memberId,minutes} of body.changes){
      if(!rule.editable.includes(memberId))fail(403,'FORBIDDEN','独立加入的成员需本人设置绕行意愿');
      if(minutes!==null&&result.audit?.original?.members.find(m=>m.memberId===memberId)?.rawMinutes==null)fail(422,'NO_REFERENCE','没有可对照的个人原店路线');
      if(minutes===null)delete preview.limits[memberId];else preview.limits[memberId]=minutes;
    }
    return C.AgreementPreviewSchema.parse({allowedCandidateIds:result.candidates.filter(h=>C.checkLimits(result,h.members,preview).ok).map(h=>h.candidateId)});
  });
  function checkProposal(id:string,actor:Actor,body:ReturnType<typeof C.DecisionProposalSchema.parse>){
    const state=meetup(id),rule=agreement(id,state,actor);
    if(!rule||state.decision||state.needsRecompute||state.job?.job_id!==body.jobId||state.job.status!=='completed'||rule.revision!==body.revision)
      fail(409,'STALE_CONSENT','路线或协商条件已变化，请刷新后重新确认');
    const result=jobs.result(body.jobId),hub=result.candidates.find(candidate=>candidate.candidateId===body.candidateId&&candidate.feasible);
    if(!hub)fail(422,'INVALID_CANDIDATE','无效候选');
    verifyChoice(result,hub,rule,body.revision);
    const original=result.audit?.original;
    if(original&&original.candidateId!==hub.candidateId&&original.members.some(member=>member.rawMinutes===null||member.status==='unknown'))
      fail(422,'REFERENCE_INCOMPLETE','原店路线尚未完整核验，暂不能对比新地点');
    return requiredConsents(id,result,hub);
  }
  app.post(roomPath+'/proposal',async req=>store.tx(()=>{
    const id=params(req).roomId,actor=rooms.actor(req,id,true),body=C.DecisionProposalSchema.parse(req.body);
    checkProposal(id,actor,body);
    store.run('INSERT OR REPLACE INTO decision_proposals(job_id,candidate_id,revision) VALUES(?,?,?)',body.jobId,body.candidateId,body.revision);
    jobs.emit(id,'room.proposal_changed',{jobId:body.jobId,candidateId:body.candidateId},req.id);
    return {};
  }));
  app.post(roomPath+'/decision-consent',async req=>store.tx(()=>{
    const id=params(req).roomId,actor=rooms.actor(req,id),body=C.DecisionConsentRequestSchema.parse(req.body);
    if(!checkProposal(id,actor,body).includes(actor.memberId))fail(422,'CONSENT_NOT_REQUIRED','本地点没有增加你的预计行程');
    if(body.choice==='withdraw')store.run('DELETE FROM decision_consents WHERE job_id=? AND member_id=? AND candidate_id=?',body.jobId,actor.memberId,body.candidateId);
    else store.run('INSERT OR REPLACE INTO decision_consents(job_id,member_id,candidate_id,revision,choice,updated_at) VALUES(?,?,?,?,?,?)',body.jobId,actor.memberId,body.candidateId,body.revision,body.choice,now());
    jobs.emit(id,'room.consent_changed',{jobId:body.jobId,candidateId:body.candidateId},req.id);
    return {};
  }));
  app.post(roomPath+'/adjust-time',async req=>store.tx(()=>{
    const id=params(req).roomId,actor=rooms.actor(req,id,true),body=z.strictObject({jobId:z.string(),candidateId:z.string()}).parse(req.body);
    const state=meetup(id);
    if(state.needsRecompute||state.job?.job_id!==body.jobId||!['noFeasible','insufficientData'].includes(state.job.status))fail(409,'STALE_JOB','请按当前条件重新计算');
    const alt=C.timeAlternatives(jobs.result(body.jobId)).find(a=>a.candidateId===body.candidateId);
    if(!alt)fail(422,'NO_TIME_OPTION','没有仅调整时间即可通过的路线');
    for(const {memberId,maxMinutes} of alt.changes){
      const {version}=rooms.patch(id,memberId,actor,{maxMinutes});
      jobs.emit(id,'room.member_updated',{memberId,changedFields:['maxMinutes'],version},req.id);
    }
    return {};
  }));
  function checkDecision(id:string,action:z.infer<typeof C.DecisionActionSchema>){
    const state=meetup(id),d=state.decision;
    if(!d||d.jobId!==action.jobId||d.candidateId!==action.candidateId||d.confirmedAt!==action.confirmedAt)fail(409,"STALE_DECISION","集合方案已变化，请刷新后重试");
    return d;
  }
  app.post(roomPath+"/decision",async req=>{
    const id=params(req).roomId,actor=rooms.actor(req,id,true);
    const b=C.DecisionRequestSchema.parse(req.body),state=meetup(id);
    if(state.needsRecompute||state.job?.job_id!==b.jobId||rooms.get(id).version!==b.version||state.job.status!=="completed"||state.input?.mode!=="heju")fail(409,"STALE_DECISION","成员或条件已变化，请重新计算后确认");
    if(state.decision)fail(409,"ALREADY_CONFIRMED","本轮已确认，重新计算后可另选地点");
    const result=jobs.result(b.jobId),hub=result.candidates.find(c=>c.candidateId===b.candidateId&&c.feasible);
    if(!hub)fail(422,"INVALID_CANDIDATE","只能确认本轮全员可行的地点");
    const rule=agreement(id,state,actor);
    verifyChoice(result,hub,rule,b.revision??0);
    const departure=Date.parse(state.input.submit.dateTime),expiry=Date.parse(rooms.get(id).expiresAt);
    if(Date.parse(b.meetAt)<=departure||Date.parse(b.meetAt)>=expiry)fail(422,"INVALID_TIME",`集合时间须晚于 ${C.beijingClock(departure).replace('T',' ')}，早于房间到期时间 ${C.beijingClock(expiry).replace('T',' ')}（北京时间）`);
    return store.tx(()=>{
      const current=meetup(id),room=rooms.get(id);
      if(current.needsRecompute||current.job?.job_id!==b.jobId||room.version!==b.version||current.job.status!=="completed"||current.decision)
        fail(409,"STALE_DECISION","成员或条件已变化，请重新计算后确认");
      const currentRule=agreement(id,current,actor);
      if(Object.keys(rooms.pendingSeats(id)).length)fail(409,'SEAT_PENDING','还有专属邀请待接手，请等待本人加入或撤销邀请');
      verifyChoice(result,hub,currentRule,b.revision??0);
      const original=result.audit?.original;
      if(original&&original.candidateId!==hub.candidateId&&original.members.some(member=>member.rawMinutes===null||member.status==="unknown"))
        fail(422,"REFERENCE_INCOMPLETE","原店路线尚未完整核验，暂不能确认新地点");
      const required=requiredConsents(id,result,hub);
      if(required.length){
        const revision=currentRule?.revision??0;
        const responses=store.all('SELECT member_id,choice FROM decision_consents WHERE job_id=? AND candidate_id=? AND revision=?',b.jobId,hub.candidateId,revision);
        if(required.some(memberId=>responses.some(row=>row.member_id===memberId&&row.choice==='decline')))
          fail(409,'CONSENT_DECLINED','有成员未接受该行程变化，请回到协商或更换地点');
        if(required.some(memberId=>!responses.some(row=>row.member_id===memberId&&row.choice==='accept')))
          fail(409,'CONSENT_PENDING','等待受影响成员本人确认后才能定案');
      }
      const confirmedAt=now();
      store.run("INSERT INTO meetup_decisions(job_id,candidate_id,version,meet_at,confirmed_at) VALUES(?,?,?,?,?)",b.jobId,b.candidateId,b.version,b.meetAt,confirmedAt);
      jobs.emit(id,"room.decision_changed",{jobId:b.jobId},req.id);
      return {...b,confirmedAt};
    });
  });
  app.post(roomPath+"/navigation",async req=>{
    const id=params(req).roomId,actor=rooms.actor(req,id),b=C.DecisionActionSchema.parse(req.body);
    checkDecision(id,b);
    store.run("INSERT OR IGNORE INTO meetup_navigation VALUES(?,?,?)",b.jobId,actor.memberId,now());
    return {};
  });
  app.post(roomPath+"/feedback",async req=>{
    const id=params(req).roomId;rooms.actor(req,id,true);
    const b=C.FeedbackSchema.parse(req.body),decision=checkDecision(id,b);
    if(Date.now()<Date.parse(decision.meetAt))fail(422,"TOO_EARLY","集合时间后可以自愿填写回访");
    if(b.outcome==="original"&&!meetup(id).input?.original)fail(422,"NO_ORIGINAL","本轮没有指定原店");
    store.run("UPDATE meetup_decisions SET feedback_json=?,feedback_at=? WHERE job_id=?",JSON.stringify(b),now(),b.jobId);
    return b;
  });
  app.post(roomPath+"/command",async req=>{
    const {roomId:id}=params(req);
    const actor=rooms.actor(req,id,true);
    const body=z.strictObject({text:z.string().trim().min(1).max(1200),model:z.boolean().optional()}).parse(req.body);
    const {changes,rest,sharedLimits}=C.personalChanges(body.text);
    let command=C.parseRoomCommand(changes.length?rest:body.text),source:"model"|"rules"="rules";
    const roomRows=rooms.rows(id);
    const personal=new Map<string,C.MemberPatch>();
    const descriptions:string[]=[];
    if(new Set(sharedLimits).size>1)fail(422,'CONFLICTING_CHANGE','检测到多个不同的全员行程上限，请明确一个');
    const sharedLimit=sharedLimits[0];
    if(sharedLimit!==undefined&&(!Number.isInteger(sharedLimit)||sharedLimit<1||sharedLimit>240))fail(422,'INVALID_LIMIT','行程上限范围为 1 至 240 分钟');
    for(const change of changes){
      const matches=roomRows.filter(r=>change.name==="我"?r.member_id===actor.memberId:r.display_name===change.name);
      if(matches.length!==1)fail(422,"AMBIGUOUS_MEMBER","请检查成员称呼，重名时请在成员面板单独调整");
      const row=matches[0];
      if(!rooms.manages(row,actor))fail(403,'FORBIDDEN','独立加入的成员需要自行修改出行条件');
      const patch=personal.get(row.member_id)??{};
      const key=change.care?'preferences':change.travelMode?'travelMode':'maxMinutes';
      if(key in patch)fail(422,'CONFLICTING_CHANGE','同一成员同一条件有多个值，请明确一个');
      if(change.care)patch.preferences={...JSON.parse(row.preferences_json),care:change.care};
      if(change.travelMode)patch.travelMode=change.travelMode;
      if(change.maxMinutes!==undefined){
        if(row.hard_max_minutes!=null)fail(422,'HARD_LIMIT','该成员有独立硬性上限，请在成员面板核对');
        patch.maxMinutes=change.maxMinutes;
      }
      personal.set(row.member_id,C.MemberPatchSchema.parse(patch));
      descriptions.push(`${row.display_name} · ${change.label}`);
    }
    if(sharedLimit!==undefined){
      let editableCount=0;
      for(const row of roomRows){
        if(!rooms.manages(row,actor))continue;
        if(row.hard_max_minutes!=null)continue;
        personal.set(row.member_id,{...(personal.get(row.member_id)??{}),maxMinutes:sharedLimit});
        editableCount++;
      }
      descriptions.push(`已将 ${editableCount} 位可代填成员的个人行程上限设为 ${sharedLimit} 分钟`);
      if(editableCount<roomRows.length)descriptions.push('独立加入的成员需本人确认或调整自己的上限');
    }
    if(changes.length&&rest&&!command.matched)fail(422,'UNPARSED_CLAUSE',`请单独确认“${rest.slice(0,60)}”，本次未修改`);
    if(changes.length||sharedLimits.length)command={...command,matched:true,summary:`已调整 ${personal.size} 位成员的出行条件`};
    const roomCity=roomRows.find(r=>r.city)?.city??"";
    const draftProbe=C.parseDraft(body.text);
    const explicitTweak=Boolean(command.selfCare)||/改成|改为|换成|调整|改到|去掉|不要|别去|只看|只要|再加|加一[个位]|新增|忽略天气|开启天气/.test(body.text);
    const isNewRoomIntent=(Boolean(draftProbe.city)&&Boolean(roomCity)&&draftProbe.city!==roomCity)||(draftProbe.rows.length>=2&&!command.addMembers?.length&&!explicitTweak);
    if(!changes.length&&isNewRoomIntent){
      return C.RoomCommandResultSchema.parse({applied:false,source:"rules",summary:"识别为跨城或多人新建局草稿，交由建房解析",actions:[],version:rooms.get(id).version});
    }
    if(!changes.length&&(body.model??llmConfigured())){
      const prediction=await modelJson(http,`当前北京时间 ${C.beijingClock()}。当前房间城市为「${roomCity||"未定"}」。把用户输入解析为当前房间的增量微调，仅返回严格 JSON，字段符合 schema：matched:boolean, summary:string(最多240字), selfCare?:elder|child|mobility, patchPreferences?:{categories?:string[],avoid?:string[],indoorRequired?:boolean}, dateTime?:YYYY-MM-DDTHH:mm(北京时间), durationMinutes?:整数30-720, weatherPolicy?:adaptive|ignore, addMembers?:[{name,address,travelMode:walking|transit|driving|bicycling}]。跨城市或新建多人房间的完整草稿必须 matched=false。不要补充未提及字段。`,body.text);
      const parsed=C.RoomCommandSchema.safeParse(prediction);
      if(parsed.success){command={...parsed.data,matched:parsed.data.matched||Boolean(command.selfCare),...(command.selfCare&&!parsed.data.selfCare?{selfCare:command.selfCare}:{})};source="model";}
    }
    if(!command.matched)return C.RoomCommandResultSchema.parse({applied:false,source,summary:command.summary||"未识别为当前房间微调指令",actions:[],version:rooms.get(id).version});
    const before=rooms.get(id).version;
    const rows=rooms.rows(id);
    const city=rows.find(r=>r.city)?.city??"";
    const additions=await Promise.all((command.addMembers??[]).map(async member=>{
      const resolved=await lbs.resolve(member.address,city);
      if(city&&resolved.city!==city)fail(422,"CITY_MISMATCH","新成员必须位于同一城市");
      return {displayName:member.name,anchor:{label:resolved.formattedAddress,coord:resolved.coord,city:resolved.city,district:resolved.district,adcode:resolved.adcode},travelMode:member.travelMode as C.TravelMode};
    }));
    const actions:string[]=[...descriptions];
    const version=store.tx(()=>{
      if(before!==rooms.get(id).version)fail(409,'STALE_ROOM','成员已变化，请再次核对');
      for(const [memberId,patch] of personal){
        const out=rooms.patch(id,memberId,actor,patch);
        jobs.emit(id,'room.member_updated',{memberId,changedFields:Object.keys(patch),version:out.version},req.id);
      }
      const editable=rooms.rows(id).filter(row=>rooms.manages(row,actor));
      for(const row of command.patchPreferences?editable:[]){
        const current=JSON.parse(row.preferences_json) as C.Preferences;
        const next={...current,...command.patchPreferences};
        const out=rooms.patch(id,row.member_id,actor,{preferences:next});
        jobs.emit(id,"room.member_updated",{memberId:row.member_id,changedFields:["preferences"],version:out.version},req.id);
      }
      if(command.patchPreferences)actions.push(`已更新 ${editable.length} 位可代填成员的偏好`,...(editable.length<rows.length?["独立加入的成员可自行确认偏好"]:[]));
      if(command.selfCare){
        const current=JSON.parse(rooms.rows(id).find(row=>row.member_id===actor.memberId)!.preferences_json) as C.Preferences;
        const out=rooms.patch(id,actor.memberId,actor,{preferences:{...current,care:command.selfCare}});
        jobs.emit(id,"room.member_updated",{memberId:actor.memberId,changedFields:["preferences"],version:out.version},req.id);
        actions.push(`已为自己设置关怀出行：${command.selfCare}`);
      }
      for(const member of additions){
        const owner=rooms.rows(id).find(row=>row.role==="owner");
        const preferences={...(owner?JSON.parse(owner.preferences_json):{categories:[],avoid:[]}),...command.patchPreferences};
        delete preferences.care;
        delete preferences.accessibility;
        const added=rooms.add(id,{...member,preferences},"member",null);
        jobs.emit(id,"room.member_joined",{memberId:added.memberId,changedFields:["displayName","anchor","travelMode"],version:rooms.get(id).version},req.id);
        actions.push(`已添加成员：${member.displayName}`);
      }
      if(!personal.size&&!command.selfCare&&!command.patchPreferences&&!additions.length)rooms.bump(id);
      if(command.dateTime)actions.push(`时间：${command.dateTime}`);
      if(command.durationMinutes)actions.push(`时长：${command.durationMinutes} 分钟`);
      if(command.weatherPolicy)actions.push(command.weatherPolicy==="ignore"?"已忽略天气":"已开启天气自适应");
      return rooms.get(id).version;
    });
    return C.RoomCommandResultSchema.parse({applied:true,source,summary:command.summary,actions,
      ...(command.dateTime?{dateTime:command.dateTime}:{}),...(command.durationMinutes?{durationMinutes:command.durationMinutes}:{}),
      ...(command.weatherPolicy?{weatherPolicy:command.weatherPolicy}:{}),version});
  });
  app.get(roomPath,async req=>{
    const {roomId:id}=params(req),actor=rooms.actor(req,id),current=store.one("SELECT current_job_id FROM rooms WHERE room_id=?",id).current_job_id;
    const rows=rooms.rows(id),members=rows.map(r=>rooms.member(r,actor));
    const state=meetup(id),{input,needsRecompute,decision,feedback}=state;
    const rule=agreement(id,state,actor);
    return {
      room:rooms.get(id),members,selfMemberId:actor.memberId,currentJobId:current,needsRecompute,agreement:visibleAgreement(rule),
      managedSeats:rows.filter(r=>r.role==='member'&&!r.session_hash).map(r=>r.member_id),pendingSeats:rooms.pendingSeats(id),
      proposalId:rule&&!decision?store.one('SELECT candidate_id FROM decision_proposals WHERE job_id=? AND revision=?',rule.jobId,rule.revision)?.candidate_id:undefined,
      decision:decision&&rule?.revision?{...decision,revision:rule.revision}:decision,original:input?.original,
      ...(rule&&state.job?{decisionConsents:consentSummary(id,state,actor,rule)}:{}),
      ...(actor.role==="owner"?{feedback}:{}),
      votes:needsRecompute?[]:store.all("SELECT candidate_id AS candidateId,sum(rank=1) AS rank1Count FROM room_votes WHERE job_id=? GROUP BY candidate_id",current).map(r=>({...r,eligibleMembers:members.length})),
      lastSeq:store.one("SELECT coalesce(max(seq),0) n FROM sse_events WHERE stream_id=?",id).n,
    };
  });
  const seatPath=roomPath+'/members/:memberId/invitation';
  app.post(seatPath,async(req,reply)=>store.tx(()=>{
    const {roomId:id,memberId}=params(req);
    const actor=rooms.actor(req,id);
    const room=rooms.get(id),row=rooms.rows(id).find(r=>r.member_id===memberId);
    // A claimed seat can only be transferred by its current holder.
    if(room.mode!=='heju'||!row||row.role!=='member'||!rooms.manages(row,actor)||meetup(id).decision)
      fail(409,'SEAT_UNAVAILABLE','仅可邀请代填成员，独立成员须本人发起换机');
    const token=randomBytes(32).toString('base64url');
    const expiresAt=new Date(Math.min(Date.now()+900000,Date.parse(room.expiresAt))).toISOString();
    store.run('INSERT OR REPLACE INTO seat_invitations(member_id,token_hash,expires_at) VALUES(?,?,?)',memberId,hash(token),expiresAt);
    jobs.emit(id,'room.member_updated',{memberId,changedFields:['invitation'],version:room.version},req.id);
    reply.header('Cache-Control','no-store');
    return {token,expiresAt};
  }));
  app.delete(seatPath,async req=>store.tx(()=>{
    const {roomId:id,memberId}=params(req);
    const actor=rooms.actor(req,id);
    if(actor.role!=='owner'&&actor.memberId!==memberId)fail(403,'FORBIDDEN','仅本人或房主可撤销');
    if(!store.run('DELETE FROM seat_invitations WHERE member_id=? AND member_id IN (SELECT member_id FROM room_members WHERE room_id=?)',memberId,id).changes)
      fail(409,'SEAT_UNAVAILABLE','邀请已处理');
    jobs.emit(id,'room.member_updated',{memberId,changedFields:['invitation'],version:rooms.get(id).version},req.id);
    return {};
  }));
  app.post(roomPath+'/claim/preview',async(req,reply)=>{
    const seat=rooms.invitedSeat(params(req).roomId,C.SeatClaimSchema.parse(req.body).token);
    reply.header('Cache-Control','no-store');
    return {displayName:seat.display_name,travelMode:seat.travel_mode,revealLevel:seat.reveal_level,expiresAt:seat.expires_at};
  });
  app.post(roomPath+'/claim',async(req,reply)=>{
    const id=params(req).roomId,token=randomBytes(32).toString('base64url');
    const member=store.tx(()=>{
      const row=rooms.invitedSeat(id,C.SeatClaimSchema.parse(req.body).token);
      if(rooms.currentMember(req,id))fail(409,'ALREADY_JOINED','此浏览器已在房间中，请使用受邀者自己的设备');
      if(meetup(id).decision)fail(409,'ALREADY_CONFIRMED','本轮已确认');
      store.run('UPDATE room_members SET session_hash=?,updated_at=? WHERE member_id=?',hash(token),now(),row.member_id);
      store.run('DELETE FROM seat_invitations WHERE member_id=?',row.member_id);
      // Shared grids keep identical route inputs. Private anchors lose owner visibility and need a fresh projection.
      const privateAnchor=!row.session_hash&&row.reveal_level!=='grid';
      const version=privateAnchor?rooms.bump(id):rooms.get(id).version;
      jobs.emit(id,privateAnchor?'room.member_revealed':'room.member_updated',{memberId:row.member_id,changedFields:['managedSeats'],version},req.id);
      return rooms.member(row);
    });
    rooms.issue(req,reply,id,token);
    return {room:rooms.get(id),member};
  });
  app.post(roomPath+"/join",async(req,reply)=>{
    const {roomId:id}=params(req),b=C.JoinRoomSchema.parse(req.body);
    rooms.get(id);
    if(!equalTokenHashes(hash(b.shareToken),store.one("SELECT share_token_hash FROM rooms WHERE room_id=?",id).share_token_hash))fail(403,"INVALID_INVITE","邀请无效");
    if(rooms.currentMember(req,id))fail(409,'ALREADY_JOINED','此浏览器已加入该房间');
    const token=randomBytes(32).toString("base64url");
    const member=store.tx(()=>{const m=rooms.add(id,b,"member",token);jobs.emit(id,"room.member_joined",{memberId:m.memberId,changedFields:["displayName"],version:rooms.get(id).version},req.id);return m;});
    rooms.issue(req,reply,id,token);return reply.code(201).send({room:rooms.get(id),member});
  });
  app.post(roomPath+"/members",async(req,reply)=>{
    const {roomId:id}=params(req);rooms.actor(req,id,true);
    return store.tx(()=>{const member=rooms.add(id,C.AddMemberSchema.parse(req.body),"member",null),version=rooms.get(id).version;jobs.emit(id,"room.member_joined",{memberId:member.memberId,changedFields:["displayName"],version},req.id);return reply.code(201).send({member,version});});
  });
  app.patch(roomPath+"/members/:memberId",async req=>{
    const {roomId:id,memberId}=params(req),actor=rooms.actor(req,id),b=C.MemberPatchSchema.parse(req.body);
    return store.tx(()=>{const out=rooms.patch(id,memberId,actor,b);jobs.emit(id,b.revealLevel?"room.member_revealed":"room.member_updated",{memberId,changedFields:Object.keys(b),version:out.version},req.id);return out;});
  });
  app.delete(roomPath+"/members/:memberId",async req=>{
    const {roomId:id,memberId}=params(req);rooms.actor(req,id,true);
    return store.tx(()=>{if(!store.run("DELETE FROM room_members WHERE member_id=? AND room_id=? AND role<>'owner'",memberId,id).changes)fail(422,"CANNOT_REMOVE","成员不存在或为房主");const version=rooms.bump(id);jobs.emit(id,"room.member_removed",{memberId,changedFields:[],version},req.id);return {memberId,version};});
  });
  app.post(roomPath+"/votes",async req=>{
    const {roomId:id}=params(req),actor=rooms.actor(req,id),b=C.VoteSchema.parse(req.body);
    if(actor.memberId!==b.memberId)fail(403,"FORBIDDEN","只能本人投票");
    const state=meetup(id);
    if(state.decision||state.needsRecompute)fail(409,"VOTE_CLOSED","本轮已结束或条件变化，请重新计算");
    if(state.job?.job_id!==b.jobId||state.job.status!=='completed')fail(422,'INVALID_VOTE','无效任务');
    const result=jobs.result(b.jobId),hub=result.candidates.find(c=>c.candidateId===b.candidateId&&c.feasible);
    if(!hub)fail(422,'INVALID_VOTE','无效候选');
    verifyChoice(result,hub,agreement(id,state,actor),b.revision);
    return store.tx(()=>{
      const current=meetup(id),currentActor=rooms.actor(req,id);
      if(current.decision||current.needsRecompute||current.job?.job_id!==b.jobId||current.job.status!=="completed")
        fail(409,"VOTE_CLOSED","本轮已结束或条件变化，请重新计算");
      const currentHub=jobs.result(b.jobId).candidates.find(c=>c.candidateId===b.candidateId&&c.feasible);
      if(!currentHub)fail(422,"INVALID_VOTE","无效候选");
      verifyChoice(jobs.result(b.jobId),currentHub,agreement(id,current,currentActor),b.revision);
      const voteId=uid("vote");
      store.run("DELETE FROM room_votes WHERE job_id=? AND member_id=? AND (candidate_id=? OR rank=?)",b.jobId,actor.memberId,b.candidateId,b.rank);
      store.run("INSERT INTO room_votes VALUES(?,?,?,?,?,?,?,?)",voteId,id,actor.memberId,b.candidateId,b.jobId,b.rank,b.comment??null,now());
      const voteSummary={candidateId:b.candidateId,rank1Count:store.one("SELECT count(*) n FROM room_votes WHERE job_id=? AND candidate_id=? AND rank=1",b.jobId,b.candidateId).n,eligibleMembers:rooms.rows(id).length};
      jobs.emit(id,"room.vote_changed",voteSummary,req.id);return {voteId,accepted:true,voteSummary};
    });
  });
  app.get(roomPath+"/events",async(req,reply)=>{const id=params(req).roomId;jobs.listen(req,reply,id,id,rooms.actor(req,id));});
  app.post(roomPath+"/spatial-computations",async(req,reply)=>{
    const id=params(req).roomId,actor=rooms.actor(req,id,true),b=C.SubmitSchema.parse(req.body);
    const room=rooms.get(id);
    if(room.mode==='heju'&&Date.parse(b.dateTime)+60000>=Date.parse(room.expiresAt))fail(422,'INVALID_TIME',`房间将于 ${C.beijingClock(Date.parse(room.expiresAt)).replace('T',' ')} 到期，请提前出发或按新日期重新建局`);
    const out=idempotent(req,actor.memberId,()=>jobs.start(id,b,req.id),v=>v.jobId,v=>jobs.job(v));
    return reply.code(202).send(out);
  });
  app.get(jobPath,async(req,reply)=>{
    reply.header("cache-control","private, no-store");
    const id=params(req).jobId,j=jobs.lookup(id),actor=rooms.actor(req,j.room_id);
    return ["running","queued"].includes(j.status)?{status:j.status}:j.status==="failed"?{status:"failed",error:JSON.parse(j.error_json)}:rooms.projectResult(j.room_id,actor,jobs.result(id));
  });
  app.post(jobPath+"/assistant",async req=>{
    const id=params(req).jobId,j=jobs.lookup(id);rooms.actor(req,j.room_id);
    const body=C.AssistantRequestSchema.parse(req.body),result=jobs.result(id);
    const hub=body.candidateId?result.candidates.find(c=>c.candidateId===body.candidateId):result.candidates[0];
    if(!hub)fail(422,"INVALID_CANDIDATE","任务中没有可用于找店的候选地点");
    const snapshot=JSON.parse(j.input_json) as import("./engine.ts").Snapshot;
    const checkMembers=()=>{const active=new Set(rooms.rows(j.room_id).map(r=>r.member_id));if(snapshot.members.length!==active.size||snapshot.members.some(m=>!active.has(m.memberId)))fail(409,"STALE_MEMBERS","成员已变动，请重新计算后找店");};
    const currentRule=()=>{
      checkMembers();
      const state=meetup(j.room_id);
      if(state.needsRecompute||state.job?.job_id!==id)fail(409,'STALE_JOB','条件变化，请重算后找店');
      return agreement(j.room_id,state,rooms.actor(req,j.room_id));
    };
    const rule=currentRule();
    verifyChoice(result,hub,rule,rule?.revision);
    const out=await findShops(lbs,snapshot,hub,id,body.prompt,req.id,rule?{result,rule}:undefined);
    const latest=out.trace.filter(t=>t.tool.startsWith("maps_")&&!t.cached).at(-1);
    if(lbs.key&&latest)mcpState=latest.status==="success"?"ok":"degraded";
    if(currentRule()?.revision!==rule?.revision)fail(409,'STALE_AGREEMENT','找店期间协商条件已变，请重新核验');
    return out;
  });
  app.get(jobPath+"/baseline",async(req,reply)=>{
    reply.header("cache-control","private, no-store");
    const id=params(req).jobId,j=jobs.lookup(id);
    const actor=rooms.actor(req,j.room_id);
    const comparison=await jobs.baselineResult(id);
    rooms.actor(req,j.room_id);
    const baseline={...comparison,permissionVersion:rooms.get(j.room_id).version};
    const visible=new Set(rooms.rows(j.room_id).filter(row=>rooms.member(row,actor).anchor?.coord).map(row=>row.member_id));
    // A viewer who knows all but one anchor could recover the last one from the arithmetic mean.
    return baseline.midpoint.members.every(m=>visible.has(m.memberId))?baseline:
      {...baseline,midpoint:{...baseline.midpoint,coord:null,offsetMetersToTop1:null}};
  });
  app.get(jobPath+"/events",async(req,reply)=>{const id=params(req).jobId,roomId=jobs.lookup(id).room_id;jobs.listen(req,reply,id,roomId,rooms.actor(req,roomId));});
  for(const kind of ["qianyu-isochrone","qianyu-profile","personal-map"])app.post(jobPath+"/"+kind,async req=>{
    const id=params(req).jobId,j=jobs.lookup(id),actor=rooms.actor(req,j.room_id,true);
    const b=kind==="qianyu-isochrone"?C.EmptySchema.parse(req.body??{}):C.CandidateRequestSchema.parse(req.body);
    const out=await jobs.enrich(id,kind,"candidateId" in b?String(b.candidateId):undefined);
    return kind==="qianyu-isochrone"?rooms.projectResult(j.room_id,actor,jobs.result(id)).qianyuIsochrones:out;
  });
  app.get(base+"/plaza/cards",async req=>plaza.list(C.PlazaQuerySchema.parse(req.query)));
  app.post(base+"/plaza/cards",async(req,reply)=>{
    const b=C.PublishSchema.parse(req.body),actor=rooms.actor(req,jobs.lookup(b.jobId).room_id,true);
    const card=idempotent(req,actor.memberId,()=>plaza.publish(b),v=>v.cardId,id=>plaza.card(id));return reply.code(201).send({card});
  });
  app.post(base+"/plaza/cards/:cardId/clone",async(req,reply)=>{
    const card=params(req).cardId,b=C.CloneSchema.parse(req.body);
    // A separate actor cookie retains anonymous clone idempotency across room changes.
    const actor=req.cookies.hd_plaza??randomBytes(32).toString("base64url");
    const forwarded=String(req.headers["x-forwarded-proto"]??"").split(",")[0].trim().toLowerCase();
    const isHttps=req.protocol==="https"||process.env.COOKIE_SECURE==="true"||(process.env.PUBLIC_ORIGIN?.startsWith("https://")&&forwarded==="https");
    reply.setCookie("hd_plaza",actor,{httpOnly:true,sameSite:"lax",secure:isHttps,path:"/api/v1/plaza"});
    const out=idempotent(req,actor,()=>plaza.clone(card,b,req.id),v=>v.room.room.roomId,id=>{
      const session=rooms.actor(req,id,true),member=rooms.member(rooms.rows(id).find(r=>r.member_id===session.memberId)!);
      const j=store.one("SELECT new_job_id FROM community_clones WHERE new_room_id=?",id);
      return {room:{room:rooms.get(id),member,shareToken:undefined},job:j?.new_job_id?jobs.job(j.new_job_id):undefined,token:""};
    });
    if(out.token)rooms.issue(req,reply,out.room.room.roomId,out.token);
    return reply.code(out.job?202:201).send({room:out.room,job:out.job});
  });
  const dist=opts.webDist??resolve(root,"apps/web/dist");
  const hasWeb=existsSync(resolve(dist,"index.html"));
  if(hasWeb)await app.register(serveStatic,{
    root:dist,wildcard:false,cacheControl:false,
    setHeaders(res,filePath){
      const file=relative(dist,filePath).replaceAll("\\","/");
      // Only fingerprinted Vite outputs can survive a deployment without revalidation.
      const policy=/^assets\/.+[-.][\w-]{8,}\.[^/]+$/.test(file)?"max-age=31536000, immutable"
        :/^[^/]+\.(?:ico|svg|png|webp|jpe?g)$/i.test(file)?"max-age=86400"
        :"max-age=0, must-revalidate";
      res.setHeader("Cache-Control",`public, ${policy}`);
    }
  });
  app.setNotFoundHandler((req,reply)=>{
    const path=req.url.split("?",1)[0];
    const service=/^\/(?:api|_AMapService)(?:\/|$)/.test(path);
    const asset=/^\/assets(?:\/|$)|\.(?:m?js|css|map|png|jpe?g|svg|ico|webp|gif|avif|woff2?|ttf|json|webmanifest|wasm)$/i.test(path);
    if(hasWeb&&req.method==="GET"&&!service&&!asset)return reply.sendFile("index.html");
    return reply.code(404).send({error:{code:"NOT_FOUND",message:"接口不存在",retryable:false,requestId:req.id}});
  });
  return {app,store,jobs,lbs,q,warmup};
}
export {buildApp as buildServer};
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const {app}=await buildApp();
  await app.listen({host:process.env.HOST||"127.0.0.1",port:Number(process.env.PORT||3001)});
  for(const signal of ["SIGTERM","SIGINT"] as const)process.once(signal,()=>void app.close());
}
