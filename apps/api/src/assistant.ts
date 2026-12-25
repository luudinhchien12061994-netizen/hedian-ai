import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {AssistantResultSchema,VenueSchema,checkLimits,type Result,type Limits,type AssistantResult,type Hub} from "@hedian/contracts";
import {burden,meters,paretoFront,rankScores,type Place} from "@hedian/spatial-core";
import {z} from "zod";
import type {AmapLbsAdapter,Route} from "./amap.ts";
import {constraintReason,publicPlace,type Snapshot} from "./engine.ts";
import {modelJson} from "./model.ts";
import {location} from "./qianyu.ts";
import type {RouteBudget} from "./store.ts";
import {auditContext} from './compute-audit.ts';

const planSchema=z.strictObject({keywords:z.string().trim().min(1).max(32)});
const tool={name:"plan_nearby_search",description:"从用户需求提取附近找店的品类或店名，排除地址与个人资料",parameters:{type:"object",properties:{keywords:{type:"string"}},required:["keywords"],additionalProperties:false}};
const searchRadius=2000;
const nearbySchema=z.object({pois:z.array(z.object({id:z.string().min(1).max(128),name:z.string(),typecode:z.string().optional()}))});
const detailSchema=z.object({id:z.string(),name:z.string(),location:z.string(),type:z.string().optional(),address:z.string().optional(),rating:z.unknown().optional(),cost:z.unknown().optional()});
type Item=AssistantResult["items"][number];
const cityKey=(value:string,adcode?:string)=>{
  if(value.trim())return value.trim().replace(/市$/,"");
  if(adcode&&/^\d{6}$/.test(adcode))return ["11","12","31","50"].includes(adcode.slice(0,2))?adcode.slice(0,2):adcode.slice(0,4);
  return "";
};
const categoryTerms=["咖啡","茶馆","茶楼","川菜","湘菜","粤菜","火锅","烤肉","日料","西餐","甜品","自助餐","素食","海鲜","面馆","书店","披萨","烤鸭","寿司","东北菜","本帮菜","淮扬菜","餐厅"];
const modifiers=/适合聊天|好聊天|评分高|高评分|高分|环境好|不吵|人均(?:预算)?\s*\d{1,4}\s*元?|安静|包间|包厢|人均|预算|评分/g;
export function shopSearchTerms(prompt:string,modelKeywords?:string){
  const clean=(value:string)=>{
    const term=value.replace(modifiers," ").replace(/[，,、/或还是]+/g," ").replace(/\s+/g," ").trim();
    return /^咖啡(?:厅|馆|店)?$/.test(term)?"咖啡馆":term==="茶楼"?"茶馆":term;
  };
  const model=modelKeywords??"";
  const compound=/(?:或|或者|还是|、|，|,|\/)/.test(model)||clean(model).split(/\s+/).length>1;
  const source=`${model} ${prompt}`;
  const matches=categoryTerms.filter(term=>source.includes(term)).map(term=>term==="咖啡"?"咖啡馆":term==="茶楼"?"茶馆":term);
  const terms=compound?matches:[...clean(model).split(/\s+/).filter(Boolean),...matches];
  return [...new Set(terms.map(clean).filter(term=>term.length>0&&term.length<=16))].slice(0,3);
}
export function shopBudget(prompt:string){
  const match=prompt.match(/(?:人均|每人|预算)\s*(?:预算|不超过|最多|控制在|上限|约|[:：])?\s*(\d{1,4}|一?百)(?!\d|\s*(?:分|小时|秒|公里|米|人|次))(?:\s*元)?(左右|上下)?/);
  if(!match)return null;
  const amount=match[1].includes("百")?100:Number(match[1]);
  return match[2]?{min:amount*.8,max:amount*1.2}:{min:0,max:amount};
}

