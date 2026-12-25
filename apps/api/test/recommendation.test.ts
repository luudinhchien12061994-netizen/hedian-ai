import assert from "node:assert/strict";
import {test} from "node:test";
import {parseDraft,personalChanges,appointment,beijingClock} from "@hedian/contracts";
import {distinctAreas,itinerary,point} from "@hedian/spatial-core";
import {category} from "../src/amap.ts";
import {facilityCenters,profileVibrancy,residential} from "../src/engine.ts";
import {meters} from "@hedian/spatial-core";

test("device count normalization and two facility query circles for three residential areas",()=>{
  assert.equal(profileVibrancy({总览:{总设备数:"136,411"}}),Math.log10(136411)/6);
  assert.equal(profileVibrancy({count:10000000}),1);
  for(const p of [undefined,{count:""},{count:-1},{count:"invalid"}])assert.equal(profileVibrancy(p),null);
  const homes=[0,.012,.045].map(x=>({name:"香蜜花园",category:"residential",coord:point(114+x,22.54)}));
  const centers=facilityCenters(homes);
  assert.equal(centers.length,2);assert.ok(homes.every(h=>centers.some(c=>meters(c,h.coord)<3000)));
  assert.ok(!residential({...homes[0],name:"某学院教师公寓"}));
});

test("same POI, duplicate categories, missing walks and short appointments never create placeholder stops",()=>{
  const start={name:"食堂",poiId:"a",coord:point(116,40),category:"food"};
  const museum={...start,name:"展览馆",poiId:"b",category:"culture"};
  const options=[start,{...start,name:"餐厅",poiId:"c"},{...museum,poiId:"a"},museum];
  assert.deepEqual(itinerary(start,options,95,()=>5,["culture"]).map(s=>s.poiId),["a","b"]);
  assert.equal(itinerary(start,options,180,()=>15,["culture"]).length,2);
  for(const [duration,walk] of [[94,5],[180,null],[180,-1],[180,15.01],[180,23.6]] as const)
    assert.equal(itinerary(start,options,duration,()=>walk,["food","culture"]).length,1);
  assert.equal(itinerary(start,options.slice(0,2),180,()=>1,[]).length,1);
});
test("separate areas retain fairness priority, public classifications exclude research institutes",()=>{
  const coords=[point(116,40),point(116.001,40),point(116.021,40)];
  assert.deepEqual(distinctAreas(coords,p=>p).selected,[coords[0],coords[2]]);
  assert.equal(category("科教文化服务;科研机构 华北计算技术研究所"),"other");
});
test("draft preserves Beijing clock across midnight, reports ambiguity, missing members and multiple cities",()=>{
  const now=Date.parse("2026-12-05T18:00:00Z");
  const draft=parseDraft("武汉市，明天下午三点，小林从光谷广场坐地铁，小周从江汉路开车",now);
  assert.deepEqual(draft,{city:"武汉市",dateTime:"2026-12-07T15:00",mode:"heju",preferences:{categories:[],avoid:[]},feedback:[],rows:[{name:"小林",address:"光谷广场",travelMode:"transit"},{name:"小周",address:"江汉路",travelMode:"driving"}]});
  assert.equal(beijingClock(Date.parse(appointment(draft.dateTime))),draft.dateTime);
  assert.throws(()=>appointment("2026-02-30T04:00"));
  const incomplete=parseDraft("武汉和北京，明天三点");assert.equal(incomplete.city,"");assert.equal(incomplete.dateTime,"");assert.equal(incomplete.feedback.length,3);
});
test("draft keeps a shared absolute trip cap distinct from a member override and detour language",()=>{
  const draft=parseDraft("杭州市，明天 18:30，每人最多 50 分钟，小吴最多 35 分钟。小吴从西湖文化广场坐地铁，小周从滨江开车。比原店多走不超过 10 分钟");
  assert.equal(draft.defaultMaxMinutes,50);
  assert.deepEqual(draft.rows.map(({name,maxMinutes})=>[name,maxMinutes]),[["小吴",35],["小周",undefined]]);
  assert.deepEqual(draft.feedback,[]);

  const invalid=parseDraft("杭州，每人最多 300 分钟，小林从西湖坐地铁，小周从滨江开车");
  assert.equal(invalid.defaultMaxMinutes,undefined);
  assert.ok(invalid.feedback.some(message=>message.includes("范围为 1 至 240 分钟")));

  for(const phrase of ["最多 50 分钟","上限 50 分钟","不超过 50 分钟"]){
    const parsed=parseDraft(`杭州市，明天18:30，${phrase}，小吴从西湖坐地铁，小周从滨江开车`);
    assert.equal(parsed.defaultMaxMinutes,50,phrase);
  }
  const detour=parseDraft("杭州市，明天18:30，原店最多50分钟，小吴从西湖坐地铁，小周从滨江开车");
  assert.equal(detour.defaultMaxMinutes,undefined);
});

test("room text separates absolute journey caps from relative detour allowances",()=>{
  assert.deepEqual(personalChanges("每人最多50分钟"),{changes:[],rest:"",sharedLimits:[50]});
  assert.deepEqual(personalChanges("小吴从西湖文化广场坐地铁最多79分钟"),{
    changes:[{name:"小吴",label:"行程上限 79 分钟",maxMinutes:79}],rest:"",sharedLimits:[]
  });
  assert.deepEqual(personalChanges("比原店最多多走10分钟"),{changes:[],rest:"比原店最多多走10分钟",sharedLimits:[]});
  const draft=parseDraft("杭州市，明天18:30，小林从西湖坐地铁最多79分钟，小周从滨江开车最多62分钟");
  assert.deepEqual(draft.rows.map(row=>[row.name,row.maxMinutes]),[["小林",79],["小周",62]]);
});
