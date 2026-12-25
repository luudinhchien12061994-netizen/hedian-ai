import {test} from "node:test";
import assert from "node:assert/strict";
import * as C from "@hedian/contracts";
import {grid,point} from "@hedian/spatial-core";
import {AmapLbsAdapter} from "../src/amap.ts";
import {AgentOrchestrator} from "../src/engine.ts";
import {Jobs} from "../src/jobs.ts";
import {location,QianyuAdapter,type HttpFetch} from "../src/qianyu.ts";
import {Rooms} from "../src/rooms.ts";
import {Store} from "../src/store.ts";

function member(id:string,coord:C.Coord,travelMode:C.TravelMode):C.Member {
  return C.MemberSchema.parse({
    memberId:id,displayName:id,role:id==="m1"?"owner":"member",travelMode,maxMinutes:60,hardMaxMinutes:null,
    preferences:{categories:[],avoid:[]},revealLevel:"grid",
    anchor:{label:id,coord,city:"北京市",district:"朝阳区",adcode:"110105"},
  });
}

function result(jobId:string,mode:C.Mode,members:C.Member[],candidateMinutes:number[],candidateNames=["首选","备选"]):C.SpatialComputeResult {
  const candidates=candidateMinutes.map((minutes,i)=>{
    const legs=members.map((m,j)=>({
      memberId:m.memberId,rawMinutes:minutes+j*2,burdenMinutes:minutes+j*2,normalizedBurden:.2,
      route:{distanceMeters:1000,transfers:0,walkingMeters:100,mode:m.travelMode,polyline:null,timeBasis:"queryTime" as const},
      navigationDeeplink:null,
    }));
    return {
      candidateId:`cand_${i}`,rank:i+1,feasible:true,
      center:{name:candidateNames[i]??`候选${i+1}`,coord:point(116.4+i*.01,39.95),gridKey:`g500:${i}`},
      score:{total:i+.1,tMax:.2,tMean:.2,variance:0,range:.1,weatherPenalty:null,vibrancy:null,preferenceMatch:null,livingCircle15:null},
      members:legs,isochrones:null,microItinerary:[],deeplinks:{personalMapUrl:null,taxiUrls:[]},
      explanation:{deterministic:true,summary:"test",evidence:[]},
      sources:[{provider:"amap-lbs",observedAt:"2026-12-07T10:00:00+08:00",status:"fresh"}],
      maxRawMinutes:Math.max(...legs.map(l=>l.rawMinutes)),rawRangeMinutes:2,
    };
  });
  return C.ResultSchema.parse({
    jobId,mode,status:"completed",scoreConfidence:"reduced",
    audit:{dateTime:"2026-12-07T10:00:00+08:00",searches:[],lbsCalls:0,checked:2,feasible:2,distancesMeters:[],basicSearchLimit:3,lbsLimit:64},
    dataStatus:{poiEnrichment:"fresh",weather:"ignored",qianyu:"unavailable"},
    weights:{tMax:1,variance:0,range:0,tMean:0,weather:0,vibrancy:0,preference:0,livingCircle15:0},
    candidates,diagnostics:[],coverage:null,qianyuIsochrones:null,qianyuProfiles:[],personalMaps:[],
  });
}

async function seedJob(store:Store,rooms:Rooms,members:C.Member[],mode:C.Mode="heju") {
  const created=rooms.create("test",mode,members[0] as any);
  for(const m of members.slice(1))rooms.add(created.session.room.roomId,m as any,"member",null);
  const roomId=created.session.room.roomId,jobId="job_test";
  const snapshot={mode,version:1,members,submit:{dateTime:"2026-12-07T10:00:00+08:00",durationMinutes:180,weatherPolicy:"ignore",options:{candidateLimit:2,includeIsochrones:false,includeDeeplinks:false}}};
  store.run("INSERT INTO compute_jobs(job_id,room_id,request_id,input_json,status,created_at) VALUES(?,?,?,?,?,?)",jobId,roomId,"req_test",JSON.stringify(snapshot),"completed","2026-12-07T10:00:00+08:00");
  store.run("INSERT INTO compute_results(job_id,result_json,result_hash,data_status_json,created_at) VALUES(?,?,?,?,?)",jobId,JSON.stringify(result(jobId,mode,members,[30,20])), "hash", "{}", "2026-12-07T10:00:00+08:00");
  return {jobId,roomId};
}

