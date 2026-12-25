import {test} from "node:test";
import assert from "node:assert/strict";
import {setTimeout as sleep} from "node:timers/promises";
import * as C from "@hedian/contracts";
import {buildApp} from "../src/server.ts";
import {shopBudget} from "../src/assistant.ts";
import {findFairMeetingPoint,playground,playgroundTools} from '../src/mcp.ts';
import type {HttpFetch} from "../src/qianyu.ts";

function fixture(broken=false,careRanking=false,foreignVenueCity=false){
  const calls:string[]=[];
  let careCandidateRouteCalls=0;
  const http:HttpFetch=async(input,init)=>{
    const url=new URL(String(input)),path=url.pathname;
    calls.push(path);
    if(path==='/v3/geocode/geo')return Response.json({status:'1',geocodes:[{location:url.searchParams.get('address')==='公共站甲'?'116.4,39.9':'116.43,39.94',city:'北京市',district:'朝阳区',adcode:'110105'}]});
    if(path.includes("/qianyu/")){
      assert.equal(new Headers(init?.headers).get("key"),"mock");
      const body=init?.body?JSON.parse(String(init.body)).request:null;
      if(broken)return Response.json({code:1001});
      if(path.includes("/submit/")){
        const iso=path.endsWith("isochrone");
        if(iso){assert.equal(body.calculateMethod,2);assert.equal(body.excludeWater,true);assert.ok([2,3,5,6].includes(body.transportModeCode));}
        else {assert.deepEqual(body.profileKeys,["sex","age","occupation"]);assert.equal(body.area.radius,500);}
        return Response.json({code:0,data:{taskId:iso?"i":"p",taskType:iso?"ISOCHRONE_TASK":"PROFILE_SQL_TASK"}});
      }
      if(path.endsWith("/status"))return Response.json({code:0,data:{status:2}});
      if(path.endsWith("/result"))return Response.json({code:0,data:{result:url.searchParams.get("taskId")==="i"?{polygon:"116,39;117,39;117,40;116,40"}:{count:24,sex:{},age:{},occupation:{}}}});
      assert.ok(body.lineList[0].pointInfoList.every((p:any)=>p.poiId));
      return Response.json({code:0,data:{schemaUrl:"amapuri://workInAmap/createWithToken?polymericId=mcp_test&from=MCP",qrCodeUrl:"https://a.amap.com/qr",lineList:body.lineList}});
    }
    if(path==='/v3/place/text'&&url.searchParams.get('keywords')==='保留原店')return Response.json({status:'1',pois:[{name:'保留原店',id:'ORIGINAL',location:'116.48,39.97',cityname:'北京市',type:'公园',adcode:'110105'}]});
    if(path.includes("/place/"))return Response.json(broken?{status:"0"}:{status:"1",pois:careRanking?[
      {name:"示范购物中心甲",id:"B000CARE1",location:"116.400000,39.970000",type:"购物中心",typecode:"060101",adcode:"110105"},
      {name:"示范购物中心乙",id:"B000CARE2",location:"116.420000,39.970000",type:"购物中心",typecode:"060101",adcode:"110105"}
    ]:[{name:"示例公园",id:"B000TEST",location:"116.4,39.97",type:"公园",cityname:foreignVenueCity?"天津市":"北京市",adcode:"110105"}]});
    if(path.includes("/weather/"))return Response.json({status:"0"});
    if(path.includes("/distance"))return Response.json({status:"1",results:[{origin_id:"1",duration:"1200",status:"1"}]});
    if(path.includes("/regeo"))return Response.json({status:"1",regeocode:{addressComponent:{city:"北京市",adcode:"110105",district:"朝阳区"}}});
    if(path.includes("/direction/")){
      const origin=url.searchParams.get("origin")!,destination=url.searchParams.get("destination")!;
      const pts=origin+";"+destination,steps=[{polyline:pts}];
      const candidateIndex=careRanking&&path.includes("transit")?["116.400000,39.970000","116.420000,39.970000"].indexOf(destination):-1;
      if(candidateIndex>=0)careCandidateRouteCalls++;
      const elder=origin.startsWith("116.350");
      const duration=destination.startsWith('116.480000,39.970000')?600:candidateIndex<0?1200:candidateIndex===0?(elder?600:720):(elder?1800:1920);
      const egress=candidateIndex===0?720:candidateIndex===1?240:60;
      const route={duration:String(duration),distance:"2400",steps,segments:[
        {walking:{duration:"60",steps},bus:{buslines:[{polyline:pts}]}},
        {walking:{duration:"60",steps},bus:{buslines:[{polyline:pts}]}},
        {walking:{duration:String(egress),steps}}
      ]};
      return Response.json({status:"1",route:{paths:[route],transits:[route]},data:{paths:[route]}});
    }
    if(url.hostname==="restapi.amap.com"||url.hostname==="vdata.amap.com")return Response.json({status:"1"});
    throw Error("Unavailable");
  };
  return {http,calls,get careCandidateRouteCalls(){return careCandidateRouteCalls;}};
}
async function rig(broken=false,foreignVenueCity=false){
  const f=fixture(broken,false,foreignVenueCity),{app,store}=await buildApp({dbPath:":memory:",cap:8000,http:f.http,spacing:0,webKey:"mock",qianyuKey:"mock"});
  const base=await app.listen({host:"127.0.0.1",port:0})+"/api/v1";
  const api=async(path:string,method="GET",body?:unknown,cookie="",extra:Record<string,string>={})=>{
    const response=await fetch(base+path,{method,headers:{cookie,...(body!==undefined?{"content-type":"application/json"}:{}),...extra},body:body!==undefined?JSON.stringify(body):undefined});
    return {status:response.status,data:await response.json() as any,cookie:response.headers.getSetCookie().map(v=>v.split(";")[0]).join("; "),set:response.headers.getSetCookie().join(";")};
  };
  const submit=async(id:string,cookie:string)=>{
    const b={dateTime:"2026-12-05T12:00:00+08:00",options:{candidateLimit:1}};
    const response=await api(`/rooms/${id}/spatial-computations`,"POST",b,cookie,{"idempotency-key":"compute"});
    assert.equal(response.status,202);
    const replay=await api(`/rooms/${id}/spatial-computations`,"POST",b,cookie,{"idempotency-key":"compute"});
    assert.equal(replay.data.jobId,response.data.jobId);
    const idJob=C.JobSchema.parse(response.data).jobId;
    for(let i=0;i<300;i++){
      const {data}=await api("/spatial-computations/"+idJob,"GET",undefined,cookie);
      if(!["queued","running"].includes(data.status))return C.ResultSchema.parse(data);
      await sleep(5);
    }throw Error("job timeout");
  };
  return {app,store,api,submit,base,...f};
}
test('Friday evening meetup created Monday leaves room for travel and rejects impossible expiry',async t=>{
  const {app,api}=await rig();t.after(()=>app.close());
  const now=Date.parse('2026-12-21T18:51:00+08:00');
  assert.equal(C.meetupHours('2026-12-25T19:00:00+08:00',now),101);
  const after=(hours:number)=>new Date(Date.now()+hours*3600000).toISOString();
  const body={title:'周五晚聚餐',mode:'heju',creator:{displayName:'房主'},departureAt:after(96)};
  const created=await api('/rooms','POST',body);
  assert.equal(created.status,201);
  assert.ok(Date.parse(created.data.room.expiresAt)>=Date.parse(body.departureAt)+4*3600000);
  assert.equal((await api('/rooms','POST',{...body,departureAt:after(165)})).status,422);
  assert.equal((await api('/rooms','POST',{...body,settings:{allowReveal:true,requireVote:true,maxMembers:3,expiresInHours:72}})).status,422);
});

