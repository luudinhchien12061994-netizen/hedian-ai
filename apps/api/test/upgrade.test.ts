import {test} from "node:test";
import assert from "node:assert/strict";
import {parseDraft,parseRoomCommand,RoomCommandResultSchema} from "@hedian/contracts";
import {grid,itinerary,point} from "@hedian/spatial-core";
import {llmConfigured,modelJson} from "../src/model.ts";
import {AmapLbsAdapter} from "../src/amap.ts";
import {publicPlace,residential,venuePriority} from "../src/engine.ts";
import {profileWindow,QianyuAdapter} from "../src/qianyu.ts";
import {Store} from "../src/store.ts";
import {buildApp} from "../src/server.ts";

test("model requests JSON, retries 400/422 without format and reads fenced nested JSON",async()=>{
  process.env.LLM_BASE_URL="https://model.invalid/v1";process.env.LLM_API_KEY="test";
  assert.ok(llmConfigured());
  for(const status of [400,422]){
    const requests:Record<string,unknown>[]=[];
    const result=await modelJson(async(_,init)=>{
      requests.push(JSON.parse(String(init?.body)));
      return requests.length===1?new Response(null,{status}):Response.json({choices:[{message:{content:'说明\n```json\n{"meta":{"text":"}"},"ok":true}\n```\n结束'}}]});
    },"draft","input");
    assert.deepEqual(result,{meta:{text:"}"},ok:true});assert.equal(requests.length,2);
    assert.deepEqual(requests[0].response_format,{type:"json_object"});assert.ok(!("response_format" in requests[1]));
  }
});
test("timeout returns null after the configured deadline",async t=>{
  process.env.LLM_BASE_URL="https://model.invalid";process.env.LLM_API_KEY="test";
  let timeout:number|undefined;
  t.mock.method(AbortSignal,"timeout",(ms:number)=>{timeout=ms;return AbortSignal.abort(new DOMException("Timeout","TimeoutError"));});
  assert.equal(await modelJson(async(_,init)=>{init!.signal!.throwIfAborted();throw Error();},"",""),null);
  assert.equal(timeout,8000);
});
test("both draft routes auto-fallback silently and identify explicitly requested degradation",async()=>{
  process.env.LLM_BASE_URL="https://model.invalid";process.env.LLM_API_KEY="test";
  let calls=0;
  const {app}=await buildApp({dbPath:":memory:",http:async()=>{calls++;return new Response(null,{status:503});}});
  try{
    for(const path of ["/draft","/drafts/parse"])for(const model of [undefined,true,false]){
      const res=await app.inject({url:"/api/v1"+path,method:"POST",payload:{text:"明晚八点室内咖啡",model}});
      assert.equal(res.statusCode,200);assert.equal(res.json().source,"rules");assert.equal(res.json().feedback.some((s:string)=>s.includes("模型不可用")),model===true);
    }
    assert.equal(calls,4);
  }finally{await app.close();}
});
test("colloquial phrases populate dates, people, mode and preferences",()=>{
  const now=Date.parse("2026-12-04T10:00Z");
  for(const [when,time] of [["明晚7点半","05T19:30"],["今晚八点","04T20:00"],["后天晚上19:30","06T19:30"],["本周六晚八点","05T20:00"],["周日下午三点","06T15:00"]]){
    const d=parseDraft(`${when}，我从望京坐地铁，朋友从西二旗开车，租房通勤，室内咖啡少换乘`,now);
    assert.equal(d.dateTime,`2026-12-${time}`);assert.equal(d.mode,"hexie");
    assert.deepEqual(d.preferences,{categories:["cafe"],avoid:["tooManyTransfers"],indoorRequired:true});
    assert.deepEqual(d.rows.map(r=>[r.name,r.address,r.travelMode]),[["我","望京","transit"],["朋友","西二旗","driving"]]);
  }
  assert.deepEqual(parseDraft("三个人在望京、西二旗、国贸").rows.map(r=>r.address),["望京","西二旗","国贸"]);
  assert.deepEqual(parseDraft("周六晚7点北京望京地铁、西二旗驾车，室内咖啡少换乘").rows.map(r=>r.address),["望京","西二旗"]);
});
test("profile cached at T serves T+5 without submission and retains the observation window",async t=>{
  const day=Date.parse("2026-12-01T16:00Z");
  t.mock.timers.enable({apis:["Date"],now:day});
  const s=new Store(":memory:",500,0);
  try{
    const q=new QianyuAdapter(s,async(input)=>{
      const path=new URL(String(input)).pathname;
      return Response.json({code:0,data:path.endsWith("task/status")?{status:2}:path.endsWith("task/result")?{result:{count:100}}:{taskId:"receipt",taskType:"profile"}});
    },"test");
    const p=point(116,40),first=await q.submitTrafficProfile(p,"one");
    assert.equal(first.startTime,profileWindow(day).startTime);
    t.mock.timers.setTime(day+5*86400000);assert.notEqual(first.endTime,profileWindow().endTime);
    q.http=async()=>assert.fail("cross-day cache miss");
    assert.deepEqual(await q.submitTrafficProfile(p,"two"),first);assert.equal(s.credits().consumed,500);assert.equal(s.credits().reserved,0);
  }finally{s.db.close();}
});
test("legacy profile retains its exact expiry and migrates only for the matching grid",async()=>{
  const s=new Store(":memory:",0,0),p=point(116,40),dates=profileWindow(Date.now()-5*86400000);
  const q=new QianyuAdapter(s,async()=>assert.fail("unexpected provider request"));
  try{
    const old=await s.cached("qianyu-profile",[grid(p).gridKey,500,dates],async()=>({...dates,profile:{count:900},provider:"qianyu",radius:500,observedAt:new Date().toISOString()}));
    const expiry=s.one("SELECT expires_at FROM cache_entries").expires_at;
    assert.equal(q.peekProfile(point(115,40)),undefined);
    assert.deepEqual(await q.submitTrafficProfile(p,"test"),old);
    assert.equal(s.one("SELECT expires_at FROM cache_entries").expires_at,expiry);
    assert.equal(s.credits().consumed,0);
  }finally{s.db.close();}
});
test("Amap quality fields reject empty arrays and bounds; both searches request extensions",async()=>{
  const s=new Store(":memory:",0,0),q=new QianyuAdapter(s);
  const pois=[{id:"a",name:"测试商场",location:"116,40",typecode:"060101",business_area:" 商圈 ",biz_ext:{rating:"4.6",cost:"118"}},
    {id:"b",name:"测试社区",location:"116,40",typecode:[],business_area:[],biz_ext:{rating:[],cost:[]}},
    {id:"c",name:"测试餐厅",location:"116,40",typecode:"x",biz_ext:{rating:6,cost:5001}}];
  try{
    const lbs=new AmapLbsAdapter(s,q,async input=>{assert.equal(new URL(String(input)).searchParams.get("extensions"),"all");return Response.json({status:"1",pois});},"test",false);
    for(const results of [await lbs.searchAround(point(116,40),"060100","test"),await lbs.textSearch("商场","北京","test")]){
      assert.equal(results[0].rating,4.6);assert.equal(results[0].cost,118);assert.equal(results[0].businessArea,"商圈");assert.equal(results[0].typecode,"060101");
      for(const p of results.slice(1))for(const key of ["rating","cost","businessArea","typecode"])assert.ok(!(key in p));
    }
  }finally{s.db.close();}
});
test("venue shortlist rejects noise and puts expressed preferences ahead of quality tiers",()=>{
  const p={coord:point(116,40),category:"food",name:"测试餐厅"};
  for(const name of ["东方饺子王","测试快餐","兰州拉面","某便利店"])assert.ok(!publicPlace({...p,name}));
  for(const name of ["度假村家属楼","某大院住宅","花园配套"])assert.ok(!residential({...p,name,category:"residential"}));
  const mall={...p,category:"shopping",typecode:"060101"};
  assert.ok(venuePriority({...p,rating:4.5},[])>venuePriority(p,[]));
  assert.ok(venuePriority(mall,[])>venuePriority(p,[]));assert.ok(venuePriority(p,["food"])>venuePriority(mall,["food"]));
});