test("qianyu task resumes the original receipt and reservation without resubmitting",async()=>{
  const old=process.env.QIANYU_TASK_POLL_MAX_MS;
  process.env.QIANYU_TASK_POLL_MAX_MS="900";
  const store=new Store(":memory:",1000,0),submits:string[]=[];let member2Polls=0;
  const http:HttpFetch=async(input,init)=>{
    const url=new URL(String(input)),path=url.pathname;
    if(path.endsWith("/task/submit/isochrone")){
      submits.push(JSON.parse(String(init?.body)).request.location);
      const taskId=`task-m${submits.length}`;
      return Response.json({code:0,data:{taskId,taskType:"ISOCHRONE_TASK"}});
    }
    if(path.endsWith("/task/status")){
      if(url.searchParams.get("taskId")==="task-m2"&&member2Polls++===0)return Response.json({code:0,data:{status:1}});
      return Response.json({code:0,data:{status:2}});
    }
    if(path.endsWith("/task/result"))return Response.json({code:0,data:{result:{polygon:"116,39;117,39;117,40;116,40"}}});
    throw Error(`unexpected ${path}`);
  };
  const q=new QianyuAdapter(store,http,"mock");
  try{
    const rooms=new Rooms(store),members=[member("m1",point(116.4,39.9),"walking"),member("m2",point(116.5,39.9),"transit"),member("m3",point(116.6,39.9),"driving")];
    const seeded=await seedJob(store,rooms,members);
    const jobs=new Jobs(rooms,new AgentOrchestrator(new AmapLbsAdapter(store,q,http,"amap",true)));
    const partial=await jobs.enrich(seeded.jobId,"qianyu-isochrone") as C.OfficialIsochrones;
    C.OfficialIsochronesSchema.parse(partial);
    const expectedGrid=members.map(m=>grid(m.anchor!.coord!).coord);
    assert.deepEqual(submits,expectedGrid.map(c=>`${c.lon.toFixed(6)},${c.lat.toFixed(6)}`));
    assert.deepEqual(partial.pendingMemberIds,["m2"]);
    assert.deepEqual(partial.failedMemberIds,undefined);
    assert.deepEqual(partial.individual.map(i=>i.memberId),["m1","m3"]);
    assert.equal(partial.intersection,null);
    assert.equal(store.credits().consumed,500);
    assert.equal(store.credits().reserved,250);
    const reservation=store.one("SELECT reservation FROM qianyu_tasks").reservation;
    assert.deepEqual(jobs.result(seeded.jobId).qianyuIsochrones,partial);
    const complete=await jobs.enrich(seeded.jobId,"qianyu-isochrone") as C.OfficialIsochrones;
    assert.equal(submits.length,3);
    assert.equal(complete.pendingMemberIds,undefined);
    assert.equal(complete.individual.every(i=>i.area!==null),true);
    assert.deepEqual(complete.intersection,complete.individual[0].area);
    assert.deepEqual(store.all("SELECT action FROM qianyu_ledger WHERE reservation_id=? ORDER BY id",reservation).map(r=>r.action),["reserve","consume"]);
    assert.equal(store.credits().consumed,750);
    assert.equal(store.credits().reserved,0);
  }finally{
    store.db.close();
    if(old===undefined)delete process.env.QIANYU_TASK_POLL_MAX_MS;else process.env.QIANYU_TASK_POLL_MAX_MS=old;
  }
});

test("cached qianyu profiles re-rank candidates and preserve exact score composition",async()=>{
  const store=new Store(":memory:",0,0),rooms=new Rooms(store),members=[member("m1",point(116.4,39.9),"transit"),member("m2",point(116.5,39.9),"driving")];
  const seeded=await seedJob(store,rooms,members);
  const jobs=new Jobs(rooms,new AgentOrchestrator(new AmapLbsAdapter(store,new QianyuAdapter(store,async()=>{throw Error("unexpected");},""),async()=>{throw Error("unexpected");},"",false)));
  try{
    store.run("UPDATE compute_results SET qianyu_profiles_json=? WHERE job_id=?",JSON.stringify(Object.fromEntries(["cand_0","cand_1"].map((candidateId,i)=>[candidateId,{candidateId,provider:"qianyu",radius:500,startTime:"2026-12-07T00:00:00+08:00",endTime:"2026-12-08T00:00:00+08:00",profile:{count:100+i*100},observedAt:"2026-12-08T00:00:00+08:00"}]))),seeded.jobId);
    const out=jobs.result(seeded.jobId);
    assert.ok(out.weights.vibrancy>0);
    for(const c of out.candidates){
      assert.notEqual(c.score.vibrancy,null);
      const expected=c.score.tMax*out.weights.tMax+c.score.tMean*out.weights.tMean+c.score.variance*out.weights.variance+c.score.range*out.weights.range+
        (c.score.weatherPenalty??0)*out.weights.weather+(1-(c.score.vibrancy??0))*out.weights.vibrancy+(1-(c.score.preferenceMatch??0))*out.weights.preference+
        (1-(c.score.livingCircle15??0))*out.weights.livingCircle15;
      assert.equal(c.score.total,expected);
    }
  }finally{store.db.close();}
});

