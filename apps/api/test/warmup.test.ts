import assert from "node:assert/strict";
import {test} from "node:test";
import {setTimeout as sleep} from "node:timers/promises";
import {appointment,nextMeetupSlot,ResultSchema,SessionSchema} from "@hedian/contracts";
import {buildApp} from "../src/server.ts";
import type {HttpFetch} from "../src/qianyu.ts";

test("preset warmup uses only Amap caches and leaves later preset computation at zero LBS dispatches",async()=>{
  const forecasts=Array.from({length:10},(_,i)=>{
    const date=new Date(Date.now()+i*86400000+8*3600000).toISOString().slice(0,10);
    return {date,dayweather:"晴",nightweather:"晴",daypower:"2",nightpower:"2",daytemp:"20",nighttemp:"10"};
  });
  const places=(residential:boolean)=>[0,1,2,3].map(i=>({id:`${residential?"home":"poi"}-${i}`,name:residential?`示范居住区${i}`:`示范购物中心${i}`,location:`116.${38+i},39.${94+i}`,type:residential?"住宅小区":"购物中心",typecode:residential?"120300":"060100",address:"示范地址",adcode:"110000"}));
  const http:HttpFetch=async input=>{
    const url=new URL(String(input)),path=url.pathname;
    if(path==="/v3/distance")return Response.json({status:"1",results:[{origin_id:"1",duration:"1200"},{origin_id:"2",duration:"1200"},{origin_id:"3",duration:"1200"},{origin_id:"4",duration:"1200"}]});
    if(path==="/v3/place/around")return Response.json({status:"1",pois:places(url.searchParams.get("types")?.startsWith("120300")??false)});
    if(path==="/v3/weather/weatherInfo")return Response.json({status:"1",forecasts:[{casts:forecasts}]});
    if(path==="/v3/direction/transit/integrated")return Response.json({status:"1",route:{transits:[{duration:"1200",distance:"8000",segments:[{walking:{duration:60,distance:20},bus:{buslines:[{id:"bus"}]}}]}]}});
    if(path==="/v4/direction/bicycling")return Response.json({status:"1",errcode:0,route:{paths:[{duration:"1200",distance:"8000",walking_distance:"0",steps:[]}]}});
    if(path==="/v3/direction/walking")return Response.json({status:"1",route:{paths:[{duration:"600",distance:"700",walking_distance:"700",steps:[]}]}});
    if(path==="/v3/direction/driving")return Response.json({status:"1",route:{paths:[{duration:"1200",distance:"8000",steps:[]}]}});
    if(path==="/v3/geocode/regeo")return Response.json({status:"1",regeocode:{addressComponent:{city:"北京市",province:"北京市",district:"示范区",adcode:"110000"}}});
    throw Error(`unexpected mock path ${path}`);
  };
  const {app,store,warmup}=await buildApp({dbPath:":memory:",cap:0,spacing:0,webKey:"mock",qianyuKey:"",http,autoWarmup:true,recoverJobs:false});
  try{
    await warmup();
    assert.equal(store.one("SELECT count(*) n FROM rooms").n,0);
    assert.equal(store.credits().consumed,0);
    assert.equal(store.credits().reserved,0);

    const launch=await app.inject({method:"POST",url:"/api/v1/presets/beijing/launch",payload:{}});
    assert.equal(launch.statusCode,201);
    const session=SessionSchema.parse(launch.json());
    const rawCookie=launch.headers["set-cookie"];
    const cookie=(Array.isArray(rawCookie)?rawCookie[0]:String(rawCookie)).split(";")[0];
    const accepted=await app.inject({method:"POST",url:`/api/v1/rooms/${session.room.roomId}/spatial-computations`,headers:{cookie},payload:{dateTime:appointment(nextMeetupSlot("heju")),options:{candidateLimit:3,includeIsochrones:false,includeDeeplinks:false}}});
    assert.equal(accepted.statusCode,202);
    const jobId=accepted.json().jobId;
    let result:ReturnType<typeof ResultSchema.parse>|undefined;
    for(let i=0;i<200&&!result;i++){
      const response=await app.inject({method:"GET",url:`/api/v1/spatial-computations/${jobId}`,headers:{cookie}});
      if(["queued","running"].includes(response.json().status)){await sleep(5);continue;}
      result=ResultSchema.parse(response.json());
    }
    assert.ok(result);
    assert.equal(result.audit?.lbsCalls,0);
    assert.equal(store.one("SELECT count(*) n FROM rooms").n,1);
    assert.equal(store.credits().consumed,0);
  }finally{await app.close();}
});