test('a multi-member draft creates one complete room or rolls back the whole room',async t=>{
  const {app,api,store}=await rig();t.after(()=>app.close());
  const body={title:'一起出发',mode:'hexie',creator:{displayName:'房主'},initialMembers:[{displayName:'小王'},{displayName:'小李'}]};
  const count=()=>store.one('SELECT count(*) AS n FROM rooms').n;
  const sameCity=await api('/rooms','POST',{title:'同城区码',mode:'heju',
    creator:{displayName:'房主',anchor:{label:'站点',coord:{lon:116.4,lat:39.9,crs:'GCJ-02'},city:'北京',adcode:'110105'}},
    initialMembers:[{displayName:'成员',anchor:{label:'站点',coord:{lon:116.42,lat:39.91,crs:'GCJ-02'},city:'北京市',adcode:'110101'}}]});
  assert.equal(sameCity.status,201);
  const before=count();
  assert.equal((await api('/rooms','POST',body)).status,409);
  assert.equal(count(),before);
  const crossCity={title:'跨城初始成员',mode:'heju',creator:{displayName:'房主',anchor:{label:'站点',coord:{lon:116.4,lat:39.9,crs:'GCJ-02'},city:'武汉',adcode:'420100'}},
    initialMembers:[{displayName:'异城',anchor:{label:'站点',coord:{lon:117.2,lat:39.1,crs:'GCJ-02'},city:'武汉市',adcode:'420100'}},{displayName:'另一城',anchor:{label:'站点',coord:{lon:121.4,lat:31.2,crs:'GCJ-02'},city:'上海市',adcode:'310100'}}]};
  assert.equal((await api('/rooms','POST',crossCity)).status,422);
  assert.equal(count(),before);
  const created=await api('/rooms','POST',{...body,mode:'heju'});
  const snap=(await api('/rooms/'+created.data.room.roomId,'GET',undefined,created.cookie)).data;
  assert.equal(snap.room.version,created.data.room.version);
  assert.equal(snap.members.length,3);
  assert.equal(snap.managedSeats.length,2);
});

test('shared bike and Friday stay consistent across rule and conflicting model results',()=>{
  const text='北京，周五晚上七点，我从国贸坐地铁，小王从望京地铁站骑共享单车，小李从中关村开车';
  for(let i=0;i<5;i++){
    const draft=C.parseDraft(text,Date.parse('2026-12-21T18:51:00+08:00'));
    const model={...draft,dateTime:'2026-02-31T15:00',feedback:['未提及具体日期，dateTime 已留空，请补充','请确认小王的出行方式'],rows:draft.rows.map(r=>({...r,travelMode:'transit'}))};
    for(const d of [draft,C.mergeModelDraft(text,draft,model)!]){
      assert.equal(d.dateTime,'2026-12-25T19:00');
      assert.deepEqual(d.rows[1],{name:'小王',address:'望京地铁站',travelMode:'bicycling'});
      assert.deepEqual(d.feedback,[]);
    }
  }
});

test('a private seat invitation is single use, blocks premature decisions and transfers control without adding members',async t=>{
  const {app,api,submit,store}=await rig();t.after(()=>app.close());
  const anchor={label:'车站',coord:{lon:116.4,lat:39.9,crs:'GCJ-02'},city:'北京市',adcode:'110101'};
  const created=await api('/rooms','POST',{title:'茶局',mode:'heju',creator:{displayName:'房主',anchor},settings:{allowReveal:true,requireVote:true,maxMembers:2,expiresInHours:48}});
  const id=created.data.room.roomId,path='/rooms/'+id,owner=created.cookie;
  const added=await api(path+'/members','POST',{displayName:'阿陈',anchor,revealLevel:'grid'},owner);
  const mid=added.data.member.memberId,memberPath=path+'/members/'+mid,invite=memberPath+'/invitation';
  const issue=async()=>C.SeatInvitationSchema.parse((await api(invite,'POST',undefined,owner)).data);
  const claim=(token:string,cookie='')=>api(path+'/claim','POST',{token},cookie);
  const snapshot=async()=>C.RoomSnapshotSchema.parse((await api(path,'GET',undefined,owner)).data);
  const result=await submit(id,owner);
  const first=await issue();
  assert.equal((await api(invite,'DELETE',undefined,owner)).status,200);
  assert.equal((await claim(first.token)).status,410);
  const expired=await issue();
  store.run('UPDATE seat_invitations SET expires_at=? WHERE member_id=?',new Date(0).toISOString(),mid);
  assert.equal((await claim(expired.token)).status,410);
  const stale=await issue(),live=await issue();
  assert.equal((await claim(stale.token)).status,410);
  assert.equal((await claim(created.data.shareToken)).status,410);
  assert.equal((await claim(live.token,owner)).status,409);
  const preview=(await api(path+'/claim/preview','POST',{token:live.token})).data;
  assert.deepEqual(Object.keys(preview).sort(),['displayName','expiresAt','revealLevel','travelMode']);
  const before=await snapshot();
  assert.deepEqual(before.managedSeats,[mid]);assert.equal(before.pendingSeats?.[mid],live.expiresAt);
  assert.ok(!JSON.stringify(before).includes(live.token));
  const decision={jobId:result.jobId,candidateId:result.candidates[0].candidateId,version:before.room.version,meetAt:new Date(Date.now()+3600000).toISOString()};
  assert.equal((await api(path+'/decision','POST',{...decision,meetAt:result.audit!.dateTime},owner)).data.error.code,'INVALID_TIME');
  assert.equal((await api(path+'/decision','POST',decision,owner)).data.error.code,'SEAT_PENDING');
  const claims=await Promise.all([claim(live.token),claim(live.token)]);
  assert.deepEqual(claims.map(result=>result.status).sort(),[200,410]);
  const guest=claims.find(result=>result.status===200)!;
  assert.equal(guest.data.member.memberId,mid);
  assert.equal((await claim(live.token)).status,410);
  assert.equal((await api(invite,'POST',undefined,owner)).status,409);
  const after=await snapshot();assert.deepEqual(after.managedSeats,[]);assert.equal(after.members.length,2);
  assert.equal(after.needsRecompute,false);assert.ok(!after.agreement?.editable.includes(mid));
  assert.equal((await api(memberPath,'PATCH',{displayName:'新名字'},owner)).status,403);
  assert.equal((await api(memberPath,'PATCH',{displayName:'新名字'},guest.cookie)).status,200);
  const transfer=async()=>C.SeatInvitationSchema.parse((await api(invite,'POST',undefined,guest.cookie)).data);
  const cancelled=await transfer();
  assert.equal((await api(invite,'DELETE',undefined,guest.cookie)).status,200);
  assert.equal((await claim(cancelled.token)).status,410);
  const move=await transfer(),next=await claim(move.token);
  assert.equal(next.status,200);
  assert.equal((await api(path,'GET',undefined,next.cookie)).data.selfMemberId,mid);
  assert.equal((await api(path,'GET',undefined,guest.cookie)).status,401);
  assert.equal((await claim(move.token)).status,410);
  assert.equal((await snapshot()).members.length,2);
});

test('an expired private seat invitation no longer blocks a final decision',async t=>{
  const {app,api,submit,store}=await rig();t.after(()=>app.close());
  const anchor={label:'车站',coord:{lon:116.4,lat:39.9,crs:'GCJ-02'},city:'北京市',adcode:'110101'};
  const created=await api('/rooms','POST',{title:'过期邀请',mode:'heju',creator:{displayName:'房主',anchor},settings:{allowReveal:true,requireVote:true,maxMembers:2,expiresInHours:48}});
  const id=created.data.room.roomId,path='/rooms/'+id,owner=created.cookie;
  const added=await api(path+'/members','POST',{displayName:'成员',anchor,revealLevel:'grid'},owner);
  const mid=added.data.member.memberId;
  const invite=await api(path+'/members/'+mid+'/invitation','POST',undefined,owner);
  assert.equal(invite.status,200);
  store.run('UPDATE seat_invitations SET expires_at=? WHERE member_id=?',new Date(0).toISOString(),mid);
  const result=await submit(id,owner);
  const snapshot=C.RoomSnapshotSchema.parse((await api(path,'GET',undefined,owner)).data);
  assert.deepEqual(snapshot.pendingSeats??{}, {});
  const decision={jobId:result.jobId,candidateId:result.candidates[0].candidateId,version:snapshot.room.version,meetAt:new Date(Date.now()+3600000).toISOString()};
  assert.equal((await api(path+'/decision','POST',decision,owner)).status,200);
});