test("baseline uses grid-center arithmetic midpoint, correct direction, cache merging, and never qianyu fallback",async()=>{
  const store=new Store(":memory:",0,0),qCalls:string[] = [],amapCalls:URL[]=[];
  const http:HttpFetch=async(input)=>{
    const url=new URL(String(input));
    if(url.hostname==="restapi.amap.com"){
      amapCalls.push(url);
      const origin=url.searchParams.get("origin")!,destination=url.searchParams.get("destination")!;
      return Response.json({status:"1",route:{paths:[{duration:"600",distance:"1000",steps:[{polyline:`${origin};${destination}`}]}],transits:[{duration:"600",distance:"1000",segments:[]}]},data:{paths:[{duration:"600",distance:"1000",steps:[]}]},});
    }
    qCalls.push(url.pathname);
    throw Error("qianyu fallback must not run");
  };
  const rooms=new Rooms(store),members=[member("m1",point(116.4,39.9),"transit"),member("m2",point(116.5,39.9),"transit")];
  const seeded=await seedJob(store,rooms,members);
  const lbs=new AmapLbsAdapter(store,new QianyuAdapter(store,http,"qianyu"),http,"amap",true);
  const jobs=new Jobs(rooms,new AgentOrchestrator(lbs));
  try{
    const [a,b]=await Promise.all([jobs.baselineResult(seeded.jobId),jobs.baselineResult(seeded.jobId)]);
    assert.deepEqual(a,b);
    assert.equal(amapCalls.length,2);
    assert.equal(qCalls.length,0);
    const expectedGrid=members.map(m=>grid(m.anchor!.coord!).coord);
    const midpoint={lon:(expectedGrid[0].lon+expectedGrid[1].lon)/2,lat:(expectedGrid[0].lat+expectedGrid[1].lat)/2};
    assert.deepEqual(amapCalls.map(u=>[u.searchParams.get("origin"),u.searchParams.get("destination")]),[
      [`${expectedGrid[0].lon.toFixed(6)},${expectedGrid[0].lat.toFixed(6)}`,`${midpoint.lon.toFixed(6)},${midpoint.lat.toFixed(6)}`],
      [`${expectedGrid[1].lon.toFixed(6)},${expectedGrid[1].lat.toFixed(6)}`,`${midpoint.lon.toFixed(6)},${midpoint.lat.toFixed(6)}`],
    ]);
    assert.equal(a.midpoint.members.every(m=>m.status==="ok"&&m.rawMinutes===10),true);
    assert.equal(a.chosen.candidateId,"cand_0");
    assert.equal(a.minTotal?.candidateId,"cand_1");
    assert.deepEqual((await jobs.baselineResult(seeded.jobId)).midpoint.coord,a.midpoint.coord);
    assert.equal(amapCalls.length,2);
    assert.equal(store.one("SELECT baseline_json FROM compute_results WHERE job_id=?",seeded.jobId).baseline_json!==null,true);
  }finally{store.db.close();}
});

