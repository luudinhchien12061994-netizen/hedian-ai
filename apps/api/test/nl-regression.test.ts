import assert from "node:assert/strict";
import {test} from "node:test";
import {DraftSchema,parseDraft,proposedVenue,type Draft} from "@hedian/contracts";
import {findFairMeetingPoint} from "../src/mcp.ts";
import {buildApp} from "../src/server.ts";

// Thursday morning in Beijing. Expected values never depend on the host timezone or the run date.
const now=Date.parse("2026-12-24T09:00:00+08:00");
const beijing="北京，小林从望京坐地铁，小周从国贸开车";
const bjRows:Draft["rows"]=[
  {name:"小林",address:"望京",travelMode:"transit"},
  {name:"小周",address:"国贸",travelMode:"driving"}
];
const fixtures:[string,string,Partial<Draft>,RegExp?][]=[
  ["缺时刻",beijing,{city:"北京市",dateTime:"",rows:bjRows},/日期和具体时刻/],
  ["今晚七点",`${beijing}，今晚七点`,{dateTime:"2026-12-24T19:00",rows:bjRows}],
  ["明晚六点半","上海，明晚六点半，小张从静安寺坐公交，小赵从陆家嘴步行",
    {city:"上海市",dateTime:"2026-12-25T18:30",rows:[{name:"小张",address:"静安寺",travelMode:"transit"},{name:"小赵",address:"陆家嘴",travelMode:"walking"}]}],
  ["周六中午未指明钟点",`${beijing}，周六中午`,{dateTime:""},/具体时刻/],
  ["周六中午十二点","杭州，周六中午十二点，小吴从西湖骑行，小王从滨江自驾",{city:"杭州市",dateTime:"2026-12-26T12:00"}],
  ["合聚四种方式","成都，小甲从春熙路坐公交，小乙从天府广场驾车，小丙从东门大桥骑车，小丁从牛王庙步行，聚餐",
    {city:"成都市",mode:"heju",rows:[{name:"小甲",address:"春熙路",travelMode:"transit"},{name:"小乙",address:"天府广场",travelMode:"driving"},
      {name:"小丙",address:"东门大桥",travelMode:"bicycling"},{name:"小丁",address:"牛王庙",travelMode:"walking"}]}],
  ["合栖双人通勤","深圳，小陈从南山坐地铁，小李从福田骑行，合栖租房通勤",
    {city:"深圳市",mode:"hexie",rows:[{name:"小陈",address:"南山",travelMode:"transit"},{name:"小李",address:"福田",travelMode:"bicycling"}]}],
  ["省略称呼与方式","武汉光谷广场和江汉路跨江约咖啡",{city:"武汉市",rows:[
    {name:"同行人 1",address:"光谷广场",travelMode:"transit"},{name:"同行人 2",address:"江汉路",travelMode:"transit"}]},/确认默认公共交通/],
  ["路名不是城市","南京，小杨从上海路坐地铁，小白从新街口步行",{city:"南京市"}],
  ["跨城拒猜","北京和上海，小林从望京坐地铁，小周从国贸开车",{city:"",rows:bjRows},/多个城市/],
  ["缺城市","小林从望京坐地铁，小周从国贸开车",{city:"",rows:bjRows},/填写所在城市/],
  ["个人上限分别绑定",`${beijing}，小林最多30分钟，小周不超过45分钟`,
    {rows:[{...bjRows[0],maxMinutes:30},{...bjRows[1],maxMinutes:45}]}],
  ["小时换算",`${beijing}，小林上限1小时`,{rows:[{...bjRows[0],maxMinutes:60},bjRows[1]]}],
  ["一分钟不被默认值覆盖",`${beijing}，小周最多1分钟`,{rows:[bjRows[0],{...bjRows[1],maxMinutes:1}]}],
  ["零分钟拒填",`${beijing}，小周最多0分钟`,{rows:bjRows},/1 至 240/],
  ["长辈少换乘","北京，小林带长辈从望京坐地铁，小周从国贸开车，少换乘",
    {rows:[{...bjRows[0],care:"elder"},bjRows[1]],preferences:{categories:[],avoid:["tooManyTransfers"]}}],
  ["少走路不是全程上限",`${beijing}，少走路，出站步行不超过8分钟`,{rows:bjRows},/另行核对/],
  ["安静茶馆或咖啡馆",`${beijing}，想找安静茶馆或咖啡馆`,{preferences:{categories:["cafe"],avoid:[]}}],
  ["川菜包间只提取有依据的偏好",`${beijing}，室内聚餐，想吃川菜包间`,{preferences:{categories:["food"],avoid:[],indoorRequired:true}}]
];
for(const [name,text,expected,warning] of fixtures)test(`规则：${name}`,()=>{
  const draft=parseDraft(text,now);
  DraftSchema.parse(draft);
  for(const key of Object.keys(expected) as (keyof Draft)[])assert.deepEqual(draft[key],expected[key],key);
  if(warning)assert.match(draft.feedback.join("；"),warning);
});