test('custom MCP resolves public stations, filters detours and discloses no origins or invitations',async t=>{
  const {app,base}=await rig();t.after(()=>app.close());
  const http:typeof fetch=(url,init)=>fetch(base+new URL(String(url)).pathname.slice('/api/v1'.length),init);
  const custom={city:'北京市',originalName:'保留原店',members:['公共站甲','公共站乙'].map(station=>({station,mode:'transit' as const,maxMinutes:60,maxExtraMinutes:8}))};
  const run=await findFairMeetingPoint({custom},http);
  const text=run.content[0].text;
  assert.doesNotMatch(text,/公共站甲|公共站乙|shareToken|cookie|hd_room_/);
  const data=JSON.parse(text);
  assert.equal(data.original,'保留原店',text);assert.equal(data.excludedByLimits,1);
  assert.deepEqual(data.candidates.map((c:{name:string})=>c.name),['保留原店']);
  const example=playgroundTools[1];
  const rpc=playground({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:example.name,arguments:example.example}});
  assert.ok('result' in rpc&&rpc.result&&'content' in rpc.result);
  const comparison=JSON.parse(rpc.result.content[0].text);
  assert.deepEqual(comparison.rejected,[{name:'调用方输入试算·个人绕行超限',member:2,reason:'detour',overSeconds:12}]);
  assert.equal(comparison.candidates.filter((candidate:any)=>candidate.paretoFront).length,1);
});

test('money extraction cannot interpret travel allowances as prices',()=>{
  assert.equal(shopBudget('每人最多10分钟'),null);
  assert.deepEqual(shopBudget('每人最多 10 分钟，人均80元'),{min:0,max:80});
});

test('Chengdu individual limits cannot be offset by another rider saving time',()=>{
  const members=(seconds:number[])=>seconds.map((s,i)=>({memberId:String(i),rawMinutes:s/60}));
  const original={candidateId:'o',members:members([3568,2900,1072]),eligible:true};
  const other={candidateId:'b',members:members([2865,3466,1804])};
  const r={audit:{original},candidates:[other,original]} as unknown as C.Result;
  const trial=(n:number,group=10)=>C.checkLimits(r,other.members,{group,limits:{0:n,1:n,2:n}});
  assert.deepEqual(trial(12),{excess:[{memberId:'2',seconds:12}],groupOver:0,ok:false});
  assert.ok(trial(13).ok);assert.equal(trial(13,9).groupOver,55);
  assert.equal(C.compareTrips(r,r.candidates[0]),'值得协商');
  assert.equal(C.compareTrips(r,r.candidates[1]),'保留原店');
  assert.equal(C.compareTrips(r,{...r.candidates[0],members:members([3567,2899,1071]) as C.Leg[]}),'全员省时');
  assert.equal(C.checkLimits(r,[],{group:null,limits:{0:0}}).ok,false);
});

test('group agreement enforces member ownership, concurrent edits, votes and final selection',async t=>{
  const {app,api,store}=await rig();t.after(()=>app.close());
  const anchor={label:'车站',coord:{lon:116.4,lat:39.9,crs:'GCJ-02'},city:'北京市',adcode:'110101'};
  const created=await api('/rooms','POST',{title:'协商',mode:'heju',creator:{displayName:'房主',anchor}});
  const path='/rooms/'+created.data.room.roomId,owner=created.cookie;
  const guest=await api(path+'/join','POST',{shareToken:created.data.shareToken,displayName:'独立',anchor});
  const memberId=guest.data.member.memberId;
  await api('/geo/venues','POST',{city:'北京市',keywords:'保留原店'});
  const submit=async()=>{
    const {data}=await api(path+'/spatial-computations','POST',{dateTime:new Date().toISOString(),originalPoiId:'ORIGINAL'},owner);
    for(let n=0;n<100;n++){
      const job=await api('/spatial-computations/'+data.jobId,'GET',undefined,owner);
      if(job.data.candidates)return C.ResultSchema.parse(job.data);
      await sleep(10);
    }throw Error('timeout');
  };
  const job=await submit(),jobId=job.jobId,candidateId=job.candidates.find(h=>h.candidateId!==job.audit!.original!.candidateId)!.candidateId;
  const snap=async()=>C.RoomSnapshotSchema.parse((await api(path,'GET',undefined,owner)).data);
  const version=(await snap()).room.version;
  const edit={jobId,revision:0,changes:[{memberId,minutes:0}]};
  const vote={jobId,candidateId,memberId,rank:1};
  assert.equal((await api(path+'/votes','POST',vote,guest.cookie)).status,200);
  assert.equal((await api(path+'/agreement','PATCH',edit,owner)).status,403);
  assert.equal((await api(path+'/agreement','PATCH',{...edit,group:0},guest.cookie)).status,403);
  assert.equal((await api(path+'/agreement','PATCH',{...edit,changes:[...edit.changes,...edit.changes]},guest.cookie)).status,422);
  const saved=await api(path+'/agreement','PATCH',edit,guest.cookie);
  assert.equal(saved.status,200);
  assert.equal(saved.data.allowedCandidateIds.includes(candidateId),false);
  assert.equal((await api(path+'/agreement','PATCH',edit,guest.cookie)).status,409);
  const updated=await snap();assert.equal(updated.room.version,version);assert.deepEqual(updated.votes,[]);
  assert.equal(updated.agreement?.limits[memberId],undefined);assert.ok(!updated.agreement?.editable.includes(memberId));
  const personal=C.RoomSnapshotSchema.parse((await api(path,'GET',undefined,guest.cookie)).data);
  assert.equal(personal.agreement?.limits[memberId],0);
  assert.deepEqual(updated.agreement?.allowedCandidateIds,saved.data.allowedCandidateIds);
  const preview=await api(path+'/agreement/preview','POST',{jobId,revision:1,changes:[],group:100},owner);
  assert.equal(preview.data.allowedCandidateIds.includes(candidateId),false);
  assert.equal((await api(path+'/votes','POST',{...vote,revision:1},guest.cookie)).status,422);
  const choice={jobId,candidateId,version,meetAt:new Date(Date.now()+7200000).toISOString()};
  assert.equal((await api(path+'/decision','POST',choice,owner)).status,409);
  assert.equal((await api(path+'/decision','POST',{...choice,revision:1},owner)).status,422);
  const groupEdit=await api(path+'/agreement','PATCH',{jobId,revision:1,changes:[],group:12},owner);
  assert.equal(groupEdit.status,200);
  assert.deepEqual(groupEdit.data.limits,{});
  assert.equal(groupEdit.data.allowedCandidateIds.includes(candidateId),false);
  const rerun=await submit();assert.equal((await snap()).agreement?.group,12);
  assert.equal((await api(path+'/agreement','PATCH',{...edit,revision:2},guest.cookie)).status,409);
  const fresh=await snap();
  const finalChoice={...choice,version:fresh.room.version,revision:2,candidateId:rerun.audit!.original!.candidateId,jobId:rerun.jobId};
  const raced=await Promise.all([
    api(path+'/votes','POST',{jobId:rerun.jobId,candidateId:finalChoice.candidateId,memberId,rank:1,revision:2},guest.cookie),
    api(path+'/decision','POST',finalChoice,owner),
  ]);
  assert.equal(raced[1].status,200);
  assert.ok([200,409].includes(raced[0].status));
  const voteRow=store.one('SELECT created_at FROM room_votes WHERE job_id=? AND member_id=?',rerun.jobId,memberId);
  if(voteRow)assert.ok(Date.parse(voteRow.created_at)<=Date.parse(raced[1].data.confirmedAt));
  assert.equal((await api(path+'/agreement','PATCH',{...edit,revision:2,jobId:rerun.jobId},guest.cookie)).status,409);
});

