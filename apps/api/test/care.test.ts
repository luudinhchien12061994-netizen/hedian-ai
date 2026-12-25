import assert from "node:assert/strict";
import {test} from "node:test";
import {CARE_RULES,burden,point} from "@hedian/spatial-core";
import {MemberSchema} from "@hedian/contracts";
import {constraintReason,ordinaryComparisonRoute,routeExposure,routeSummary} from "../src/engine.ts";
import {AmapLbsAdapter,parseRoute} from "../src/amap.ts";
import {QianyuAdapter} from "../src/qianyu.ts";
import {Store} from "../src/store.ts";

const member=(care:"elder"|"child"|"mobility")=>MemberSchema.parse({
  memberId:care,displayName:care,role:"member",travelMode:"transit",maxMinutes:90,hardMaxMinutes:null,
  preferences:{categories:[],avoid:[],care},revealLevel:"grid",
  anchor:{label:"station",coord:point(116,40),city:"北京",adcode:"110000"},
});
test("care product parameters change transit burden and preserve ordinary weights",()=>{
  assert.equal(burden("transit",20,1,10,60).burdenMinutes,28.5);
  assert.equal(burden("transit",20,1,10,60,"elder").burdenMinutes,40);
  assert.deepEqual(CARE_RULES.elder,{label:"长辈",maxWalk:8,maxTransfers:1,transferPenalty:10,walkWeight:1});
  assert.deepEqual(CARE_RULES.child,{label:"带娃",maxWalk:10,maxTransfers:1,transferPenalty:8,walkWeight:.7});
  assert.deepEqual(CARE_RULES.mobility,{label:"行动不便",maxWalk:5,maxTransfers:1,transferPenalty:15,walkWeight:1.5});
});
test("care hard limits use candidate-side transit walking and measured transfers",()=>{
  const route=parseRoute({route:{transits:[{duration:1200,distance:4000,segments:[
    {walking:{duration:120,distance:100},bus:{buslines:[{id:"a"}]}},
    {walking:{duration:132,distance:200},bus:{buslines:[{id:"b"}]}},
    {walking:{duration:720,distance:900}}
  ]}]}},"transit");
  assert.equal(route.status,"ok");
  if(route.status!=="ok")return;
  assert.equal(route.measuredWalk,16.2);
  assert.equal(route.measuredTransfers,1);
  assert.equal(route.accessWalk,2);
  assert.equal(route.egressWalk,12);
  assert.equal(constraintReason(member("elder"),{name:"venue",coord:point(116,40),category:"food"},route),"careLimit");
  assert.equal(constraintReason(member("mobility"),{name:"venue",coord:point(116,40),category:"food"},route),"careLimit");
  const missing=parseRoute({route:{transits:[{duration:1200,distance:4000,segments:[
    {bus:{buslines:[{id:"a"}]}},
    {walking:{duration:120,distance:100},bus:{buslines:[{id:"b"}]}}
  ]}]}},"transit");
  assert.equal(missing.status,"ok");
  assert.equal(constraintReason(member("elder"),{name:"venue",coord:point(116,40),category:"food"},missing),"unknown");
  const hexie=parseRoute({route:{transits:[{duration:1200,distance:4000,segments:[
    {walking:{duration:600,distance:500},bus:{buslines:[{id:"a"}]}},
    {walking:{duration:120,distance:100}}
  ]}]}},"transit");
  assert.equal(hexie.status,"ok");
  if(hexie.status!=="ok")return;
  assert.equal(hexie.accessWalk,10);
  assert.equal(constraintReason(member("elder"),{name:"venue",coord:point(116,40),category:"food"},hexie,true,"hexie"),"careLimit");
});
test("care transit selects the fastest eligible Amap plan while ordinary routes keep plan zero",()=>{
  const integrated={route:{transits:[
    {duration:1200,distance:5000,segments:[
      {bus:{buslines:[{id:"a"}]}},{bus:{buslines:[{id:"b"}]}},{bus:{buslines:[{id:"c"}]}},
      {walking:{duration:120,distance:100}},
    ]},
    {duration:1800,distance:6000,segments:[
      {bus:{buslines:[{id:"d"}]}},{walking:{duration:300,distance:250}},
    ]},
  ]}};
  const plain=parseRoute(integrated,"transit");
  const cared=parseRoute(integrated,"transit","elder","egress");
  assert.equal(plain.status,"ok");
  assert.equal(cared.status,"ok");
  if(plain.status!=="ok"||cared.status!=="ok")return;
  assert.equal(plain.rawMinutes,20);
  assert.equal(plain.measuredTransfers,2);
  assert.equal(plain.planIndex,undefined);
  assert.equal(cared.rawMinutes,30);
  assert.equal(cared.measuredTransfers,0);
  assert.equal(cared.planIndex,1);
  assert.equal(cared.planCount,2);
  assert.equal(cared.egressWalk,5);
  const none={route:{transits:integrated.route.transits.map((path,index)=>({...path,segments:[
    ...path.segments.slice(0,-1),{walking:{duration:index===0?120:720,distance:100}},
  ]}))}};
  const fallback=parseRoute(none,"transit","elder","egress");
  assert.equal(fallback.status,"ok");
  if(fallback.status==="ok"){assert.equal(fallback.planIndex,0);assert.equal(fallback.measuredTransfers,2);}
});
test("a final vehicle segment with complete transit evidence proves zero egress walking",()=>{
  const route=parseRoute({route:{transits:[{duration:600,distance:1000,segments:[
    {walking:{duration:120,distance:100},bus:{buslines:[{id:"a"}]}},
    {bus:{buslines:[{id:"b"}]}}
  ]}]}},"transit","elder");
  assert.equal(route.status,"ok");
  if(route.status==="ok")assert.equal(route.egressWalk,0);
  const uncertain=parseRoute({route:{transits:[{duration:600,distance:1000,segments:[
    {bus:{buslines:[{id:"a"}]}},{walking:{}}
  ]}]}},"transit","elder");
  assert.equal(uncertain.status,"ok");
  if(uncertain.status==="ok")assert.equal(uncertain.egressWalk,null);
});
test("requested-time basis is attached to both selected and ordinary comparison routes",async()=>{
  const store=new Store(":memory:",0,0),response={status:"1",route:{transits:[
    {duration:600,distance:1000,segments:[{bus:{buslines:[{id:"a"}]}},{walking:{duration:120,distance:20}}]},
    {duration:900,distance:1200,segments:[{bus:{buslines:[{id:"b"}]}},{walking:{duration:180,distance:30}}]}
  ]}};
  const lbs=new AmapLbsAdapter(store,new QianyuAdapter(store,async()=>Response.json({}),""),async()=>Response.json(response),"mock");
  try{
    const route=await lbs.route(point(116,40),point(116.01,40),"transit","北京市","2026-12-09T18:30:00+08:00","job",false,"elder");
    assert.equal(route.status,"ok");
    if(route.status==="ok"){
      assert.equal(route.timeBasis,"requested");
      if(route.plainRoute?.status==="ok")assert.equal(route.plainRoute.timeBasis,"requested");
    }
  }finally{store.db.close();}
});
test("alternate care route is evaluated independently from the ordinary route time limit",()=>{
  const plans={route:{transits:[
    {duration:6300,distance:5000,segments:[
      {bus:{buslines:[{id:"a"}]}},{bus:{buslines:[{id:"b"}]}},{bus:{buslines:[{id:"c"}]}},
      {walking:{duration:720,distance:900}}
    ]},
    {duration:5700,distance:5200,segments:[
      {bus:{buslines:[{id:"d"}]}},{walking:{duration:240,distance:250}}
    ]}
  ]}};
  const ordinary=parseRoute(plans,"transit");
  const cared=parseRoute(plans,"transit","elder");
  const senior=MemberSchema.parse({...member("elder"),maxMinutes:100});
  const venue={name:"venue",coord:point(116,40),category:"food"};
  assert.equal(ordinary.status,"ok");
  assert.equal(cared.status,"ok");
  if(ordinary.status==="ok"&&cared.status==="ok"){
    assert.equal(constraintReason(senior,venue,ordinary,false),"overLimit");
    assert.equal(constraintReason(senior,venue,cared,true),null);
    assert.equal(cared.planIndex,1);
    assert.deepEqual(routeSummary([{rawMinutes:ordinary.rawMinutes}]),{maxRawMinutes:105,rawRangeMinutes:0});
    assert.deepEqual(routeSummary([{rawMinutes:cared.rawMinutes}]),{maxRawMinutes:95,rawRangeMinutes:0});
  }
});
test("ordinary comparisons never borrow a selected care route when plan zero is unavailable",()=>{
  const route=parseRoute({route:{transits:[
    {duration:"invalid",distance:100,segments:[]},
    {duration:600,distance:1000,segments:[{bus:{buslines:[{id:"a"}]}},{walking:{duration:120,distance:20}}]}
  ]}},"transit","elder");
  assert.equal(route.status,"ok");
  if(route.status==="ok"){
    assert.equal(route.planIndex,1);
    assert.equal(ordinaryComparisonRoute(route).status,"unknown");
  }
});
test("weather exposure uses the ordinary route metrics",()=>{
  const plain={status:"ok" as const,rawMinutes:60,distanceMeters:1000,walkingMinutes:30,walkingMeters:500,transfers:1,polyline:null,observedAt:"2026-12-08T00:00:00Z"};
  const cared={...plain,rawMinutes:90,walkingMinutes:5};
  assert.equal(routeExposure("transit",plain),0.5);
  assert.equal(routeExposure("transit",cared),5/90);
  assert.equal(routeExposure("driving",{...plain,walkingMinutes:null}),0);
});
test("legacy accessibility preference is mobility care",()=>{
  const legacy=MemberSchema.parse({memberId:"old",displayName:"old",role:"member",travelMode:"transit",maxMinutes:60,hardMaxMinutes:null,
    preferences:{categories:[],avoid:[],accessibility:true},revealLevel:"grid",anchor:null});
  const r={status:"ok" as const,rawMinutes:20,distanceMeters:1000,walkingMinutes:5,measuredWalk:5,accessWalk:12,egressWalk:12,measuredTransfers:1,walkingMeters:500,transfers:1,polyline:null,observedAt:"2026-12-08T00:00:00Z"};
  assert.equal(constraintReason(legacy,{name:"venue",coord:point(116,40),category:"food"},r),"careLimit");
});