test("hexie routes start at the midpoint and ordinary Amap failures cannot trigger the enabled paid fallback",async()=>{
  const store=new Store(":memory:",1000,0),rooms=new Rooms(store);
  const members=[member("m1",point(116.4,39.9),"transit"),member("m2",point(116.5,39.91),"driving")];
  const {jobId}=await seedJob(store,rooms,members,"hexie");
  const calls:URL[]=[];
  const http:HttpFetch=async input=>{
    const url=new URL(String(input));calls.push(url);
    return url.pathname.includes("transit")?Response.json({status:"1",route:{transits:[]}}):Response.json({status:"0"});
  };
  const lbs=new AmapLbsAdapter(store,new QianyuAdapter(store,http,"mock"),http,"mock",true);
  try{
    const data=await new Jobs(rooms,new AgentOrchestrator(lbs)).baselineResult(jobId);
    assert.deepEqual(calls.map(u=>u.hostname),["restapi.amap.com","restapi.amap.com"]);
    assert.deepEqual(calls.map(u=>u.searchParams.get("origin")),Array(2).fill(location(data.midpoint.coord!)));
    assert.deepEqual(calls.map(u=>u.searchParams.get("destination")),members.map(m=>location(grid(m.anchor!.coord!).coord)));
    assert.equal(calls[0].searchParams.get("date"),"2026-12-07");assert.equal(calls[0].searchParams.get("time"),"10:00");
    assert.deepEqual(data.midpoint.members.map(m=>m.status),["noRoute","unknown"]);
    assert.deepEqual([data.midpoint.maxRawMinutes,data.midpoint.rawRangeMinutes,data.midpoint.totalMinutes],[null,null,null]);
    assert.equal(store.usage("job","baseline:"+jobId,"lbs"),2);assert.equal(store.one("SELECT count(*) n FROM qianyu_ledger").n,0);
  }finally{store.db.close();}
});

test("baseline retries unknown routes with an independent capped budget",async()=>{
  const store=new Store(":memory:",0,0),rooms=new Rooms(store);
  const members=[member("m1",point(116,40),"transit"),member("m2",point(116.5,40),"driving")];
  const {jobId}=await seedJob(store,rooms,members);
  store.run("INSERT INTO quota_usage VALUES('job',?,'lbs',64)",jobId);
  const key="baseline:"+jobId,calls:string[]=[];
  const http:HttpFetch=async input=>{
    const u=new URL(String(input));calls.push(u.pathname);
    if(u.pathname.includes("transit"))return Response.json({status:"1",route:{transits:[]}});
    const duration=calls.filter(p=>p.includes("driving")).length===1?"?":"600";
    return Response.json({status:"1",route:{paths:[{duration,distance:"10"}]}});
  };
  const jobs=new Jobs(rooms,new AgentOrchestrator(new AmapLbsAdapter(store,new QianyuAdapter(store,http,""),http,"test",true)));
  try{
    const first=await jobs.baselineResult(jobId);
    assert.deepEqual(first.midpoint.members.map(m=>m.status),["noRoute","unknown"]);
    assert.equal(jobs.baseline(jobId),undefined);
    // Simulate an archive written by the previous version.
    store.run("UPDATE compute_results SET baseline_json=? WHERE job_id=?",JSON.stringify(first),jobId);
    const [second,concurrent]=await Promise.all([jobs.baselineResult(jobId),jobs.baselineResult(jobId)]);
    assert.deepEqual(second,concurrent);
    assert.deepEqual(second.midpoint.members.map(m=>m.status),["noRoute","ok"]);
    assert.deepEqual(jobs.baseline(jobId),second);
    assert.equal(calls.length,3);assert.equal(store.usage("job",jobId,"lbs"),64);assert.equal(store.usage("job",key,"lbs"),3);
    const budget={key,remaining:1};
    await store.physical("lbs",budget,async()=>{});
    await assert.rejects(store.physical("lbs",budget,async()=>assert.fail()),{code:"QUOTA_EXHAUSTED"});
    assert.equal(store.quota().providers.lbs.monthUsed,4);
  }finally{store.db.close();}
});