test('owner cannot confirm an increased journey until each affected member consents at the current revision',async t=>{
  const {app,api,store}=await rig();t.after(()=>app.close());
  const anchor={label:'车站',coord:{lon:116.4,lat:39.9,crs:'GCJ-02'},city:'北京市',adcode:'110101'};
  const created=await api('/rooms','POST',{title:'本人许可',mode:'heju',creator:{displayName:'房主',anchor}});
  const path='/rooms/'+created.data.room.roomId,owner=created.cookie;
  const guest=await api(path+'/join','POST',{shareToken:created.data.shareToken,displayName:'独立成员',anchor});
  await api('/geo/venues','POST',{city:'北京市',keywords:'保留原店'});
  const started=await api(path+'/spatial-computations','POST',{dateTime:new Date().toISOString(),originalPoiId:'ORIGINAL'},owner);
  let result:C.Result|undefined;
  for(let i=0;i<120;i++){
    const job=await api('/spatial-computations/'+started.data.jobId,'GET',undefined,owner);
    if(job.data.candidates){result=C.ResultSchema.parse(job.data);break;}
    await sleep(10);
  }
  assert.ok(result);
  const jobId=result.jobId,original=result.audit!.original!,candidate=result.candidates.find(h=>h.candidateId!==original.candidateId)!;
  assert.ok(candidate);
  const guestLeg=candidate.members.find(m=>m.memberId===guest.data.member.memberId)!;
  const before=original.members.find(m=>m.memberId===guest.data.member.memberId)!.rawMinutes!;
  guestLeg.rawMinutes=before+5;candidate.maxRawMinutes=Math.max(...candidate.members.map(m=>m.rawMinutes));
  const row=store.one('SELECT result_json FROM compute_results WHERE job_id=?',jobId);
  store.run('UPDATE compute_results SET result_json=? WHERE job_id=?',JSON.stringify(result),jobId);
  const snapshot=()=>api(path,'GET',undefined,owner);
  const version=(await snapshot()).data.room.version;
  const request={jobId,candidateId:candidate.candidateId,version,meetAt:new Date(Date.now()+7200000).toISOString(),revision:0};
  const consent={jobId,candidateId:candidate.candidateId,revision:0};
  const originalGuest=original.members.find(m=>m.memberId===guest.data.member.memberId)!;
  originalGuest.rawMinutes=null;store.run('UPDATE compute_results SET result_json=? WHERE job_id=?',JSON.stringify(result),jobId);
  assert.equal((await api(path+'/decision','POST',request,owner)).data.error.code,'REFERENCE_INCOMPLETE');
  originalGuest.rawMinutes=before;store.run('UPDATE compute_results SET result_json=? WHERE job_id=?',JSON.stringify(result),jobId);
  const readback=C.RoomSnapshotSchema.parse((await snapshot()).data);
  assert.equal(readback.decisionConsents?.find(c=>c.candidateId===candidate.candidateId)?.required,1);
  const consentFor=async(cookie:string)=>C.RoomSnapshotSchema.parse((await api(path,'GET',undefined,cookie)).data).decisionConsents!.find(c=>c.candidateId===candidate.candidateId)!;
  assert.equal((await consentFor(owner)).ownRequired,false);
  assert.equal((await consentFor(guest.cookie)).ownRequired,true);
  assert.equal((await api(path+'/proposal','POST',consent,guest.cookie)).status,403);
  assert.equal((await api(path+'/proposal','POST',consent,owner)).status,200);
  assert.equal((await api(path,'GET',undefined,guest.cookie)).data.proposalId,consent.candidateId);
  assert.equal((await api(path+'/decision','POST',request,owner)).data.error.code,'CONSENT_PENDING');
  assert.equal((await api(path+'/decision-consent','POST',{...consent,choice:'accept'},owner)).data.error.code,'CONSENT_NOT_REQUIRED');
  const declined=await api(path+'/decision-consent','POST',{...consent,choice:'decline'},guest.cookie);
  assert.equal(declined.status,200);
  C.EmptySchema.parse(declined.data);
  assert.equal((await consentFor(guest.cookie)).ownChoice,'decline');
  assert.equal((await consentFor(owner)).ownChoice,null);
  assert.equal((await api(path+'/decision','POST',request,owner)).data.error.code,'CONSENT_DECLINED');
  assert.equal((await api(path+'/decision-consent','POST',{...consent,choice:'withdraw'},guest.cookie)).status,200);
  assert.equal((await consentFor(guest.cookie)).ownChoice,null);
  assert.equal((await api(path+'/decision','POST',request,owner)).data.error.code,'CONSENT_PENDING');
  assert.equal((await api(path+'/decision-consent','POST',{...consent,choice:'accept'},guest.cookie)).status,200);
  const consentEvent=store.one("SELECT event_type FROM sse_events WHERE stream_id=? AND event_type='room.consent_changed' ORDER BY seq DESC",created.data.room.roomId);
  assert.equal(consentEvent.event_type,'room.consent_changed');
  const updated=C.RoomSnapshotSchema.parse((await snapshot()).data);
  assert.equal(updated.decisionConsents?.find(c=>c.candidateId===candidate.candidateId)?.accepted,1);
  assert.equal((await api(path+'/agreement','PATCH',{jobId,revision:0,changes:[],group:20},owner)).status,200);
  const afterEdit=C.RoomSnapshotSchema.parse((await snapshot()).data);
  assert.equal(afterEdit.agreement?.revision,1);
  assert.equal(afterEdit.proposalId,undefined);
  assert.equal((await api(path+'/proposal','POST',consent,owner)).status,409);
  assert.equal(afterEdit.decisionConsents?.find(c=>c.candidateId===candidate.candidateId)?.accepted,0);
  assert.equal((await consentFor(guest.cookie)).ownChoice,null);
  assert.equal((await api(path+'/decision-consent','POST',{...consent,choice:'accept'},guest.cookie)).data.error.code,'STALE_CONSENT');
  assert.equal((await api(path+'/decision','POST',{...request,revision:1},owner)).data.error.code,'CONSENT_PENDING');
  assert.equal((await api(path+'/decision-consent','POST',{...consent,revision:1,choice:'accept'},guest.cookie)).status,200);
  const latest=C.RoomSnapshotSchema.parse((await snapshot()).data);
  assert.equal((await api(path+'/decision','POST',{...request,revision:1,version:latest.room.version},owner)).status,200);
  assert.equal((await api(path+'/decision-consent','POST',{...consent,revision:1,choice:'withdraw'},guest.cookie)).data.error.code,'STALE_CONSENT');
  assert.ok(row.result_json);
});

test('a route-checked AI shop enters a fresh full comparison without replacing the original venue',async t=>{
  const {app,api}=await rig();t.after(()=>app.close());
  const anchor={label:'车站',coord:{lon:116.4,lat:39.97,crs:'GCJ-02'},city:'北京市',adcode:'110101'};
  const created=await api('/rooms','POST',{title:'AI 门店复核',mode:'heju',creator:{displayName:'房主',anchor}});
  const path='/rooms/'+created.data.room.roomId,owner=created.cookie;
  await api(path+'/join','POST',{shareToken:created.data.shareToken,displayName:'成员',anchor});
  await api('/geo/venues','POST',{city:'北京市',keywords:'保留原店'});
  const payload={dateTime:'2026-12-05T12:00:00+08:00',options:{candidateLimit:1}};
  const first=await api(path+'/spatial-computations','POST',payload,owner);
  assert.equal(first.status,202);
  let initial:C.Result|undefined;
  for(let i=0;i<160;i++){
    const job=await api('/spatial-computations/'+first.data.jobId,'GET',undefined,owner);
    if(job.data.candidates){initial=C.ResultSchema.parse(job.data);break;}
    await sleep(10);
  }
  assert.ok(initial);
  const found=await api('/spatial-computations/'+initial.jobId+'/assistant','POST',{candidateId:initial.candidates[0].candidateId,prompt:'找一个公园'},owner);
  const suggestions=C.AssistantResultSchema.parse(found.data);
  assert.equal(found.status,200);
  assert.equal(suggestions.items.length,1,JSON.stringify(suggestions));
  const added=suggestions.items[0];
  const nextPayload={...payload,originalPoiId:'ORIGINAL',additionalPoiIds:[added.poiId]};
  const duplicate=await api(path+'/spatial-computations','POST',{...nextPayload,additionalPoiIds:[added.poiId,added.poiId]},owner);
  assert.equal(duplicate.status,422);
  const started=await api(path+'/spatial-computations','POST',nextPayload,owner);
  assert.equal(started.status,202);
  let result:C.Result|undefined;
  for(let i=0;i<160;i++){
    const job=await api('/spatial-computations/'+started.data.jobId,'GET',undefined,owner);
    if(job.data.candidates){result=C.ResultSchema.parse(job.data);break;}
    await sleep(10);
  }
  assert.ok(result);
  assert.equal(result.audit?.original?.place.poiId,'ORIGINAL');
  assert.equal(result.audit?.fullComparison,true);
  const shop=result.candidates.find(candidate=>candidate.center.poiId===added.poiId);
  assert.ok(shop,'the exact AI-found POI is recalculated as a selectable candidate');
  assert.equal(shop.selectionSource,'assistant');
  assert.ok(shop.members.length===2&&shop.members.every(leg=>leg.rawMinutes>0));
  assert.ok(result.audit?.checkedCandidates?.some(candidate=>candidate.candidateId===shop.candidateId));
});

