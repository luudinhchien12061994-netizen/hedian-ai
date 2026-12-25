import assert from "node:assert/strict";
import {test} from "node:test";
import {MemberSchema,SubmitSchema,type Mode} from "@hedian/contracts";
import {point,type Place} from "@hedian/spatial-core";
import {AmapLbsAdapter, type Route} from "../src/amap.ts";
import {AgentOrchestrator} from "../src/engine.ts";
import {QianyuAdapter} from "../src/qianyu.ts";
import {Store} from "../src/store.ts";

async function compute(mode:Mode,missing:"none"|"one"|"all"="none") {
  const store=new Store(":memory:",0,0);
  const offline=async()=>{throw Error("unexpected network request");};
  const lbs=new AmapLbsAdapter(store,new QianyuAdapter(store,offline,""),offline,"",false);
  const home=mode==="hexie";
  const places:Place[]=["Fast","Full","Slower"].map((name,i)=>({poiId:name,name,coord:point(116+i*.02,40),category:home?"residential":i===1?"cafe":"food"}));
  const facilities=["park","market"].map((category,i)=>({poiId:category,name:category,coord:point(117+i*.02,40),category}));
  lbs.searchAround=async(_coord,types)=>types.startsWith("060400")?facilities:places;
  lbs.route=async(from,to,mode):Promise<Route>=>{
    const index=places.findIndex(p=>p.coord.lon===(home?from:to).lon);
    let minutes=[10,15,20][index]??10;
    if(mode==="walking"){
      if(index===2&&(missing==="all"||(missing==="one"&&to.lon===117)))return {status:"unknown"};
      minutes=index===0&&to.lon===117?16:5;
    }
    return {status:"ok",rawMinutes:minutes,transfers:0,distanceMeters:1000,walkingMeters:0,walkingMinutes:0,polyline:null,observedAt:"2026-12-08T00:00:00Z"};
  };
  const members=[0,1].map(i=>MemberSchema.parse({memberId:`m${i}`,displayName:`m${i}`,role:i?"member":"owner",travelMode:"transit",maxMinutes:60,hardMaxMinutes:null,
    preferences:{categories:home?["park","market"]:["cafe"],avoid:[]},revealLevel:"grid",anchor:{label:"station",coord:point(116.1+i*.02,40),city:"city",adcode:"110000"}}));
  try {
    return await new AgentOrchestrator(lbs).compute("job",{mode,members,version:1,submit:SubmitSchema.parse({dateTime:"2026-12-08T08:30:00+08:00",weatherPolicy:"ignore"})},()=>{});
  } finally {store.db.close();}
}

test("housing retains a longer commute for better coverage, and counts strictly dominated homes",async()=>{
  const r=await compute("hexie");
  assert.equal(r.audit?.feasible,3);
  assert.equal(r.audit?.dominatedCount,1);
  assert.deepEqual(Object.fromEntries(r.candidates.map(c=>[c.center.name,c.score.livingCircle15])),{Fast:.5,Full:1});
});

test("unmeasured and partially measured housing coverage cannot prove dominance",async()=>{
  for(const missing of ["all","one"] as const){
    const r=await compute("hexie",missing);
    assert.equal(r.audit?.dominatedCount,0);
    assert.equal(r.candidates.length,3);
    assert.equal(r.candidates.find(c=>c.center.name==="Slower")?.score.livingCircle15,missing==="all"?null:.5);
  }
});

test("meetup still drops dominated commutes even when the slower venue matches preferences",async()=>{
  const r=await compute("heju");
  assert.deepEqual(r.candidates.map(c=>c.center.name),["Fast"]);
  assert.equal(r.audit?.dominatedCount,2);
});

test("mixed travel weather scoring treats missing driving walking distance as zero exposure",async()=>{
  const store=new Store(":memory:",0,0),offline=async()=>{throw Error("unexpected network request");};
  const lbs=new AmapLbsAdapter(store,new QianyuAdapter(store,offline,""),offline,"",false);
  const places:Place[]=[{poiId:"indoor",name:"Indoor",coord:point(116.4,39.95),category:"cafe"},{poiId:"outdoor",name:"Outdoor",coord:point(116.42,39.95),category:"food"}];
  lbs.searchAround=async()=>places;
  lbs.weather=async()=>({description:"rain",severity:1,observedAt:"2026-12-08T00:00:00Z",granularity:"city"});
  lbs.route=async(_from,to,mode):Promise<Route>=>({status:"ok",rawMinutes:20+(to.lon-116.4)*100,transfers:0,distanceMeters:1000,walkingMeters:mode==="driving"?null:100,walkingMinutes:mode==="driving"?null:5,polyline:null,observedAt:"2026-12-08T00:00:00Z"});
  const members=[
    MemberSchema.parse({memberId:"transit",displayName:"transit",role:"owner",travelMode:"transit",maxMinutes:90,hardMaxMinutes:null,preferences:{categories:["cafe"],avoid:[]},revealLevel:"grid",anchor:{label:"a",coord:point(116.2,39.9),city:"city",adcode:"110000"}}),
    MemberSchema.parse({memberId:"driver",displayName:"driver",role:"member",travelMode:"driving",maxMinutes:90,hardMaxMinutes:null,preferences:{categories:["cafe"],avoid:[]},revealLevel:"grid",anchor:{label:"b",coord:point(116.6,39.9),city:"city",adcode:"110000"}}),
    MemberSchema.parse({memberId:"bike",displayName:"bike",role:"member",travelMode:"bicycling",maxMinutes:90,hardMaxMinutes:null,preferences:{categories:["cafe"],avoid:[]},revealLevel:"grid",anchor:{label:"c",coord:point(116.3,39.9),city:"city",adcode:"110000"}}),
  ];
  try{
    const result=await new AgentOrchestrator(lbs).compute("weather-mixed",{mode:"heju",members,version:1,submit:SubmitSchema.parse({dateTime:"2026-12-08T18:30:00+08:00"})},()=>{});
    assert.ok(result.weights.weather>0);
    assert.ok(result.candidates.every(c=>c.score.weatherPenalty!==null));
    assert.ok(result.candidates.some(c=>c.center.name==="Indoor"));
  }finally{store.db.close();}
});