test("room command parser extracts incremental edits but rejects full drafts",()=>{
  const now=Date.parse("2026-12-06T04:00:00Z");
  const preference=parseRoomCommand("改成室内且少换乘，想喝咖啡或逛商场");
  assert.equal(preference.matched,true);
  assert.deepEqual(preference.patchPreferences,{categories:["cafe","shopping"],avoid:["tooManyTransfers"],indoorRequired:true});
  assert.deepEqual(parseRoomCommand("取消室内限制，不要换乘").patchPreferences,{avoid:["transfers"],indoorRequired:false});
  assert.equal(parseRoomCommand("忽略天气").weatherPolicy,"ignore");
  assert.equal(parseRoomCommand("开启天气自适应").weatherPolicy,"adaptive");
  assert.equal(parseRoomCommand("把时间改成明天下午3点半",now).dateTime,"2026-12-07T15:30");
  assert.equal(parseRoomCommand("改到周六晚上7点",now).dateTime,"2026-12-12T19:00");
  assert.equal(parseRoomCommand("微行程2小时").durationMinutes,120);
  assert.equal(parseRoomCommand("玩4小时").durationMinutes,240);
  assert.deepEqual(parseRoomCommand("再加一个朋友从三里屯骑车").addMembers?.[0],{name:"新成员",address:"三里屯",travelMode:"bicycling"});
  assert.equal(parseRoomCommand("加小林从国贸坐地铁").addMembers?.[0]?.name,"小林");
  assert.equal(parseRoomCommand("多加一位从望京开车").addMembers?.[0]?.travelMode,"driving");
  assert.equal(parseRoomCommand("帮我们新建聚会，我从国贸，朋友从三里屯").matched,false);
  assert.equal(parseRoomCommand("随便聊聊").matched,false);
  assert.equal(parseRoomCommand("带上爸妈，少走路").selfCare,"elder");
  assert.equal(parseRoomCommand("带爸妈").selfCare,"elder");
  assert.equal(parseRoomCommand("少走路").selfCare,undefined);
});