test("原提议只提取分店名称，不把店名当成员或 POI 编号",()=>{
  const text=`${beijing}，群里有人提议：示例茶楼（东门店），今晚七点`;
  assert.equal(proposedVenue(text),"示例茶楼（东门店）");
  const draft=DraftSchema.parse(parseDraft(text,now));
  assert.deepEqual(draft.rows,bjRows);
  assert.doesNotMatch(JSON.stringify(draft),/poiId/i);
});

test("两个同名 POI 时工具停止，不能取第一家或自行造号",async()=>{
  const originalName=proposedVenue(`${beijing}，原定地点是示例茶馆`);
  assert.equal(originalName,"示例茶馆");
  const calls:string[]=[];
  const result=await findFairMeetingPoint({custom:{city:"北京市",originalName,
    members:bjRows.map(r=>({station:r.address,mode:r.travelMode,maxMinutes:45}))}},async input=>{
    calls.push(new URL(String(input)).pathname);
    return Response.json(["fixtureA","fixtureB"].map(poiId=>({poiId,name:originalName,
      city:"北京市",category:"cafe",coord:{lon:116.4,lat:39.9,crs:"GCJ-02"}})));
  });
  assert.deepEqual(calls,["/api/v1/geo/venues"]);
  assert.match(result.content[0].text,/未唯一匹配原店/);
});

const modelCases=[
  ["超时",`${beijing}，今晚七点`,null],
  ["非 JSON",`${beijing}，想吃火锅`,"模型未提供结构化结果"],
  ["非法交通方式",`${beijing}，少换乘`,JSON.stringify({city:"南京市",dateTime:"",feedback:[],rows:[{...bjRows[0],travelMode:"plane"}]})],
  ["模型杜撰原店编号",`${beijing}，本来想去示例茶馆`,JSON.stringify({city:"北京市",dateTime:"",feedback:[],rows:bjRows,originalPoiId:"invented"})]
] as const;
for(const [reason,text,content] of modelCases)test(`模型降级：${reason}`,async t=>{
  t.mock.method(Date,"now",()=>now);
  const saved={LLM_BASE_URL:process.env.LLM_BASE_URL,LLM_API_KEY:process.env.LLM_API_KEY};
  t.after(()=>{
    for(const [key,value] of Object.entries(saved)){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
  });
  process.env.LLM_BASE_URL="https://model.invalid";
  process.env.LLM_API_KEY="fixture";
  const calls:string[]=[];
  const {app}=await buildApp({dbPath:":memory:",webKey:"",qianyuKey:"",cap:0,autoWarmup:false,startupMcpProbe:false,
    http:async input=>{
      calls.push(String(input));
      if(content===null)throw new DOMException("offline timeout","TimeoutError");
      return Response.json({choices:[{message:{content}}]});
    }});
  t.after(()=>app.close());
  const res=await app.inject({method:"POST",url:"/api/v1/drafts/parse",payload:{text,model:true}});
  assert.equal(res.statusCode,200);
  assert.deepEqual(calls,["https://model.invalid/chat/completions"]);
  const {source,...draft}=res.json();
  assert.equal(source,"rules");
  const parsed=DraftSchema.parse(draft);
  assert.equal(parsed.city,"北京市");
  assert.deepEqual(parsed.rows,bjRows);
  assert.match(parsed.feedback.join("；"),/模型不可用/);
  assert.doesNotMatch(res.body,/invented|poiId/i);
});