test('AI shop suggestions discard POIs from another city',async t=>{
  const {app,api}=await rig(false,true);t.after(()=>app.close());
  const anchor={label:'车站',coord:{lon:116.4,lat:39.97,crs:'GCJ-02'},city:'北京市',adcode:'110101'};
  const created=await api('/rooms','POST',{title:'跨城门店过滤',mode:'heju',creator:{displayName:'房主',anchor}});
  const path='/rooms/'+created.data.room.roomId,owner=created.cookie;
  await api(path+'/join','POST',{shareToken:created.data.shareToken,displayName:'成员',anchor});
  const started=await api(path+'/spatial-computations','POST',{dateTime:'2026-12-05T12:00:00+08:00',options:{candidateLimit:1}},owner);
  let result:C.Result|undefined;
  for(let i=0;i<160;i++){
    const job=await api('/spatial-computations/'+started.data.jobId,'GET',undefined,owner);
    if(job.data.candidates){result=C.ResultSchema.parse(job.data);break;}
    await sleep(10);
  }
  assert.ok(result);
  const found=await api('/spatial-computations/'+result.jobId+'/assistant','POST',{candidateId:result.candidates[0].candidateId,prompt:'找一个公园'},owner);
  assert.equal(C.AssistantResultSchema.parse(found.data).items.length,0);
});

test('compound changes are atomic, preserve unrelated fields and reject ambiguous targets',async t=>{
  const {app,api}=await rig();t.after(()=>app.close());
  const create=await api('/rooms','POST',{title:'测试',mode:'heju',creator:{displayName:'小林'}});
  const path='/rooms/'+create.data.room.roomId,owner=create.cookie;
  await api(path+'/members','POST',{displayName:'小周',travelMode:'driving'},owner);
  await api(path+'/join','POST',{displayName:'阿陈',shareToken:create.data.shareToken});
  const run=(text:string)=>api(path+'/command','POST',{text,model:false},owner);
  assert.equal((await run('小周改成骑车，阿陈改为开车')).status,403);
  assert.equal((await run('小周改为骑车，小周改为开车')).status,422);
  assert.equal((await api(path,'GET',undefined,owner)).data.members[1].travelMode,'driving');
  const action=await run('小周改成坐地铁，小林带老人，小周最多65分钟，改成室内且少换乘');
  assert.equal(action.status,200);assert.equal(action.data.durationMinutes,undefined);
  const [a,b,c]=(await api(path,'GET',undefined,owner)).data.members;
  assert.equal(a.preferences.care,'elder');assert.equal(b.travelMode,'transit');assert.equal(b.maxMinutes,65);
  assert.equal(b.preferences.indoorRequired,true);assert.equal(c.preferences.indoorRequired,undefined);
});

test('draft keeps individual budgets, venue and mode changes separate',()=>{
  const text='成都，明天 18:30 出发。小林从龙泉驿站乘地铁，最多 79 分钟。小周从犀浦站开车，最多 79 分钟。阿陈从春熙路站骑车，最多 62 分钟。我们想喝茶，群里提议尚东茶楼。';
  const draft=C.parseDraft(text);
  assert.deepEqual(draft.rows.map(m=>[m.address,m.travelMode,m.maxMinutes]),[['龙泉驿站','transit',79],['犀浦站','driving',79],['春熙路站','bicycling',62]]);
  assert.equal(C.proposedVenue(text),'尚东茶楼');
  assert.equal(C.travelChange('小周改成坐地铁，其他人不变')?.travelMode,'transit');
  assert.equal(C.travelChange('小林和小周都想坐地铁'),null);
  assert.deepEqual(shopBudget('人均百元左右评分高的餐厅'),{min:80,max:120});
  assert.deepEqual(shopBudget('人均不超过85元'),{min:0,max:85});
  assert.equal(shopBudget('想吃川菜'),null);
});

test('extra travel allowance uses all members before rounding and retains the original',()=>{
  const hub=(id:string,seconds:number)=>({candidateId:id,members:[{rawMinutes:60},{rawMinutes:seconds/60}]});
  const r={audit:{original:{candidateId:'original'}},candidates:[hub('fair',3189),hub('original',2929),hub('faster',2800)]} as C.Result;
  assert.deepEqual(C.withinAllowance(r,4).map(h=>h.candidateId),['original','faster']);
  assert.equal(C.withinAllowance(r,5)[0].candidateId,'fair');
  delete r.audit!.original;
  assert.equal(C.withinAllowance(r,0)[0].candidateId,'faster');
});

test('original POI, owner confirmation, navigation, voluntary feedback and invalidation stay scoped to a job',async()=>{
  const {app,api,store}=await rig();
  try{
    const anchor={label:'公共车站',coord:{lon:116.4,lat:39.9,crs:'GCJ-02'},city:'北京市',adcode:'110101'};
    const create=await api('/rooms','POST',{title:'测试',mode:'heju',creator:{displayName:'甲',anchor}});
    const {room,shareToken}=create.data,path='/rooms/'+room.roomId,cookie=create.cookie;
    const guest=await api(path+'/join','POST',{shareToken,displayName:'乙',anchor,revealLevel:'hidden'});
    await api(path+'/members','POST',{displayName:'小王',anchor,travelMode:'driving',maxMinutes:50},cookie);
    const search=await api('/geo/venues','POST',{city:'北京市',keywords:'保留原店'});
    assert.equal(search.data[0].poiId,'ORIGINAL');
    const compute=async()=>{
      const response=await api(path+'/spatial-computations','POST',{dateTime:new Date(Date.now()-7200000).toISOString(),originalPoiId:'ORIGINAL',options:{candidateLimit:1}},cookie);
      assert.equal(response.status,202);
      for(let i=0;i<150;i++){
        const job=await api('/spatial-computations/'+response.data.jobId,'GET',undefined,cookie);
        if(job.data.candidates)return C.ResultSchema.parse(job.data);
        await sleep(10);
      }
      throw Error('result timeout');
    };
    const result=await compute(),original=result.audit!.original!;
    assert.equal(original.place.poiId,'ORIGINAL');assert.equal(original.members.length,3);
    assert.equal(result.candidates.length,2);assert.ok(result.candidates.some(h=>h.candidateId===original.candidateId));
    const version=(await api(path,'GET',undefined,cookie)).data.room.version;
    const request={version,jobId:result.jobId,candidateId:original.candidateId,meetAt:new Date(Date.now()-3600000).toISOString()};
    assert.equal((await api(path+'/decision','POST',request,guest.cookie)).status,403);
    assert.equal((await api(path+'/decision','POST',{...request,version:version-1},cookie)).status,409);
    assert.equal((await api(path+'/decision','POST',{...request,candidateId:'invalid'},cookie)).status,422);
    const confirmed=C.DecisionSchema.parse((await api(path+'/decision','POST',request,cookie)).data);
    assert.equal((await api(path+'/decision','POST',request,cookie)).status,409);
    const event={jobId:confirmed.jobId,candidateId:confirmed.candidateId,confirmedAt:confirmed.confirmedAt};
    assert.equal((await api(path+'/navigation','POST',event,guest.cookie)).status,200);
    assert.equal((await api(path+'/navigation','POST',event,guest.cookie)).status,200);
    assert.equal(store.one('SELECT count(*) n FROM meetup_navigation').n,1);
    assert.equal(store.one('SELECT feedback_json FROM meetup_decisions').feedback_json,null);
    assert.equal((await api(path+'/feedback','POST',{...event,outcome:'chosen'},guest.cookie)).status,403);
    assert.equal((await api(path+'/feedback','POST',{...event,outcome:'other',reason:'price'},cookie)).status,200);
    const shared=C.RoomSnapshotSchema.parse((await api(path,'GET',undefined,guest.cookie)).data);
    assert.deepEqual(shared.decision,confirmed);assert.equal(shared.feedback,undefined);
    assert.equal((await api(path+'/command','POST',{text:'乙改成骑车'},cookie)).status,403);
    assert.equal((await api(path+'/command','POST',{text:'小王改成坐地铁，其他人不变'},cookie)).status,200);
    const changed=C.RoomSnapshotSchema.parse((await api(path,'GET',undefined,cookie)).data);
    assert.equal(changed.decision,null);assert.ok(changed.needsRecompute);assert.equal(changed.members[2].travelMode,'transit');assert.equal(changed.members[2].maxMinutes,50);
    assert.equal((await api(path+'/feedback','POST',{...event,outcome:'chosen'},cookie)).status,409);
    await api(path+'/members/'+changed.members[2].memberId,'PATCH',{maxMinutes:1},cookie);
    const blocked=await compute();assert.equal(blocked.audit?.original?.eligible,false);assert.equal(blocked.audit?.original?.members[2].overLimit,true);
    assert.equal(blocked.candidates.length,0);
    const option=C.timeAlternatives(blocked)[0];assert.equal(option.changes.length,1);
    assert.equal(option.changes[0].memberId,changed.members[2].memberId);
    assert.equal((await api(path+'/adjust-time','POST',{jobId:blocked.jobId,candidateId:option.candidateId},cookie)).status,200);
    const next=(await api(path,'GET',undefined,cookie)).data;
    assert.deepEqual(next.members.map((m:C.Member)=>m.maxMinutes),[null,null,option.changes[0].maxMinutes]);
    assert.equal((await api(path+'/adjust-time','POST',{jobId:blocked.jobId,candidateId:option.candidateId},cookie)).status,409);
  }finally{await app.close();}
});

