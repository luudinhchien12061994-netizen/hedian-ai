import assert from "node:assert/strict";
import {test} from "node:test";
import {grid,point} from "@hedian/spatial-core";
import {playground} from "../src/mcp.ts";
import {AmapLbsAdapter} from "../src/amap.ts";
import {QianyuAdapter} from "../src/qianyu.ts";
import {Store} from "../src/store.ts";
import {buildApp} from "../src/server.ts";

test("grid centers are rounded and remain in the same 500m cell",()=>{
  const result=grid(point(104.0688568378898,30.54825));
  assert.equal(result.coord.lon,Number(result.coord.lon.toFixed(5)));
  assert.equal(result.coord.lat,Number(result.coord.lat.toFixed(5)));
  assert.equal(grid(result.coord).gridKey,result.gridKey);
});

test("playground discovers tools and reports available names for invalid calls",()=>{
  const listed=playground({jsonrpc:"2.0",id:1,method:"tools/list",params:{}}) as any;
  assert.deepEqual(listed.result.tools.map((tool:any)=>tool.name),["draft_meetup","compare_routes","find_fair_meeting_point"]);
  for(const tool of listed.result.tools.filter((t:any)=>t.playgroundSupported)){
    const ok=playground({jsonrpc:"2.0",id:tool.name,method:"tools/call",params:{name:tool.name,arguments:tool.example}}) as any;
    assert.ok(ok.result&&!ok.error,`example for ${tool.name} should succeed`);
  }
  const stdioOnly=playground({jsonrpc:"2.0",id:3,method:"tools/call",params:{name:"find_fair_meeting_point",arguments:{presetId:"beijing"}}}) as any;
  assert.equal(stdioOnly.error.code,-32602);
  assert.deepEqual(stdioOnly.error.data.availableTools,["draft_meetup","compare_routes"]);
  const invalid=playground({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"missing",arguments:{}}}) as any;
  assert.equal(invalid.error.code,-32602);
  assert.deepEqual(invalid.error.data.availableTools,["draft_meetup","compare_routes"]);
});

test("configured Amap MCP health probes can be injected and do not spend business quota",async()=>{
  const calls:string[]=[];
  const http:typeof fetch=async input=>{
    const url=String(input);calls.push(url);
    return Response.json({jsonrpc:"2.0",id:1,result:{tools:[]}});
  };
  const {app,store}=await buildApp({dbPath:":memory:",webKey:"mock",http,startupMcpProbe:true,recoverJobs:false,spacing:0});
  await app.ready();
  const health=(await app.inject("/api/v1/health")).json();
  assert.equal(health.adapters.amapMcp,"ok");
  assert.equal(calls.filter(url=>url.includes("mcp.amap.com/mcp")).length,2);
  assert.equal(store.usage("month",new Date().toISOString().slice(0,7),"basicSearch"),0);
  await app.close();
});

test("geocode empty results fall back to text search and reject a city mismatch",async()=>{
  const store=new Store(":memory:"),requests:string[]=[];
  const http:typeof fetch=async input=>{
    const url=new URL(String(input));requests.push(url.pathname);
    if(url.pathname==="/v3/geocode/geo")return Response.json({status:"0",infocode:"30001",info:"NO_RESULTS",geocodes:[]});
    if(url.searchParams.get("city")==="火星")return Response.json({status:"0",infocode:"10045",info:"USER_ABROAD_DAILY_QUERY_OVER_LIMIT"});
    return Response.json({status:"1",pois:[{id:"p1",name:"望京",location:"116.48,39.99",address:"北京市朝阳区望京",city:"北京市",adcode:"110105",type:"商场"}]});
  };
  const lbs=new AmapLbsAdapter(store,new QianyuAdapter(store,http,""),http,"mock");
  const resolved=await lbs.resolve("望京","北京");
  assert.equal(resolved.city,"北京");
  assert.deepEqual(requests,["/v3/geocode/geo","/v3/place/text"]);
  await assert.rejects(lbs.resolve("望京","火星"),error=>error instanceof Error&&"code" in error&&(error as any).code==="ADDRESS_NOT_FOUND");
  store.db.close();
});

test("daily Qianyu cap blocks reservations and exposes remaining quota",()=>{
  const previous=process.env.QIANYU_DAILY_CREDIT_CAP;
  process.env.QIANYU_DAILY_CREDIT_CAP="10";
  try{
    const store=new Store(":memory:",100,0);
    const reservation=store.reserve("today",7,"test");
    assert.equal(store.credits().dailyLimit,10);
    assert.equal(store.credits().dailyRemaining,3);
    assert.throws(()=>store.reserve("over",4,"test"),error=>error instanceof Error&&"code" in error&&(error as any).code==="CREDIT_CAP");
    store.settle(reservation,"release");
    store.db.close();
  }finally{
    if(previous===undefined)delete process.env.QIANYU_DAILY_CREDIT_CAP;
    else process.env.QIANYU_DAILY_CREDIT_CAP=previous;
  }
});