test("itinerary retains only distinct categories connected by <=15 minute walks",()=>{
  const start={name:"餐厅",category:"food",coord:point(116,40),poiId:"food"};
  const cafe={name:"咖啡馆",category:"cafe",coord:point(116.001,40),poiId:"cafe"};
  const far={name:"公园",category:"park",coord:point(116.002,40),poiId:"park"};
  const stops=itinerary(start,[cafe,far],180,(a,b)=>a.poiId==="food"&&b.poiId==="cafe"?9:18,["food","cafe","park"]);
  assert.deepEqual(stops.map(s=>[s.name,s.walkFromPreviousMinutes]),[["餐厅",0],["咖啡馆",9]]);
});

test("room command endpoint applies preferences, scheduling fields and geocoded member atomically",async()=>{
  let geoCalls=0;
  const {app,store}=await buildApp({dbPath:":memory:",spacing:0,recoverJobs:false,webKey:"mock",http:async input=>{
    const url=new URL(String(input));
    if(url.pathname==="/v3/geocode/geo"){
      geoCalls++;
      return Response.json({status:"1",geocodes:[{location:"116.4,39.9",formatted_address:"北京市朝阳区",city:"北京市",district:"朝阳区",adcode:"110105"}]});
    }
    throw Error("unexpected request");
  }});
  try{
    const created=await app.inject({method:"POST",url:"/api/v1/rooms",payload:{
      title:"周末",mode:"heju",creator:{displayName:"Owner",preferences:{categories:[],avoid:[],care:"elder"}}
    }});
    const cookie=created.headers["set-cookie"]?.toString().split(";")[0]??"";
    const roomId=created.json().room.roomId;
    const response=await app.inject({method:"POST",url:`/api/v1/rooms/${roomId}/command`,headers:{cookie},payload:{text:"改成室内且少换乘，明天下午3点半，微行程2小时，忽略天气，再加小林从国贸坐地铁"}});
    assert.equal(response.statusCode,200,response.body);
    const result=RoomCommandResultSchema.parse(response.json());
    assert.equal(result.applied,true);assert.equal(result.dateTime!==undefined,true);
    assert.equal(result.durationMinutes,120);assert.equal(result.weatherPolicy,"ignore");
    assert.equal(geoCalls,1);
    const members=store.all("SELECT * FROM room_members WHERE room_id=? ORDER BY rowid",roomId);
    assert.equal(members.length,2);
    assert.deepEqual(JSON.parse(members[0].preferences_json),{categories:[],avoid:["tooManyTransfers"],indoorRequired:true,care:"elder"});
    assert.deepEqual(JSON.parse(members[1].preferences_json),{categories:[],avoid:["tooManyTransfers"],indoorRequired:true});
    assert.equal(members[1].city,"北京市");
    const noSession=await app.inject({method:"POST",url:`/api/v1/rooms/${roomId}/command`,payload:{text:"忽略天气"}});
    assert.equal(noSession.statusCode,401);
    const draft=await app.inject({method:"POST",url:`/api/v1/rooms/${roomId}/command`,headers:{cookie},payload:{text:"帮我们新建聚会，我从国贸，朋友从三里屯"}});
    assert.equal(draft.statusCode,200);assert.equal(draft.json().applied,false);
    const version=result.version;
    const schedule=await app.inject({method:"POST",url:`/api/v1/rooms/${roomId}/command`,headers:{cookie},payload:{text:"忽略天气"}});
    assert.equal(schedule.statusCode,200);assert.ok(schedule.json().version>version);
  }finally{await app.close();}
});