export function assistantRoute(lbs:AmapLbsAdapter,snapshot:Snapshot,member:Snapshot["members"][number],place:Place,city:string,job:RouteBudget):Promise<Route>{
  const care=member.preferences.care??(member.preferences.accessibility?"mobility":undefined);
  const anchor=member.anchor!.coord!;
  return lbs.route(snapshot.mode==="heju"?anchor:place.coord,snapshot.mode==="heju"?place.coord:anchor,
    member.travelMode,city,snapshot.submit.dateTime,job,false,care,snapshot.mode==="heju"?"egress":"access");
}

export async function findShops(lbs:AmapLbsAdapter,snapshot:Snapshot,hub:Hub,jobId:string,prompt:string,requestId:string,agreement?:{result:Result;rule:Limits}):Promise<AssistantResult>{
  const trace:AssistantResult["trace"]=[];
  const traceStep=async<T>(name:string,paramsSummary:string,run:()=>Promise<T>,count:(out:T)=>number)=>{
    const start=performance.now();
    try{const out=await run();trace.push({tool:name,paramsSummary,durationMs:Math.round(performance.now()-start),resultCount:count(out),status:"success"});return out;}
    catch{trace.push({tool:name,paramsSummary,durationMs:Math.round(performance.now()-start),resultCount:0,status:"degraded"});return null;}
  };
  const plan=await traceStep(tool.name,"提取品类关键词",async()=>planSchema.parse(await modelJson(lbs.http,"仅提取可检索的店名或品类，不要把个人信息、地址、安静或包间作为搜索词。",prompt,tool)),()=>1);
  const choices=shopSearchTerms(prompt,plan?.keywords);
  const keywords=choices[0]??"餐厅";
  const requirements=[...new Set(prompt.match(/安静|好聊天|适合聊天|评分高|高评分|高分|环境好|不吵|包间|包厢|无障碍|素食|停车|人均(?:预算)?\s*\d{1,4}\s*元?/g)??[])];
  if(!plan)trace.push({tool:"rules.extract",paramsSummary:"按品类归并",durationMs:0,resultCount:1,status:"success"});
  const budget=shopBudget(prompt),preferRating=/评分高|高分|高评分/.test(prompt);
  const center=hub.center.coord,limit=Math.max(2,Math.min(3,Math.floor(12/snapshot.members.length)));
  const task="assistant:"+requestId,toolBudget={key:task,remaining:6},routeBudget={key:task,remaining:limit*snapshot.members.length};
  const client=new Client({name:"hedian-assistant",version:"1.0"});
  let connected=false;
  const mcp=async(name:string,args:Record<string,string>)=>{
    if(!lbs.key)throw Error("unconfigured");
    if(!connected){
      const url=new URL("https://mcp.amap.com/mcp");url.searchParams.set("key",lbs.key);
      const transport=new StreamableHTTPClientTransport(url,{fetch:(input,init)=>{
        const isTool=typeof init?.body==="string"&&JSON.parse(init.body).method==="tools/call";
        return lbs.store.physical(isTool?"basicSearch":"mcpProtocol",isTool?toolBudget:undefined,()=>lbs.http(input,{...init,redirect:"error",signal:AbortSignal.any([AbortSignal.timeout(7000),...(init?.signal?[init.signal]:[])])}));
      }});
      await client.connect(transport);connected=true;
    }
    const r=await client.callTool({name,arguments:args},undefined,{timeout:8000});
    const text=Array.isArray(r.content)?r.content.find(v=>v.type==="text")?.text:undefined;
    if(r.isError||typeof text!=="string")throw Error("invalid MCP result");
    return JSON.parse(text);
  };
  const cachedStep=async<T>(name:string,args:Record<string,string>,summary:string,load:()=>Promise<T>,count:(out:T)=>number)=>{
    const shape=["assistant-v1",name,args],hit=lbs.store.peek("poi",shape)!==undefined;
    const value=await traceStep(name,summary,()=>lbs.store.cached("poi",shape,load),count);
    trace[trace.length-1].cached=hit;return value;
  };
  let places:Place[]=[],rest=false,matched=keywords;
  try{
    const around={location:location(center),radius:String(searchRadius)};
    let nearby:z.infer<typeof nearbySchema>['pois']=[];
    // Bound discovery separately so POI detail validation retains its own quota.
    for(const [i,term] of choices.entries()){
      if(toolBudget.remaining<=3)break;
      matched=term;
      const args={...around,keywords:term};
      const rows=await cachedStep('maps_around_search',args,`周边 2000 米品类检索：${term}`,async()=>nearbySchema.parse(await mcp('maps_around_search',args)).pois,rows=>rows.length);
      if(!rows){rest=true;break;}
      if(rows.length){
        nearby=[...nearby,...rows];
        if(rows.length>=2)break;
      }
    }
    for(const poi of [...new Map(nearby.map(p=>[p.id,p])).values()].slice(0,Math.min(limit,Math.max(0,toolBudget.remaining-1)))){
      if(toolBudget.remaining===0)break;
      const detail=await cachedStep("maps_search_detail",{id:poi.id},"公开 POI 详情",async()=>{
        const d=detailSchema.parse(await mcp("maps_search_detail",{id:poi.id}));
        if(d.id!==poi.id)throw Error("mismatched POI");
        const entry=lbs.places({pois:[{...d,typecode:poi.typecode,biz_ext:{rating:d.rating,cost:d.cost}}]})[0];
        if(!entry)throw Error("invalid POI");return entry;
      },()=>1);
      if(!detail){rest=true;break;}places.push(detail);
    }
    if((rest||!nearby.length)&&toolBudget.remaining>0){
      const args={...around,keywords:matched};
      const summary=rest?'搜索服务异常，改用周边检索':'品类搜索为空，交叉核对周边地点';
      rest=true;
      const result=await cachedStep("rest.place.around",args,summary,async()=>{
        const data=await lbs.get("/v3/place/around",{...args,offset:"12",extensions:"all",sortrule:"weight"},"basicSearch",toolBudget);
        if(!Array.isArray(data?.pois))throw Error("invalid POIs");return lbs.places(data);
      },rows=>rows.length);
      places=[...places,...result??[]];
    }
  }finally{await client.close();}
  const verified:{item:Item;normalized:number[]}[]=[];
  const city=snapshot.members.find(m=>m.anchor?.city)?.anchor?.city
    ??(await lbs.reverseGeocode(snapshot.members[0].anchor!.coord!,task)).city;
  const cityAdcode=snapshot.members.find(m=>m.anchor?.city)?.anchor?.adcode;
  const nearbyPlaces=[...new Map(places
    .filter(p=>p.poiId&&meters(center,p.coord)<=searchRadius&&publicPlace(p)&&(!p.city||cityKey(p.city,p.adcode)===cityKey(city,cityAdcode)))
    .map(p=>[p.poiId!,{...p,city:p.city||city}])).values()];
  const priced=nearbyPlaces.filter(p=>!budget||!p.cost||(p.cost>=budget.min&&p.cost<=budget.max));
  const preference=(a:{cost?:number|null;rating?:number|null},b:typeof a)=>(budget?Number(!a.cost)-Number(!b.cost):0)||(preferRating?(b.rating??0)-(a.rating??0):0);
  const priceNote=budget?`人均参考价${budget.min?`${budget.min.toFixed(0)} 至 `:"不超过 "}${budget.max.toFixed(0)} 元，排除 ${nearbyPlaces.length-priced.length} 家超出范围的地点。` : "";
  if(budget)trace.push({tool:"hedian.price",paramsSummary:priceNote,durationMs:0,resultCount:priced.filter(p=>p.cost).length,status:"success"});
  for(const p of priced.sort(preference).slice(0,limit)){
    const start=performance.now();
    const interfaces:Record<string,{sent:number;cacheHits:number}>={};
    const routes=await auditContext.run({interfaces,credits:0},()=>Promise.all(snapshot.members.map(m=>assistantRoute(lbs,snapshot,m,p,city,routeBudget))));
    const calls=Object.values(interfaces).reduce((sum,r)=>sum+r.sent,0),hits=Object.values(interfaces).reduce((sum,r)=>sum+r.cacheHits,0);
    const valid=routes.filter((r):r is Extract<Route,{status:"ok"}>=>r.status==="ok");
    trace.push({tool:"amap.route",paramsSummary:`核验 ${routes.length} 位成员，实调 ${calls} 次，缓存 ${hits} 次`,durationMs:Math.round(performance.now()-start),resultCount:valid.length,status:valid.length===routes.length?"success":"degraded",cached:calls===0&&hits===routes.length});
    if(routes.some((r,i)=>constraintReason(snapshot.members[i],p,r,true,snapshot.mode)))continue;
    const memberMinutes=valid.map((r,i)=>({memberId:snapshot.members[i].memberId,minutes:r.rawMinutes}));
    if(agreement){
      const {ok,excess,groupOver}=checkLimits(agreement.result,memberMinutes.map(m=>({memberId:m.memberId,rawMinutes:m.minutes})),agreement.rule);
      trace.push({tool:'hedian.agreement',paramsSummary:ok?'个人绕行与全组净增复核通过':`排除该店，个人未通过 ${excess.length} 人，全组超出 ${groupOver} 秒`,durationMs:0,resultCount:Number(ok),status:'success'});
      if(!ok)continue;
    }
    const raw=memberMinutes.map(m=>m.minutes),farthestMinutes=Math.max(...raw);
    verified.push({item:{name:p.name,poiId:p.poiId!,coord:p.coord,rating:p.rating??null,cost:p.cost??null,matchReason:`${!p.cost?"价格未知，需向商家确认。":""}「${keywords}」全员路线通过时间核验。${requirements.length?requirements.join("、")+"需向商家确认。":""}`,memberMinutes,farthestMinutes,farthestMemberIds:memberMinutes.filter(m=>m.minutes===farthestMinutes).map(m=>m.memberId),spreadMinutes:farthestMinutes-Math.min(...raw)},normalized:valid.map((r,i)=>{const m=snapshot.members[i];return burden(m.travelMode,r.rawMinutes,r.transfers,r.walkingMinutes,m.maxMinutes,m.preferences.care??(m.preferences.accessibility?"mobility":null)).normalizedBurden;})});
    await lbs.store.cached("poi",["venue",p.poiId],async()=>VenueSchema.parse({...p,city:p.city||city}));
  }
  const rankStart=performance.now();
  const {scores}=rankScores(verified.map(v=>({normalized:v.normalized,weather:null,preference:null,vibrancy:null,livingCircle15:null})),snapshot.mode);
  const front=paretoFront(verified.map(v=>v.normalized));
  const items=verified.map((v,i)=>({...v,score:scores[i].total,front:front[i]})).sort((a,b)=>Number(b.front)-Number(a.front)||a.score-b.score||preference(a.item,b.item)||a.item.poiId.localeCompare(b.item.poiId)).map(v=>v.item);
  trace.push({tool:"hedian.rank",paramsSummary:"比较每位成员的预算占比和负担差距",durationMs:Math.round(performance.now()-rankStart),resultCount:items.length,status:"success"});
  const unknown=budget?items.filter(p=>!p.cost).length:0;
  const empty=!places.length?(trace.some(s=>s.tool==='rest.place.around'&&s.status==='degraded')?'周边检索暂不可用，请稍后重试。':'周边 2 公里内未找到可核验的门店，请更换品类。'):
    !nearbyPlaces.length?'返回地点未通过城市、范围或公共地点核验。':!priced.length?'已查到的门店均超出价格范围。':
    trace.some(s=>s.tool==='hedian.agreement'&&!s.resultCount)?'未找到同时满足路线和绕行约定的门店。':'本轮没有门店通过全员路线与出行条件核验。';
  return AssistantResultSchema.parse({jobId,candidateId:hub.candidateId,source:`${plan?"llm":"rules"}+${rest?"rest":"mcp"}`,summary:priceNote+(items.length?`${matched!==keywords?`改查${matched}，`:''}${items.length} 家通过全员路线核验。${unknown?`其中 ${unknown} 家价格未知，不计作预算达标。`:""}${preferRating?"同组按已知评分优先。":""}`:empty),items,trace});
}
