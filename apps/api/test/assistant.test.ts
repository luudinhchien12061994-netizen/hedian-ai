import assert from "node:assert/strict";
import {test} from "node:test";
import {AssistantResultSchema,parseRoomCommand,SubmitSchema,type TravelMode} from "@hedian/contracts";
import {paretoFront,point} from "@hedian/spatial-core";
import {AmapLbsAdapter,parseRoute} from "../src/amap.ts";
import {QianyuAdapter,location} from "../src/qianyu.ts";
import {Store} from "../src/store.ts";
import {buildApp} from "../src/server.ts";
import {AgentOrchestrator} from "../src/engine.ts";
import {MemberSchema} from "@hedian/contracts";
import {assistantRoute,shopSearchTerms} from "../src/assistant.ts";
import type {Snapshot} from "../src/engine.ts";

test("AI shop routing requests the care-selected route with the mode-specific candidate side",async()=>{
  const calls:any[]=[];
  const lbs={route:async(...args:any[])=>{calls.push(args);return {status:"unknown" as const};}} as unknown as AmapLbsAdapter;
  const elder=MemberSchema.parse({memberId:"elder",displayName:"长辈",role:"owner",travelMode:"transit",maxMinutes:60,hardMaxMinutes:null,
    preferences:{categories:[],avoid:[],care:"elder"},revealLevel:"grid",anchor:{label:"station",coord:point(116,40),city:"北京",adcode:"110000"}});
  const place={name:"home",coord:point(116.01,40),category:"residential"} as any;
  const snapshot={mode:"hexie",submit:{dateTime:"2026-12-09T08:30:00+08:00"}} as Snapshot;
  await assistantRoute(lbs,snapshot,elder,place,"北京",{key:"test",remaining:2});
  assert.equal(calls[0][0],place.coord);
  assert.equal(calls[0][1],elder.anchor?.coord);
  assert.equal(calls[0][7],"elder");
  assert.equal(calls[0][8],"access");
});

test("15-minute transit cache identity, positive legacy observations and malformed retry",async()=>{
  const s=new Store(":memory:",0,0),calls:URL[]=[];
  const http:typeof fetch=async input=>{calls.push(new URL(String(input)));return Response.json({status:"1",route:{paths:[],transits:[]},data:{paths:[]}});};
  const lbs=new AmapLbsAdapter(s,new QianyuAdapter(s,http,""),http,"mock",false),a=point(116,40),b=point(116.01,40);
  const run=(mode:TravelMode,date:string,allow=true)=>lbs.route(a,b,mode,"010",date,"job",allow);
  const first="2026-12-08T16:05:00Z",next="2026-12-08T16:06:00Z",later="2026-12-08T20:05:00Z";
  try{
    await run("transit",first);await run("transit",first,false);await run("transit",next);
    assert.deepEqual(calls.map(c=>[c.searchParams.get("date"),c.searchParams.get("time")]),[["2026-12-09","00:05"]]);
    for(const mode of ["walking","bicycling","driving"] as const){await run(mode,first);await run(mode,later);}
    assert.equal(calls.length,5);
    const ttls:Record<string,number>={route:2,"route-active":168,"route-transit":24};
    for(const r of s.all("SELECT endpoint,round((julianday(expires_at)-julianday(observed_at))*24) hours FROM cache_entries"))assert.equal(r.hours,ttls[r.endpoint]);
    const oldDate="2026-12-10T12:30:00Z",minute=Math.floor(Date.parse(oldDate)/60000);
    await s.cached("route",[location(a),location(b),"transit","010",Math.floor(minute/30),"amap-only-v2",minute],async()=>parseRoute({route:{transits:[{duration:60,distance:100}]}},"transit"));
    assert.equal((await run("transit",oldDate) as any).timeBasis,"requested");assert.equal(calls.length,5);
    lbs.http=async()=>Response.json({status:"1"});assert.equal((await run("transit",later)).status,"unknown");
    lbs.http=http;assert.equal((await run("transit",later)).status,"noRoute");
    for(const mode of ["transit","walking","bicycling","driving"] as const)assert.equal(parseRoute({},mode).status,"unknown");
  }finally{s.db.close();}
});