test('profile rerank updates the cached midpoint comparison and the care winner without new routes',async()=>{
  const store=new Store(':memory:',0,0),rooms=new Rooms(store);
  let requests=0;
  const http=async()=>{requests++;return Response.json({status:'1',route:{paths:[{duration:120,distance:40}]}});};
  try{
    const members=[member('m1',point(116,40),'walking'),member('m2',point(116.1,40),'walking')];
    members[0].preferences.care='elder';
    const {jobId}=await seedJob(store,rooms,members),jobs=new Jobs(rooms,new AgentOrchestrator(new AmapLbsAdapter(store,new QianyuAdapter(store,http,''),http,'mock')));
    const r=jobs.result(jobId),original=C.careAt(r.candidates[0],members);
    r.careComparison={withCare:original,withoutCare:original,changedWinner:false,otherMembersDeltaMinutes:0};
    store.run('UPDATE compute_results SET result_json=? WHERE job_id=?',JSON.stringify(r),jobId);
    assert.equal((await jobs.baselineResult(jobId)).chosen.candidateId,'cand_0');
    const before=requests;
    const profiles=r.candidates.map((c,i)=>({provider:'qianyu',candidateId:c.candidateId,radius:500,startTime:'20261101',endTime:'20261130',observedAt:new Date().toISOString(),profile:{count:i?1000000:10}}));
    store.run('UPDATE compute_results SET qianyu_profiles_json=? WHERE job_id=?',JSON.stringify(profiles),jobId);
    const updated=C.ResultSchema.parse(jobs.result(jobId));
    assert.equal(updated.candidates[0].candidateId,'cand_1');assert.equal(updated.careComparison?.withCare?.candidateId,'cand_1');
    assert.equal(updated.careComparison?.otherMembersDeltaMinutes,-10);
    assert.equal((await jobs.baselineResult(jobId)).chosen.candidateId,'cand_1');assert.equal(requests,before);
  }finally{store.db.close();}
});

test("official isochrone old payloads remain parseable",()=>{
  assert.doesNotThrow(()=>C.OfficialIsochronesSchema.parse({
    provider:"qianyu",geometryCrs:"GCJ-02",
    individual:[{memberId:"m1",area:null,minutes:30,travelMode:"transit"}],
    intersection:null,observedAt:"2026-12-07T10:00:00+08:00",
  }));
});

test("baseline considers the archived off-list minimum; older results identify the smaller comparison pool",async()=>{
  const s=new Store(":memory:",0,0),rooms=new Rooms(s);
  try{
    const members=[member("m1",point(116,40),"walking"),member("m2",point(116.1,40),"walking")];
    const {jobId}=await seedJob(s,rooms,members);
    const http=async()=>Response.json({status:"1",route:{paths:[{duration:120,distance:40}]}});
    const jobs=new Jobs(rooms,new AgentOrchestrator(new AmapLbsAdapter(s,new QianyuAdapter(s,http,""),http,"mock")));
    assert.equal((await jobs.baselineResult(jobId)).minTotalScope,"displayed");
    const r=jobs.result(jobId),min={candidateId:"off-list",name:"第三片区",maxRawMinutes:12,rawRangeMinutes:4,totalMinutes:20};
    r.audit!.minTotal=min;s.run("UPDATE compute_results SET result_json=?,baseline_json=NULL WHERE job_id=?",JSON.stringify(r),jobId);
    const b=await jobs.baselineResult(jobId);assert.deepEqual(b.minTotal,min);assert.equal(b.minTotalScope,"allFeasible");
  }finally{s.db.close();}
});

test("official isochrone terminal failures are exposed separately from pending members",async()=>{
  const store=new Store(":memory:",1000,0);
  const http:HttpFetch=async(input,init)=>{
    const url=new URL(String(input)),path=url.pathname;
    if(path.endsWith("/task/submit/isochrone"))return Response.json({code:0,data:{taskId:"failed",taskType:"ISOCHRONE_TASK"}});
    if(path.endsWith("/task/status"))return Response.json({code:0,data:{status:3,phase:"FAIL"}});
    throw Error(`unexpected ${path} ${String(init?.body)}`);
  };
  const q=new QianyuAdapter(store,http,"mock"),rooms=new Rooms(store);
  const members=[member("m1",point(116.4,39.9),"transit"),member("m2",point(116.5,39.9),"transit")];
  const seeded=await seedJob(store,rooms,members);
  const jobs=new Jobs(rooms,new AgentOrchestrator(new AmapLbsAdapter(store,q,http,"amap",false)));
  try{
    const out=await jobs.enrich(seeded.jobId,"qianyu-isochrone") as C.OfficialIsochrones;
    assert.deepEqual(out.failedMemberIds,["m1","m2"]);
    assert.equal(out.scope?.state,"unknown");assert.equal(out.scope?.complete,false);
    assert.equal(out.pendingMemberIds,undefined);
    assert.equal(out.intersection,null);
    assert.equal(store.one("SELECT count(*) n FROM qianyu_ledger WHERE action='reserve'").n,2);
    assert.equal(store.credits().reserved,0);
  }finally{store.db.close();}
});