test("room sessions, privacy projection, quick-add, votes, SSE replay and sanitized clone",async()=>{
  const {app,api,submit,base}=await rig();
  try{
    const create=await api("/rooms","POST",{title:"同城测试",mode:"heju",creator:{displayName:"甲"}});
    assert.equal(create.status,201);assert.match(create.set,/HttpOnly/i);assert.doesNotMatch(create.set,/;\s*Secure/i);
    const {room,shareToken,member}=C.SessionSchema.parse(create.data),path="/rooms/"+room.roomId,cookie=create.cookie;
    assert.equal((await api(path)).status,401);
    const anchor={label:"private input 123",coord:{lon:116.4,lat:39.9,crs:"GCJ-02"},city:"北京市",district:"东城区",adcode:"110101"};
    assert.equal((await api(`${path}/members/${member.memberId}`,"PATCH",{anchor,revealLevel:"hidden"},cookie)).status,200);
    const guest=await api(path+"/join","POST",{shareToken,displayName:"乙",anchor:{...anchor,coord:{...anchor.coord,lon:116.5}},revealLevel:"hidden"});
    assert.equal(guest.status,201);
    assert.equal((await api(path,"GET",undefined,guest.cookie)).data.members[0].anchor,null);
    assert.equal((await api(`${path}/members/${guest.data.member.memberId}`,"PATCH",{maxMinutes:80},cookie)).status,403);
    assert.equal((await api(path+"/members","POST",{displayName:"丙"},guest.cookie)).status,403);
    const quick=await api(path+"/members","POST",{displayName:"丙",anchor},cookie);
    const quickId=quick.data.member.memberId;
    assert.equal((await api(`${path}/members/${quickId}`,"PATCH",{maxMinutes:80},cookie)).status,200);
    assert.equal((await api(`${path}/members/${quickId}`,"DELETE",undefined,cookie)).status,200);
    assert.equal((await api(path+"/members","POST",{displayName:"丙"},cookie,{origin:"http://invalid.example"})).status,403);
    assert.equal((await api(`${path}/members/${member.memberId}`,"DELETE",undefined,cookie)).status,422);
    const result=await submit(room.roomId,cookie),hub=result.candidates[0],job="/spatial-computations/"+result.jobId;
    assert.equal(result.status,"completed");assert.ok(hub.members[0].route.polyline);assert.equal(hub.members[1].route.polyline,null);
    const vote={memberId:member.memberId,candidateId:hub.candidateId,jobId:result.jobId,rank:1};
    C.VoteResponseSchema.parse((await api(path+"/votes","POST",vote,cookie)).data);
    assert.equal((await api(job+"/baseline")).status,401);
    const comparison=C.BaselineComparisonSchema.parse((await api(job+"/baseline","GET",undefined,guest.cookie)).data);
    assert.equal(comparison.chosen.candidateId,hub.candidateId);
    assert.equal(comparison.midpoint.coord,null);assert.equal(comparison.midpoint.offsetMetersToTop1,null);
    assert.equal(comparison.midpoint.totalMinutes,40);
    const stream=await fetch(base+job+"/events",{headers:{cookie:guest.cookie,"last-event-id":"2"}}),text=await stream.text();
    const events=text.split("\n").filter(s=>s.startsWith("data: ")).map(s=>C.EventSchema.parse(JSON.parse(s.slice(6))));
    assert.equal(events[0].seq,3);assert.equal(events.at(-1)?.event,"compute.final");
    assert.ok(events.every((e,i)=>e.seq===i+3));
    assert.ok(!text.includes("private input 123"));
    const gid=guest.data.member.memberId;
    const reveal=await api(`${path}/members/${gid}`,"PATCH",{revealLevel:"grid"},guest.cookie);
    const shared=(await api(job,"GET",undefined,cookie)).data;
    assert.equal(shared.permissionVersion,reveal.data.version);
    assert.ok(shared.candidates[0].members.find((m:any)=>m.memberId===gid).route.polyline);
    const hidden=await api(`${path}/members/${gid}`,"PATCH",{revealLevel:"district"},guest.cookie);
    const hiddenResult=(await api(job,"GET",undefined,cookie)).data;
    assert.equal(hiddenResult.permissionVersion,hidden.data.version);assert.ok(shared.permissionVersion<hiddenResult.permissionVersion);
    const clipped=hiddenResult.candidates[0].members.find((m:any)=>m.memberId===gid);
    assert.equal(clipped.route.polyline,null);assert.equal(clipped.navigationDeeplink,null);
    assert.equal(hiddenResult.coverage.intersection,null);assert.ok(hiddenResult.coverage.individual.every((m:any)=>m.memberId!==gid));
    assert.ok((await api(job,"GET",undefined,guest.cookie)).data.candidates[0].members.find((m:any)=>m.memberId===gid).route.polyline);
    const command=await api(path+"/command","POST",{model:false,text:"改成室内且少换乘，微行程180分钟"},cookie);
    assert.equal(command.status,200);assert.equal(command.data.durationMinutes,180);
    const participants=(await api(path,"GET",undefined,cookie)).data.members;
    assert.equal(participants[0].preferences.indoorRequired,true);assert.equal(participants[1].preferences.indoorRequired,undefined);
    assert.equal((await api(path+"/votes","POST",vote,guest.cookie)).status,403);
    assert.equal((await api(path+"/votes","POST",vote,cookie)).status,409);
    const body={jobId:result.jobId,title:"周末",tags:["park"],visibility:"public"};
    const pub=await api("/plaza/cards","POST",body,cookie,{"idempotency-key":"pub"});
    assert.equal(pub.status,201);const card=C.PublishedSchema.parse(pub.data).card;
    assert.ok(!JSON.stringify(card).includes("gridKey"));assert.equal((await api("/plaza/cards","POST",{...body,title:"different"},cookie,{"idempotency-key":"pub"})).status,409);
    const clone=await api(`/plaza/cards/${card.cardId}/clone`,"POST",{displayName:"丁",replaceAnchors:[{...anchor,travelMode:"walking"}]});
    assert.equal(clone.status,201);assert.equal(C.ClonedSchema.parse(clone.data).room.room.status,"collecting");
    assert.equal(C.PlazaPageSchema.parse((await api("/plaza/cards?category=park")).data).items[0].cloneCount,1);
    await api(`${path}/members/${gid}`,"PATCH",{revealLevel:"grid"},guest.cookie);
    const removal=await api(`${path}/members/${gid}`,"DELETE",undefined,cookie);
    const after=(await api(job,"GET",undefined,cookie)).data;
    assert.equal(after.permissionVersion,removal.data.version);assert.equal((await api(job,"GET",undefined,guest.cookie)).status,401);
    assert.equal(after.candidates[0].members.find((m:any)=>m.memberId===gid).route.polyline,null);
    assert.equal(after.coverage.intersection,null);
  }finally{await app.close();}
});