test("explicit date, evening context, full durations and Pareto ties",()=>{
  assert.equal(parseRoomCommand("改到明晚8点",Date.parse("2026-12-08T16:00Z")).dateTime,"2026-12-10T20:00");
  assert.equal(parseRoomCommand("改到2026-12-12下午3点半，微行程180分钟").dateTime,"2026-12-12T15:30");
  assert.equal(parseRoomCommand("180 分钟").durationMinutes,180);
  assert.deepEqual(paretoFront([[1,.1],[1,.2],[.8,.3],[1,.1]]),[true,false,true,true]);
});

test("compound shop requests become clean independent category searches",()=>{
  assert.deepEqual(shopSearchTerms("安静好聊天的茶馆或咖啡馆","茶馆或咖啡馆"),["咖啡馆","茶馆"]);
  assert.ok(!shopSearchTerms("找家评分高的咖啡厅或茶馆","评分高的咖啡厅或茶馆").some(term=>/评分|安静|聊天|或/.test(term)));
  assert.deepEqual(shopSearchTerms("评分高的咖啡厅或茶馆","咖啡厅或茶馆").slice(-1),["茶馆"]);
});

test("three optional categories can form a three-stop itinerary only over verified directed edges",async()=>{
  const s=new Store(":memory:",0,0),walks=new Set<string>();let walkingCalls=0;
  const kinds=[["A","购物中心","060101"],["B","咖啡馆","050500"],["C","大公园","110100"],["D","博物馆","140100"]];
  const http:typeof fetch=async input=>{
    const u=new URL(String(input));
    if(u.pathname.includes("/place/"))return Response.json({status:"1",pois:kinds.map(([id,name,typecode],i)=>({id,name,typecode,type:name,location:`${116+i*.002},40`}))});
    if(u.pathname.includes("/direction/")){
      if(u.pathname.endsWith("walking")){walkingCalls++;walks.add([u.searchParams.get("origin"),u.searchParams.get("destination")].join("|"));}
      return Response.json({status:"1",route:{paths:[{duration:120,distance:150}],transits:[{duration:600,distance:700,segments:[]}]}});
    }return Response.json({}, {status:503});
  };
  try{
    const members=[0,1].map(i=>MemberSchema.parse({memberId:`m${i}`,displayName:`m${i}`,role:i?"member":"owner",travelMode:"transit",preferences:{categories:["shopping","cafe","park","culture"],avoid:[]},maxMinutes:50,hardMaxMinutes:null,revealLevel:"grid",anchor:{label:"公开站点",coord:point(116+i*.02,40),city:"北京市",adcode:"110000"}}));
    const engine=new AgentOrchestrator(new AmapLbsAdapter(s,new QianyuAdapter(s,http,""),http,"mock",false));
    const r=await engine.compute("micro",{mode:"heju",version:1,members,submit:SubmitSchema.parse({dateTime:"2026-12-08T18:30:00+08:00",weatherPolicy:"ignore",options:{candidateLimit:1}})},()=>{});
    const itinerary=r.candidates[0].microItinerary;
    assert.equal(itinerary.length,3);for(let i=1;i<itinerary.length;i++)assert.ok(walks.has([itinerary[i-1],itinerary[i]].map(p=>location(p.coord)).join("|")));
    assert.ok(walkingCalls<=9,"only displayed candidates receive their micro-itinerary walking checks");
    assert.ok((r.audit?.lbsCalls??0)<=64,"candidate and walking checks stay within the LBS budget");
    assert.equal(r.candidates[0].members.every(m=>m.route.timeBasis==="requested"),true);
    const replay=await engine.compute("micro-replay",{mode:"heju",version:1,members,submit:SubmitSchema.parse({dateTime:"2026-12-08T18:30:00+08:00",weatherPolicy:"ignore",options:{candidateLimit:1}})},()=>{});
    assert.deepEqual(replay.candidates.map(c=>[c.candidateId,c.score.total]),r.candidates.map(c=>[c.candidateId,c.score.total]));
  }finally{s.db.close();}
});