test("room command preserves rule-detected care when controlled model omits selfCare",async()=>{
  const prior={url:process.env.LLM_BASE_URL,key:process.env.LLM_API_KEY,model:process.env.LLM_MODEL};
  process.env.LLM_BASE_URL="https://model.test/v1";process.env.LLM_API_KEY="stub";process.env.LLM_MODEL="test";
  const {app,store}=await buildApp({dbPath:":memory:",spacing:0,recoverJobs:false,http:async input=>{
    assert.equal(new URL(String(input)).hostname,"model.test");
    return Response.json({choices:[{message:{content:JSON.stringify({matched:false,summary:"未识别"})}}]});
  }});
  try{
    const created=await app.inject({method:"POST",url:"/api/v1/rooms",payload:{title:"家庭",mode:"heju",creator:{displayName:"本人"}}});
    const cookie=created.headers["set-cookie"]?.toString().split(";")[0]??"",roomId=created.json().room.roomId;
    const response=await app.inject({method:"POST",url:`/api/v1/rooms/${roomId}/command`,headers:{cookie},payload:{text:"带上爸妈，少走路",model:true}});
    assert.equal(response.statusCode,200,response.body);
    assert.equal(response.json().source,"model",response.body);
    assert.equal(response.json().applied,true,response.body);
    assert.ok(response.json().actions.join(" ").includes("elder"),response.body);
    const self=store.one("SELECT preferences_json FROM room_members WHERE room_id=?",roomId);
    assert.equal(JSON.parse(self.preferences_json).care,"elder");
  }finally{
    await app.close();
    for(const [key,value] of [["LLM_BASE_URL",prior.url],["LLM_API_KEY",prior.key],["LLM_MODEL",prior.model]] as const){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
  }
});
test("model draft parsing retains rule-detected care on matched member rows",async()=>{
  const prior={url:process.env.LLM_BASE_URL,key:process.env.LLM_API_KEY,model:process.env.LLM_MODEL};
  process.env.LLM_BASE_URL="https://model.test/v1";process.env.LLM_API_KEY="stub";process.env.LLM_MODEL="test";
  const {app}=await buildApp({dbPath:":memory:",spacing:0,recoverJobs:false,http:async input=>{
    assert.equal(new URL(String(input)).hostname,"model.test");
    return Response.json({choices:[{message:{content:JSON.stringify({city:"北京市",dateTime:"2026-12-12T18:00",rows:[
      {name:"小林",address:"国贸",travelMode:"transit"},{name:"朋友",address:"三里屯",travelMode:"transit"}
    ],feedback:[],mode:"heju"})}}]});
  }});
  try{
    const response=await app.inject({method:"POST",url:"/api/v1/draft",payload:{model:true,text:"北京 2026-12-12 18点 带老人小林从国贸坐地铁，朋友从三里屯坐地铁"}});
    assert.equal(response.statusCode,200,response.body);
    assert.equal(response.json().rows.find((row:any)=>row.name==="小林")?.care,"elder");
  }finally{
    await app.close();
    for(const [key,value] of [["LLM_BASE_URL",prior.url],["LLM_API_KEY",prior.key],["LLM_MODEL",prior.model]] as const){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
  }
});
test("model draft parsing preserves rule-detected shared and personal trip limits",async()=>{
  const prior={url:process.env.LLM_BASE_URL,key:process.env.LLM_API_KEY,model:process.env.LLM_MODEL};
  process.env.LLM_BASE_URL="https://model.test/v1";process.env.LLM_API_KEY="stub";process.env.LLM_MODEL="test";
  const {app}=await buildApp({dbPath:":memory:",spacing:0,recoverJobs:false,http:async()=>Response.json({choices:[{message:{content:JSON.stringify({
    city:"杭州市",dateTime:"2026-12-16T18:30",rows:[
      {name:"小吴",address:"西湖文化广场",travelMode:"transit",maxMinutes:99},
      {name:"小周",address:"滨江",travelMode:"driving",maxMinutes:88}
    ],feedback:[],mode:"heju"
  })}}]})});
  try{
    const response=await app.inject({method:"POST",url:"/api/v1/draft",payload:{model:true,text:"杭州市，2026-12-16 18:30，每人最多50分钟，小吴最多35分钟。小吴从西湖文化广场坐地铁，小周从滨江开车"}});
    assert.equal(response.statusCode,200,response.body);
    assert.equal(response.json().defaultMaxMinutes,50);
    assert.deepEqual(response.json().rows.map((row:any)=>[row.name,row.maxMinutes]),[["小吴",35],["小周",undefined]]);
  }finally{
    await app.close();
    for(const [key,value] of [["LLM_BASE_URL",prior.url],["LLM_API_KEY",prior.key],["LLM_MODEL",prior.model]] as const){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
  }
});