test("place suggestions validate parameters, cache upstream responses, and discard entries without coordinates",async()=>{
  let calls=0;
  const {app,store}=await buildApp({dbPath:":memory:",spacing:0,recoverJobs:false,webKey:"server-only-key",http:async input=>{
    const url=new URL(String(input));assert.equal(url.pathname,"/v3/assistant/inputtips");
    assert.equal(url.searchParams.get("key"),"server-only-key");calls++;
    assert.equal(url.searchParams.get("keywords"),"有 坐标");
    return Response.json({status:"1",tips:[
      {name:"有坐标",address:"路 1 号",district:"朝阳区",location:"116.4,39.9",adcode:"110105"},
      {name:"无坐标",address:"",district:"",location:"",adcode:""}
    ]});
  }});
  try{
    assert.equal((await app.inject("/api/v1/places/suggest?q=")).statusCode,422);
    assert.equal((await app.inject("/api/v1/places/suggest?q=%E7%94%B2")).statusCode,422);
    assert.equal((await app.inject("/api/v1/places/suggest?q="+encodeURIComponent("甲".repeat(81)))).statusCode,422);
    const first=await app.inject("/api/v1/places/suggest?q="+encodeURIComponent(" 有   坐标 ")+"&city=北京");
    const second=await app.inject("/api/v1/places/suggest?q="+encodeURIComponent("有 坐标")+"&city=北京");
    assert.equal(first.statusCode,200);assert.equal(calls,1);
    assert.deepEqual(first.json().items.map((item:any)=>item.name),["有坐标"]);
    assert.deepEqual(second.json(),first.json());
    assert.equal(store.usage("month",new Date().toISOString().slice(0,7),"inputtips"),1);
    assert.equal(store.usage("month",new Date().toISOString().slice(0,7),"basicSearch"),0);
    assert.equal(store.one("SELECT updated_at_ms FROM rate_buckets WHERE bucket_key='global'"),undefined);
    const quota=C.QuotaSchema.parse((await app.inject("/api/v1/health/quota")).json());
    assert.equal(quota.providers.inputtips?.monthUsed,1);
  }finally{await app.close();}
});
test("place suggestions use the dedicated per-IP rate tier",async()=>{
  const {app}=await buildApp({dbPath:":memory:",spacing:0,recoverJobs:false,webKey:"mock",http:async()=>Response.json({status:"1",tips:[]})});
  try{
    let response;
    for(let i=0;i<31;i++)response=await app.inject(`/api/v1/places/suggest?q=${String(i).padStart(2,"0")}`);
    assert.equal(response?.statusCode,429);
  }finally{await app.close();}
});
test("showcase launch, verified enrichment envelopes, persistent result attachments and cache deduplication",async()=>{
  const {app,api,submit,calls,store}=await rig();
  try{
    assert.equal(C.PresetsSchema.parse((await api("/presets")).data).items.length,7);
    assert.deepEqual(C.PresetsSchema.parse((await api("/presets")).data).items.map(p=>p.presetId).slice(0,5),["beijing","shanghai","hangzhou","chengdu","shenzhen"]);
    assert.equal(C.PlazaPageSchema.parse((await api("/plaza/cards")).data).items.filter(c=>c.showcase).length,7);
    C.MapConfigSchema.parse((await api("/config/map")).data);C.HealthSchema.parse((await api("/health")).data);
    const launch=await api("/presets/beijing/launch","POST",{});
    const {room}=C.SessionSchema.parse(launch.data),cookie=launch.cookie,result=await submit(room.roomId,cookie),base="/spatial-computations/"+result.jobId;
    assert.equal(store.credits().consumed,0);
    const body={candidateId:result.candidates[0].candidateId};
    const baseline=C.BaselineComparisonSchema.parse((await api(base+"/baseline","GET",undefined,cookie)).data);
    assert.ok(baseline.midpoint.coord);assert.equal(baseline.midpoint.members.length,4);
    const iso=await api(base+"/qianyu-isochrone","POST",{},cookie);
    assert.equal(C.OfficialIsochronesSchema.parse(iso.data).individual.length,3);
    assert.equal(iso.data.scope.complete,false);assert.equal(iso.data.scope.state,"subset");assert.equal(iso.data.scope.targetMemberIds.length,4);assert.equal(iso.data.scope.coveredMemberIds.length,3);
    for(let i=0;i<2;i++){
      C.ProfileSchema.parse((await api(base+"/qianyu-profile","POST",body,cookie)).data);
      C.PersonalMapSchema.parse((await api(base+"/personal-map","POST",body,cookie)).data);
    }
    const enriched=C.ResultSchema.parse((await api(base,"GET",undefined,cookie)).data);
    assert.ok(enriched.qianyuIsochrones?.intersection);assert.equal(enriched.qianyuProfiles.length,1);assert.equal(enriched.personalMaps.length,1);
    assert.equal(calls.filter(c=>c.endsWith("personal-map")).length,1);assert.equal(store.credits().consumed,1251);
    const second=await api("/presets/beijing/launch","POST",{});
    const reused=await submit(second.data.room.roomId,second.cookie);
    assert.equal(reused.personalMaps.length,1);
    assert.equal(reused.qianyuProfiles.length,1);
    assert.equal(reused.candidates[0].score.vibrancy,Math.log10(24)/6);
    assert.ok(reused.weights.vibrancy>0);
    assert.equal(reused.qianyuIsochrones?.individual.length,3);
    assert.equal(store.credits().consumed,1251);
    C.QuotaSchema.parse((await api("/health/quota")).data);
  }finally{await app.close();}
});
test("care comparison filters a baseline winner with no extra candidate-route calls and old payloads still parse",async()=>{
  const f=fixture(false,true),{app,store}=await buildApp({dbPath:":memory:",cap:0,http:f.http,spacing:0,webKey:"mock"});
  const base=await app.listen({host:"127.0.0.1",port:0})+"/api/v1";
  const api=async(path:string,method="GET",body?:unknown,cookie="")=>{
    const response=await fetch(base+path,{method,headers:{cookie,...(body!==undefined?{"content-type":"application/json"}:{})},body:body!==undefined?JSON.stringify(body):undefined});
    return {status:response.status,data:await response.json() as any,cookie:response.headers.getSetCookie().map(v=>v.split(";")[0]).join("; ")};
  };
  const submit=async(roomId:string,cookie:string)=>{
    const accepted=await api(`/rooms/${roomId}/spatial-computations`,"POST",{dateTime:"2026-12-09T18:30:00+08:00",weatherPolicy:"ignore",options:{candidateLimit:1,includeIsochrones:false,includeDeeplinks:false}},cookie);
    const id=C.JobSchema.parse(accepted.data).jobId;
    for(let i=0;i<300;i++){
      const response=await api(`/spatial-computations/${id}`,"GET",undefined,cookie);
      if(!["queued","running"].includes(response.data.status))return C.ResultSchema.parse(response.data);
      await sleep(5);
    }
    throw Error("care job timeout");
  };
  try{
    const created=await api("/rooms","POST",{title:"关怀对照集成",mode:"heju",creator:{displayName:"长辈",travelMode:"transit",maxMinutes:100,
      preferences:{categories:[],avoid:[],care:"elder"},anchor:{label:"公开站点",coord:{lon:116.3502,lat:39.85,crs:"GCJ-02"},city:"北京市",adcode:"110105"}}});
    const session=C.SessionSchema.parse(created.data),cookie=created.cookie;
    await api(`/rooms/${session.room.roomId}/members`,"POST",{displayName:"成员",travelMode:"transit",maxMinutes:100,
      preferences:{categories:[],avoid:[]},anchor:{label:"公开站点",coord:{lon:116.3602,lat:39.86,crs:"GCJ-02"},city:"北京市",adcode:"110105"}},cookie);
    const result=await submit(session.room.roomId,cookie);
    assert.equal(result.status,"completed");
    assert.equal(result.careComparison?.changedWinner,true);
    assert.equal(result.careComparison?.withoutCare?.name,"示范购物中心甲");
    assert.equal(result.careComparison?.withCare?.name,"示范购物中心乙");
    assert.equal(result.careComparison?.withCare?.careMembers[0].candidateSideWalkingMinutes,4);
    assert.equal(result.careComparison?.withoutCare?.careMembers[0].candidateSideWalkingMinutes,12);
    assert.equal(result.careComparison?.withCare?.careMembers[0].planIndex,0);
    assert.equal(result.careComparison?.withCare?.careMembers[0].planCount,1);
    assert.equal(result.careComparison?.otherMembersDeltaMinutes,20);
    assert.equal(result.diagnostics.find(d=>d.reason==="careLimit")?.detail?.includes("出站步行 12.0 分钟（关怀上限 8 分钟）"),true);
    assert.equal(result.audit?.checkedCandidates?.length,result.audit?.checked);
    assert.ok(result.audit?.checkedCandidates?.some(candidate=>candidate.name==="示范购物中心甲"&&candidate.status==="infeasible"&&candidate.plainStatus==="displayed"));
    assert.ok(result.audit?.checkedCandidates?.some(candidate=>candidate.name==="示范购物中心乙"&&candidate.status==="displayed"&&candidate.careStatus==="displayed"));
    const transitAudit=result.audit?.interfaces?.["/v3/direction/transit/integrated"];
    assert.equal(transitAudit?.sent,f.calls.filter(path=>path==="/v3/direction/transit/integrated").length);
    assert.equal(f.careCandidateRouteCalls,4,"two candidates x two members; comparison reuses these routes");
    assert.equal(result.audit?.qianyu?.creditsConsumed,0);assert.equal(store.credits().consumed,0);
    const ordinaryCreated=await api("/rooms","POST",{title:"普通排序兼容",mode:"heju",creator:{displayName:"长辈",travelMode:"transit",maxMinutes:100,
      preferences:{categories:[],avoid:[]},anchor:{label:"公开站点",coord:{lon:116.3502,lat:39.85,crs:"GCJ-02"},city:"北京市",adcode:"110105"}}});
    const ordinarySession=C.SessionSchema.parse(ordinaryCreated.data),ordinaryCookie=ordinaryCreated.cookie;
    await api(`/rooms/${ordinarySession.room.roomId}/members`,"POST",{displayName:"成员",travelMode:"transit",maxMinutes:100,
      preferences:{categories:[],avoid:[]},anchor:{label:"公开站点",coord:{lon:116.3602,lat:39.86,crs:"GCJ-02"},city:"北京市",adcode:"110105"}},ordinaryCookie);
    const ordinary=await submit(ordinarySession.room.roomId,ordinaryCookie);
    assert.equal(ordinary.candidates[0]?.center.name,result.careComparison?.withoutCare?.name);
    assert.equal(ordinary.candidates[0]?.members.reduce((sum,leg)=>sum+leg.rawMinutes,0),result.careComparison?.withoutCare?.totalMinutes);
    assert.equal(ordinary.careComparison,null);
    assert.equal(f.careCandidateRouteCalls,6,"ordinary routing keeps its original cache path and may reuse seed checks");
    const old=structuredClone(result) as any;delete old.careComparison;
    for(const candidate of old.candidates)for(const leg of candidate.members)delete leg.route.candidateSideWalkingMinutes;
    assert.doesNotThrow(()=>C.ResultSchema.parse(old));
  }finally{await app.close();}
});
test("HTTP playground runs both local tools without external calls or credits",async()=>{
  const {app,store}=await buildApp({dbPath:":memory:",cap:0,http:async()=>{throw Error("unexpected upstream");}});
  try{
    for(const [name,args,expected] of [
      ["draft_meetup",{text:"周五18点望京地铁、西二旗驾车、国贸地铁聚餐"},"西二旗"],
      ["compare_routes",{members:[{mode:"walking",maxMinutes:30},{mode:"driving",maxMinutes:60}],places:[{name:"示范餐厅",legs:Array(2).fill({minutes:21,walkingMinutes:2,transfers:0})}]},"示范餐厅"]
    ] as const){
      const res=await app.inject({method:"POST",url:"/api/v1/mcp/playground",payload:{jsonrpc:"2.0",id:7,method:"tools/call",params:{name,arguments:args}}});
      assert.equal(res.statusCode,200);assert.equal(res.json().id,7);assert.ok(res.json().result.content[0].text.includes(expected));
    }
    assert.equal(store.credits().consumed,0);
  }finally{await app.close();}
});
test("security proxy fixes upstream origin, overwrites jscode and keeps the secret out of public config",async()=>{
  const previous=process.env.AMAP_JS_SECURITY_CODE;
  process.env.AMAP_JS_SECURITY_CODE="fixture-security-code";
  const calls:URL[]=[];
  const {app}=await buildApp({dbPath:":memory:",http:async input=>{calls.push(new URL(String(input)));return new Response("tile");}});
  try{
    for(const path of ["/v4/map/styles","/v3/test","/v5/test","/vdata/tile"]){
      const r=await app.inject("/_AMapService"+path+"?jscode=wrong");
      assert.equal(r.body,"tile");const target=calls.at(-1)!;
      assert.equal(target.hostname,path.startsWith("/vdata")?"vdata.amap.com":"restapi.amap.com");
      assert.equal(target.searchParams.get("jscode"),"fixture-security-code");
    }
    assert.equal((await app.inject("/_AMapService/nope")).statusCode,404);
    assert.ok(!(await app.inject("/api/v1/config/map")).body.includes("fixture-security-code"));
  }finally{
    if(previous===undefined)delete process.env.AMAP_JS_SECURITY_CODE;else process.env.AMAP_JS_SECURITY_CODE=previous;
    await app.close();
  }
});
test("unavailable residential evidence returns insufficient data without fabricating an area",async()=>{
  const {app,api,submit,store}=await rig(true);
  const oldBase=process.env.LLM_BASE_URL,oldKey=process.env.LLM_API_KEY;
  try{
    process.env.LLM_BASE_URL="http://llm.invalid";process.env.LLM_API_KEY="mock";
    const launch=await api("/presets/shenzhen/launch","POST",{}),cookie=launch.cookie,result=await submit(launch.data.room.roomId,cookie);
    assert.equal(result.mode,"hexie");assert.equal(result.scoreConfidence,"reduced");assert.equal(result.dataStatus.poiEnrichment,"unavailable");assert.equal(result.weights.weather,0);assert.equal(result.weights.vibrancy,0);assert.deepEqual(result.candidates,[]);
    const path="/spatial-computations/"+result.jobId;
    assert.equal((await api(path,"GET",undefined,cookie)).data.status,"insufficientData");assert.equal(store.credits().reserved,0);
  }finally{
    if(oldBase===undefined)delete process.env.LLM_BASE_URL;else process.env.LLM_BASE_URL=oldBase;
    if(oldKey===undefined)delete process.env.LLM_API_KEY;else process.env.LLM_API_KEY=oldKey;
    await app.close();
  }
});
test("one hard constraint from any member excludes an otherwise routable candidate before ranking",async()=>{
  const {app,api,submit}=await rig();
  try{
    const launch=await api("/presets/beijing/launch","POST",{}),{room,member}=C.SessionSchema.parse(launch.data);
    const path=`/rooms/${room.roomId}/members/${member.memberId}`;
    assert.equal((await api(path,"PATCH",{hardMaxMinutes:12},launch.cookie)).status,200);
    const over=await submit(room.roomId,launch.cookie);
    assert.equal(over.status,"noFeasible");assert.equal(over.candidates.length,0);
    assert.ok(over.diagnostics.some(d=>d.memberId===member.memberId&&d.reason==="overLimit"&&d.overByMinutes===8));
    const again=await api("/presets/beijing/launch","POST",{}),second=C.SessionSchema.parse(again.data);
    await api(`/rooms/${second.room.roomId}/members/${second.member.memberId}`,"PATCH",{preferences:{categories:[],avoid:[],indoorRequired:true}},again.cookie);
    const outdoor=await submit(second.room.roomId,again.cookie);
    assert.equal(outdoor.candidates.length,0);assert.ok(outdoor.diagnostics.some(d=>d.reason==="excluded"));
  }finally{await app.close();}
});