test("assistant authenticates, plans via tool calls, searches via official transport, validates places and falls back explicitly",async()=>{
  const saved=Object.fromEntries(["LLM_BASE_URL","LLM_API_KEY"].map(k=>[k,process.env[k]]));
  process.env.LLM_BASE_URL="https://model.invalid";process.env.LLM_API_KEY="fixture";
  const tools:string[]=[],routeCalls:URL[]=[];let offline=false,compound=false,empty=false;
  const http:typeof fetch=async(input,init)=>{
    const u=new URL(String(input));
    if(u.hostname==="model.invalid"){
      const body=JSON.parse(String(init?.body));
      if(offline||!body.tools)return Response.json({}, {status:503});
      return Response.json({choices:[{message:{tool_calls:[{function:{name:body.tools[0].function.name,arguments:JSON.stringify({keywords:empty?'书店':compound?'咖啡厅或茶馆':'川菜'})}}]}}]});
    }
    if(u.hostname==="mcp.amap.com"){
      if(offline)return Response.json({}, {status:503});
      const req=JSON.parse(String(init?.body));let result;
      if(req.method==="initialize")result={protocolVersion:req.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"amap-test",version:"1"}};
      else if(req.method==="notifications/initialized")return new Response(null,{status:202});
      else if(req.method==="tools/call"){
        tools.push(req.params.name);
        const data=req.params.name==="maps_around_search"?{pois:[1,2,3,4].map(i=>({id:"B"+i,name:"川菜"+i,typecode:"050100"}))}:{id:req.params.arguments.id,name:"川菜馆"+req.params.arguments.id,location:"116.4,39.97",type:"餐饮",rating:"4.6",cost:"98"};
        const mock=empty?{pois:[]}:!compound?data:req.params.name==='maps_around_search'?
          {pois:req.params.arguments.keywords==='茶馆'?[{id:'T1',name:'茶馆'},{id:'T1',name:'茶馆'}]:[]}:
          {id:'T1',name:'示例茶馆',location:'116.4,39.97',type:'餐饮'};
        result={content:[{type:"text",text:JSON.stringify(mock)}]};
      }else return Response.json({}, {status:405});
      return Response.json({jsonrpc:"2.0",id:req.id,result});
    }
    if(u.pathname.includes("/place/"))return Response.json({status:"1",pois:empty?[]:[{id:"DEMO",name:"示例川菜馆",location:"116.4,39.97",typecode:"050100"},{id:"OTHER",name:"第二餐厅",location:"116.42,39.97",typecode:"050100"}]});
    if(u.pathname.includes("/direction/")){routeCalls.push(u);const r={duration:"600",distance:"100",segments:[]};return Response.json({status:"1",route:{paths:[r],transits:[r]},data:{paths:[r]}});}
    if(u.pathname.includes("/distance"))return Response.json({status:"1",results:[]});
    return Response.json({status:"0"});
  };
  const {app,jobs,store}=await buildApp({dbPath:":memory:",cap:0,http,spacing:0,webKey:"mock",qianyuKey:""});
  try{
    const launch=await app.inject({method:"POST",url:"/api/v1/presets/beijing/launch",payload:{}}),room=launch.json().room;
    const headers={cookie:launch.cookies[0].name+"="+launch.cookies[0].value};
    const job=jobs.start(room.roomId,SubmitSchema.parse({dateTime:"2026-12-08T18:30:00+08:00",weatherPolicy:"ignore"}),"req_test");
    await new Promise(r=>setImmediate(r));await Promise.all(jobs.running);
    const r=jobs.result(job.jobId);assert.equal(r.candidates.length,2);
    const pub=async(candidateId:string)=>app.inject({method:"POST",url:"/api/v1/plaza/cards",headers,payload:{jobId:job.jobId,candidateId,title:"周末",tags:[],visibility:"public"}});
    assert.equal((await pub(r.candidates[1].candidateId)).json().card.publicHub.name,r.candidates[1].center.name);assert.equal((await pub("foreign")).statusCode,422);
    const url=`/api/v1/spatial-computations/${job.jobId}/assistant`,payload={prompt:"想吃川菜，要安静和包间",candidateId:r.candidates.find(c=>c.center.poiId==="DEMO")!.candidateId};
    assert.equal((await app.inject({url,method:"POST",payload})).statusCode,401);
    const guest=await app.inject({url:`/api/v1/rooms/${room.roomId}/join`,method:"POST",payload:{displayName:"朋友",shareToken:launch.json().shareToken,anchor:{label:"公开站点",coord:point(116.42,39.96),city:"北京市",adcode:"110000"}}});
    assert.equal(guest.statusCode,201);const guestHeaders={cookie:guest.cookies[0].name+"="+guest.cookies[0].value};
    assert.equal((await app.inject({url,method:"POST",payload,headers:guestHeaders})).statusCode,409);
    const updated=jobs.start(room.roomId,SubmitSchema.parse({dateTime:"2026-12-08T18:30:00+08:00",weatherPolicy:"ignore"}),"req_guest");
    await new Promise(r=>setImmediate(r));await Promise.all(jobs.running);
    const memberCall=await app.inject({url:`/api/v1/spatial-computations/${updated.jobId}/assistant`,method:"POST",headers:guestHeaders,payload});
    assert.equal(memberCall.statusCode,200);const guestResult=AssistantResultSchema.parse(memberCall.json());assert.equal(guestResult.items.length,2);assert.equal(guestResult.items[0].memberMinutes.length,5);
    const usedByGuest=tools.length;
    await app.inject({url:`/api/v1/rooms/${room.roomId}/members/${guest.json().member.memberId}`,method:"DELETE",headers});
    assert.equal((await app.inject({url,method:'POST',headers,payload})).statusCode,409);
    const fresh=jobs.start(room.roomId,SubmitSchema.parse({dateTime:'2026-12-08T18:30:00+08:00',weatherPolicy:'ignore'}),'req_return');
    await new Promise(r=>setImmediate(r));await Promise.all(jobs.running);
    const ask=async(prompt:string)=>AssistantResultSchema.parse((await app.inject({url:`/api/v1/spatial-computations/${fresh.jobId}/assistant`,method:"POST",headers,payload:{...payload,prompt}})).json());
    const count=routeCalls.length,out=await ask(payload.prompt);
    assert.equal(out.source,"llm+mcp");assert.equal(out.items.length,3);assert.equal(usedByGuest,3);assert.equal(tools.length,4);assert.ok(routeCalls.length-count<=12);
    assert.equal(out.items[0].rating,4.6);assert.equal(out.items[0].cost,98);assert.match(out.items[0].matchReason,/包间.*确认/);assert.equal(out.items[0].memberMinutes.length,4);
    assert.ok(!JSON.stringify(out.trace).includes("116."));assert.ok(!JSON.stringify(out.trace).includes("mock"));
    assert.ok((await ask(payload.prompt)).trace.filter(t=>t.tool.startsWith("maps_")).every(t=>t.cached));assert.equal(tools.length,4);
    compound=true;
    const retry=await ask('找家评分高的咖啡厅或茶馆');
    assert.deepEqual(tools.slice(4),['maps_around_search','maps_around_search','maps_search_detail']);
    assert.equal(retry.items.length,1);assert.equal(retry.items[0].poiId,'T1');assert.ok(retry.trace.some(t=>t.tool==="maps_around_search"&&t.paramsSummary.includes("茶馆")));
    const quiet=await ask('安静好聊天的茶馆或咖啡馆');
    assert.equal(quiet.items.length,1);
    assert.ok(quiet.trace.filter(t=>t.tool==="maps_around_search").every(t=>!/(安静|聊天|评分|或)/.test(t.paramsSummary)));
    const rated=await ask('找家评分高的咖啡厅或茶馆');
    assert.equal(rated.items.length,1);
    assert.ok(rated.trace.filter(t=>t.tool==="maps_around_search").every(t=>!/(评分高|高分|或)/.test(t.paramsSummary)));
    empty=true;const missing=await ask('书店');assert.equal(missing.source,'llm+rest');assert.match(missing.summary,/未找到可核验/);
    empty=false;offline=true;const fallback=await ask("火锅");assert.equal(fallback.source,"rules+rest");assert.ok(fallback.items.length);assert.ok(fallback.trace.some(t=>t.tool==="maps_around_search"&&t.status==="degraded"));
    assert.equal(store.credits().consumed,0);
  }finally{await app.close();for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
