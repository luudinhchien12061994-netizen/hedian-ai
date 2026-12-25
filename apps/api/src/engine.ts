import {ExplanationSchema,ResultSchema,type Care,type Coord,type Hub,type Leg,type Member,type Mode,type SpatialComputeResult,type Submit} from "@hedian/contracts";
import {CARE_RULES} from "@hedian/contracts";
import {budgets,burden,coverage,distinctAreas,grid,itinerary,livingCircle15,mean,meters,paretoFront,rankScores,seeds,type Observations,type Place} from "@hedian/spatial-core";
import {AmapLbsAdapter,type Route} from "./amap.ts";
import {AmapMcpAdapter,isoScope} from "./qianyu.ts";
import {intersectAreas} from "@hedian/spatial-core";
import {fail,hash,now} from "./store.ts";
import {modelJson} from "./model.ts";
import {auditContext,meter} from "./compute-audit.ts";

export type Snapshot={mode:Mode;version:number;members:Member[];submit:Submit;original?:import("@hedian/contracts").Venue;additionalVenues?:Place[]};
type EventSink=(stage:string,message:string,percent:number)=>void;
const indoors=(p:Place)=>["cafe","food","market","pharmacy","culture","shopping"].includes(p.category);
const careOf=(m:Member)=>m.preferences.care??(m.preferences.accessibility?"mobility":null);
type GoodRoute=Extract<Route,{status:"ok"}>;
export function ordinaryComparisonRoute(route:Route):Route {
  if(route.status!=="ok")return route;
  return route.plainRoute??(route.planIndex===undefined?route:{status:"unknown"});
}
export function routeExposure(mode:Member["travelMode"],route:GoodRoute):number|null {
  if(["walking","bicycling"].includes(mode))return 1;
  if(mode==="driving"&&route.walkingMinutes===null)return 0;
  return route.walkingMinutes!==null?Math.min(1,route.walkingMinutes/Math.max(.01,route.rawMinutes)):null;
}
export function routeSummary(routes:{rawMinutes:number}[]){
  const minutes=routes.map(route=>route.rawMinutes);
  return {maxRawMinutes:minutes.length?Math.max(...minutes):0,
    rawRangeMinutes:minutes.length?Math.max(...minutes)-Math.min(...minutes):0};
}
const realWalk=(m:Member,r:GoodRoute)=>m.travelMode==="walking"?r.rawMinutes:m.travelMode==="driving"?null:r.measuredWalk??null;
function candidateWalk(m:Member,r:GoodRoute,mode:Mode){
  if(m.travelMode==="walking")return r.rawMinutes;
  return m.travelMode==="transit"?(mode==="heju"?r.egressWalk:r.accessWalk)??null:null;
}
function careCheck(m:Member,r:GoodRoute,mode:Mode){
  const care=careOf(m);
  if(!care||!["walking","transit"].includes(m.travelMode))return null;
  const rule=CARE_RULES[care],w=candidateWalk(m,r,mode),t=m.travelMode==="walking"?0:r.measuredTransfers??null;
  const label=m.travelMode==="walking"?"全程步行":mode==="heju"?"出站步行":"到站步行";
  const detail=`${label} ${w===null?"未知":w.toFixed(1)+" 分钟"}（关怀上限 ${rule.maxWalk} 分钟），换乘 ${t??"未知"} 次（关怀上限 ${rule.maxTransfers} 次）。只控制步行时长与换乘次数，不核验电梯或无障碍设施。`;
  return {detail,reason:w===null||t===null?"unknown" as const:w>rule.maxWalk||t>rule.maxTransfers?"careLimit" as const:null};
}
export function constraintReason(m:Member,p:Place,r:Route,withCare=true,mode:Mode="heju"){
  if(r.status!=="ok")return r.status;
  const {avoid,indoorRequired}=m.preferences;
  if(avoid.some(v=>!["transfers","tooManyTransfers"].includes(v))||(avoid.length&&r.transfers===null)||(indoorRequired&&["region","other"].includes(p.category)))return "unknown";
  if(r.rawMinutes>(m.hardMaxMinutes??m.maxMinutes??budgets[m.travelMode]))return "overLimit";
  if((indoorRequired&&!indoors(p))||avoid.some(v=>v==="transfers"?Number(r.transfers)>0:Number(r.transfers)>1))return "excluded";
  return withCare?careCheck(m,r,mode)?.reason??null:null;
}
type Entry={hub:Hub;obs:Observations;cost:(number|null)[]};
function rank(entries:Entry[],mode:Mode,limit:number,compareAll=false){
  const first=rankScores(entries.map(e=>({...e.obs,vibrancy:null})),mode).scores;
  const front=paretoFront(entries.map(e=>e.cost));
  const order=(a:Entry,b:Entry)=>a.hub.score.total-b.hub.score.total||a.hub.candidateId.localeCompare(b.hub.candidateId);
  const kept=entries.map((e,i)=>({...e,hub:{...e.hub,score:first[i]}})).filter((_,i)=>front[i]).sort(order);
  const selected=compareAll?entries.map(e=>({...e,hub:{...e.hub}})):distinctAreas(kept,e=>e.hub.center.coord).selected.slice(0,limit);
  const {weights,scores}=rankScores(selected.map(e=>e.obs),mode);
  selected.forEach((e,i)=>e.hub.score=scores[i]);
  const paretoIds=new Set(kept.map(e=>e.hub.candidateId));
  return {hubs:selected.sort((a,b)=>Number(paretoIds.has(b.hub.candidateId))-Number(paretoIds.has(a.hub.candidateId))||order(a,b)).map(e=>e.hub),weights,pareto:kept.length,paretoIds};
}
const livingDefaults=["market","pharmacy","park","transport"];
export const residential=(p:Place)=>p.category==="residential"&&!/生活区|教师公寓|员工|宿舍|基地|干休所|招待所|公寓式酒店|项目部|家属楼|家属院|大院|物业|门卫|值班|停车场|配套/.test(p.name);
export const publicPlace=(p:Place)=>Array.from(p.name.trim()).length>=3&&
  ["food","shopping","cafe","park","culture"].includes(p.category)&&
  !/暂停营业|暂停开放|停止营业|已闭店/.test(p.name)&&
  !/^050[34]/.test(p.typecode??"")&&!/快餐|麦当劳|肯德基|汉堡王|华莱士|萨莉亚|饺子|拉面|小吃|便利店|菜市场|排骨年糕|煎饼|馄饨|包子铺/.test(p.name)&&
  !/研究所|研究院|学校|传媒|幼儿园|写字楼|杂志社|科创中心|办公|宿舍|生活区|纪念室|企业展|公司|竹居|流动图书馆|酒店书|大堂吧|凉茶博物馆|神玉艺术馆/.test(p.name)&&
  (p.category!=="park"||/公园|园林|景区|故居|广场|花园|湿地/.test(p.name));
export function venuePriority(p:Place,categories:string[]){
  const quality=(/^06010[12]/.test(p.typecode??"")?8:0)+((p.rating??0)>=4.5?4:(p.rating??0)>=4.2?2:0);
  const appeal=["shopping","food","cafe"].includes(p.category)?3:0;
  return (categories.includes(p.category)?10:0)+appeal+quality;
}
export function profileVibrancy(profile?:Record<string,unknown>){
  const overview=profile?.["总览"] as Record<string,unknown>|undefined;
  const raw=overview?.["总设备数"]??profile?.deviceCount??profile?.count;
  if(typeof raw!=="number"&&(typeof raw!=="string"||!/^(\d+|\d{1,3}(,\d{3})+)$/.test(raw.trim())))return null;
  const devices=Number(String(raw).replaceAll(",",""));
  return Number.isSafeInteger(devices)&&devices>=0?Math.min(1,Math.log10(Math.max(10,devices))/6):null;
}
export function facilityCenters(homes:Place[]){
  const areas=distinctAreas(homes.filter(residential),p=>p.coord).selected.slice(0,3);
  if(areas.length<3)return areas.map(p=>p.coord);
  const pairs=[[0,1,2],[0,2,1],[1,2,0]].sort(([a,b],[c,d])=>meters(areas[a].coord,areas[b].coord)-meters(areas[c].coord,areas[d].coord));
  const [a,b,c]=pairs[0].map(i=>areas[i].coord);
  return [{...a,lon:(a.lon+b.lon)/2,lat:(a.lat+b.lat)/2},c];
}
export class AgentOrchestrator {
  lbs:AmapLbsAdapter;links=new AmapMcpAdapter();
  constructor(lbs:AmapLbsAdapter){this.lbs=lbs;}
  async explain(hub:Hub,weather:string,profile:SpatialComputeResult["qianyuProfiles"][number]|undefined,next?:Hub){
    const minutes=hub.members.map(m=>m.rawMinutes.toFixed(1)).join("、");
    const evidence=[`路线用时 ${minutes} 分钟`,`最长 ${hub.maxRawMinutes.toFixed(1)} 分钟，极差 ${hub.rawRangeMinutes.toFixed(1)} 分钟`,`最大预算占比 ${(hub.score.tMax*100).toFixed(1)}%，归一化方差 ${hub.score.variance.toFixed(4)}`,`天气：${weather}`,profile?"千舆到访画像已缓存":"尚无千舆画像，活力权重为零"];
    if(profile)evidence.push(`千舆画像观测窗口 ${profile.startTime} ~ ${profile.endTime}`);
    if(hub.score.vibrancy!==null)evidence.push(`千舆活力 ${hub.score.vibrancy.toFixed(3)}，按设备数的常用对数除以 6 归一，仅在同组均有数据时计权`);
    if(next)evidence.push(`与下一候选的目标分差 ${(next.score.total-hub.score.total).toFixed(4)}`);
    const fallback={deterministic:true,summary:`${hub.center.name}的成员行程分别为 ${minutes} 分钟。最长与最短相差 ${hub.rawRangeMinutes.toFixed(1)} 分钟，综合目标值 ${hub.score.total.toFixed(3)}。`,evidence,evidenceDeterministic:true,summarySource:"rules" as const};
    const model=await modelJson(this.lbs.http,"仅根据证据用中文解释，返回 JSON {summary,evidence}。",JSON.stringify(evidence));
    const parsed=ExplanationSchema.safeParse({...model,deterministic:false,evidenceDeterministic:true,summarySource:"llm"});
    return parsed.success?{...parsed.data,evidence}:fallback;
  }
  async compute(job:string,snapshot:Snapshot,sink:EventSink):Promise<SpatialComputeResult> {
    return auditContext.run({interfaces:Object.fromEntries(["/v3/geocode/regeo","/v3/distance","/v3/place/around","/v3/weather/weatherInfo","/v3/direction/walking","/v3/direction/driving","/v3/direction/transit/integrated","/v4/direction/bicycling","amap-mcp","qianyu/profile","qianyu/isochrone","qianyu/personal-map"].map(k=>[k,{sent:0,cacheHits:0}])),credits:0},()=>this.run(job,snapshot,sink));
  }
  private async run(job:string,snapshot:Snapshot,sink:EventSink):Promise<SpatialComputeResult> {
    const stageMs:Record<string,number>={};let stage="",start=performance.now();
    const finish=()=>{if(stage)stageMs[stage]=Math.round(performance.now()-start);};
    const emit:EventSink=(s,m,p)=>{finish();stage=s;start=performance.now();sink(s,m,p);};
    const {mode,submit,members,original}=snapshot;
    const fullComparison=mode==="heju"&&Boolean(submit.fullComparison||original);
    emit("geocoding","核对模糊锚点与城市",6);
    const locations=await Promise.all(members.map(async m=>{
      const anchor=m.anchor!;
      const region=anchor.city&&anchor.adcode?anchor:await this.lbs.reverseGeocode(anchor.coord!,job);
      return {coord:anchor.coord!,city:region.city!,adcode:region.adcode!,travelMode:m.travelMode,maxMinutes:m.maxMinutes};
    }));
    const cityKey=(value:string,adcode?:string)=>{
      if(value.trim())return value.trim().replace(/市$/,"");
      if(adcode&&/^\d{6}$/.test(adcode))return ["11","12","31","50"].includes(adcode.slice(0,2))?adcode.slice(0,2):adcode.slice(0,4);
      return "";
    };
    if(new Set(locations.map(l=>cityKey(l.city,l.adcode))).size!==1)fail(422,"CITY_MISMATCH","成员必须位于同一城市");
    const city=locations[0].city;
    if(original&&cityKey(original.city,original.adcode)!==cityKey(city,locations[0].adcode))fail(422,"CITY_MISMATCH","原定地点和成员必须在同一城市");
    if((snapshot.additionalVenues??[]).some(place=>!place.city||cityKey(place.city,place.adcode)!==cityKey(city,locations[0].adcode)))
      fail(422,"CITY_MISMATCH","新增门店与成员不在同一城市");
    emit("candidate_generation","生成几何中位数、加权中位数和网格种子",14);
    const centers=seeds(locations);
    const route=(a:Coord,b:Coord,m:Member,care?:Care)=>this.lbs.route(mode==="heju"?a:b,mode==="heju"?b:a,m.travelMode,city,submit.dateTime,job,false,care,mode==="heju"?"egress":"access");
    const budget=(m:Member)=>m.hardMaxMinutes??m.maxMinutes??budgets[m.travelMode];
    const samples:{coord:Coord;reachable:(boolean|null)[]}[]=[];
    const candidateSamples=new Map<string,{coord:Coord;reachable:(boolean|null)[]}>();
    emit("matrix_screening","按方式与预算核验种子",22);
    let coarseCalls=0;
    const tested:{p:Coord;cost:number}[]=[];
    for(const p of centers){
      let times:(number|null)[]=members.map(()=>null);
      const drivers=locations.map((l,i)=>l.travelMode==="driving"&&mode==="heju"?i:-1).filter(i=>i>=0);
      const need=members.length-drivers.length+Number(drivers.length>0);
      if(coarseCalls+need>8)break;
      coarseCalls+=need;
      if(drivers.length){const batch=await this.lbs.distanceMatrix(drivers.map(i=>locations[i].coord),p,job,submit.dateTime).catch(()=>[]);drivers.forEach((i,j)=>times[i]=batch[j]??null);}
      const nonDrivers=members
        .map((m,i)=>({m,i}))
        .filter(({i})=>!drivers.includes(i));
      const routed=await Promise.all(nonDrivers.map(async({m,i})=>{
        const r=await route(locations[i].coord,p,m);
        return {i,r};
      }));
      for(const {i,r} of routed)if(r.status==="ok")times[i]=r.rawMinutes;
      samples.push({coord:p,reachable:times.map((t,i)=>t===null?null:t<=budget(members[i]))});
      tested.push({p,cost:Math.max(...times.map((t,i)=>t===null?Infinity:t/budget(members[i])))});
    }
    const ordered=[...tested.sort((a,b)=>a.cost-b.cost).map(t=>t.p),...centers].filter((p,i,a)=>a.indexOf(p)===i);
    emit("poi_enrichment","查询种子附近的公共地点",36);
    const categories=[...new Set(members.flatMap(m=>m.preferences.categories))];
    const home=mode==="hexie";
    const requested=fullComparison&&categories.length===1?categories[0]:undefined;
    const purpose=requested??(original?.category==="food"||original?.category==="cafe"?original.category:undefined);
    const tea=purpose==="cafe"&&original?.typecode?.startsWith("0506");
    const types=home?"120300":purpose==="food"?"050100|050200":tea?"050600":purpose==="cafe"?"050500|050600":"060100|050100|050200|050500|050600";
    const searches:NonNullable<SpatialComputeResult["audit"]>["searches"]=[];
    let pois:Place[]=[];
    const query=async(p:Coord,filter:string,purpose:string,radius=2000,sort="distance")=>{
      const used=()=>this.lbs.store.usage("job",job,"basicSearch");
      const before=used(),found=await this.lbs.searchAround(p,filter,job,radius,sort).catch(()=>[]);
      searches.push({purpose,count:found.length,physical:used()-before});
      pois=[...new Map([...pois,...found].map(v=>[v.poiId,v])).values()];
    };
    for(const p of ordered.slice(0,home?1:2))await query(p,types,home?"住宅片区":"会合地点",home?4000:2000,"weight");
    const extraTypes:Record<string,string>={culture:"140100|140200|140300|140400|140500",park:"110100",cafe:"050500",shopping:"060100",food:"050000"};
    const preferred=["shopping","food","cafe","park"].filter(k=>categories.includes(k));
    const missingCategory=preferred.find(k=>extraTypes[k]&&!pois.some(p=>p.category===k))
      ??categories.find(k=>extraTypes[k]&&!pois.some(p=>p.category===k));
    if(home){
      for(const center of facilityCenters(pois))await query(center,"060400|090600|110100|150500|150700","周边生活设施",3000);
    }
    else if(missingCategory)await query(ordered[0],extraTypes[missingCategory],"补查偏好类别");
    else if(ordered[2])await query(ordered[2],types,"补查片区");
    const matched=(p:Place)=>venuePriority(p,categories)+Number(members.some(m=>m.preferences.indoorRequired)&&indoors(p));
    pois.sort((a,b)=>matched(b)-matched(a)||meters(a.coord,ordered[0])-meters(b.coord,ordered[0]));
    const pool=home?pois.filter(residential):pois.filter(p=>publicPlace(p)&&(!purpose||p.category===purpose)&&(!tea||p.typecode?.startsWith('0506')));
    const {selected,nearby:alternates}=distinctAreas(pool,p=>p.coord);
    const additional=[...new Map((snapshot.additionalVenues??[])
      .filter(p=>p.poiId&&p.poiId!==original?.poiId).map(p=>[p.poiId!,p])).values()];
    const routeCapacity=Math.max(1,Math.floor(64/members.length));
    const generatedLimit=Math.max(0,Math.min(Math.max(4,2*submit.options.candidateLimit)-additional.length,
      routeCapacity-additional.length-(original?1:0)));
    const generated=[...selected,...alternates].filter(p=>!original||p.poiId!==original.poiId)
      .slice(0,generatedLimit).filter(p=>!additional.some(v=>v.poiId===p.poiId));
    const choices=[...generated,...additional];
    if(original)choices.unshift(original);
    let originalCheck:NonNullable<SpatialComputeResult["audit"]>["original"];
    let checked=0;
    emit("weather_enrichment","核对目标日期的城市预报",49);
    const weather=submit.weatherPolicy==="ignore"?null:await this.lbs.weather(locations[0].adcode,submit.dateTime,job).catch(()=>null);
    emit("qianyu_enrichment","逐人核验高德真实路线；随后读取可用的千舆缓存",55);
    const diagnostics:SpatialComputeResult["diagnostics"]=[];
    const primary:Entry[]=[],ordinary:Entry[]=[],hasCare=members.some(m=>careOf(m));
    const checkedCandidatesRaw:{candidateId:string;name:string;coord:Coord;baseEligible:boolean;eligible:boolean;reason:"overLimit"|"careLimit"|"noRoute"|"unknown"|"excluded"|undefined;
      maxRawMinutes:number|null;totalMinutes:number|null;rawRangeMinutes:number|null}[]=[];
    const profiles:SpatialComputeResult["qianyuProfiles"]=[];
    const enoughCalls=(n:number)=>this.lbs.store.usage("job",job,"lbs")+n<=64;
    const candidateConcurrency=home?2:3;let candidateRouteReservations=0;
    for(let offset=0;offset<choices.length;offset+=candidateConcurrency){
      const batch=choices.slice(offset,offset+candidateConcurrency);
      await Promise.all(batch.map(async(p,batchIndex)=>{
      const ci=offset+batchIndex;
      if(this.lbs.store.usage("job",job,"lbs")+candidateRouteReservations+members.length>64)return;
      candidateRouteReservations+=members.length;
      checked++;
      const candidateId="cand_"+hash(p.poiId??locationKey(p.coord)).slice(0,14);
      let routes:Route[];
      try{routes=await Promise.all(members.map((m,i)=>route(locations[i].coord,p.coord,m,careOf(m)??undefined)));}
      finally{candidateRouteReservations-=members.length;}
      const plainRoutes=routes.map(ordinaryComparisonRoute);
      const reachable=routes.map((r,i)=>r.status==="ok"?r.rawMinutes<=budget(members[i]):r.status==="noRoute"?false:null);
      candidateSamples.set(candidateId,{coord:p.coord,reachable});
      let eligible=true,baseEligible=true,reasonForCandidate:typeof diagnostics[number]["reason"]|undefined;
      const legs:Leg[]=[];
      for(const [i,r] of routes.entries()){
        const m=members[i];
        const plain=plainRoutes[i];
        const reason=constraintReason(m,p,r,true,mode);
        const baseReason=constraintReason(m,p,plain,false,mode);
        if(baseReason)baseEligible=false;
        reasonForCandidate??=reason??baseReason??undefined;
        if(reason){
          eligible=false;
          // Only offer a time adjustment when it clears every other check on this exact route.
          const requiredMinutes=reason==='overLimit'&&r.status==='ok'&&m.hardMaxMinutes==null&&r.rawMinutes<=240&&
            !constraintReason({...m,maxMinutes:240},p,r,true,mode)?Math.ceil(r.rawMinutes):undefined;
          diagnostics.push({
            memberId:m.memberId,
            candidateId,
            reason,
            requiredMinutes,
            detail:r.status==="ok"&&careCheck(m,r,mode)?.reason===reason
              ? careCheck(m,r,mode)?.detail
              : r.status==="noRoute"
                ? "No route evidence was returned for this member and candidate; try another travel mode or recompute."
                : undefined,
            overByMinutes:r.status==="ok"&&!reachable[i]?r.rawMinutes-budget(m):null,
          });
        }
        if(plain.status==="ok")legs.push({memberId:m.memberId,rawMinutes:plain.rawMinutes,...burden(m.travelMode,plain.rawMinutes,plain.transfers,plain.walkingMinutes,m.maxMinutes),route:{distanceMeters:plain.distanceMeters,transfers:m.travelMode==="transit"?plain.measuredTransfers??null:plain.transfers,walkingMinutes:realWalk(m,plain),candidateSideWalkingMinutes:candidateWalk(m,plain,mode),walkingMeters:plain.walkingMeters,mode:m.travelMode,polyline:plain.polyline,timeBasis:plain.timeBasis??"queryTime"},navigationDeeplink:submit.options.includeDeeplinks&&p.poiId?this.links.navigation(mode==="heju"?p:{coord:locations[i].coord,name:"工作区域",category:"region"},m.travelMode):null});
      }
      const complete=routes.length===members.length&&routes.every(r=>r.status==="ok");
      const rawMinutes=complete?routes.filter((r):r is GoodRoute=>r.status==="ok").map(r=>r.rawMinutes):[];
      const maximum=complete?Math.max(...rawMinutes):null,minimum=complete?Math.min(...rawMinutes):null;
      checkedCandidatesRaw.push({candidateId,name:p.name,coord:p.coord,baseEligible,eligible,reason:reasonForCandidate,
        maxRawMinutes:maximum,totalMinutes:complete?rawMinutes.reduce((sum,value)=>sum+value,0):null,
        rawRangeMinutes:maximum!==null&&minimum!==null?maximum-minimum:null});
      if(original&&p===original){
        originalCheck={place:original,candidateId,eligible,members:routes.map((r,i)=>{
          const member=members[i];
          return {memberId:member.memberId,status:r.status,reason:constraintReason(member,p,r,true,mode),
            rawMinutes:r.status==="ok"?r.rawMinutes:null,overLimit:r.status==="ok"?r.rawMinutes>budget(member):null,
            walking:r.status==="ok"?candidateWalk(member,r,mode):null,transfers:r.status==="ok"?r.measuredTransfers??null:null};
        })};
      }
      const weatherCost=(plans:Route[])=>{
        const exposure=plans.map((r,i)=>r.status==="ok"?routeExposure(members[i].travelMode,r):null);
        return weather?.severity!=null&&exposure.every(x=>x!==null)&&p.category!=="region"?weather.severity*mean(exposure as number[])*(indoors(p)?.5:1):null;
      };
      const preferenceHits=members.filter(m=>m.preferences.categories.length).map(m=>mean(m.preferences.categories.map(k=>Number(k===p.category))));
      const facilities=mode==="hexie"?(categories.length?categories:livingDefaults):[];
      const nearby=pois.filter(x=>x.poiId!==p.poiId&&(home||publicPlace(x)))
        .sort((a,b)=>venuePriority(b,categories)-venuePriority(a,categories)||meters(a.coord,p.coord)-meters(b.coord,p.coord));
      const stopCategories=home?facilities:[...new Set([...preferred,...nearby.map(s=>s.category)])].filter(k=>k!==p.category&&k!=="other");
      const stops=stopCategories.map(k=>nearby.find(x=>x.category===k&&x.name!==p.name)).filter((x):x is Place=>!!x).slice(0,home?facilities.length:3);
      const times=new Map<string,number>(),pair=(a:Place,b:Place)=>`${a.poiId}:${b.poiId}`;
      const measuredFacilities=new Set<string>();
      const walk=async(a:Place,b:Place)=>{
        if(!enoughCalls(Math.max(0,choices.length-ci-1)*members.length+1))return;
        const r=await this.lbs.route(a.coord,b.coord,"walking",city,submit.dateTime,job);
        if(home&&r.status!=="unknown")measuredFacilities.add(b.category);
        if(r.status==="ok")times.set(pair(a,b),r.rawMinutes);
      };
      // Micro-itinerary walks are explanatory evidence, not part of the fairness
      // ranking. Do not spend route quota on candidates already rejected by a
      // member's hard constraints.
      if(home&&p.poiId)for(let i=0;i<stops.length;i+=2)await Promise.all(stops.slice(i,i+2).map(other=>walk(p,other)));
      const micro=home?stops.flatMap(s=>{
        const minutes=times.get(pair(p,s));
        return minutes!==undefined&&minutes<=15?[{name:s.name,category:s.category,coord:s.coord,poiId:s.poiId,order:0,walkFromPreviousMinutes:minutes,stayMinutes:0}]:[];
      }).map((s,i)=>({...s,order:i+1})):itinerary(p,stops,submit.durationMinutes,(a,b)=>times.get(pair(a,b))??null,categories);
      const cell=grid(p.coord);
      const cached=this.lbs.q.peekProfile(p.coord);
      if(cached)profiles.push({...cached,candidateId});
      const normalized=legs.map(l=>l.normalizedBurden);
      const coverage15=livingCircle15(facilities,stops.map(s=>({category:s.category,minutes:times.get(pair(p,s))??null})))??(measuredFacilities.size?0:null);
      // A partially measured coverage is a lower bound for scoring, insufficient to discard another home.
      const coverageCost=coverage15!==null&&facilities.every(k=>measuredFacilities.has(k))?1-coverage15:null;
      const costs=(v:number[])=>home?[...v,coverageCost]:v;
      const obs={normalized,vibrancy:profileVibrancy(cached?.profile),weather:weatherCost(plainRoutes),preference:!home&&preferenceHits.length&&p.poiId?mean(preferenceHits):null,livingCircle15:coverage15};
      const {city:_,...publicPlaceData}=p;
      const hub:Hub={candidateId,rank:0,feasible:true,...(additional.some(v=>v.poiId===p.poiId)?{selectionSource:"assistant" as const}:{}),center:{...publicPlaceData,gridKey:cell.gridKey},score:{} as Hub["score"],members:legs,isochrones:null,microItinerary:home?micro:[],deeplinks:{personalMapUrl:null,taxiUrls:submit.options.includeDeeplinks&&p.poiId?[this.links.taxi(p)]:[]},sources:[{provider:"amap-lbs",observedAt:routes.find((r):r is GoodRoute=>r.status==="ok")?.observedAt??now(),status:"fresh"}],explanation:{deterministic:true,summary:"",evidence:[]},...routeSummary(legs)};
      if(baseEligible)ordinary.push({hub,obs,cost:costs(normalized)});
      if(eligible){
        const cared=routes.flatMap((r,i)=>{
          if(r.status!=="ok")return [];
          const m=members[i],c=careOf(m),l=legs.find(leg=>leg.memberId===m.memberId);
          const useCare=!!c&&["transit","walking"].includes(m.travelMode);
          const source=useCare?r:plainRoutes[i];
          if(source.status!=="ok")return [];
          const base=l??{memberId:m.memberId,rawMinutes:source.rawMinutes,...burden(m.travelMode,source.rawMinutes,source.transfers,source.walkingMinutes,m.maxMinutes),route:{distanceMeters:source.distanceMeters,transfers:source.measuredTransfers??source.transfers,walkingMeters:source.walkingMeters,walkingMinutes:realWalk(m,source),candidateSideWalkingMinutes:candidateWalk(m,source,mode),mode:m.travelMode,polyline:source.polyline,timeBasis:source.timeBasis??"queryTime"},navigationDeeplink:null};
          return [{...base,rawMinutes:source.rawMinutes,...burden(m.travelMode,source.rawMinutes,source.transfers,source.walkingMinutes,m.maxMinutes,useCare?c??undefined:undefined),route:{...base.route,distanceMeters:source.distanceMeters,transfers:m.travelMode==="transit"?source.measuredTransfers??null:source.transfers,walkingMinutes:realWalk(m,source),candidateSideWalkingMinutes:candidateWalk(m,source,mode),walkingMeters:source.walkingMeters,polyline:source.polyline,timeBasis:source.timeBasis??"queryTime",...(useCare&&source.planIndex!==undefined?{planIndex:source.planIndex,planCount:source.planCount}:{})}}];
        });
        const v=cared.map(l=>l.normalizedBurden);
        primary.push({hub:{...hub,members:cared,...routeSummary(cared)},obs:{...obs,weather:weatherCost(routes),normalized:v},cost:costs(v)});
      }
      }));
      sink("qianyu_enrichment",`逐人核验高德真实路线：已完成 ${Math.min(choices.length,offset+batch.length)}/${choices.length} 个候选`,
        Math.min(88,55+Math.round((Math.min(choices.length,offset+batch.length)/Math.max(1,choices.length))*33)));
    }
    const orderByCandidate=new Map(choices.map((p,i)=>["cand_"+hash(p.poiId??locationKey(p.coord)).slice(0,14),i]));
    const byChoice=(a:Entry,b:Entry)=>(orderByCandidate.get(a.hub.candidateId)??Infinity)-(orderByCandidate.get(b.hub.candidateId)??Infinity);
    primary.sort(byChoice);ordinary.sort(byChoice);
    checkedCandidatesRaw.sort((a,b)=>(orderByCandidate.get(a.candidateId)??Infinity)-(orderByCandidate.get(b.candidateId)??Infinity));
    diagnostics.sort((a,b)=>(orderByCandidate.get(a.candidateId??"")??Infinity)-(orderByCandidate.get(b.candidateId??"")??Infinity)||members.findIndex(m=>m.memberId===a.memberId)-members.findIndex(m=>m.memberId===b.memberId));
    profiles.sort((a,b)=>(orderByCandidate.get(a.candidateId)??Infinity)-(orderByCandidate.get(b.candidateId)??Infinity));
    samples.push(...choices.map(p=>candidateSamples.get("cand_"+hash(p.poiId??locationKey(p.coord)).slice(0,14))).filter((sample):sample is {coord:Coord;reachable:(boolean|null)[]}=>!!sample));
    emit("ranking","按共同可用证据计算公平分",91);
    const caredRanking=rank(primary,mode,submit.options.candidateLimit,fullComparison);
    const plainRanking=hasCare?rank(ordinary,mode,submit.options.candidateLimit,fullComparison):caredRanking;
    const {hubs,weights,pareto}=caredRanking;
    if(mode==="heju"&&submit.durationMinutes>=135){
      const tasks:{hub:Hub;start:Place;stops:Place[];edges:[Place,Place][]}[]=[];
      for(const hub of hubs){
        const start=choices.find(p=>"cand_"+hash(p.poiId??locationKey(p.coord)).slice(0,14)===hub.candidateId);
        if(!start?.poiId)continue;
        const nearby=pois.filter(x=>x.poiId!==start.poiId&&publicPlace(x))
          .sort((a,b)=>venuePriority(b,categories)-venuePriority(a,categories)||meters(a.coord,start.coord)-meters(b.coord,start.coord));
        const stopCategories=[...new Set([...preferred,...nearby.map(s=>s.category)])].filter(k=>k!==start.category&&k!=="other");
        const stops=stopCategories.map(k=>nearby.find(x=>x.category===k&&x.name!==start.name)).filter((x):x is Place=>!!x).slice(0,3);
        tasks.push({hub,start,stops,edges:[...stops.map(stop=>[start,stop] as [Place,Place]),...stops.flatMap(a=>stops.filter(b=>a!==b).map(b=>[a,b] as [Place,Place]))]});
      }
      const edgeResults=new Map<string,number>();
      const edgeJobs=tasks.flatMap(task=>task.edges.map(([a,b])=>({task,a,b})));
      let cursor=0;
      await Promise.all(Array.from({length:Math.min(3,edgeJobs.length)},async()=>{
        while(cursor<edgeJobs.length){
          const index=cursor++,edge=edgeJobs[index];
          if(!enoughCalls(1))continue;
          const route=await this.lbs.route(edge.a.coord,edge.b.coord,"walking",city,submit.dateTime,job);
          if(route.status==="ok")edgeResults.set(`${edge.task.hub.candidateId}:${edge.a.poiId}:${edge.b.poiId}`,route.rawMinutes);
        }
      }));
      for(const task of tasks){
        const times=new Map<string,number>(),pair=(a:Place,b:Place)=>`${a.poiId}:${b.poiId}`;
        for(const [a,b] of task.edges){
          const minutes=edgeResults.get(`${task.hub.candidateId}:${a.poiId}:${b.poiId}`);
          if(minutes!==undefined)times.set(pair(a,b),minutes);
        }
        task.hub.microItinerary=itinerary(task.start,task.stops,submit.durationMinutes,(a,b)=>times.get(pair(a,b))??null,categories);
      }
    }
    const normal=hasCare?plainRanking.hubs[0]:undefined;
    const rankingStatus=(id:string,eligible:boolean,ranking:ReturnType<typeof rank>)=>!eligible?"infeasible" as const:
      ranking.hubs.some(h=>h.candidateId===id)?"displayed" as const:ranking.paretoIds.has(id)?"pareto" as const:"dominated" as const;
    const checkedCandidates=checkedCandidatesRaw.map(candidate=>{
      const careStatus=rankingStatus(candidate.candidateId,candidate.eligible,caredRanking);
      const plainStatus=rankingStatus(candidate.candidateId,candidate.baseEligible,plainRanking);
      return {candidateId:candidate.candidateId,name:candidate.name,coord:candidate.coord,status:hasCare?careStatus:plainStatus,
        ...(hasCare?{careStatus,plainStatus}:{plainStatus}),maxRawMinutes:candidate.maxRawMinutes,totalMinutes:candidate.totalMinutes,
        rawRangeMinutes:candidate.rawRangeMinutes,...(candidate.reason?{reason:candidate.reason}:{})};
    });
    const area=submit.options.includeIsochrones?coverage(members.map(m=>m.memberId),samples):null;
    hubs.forEach(h=>h.isochrones=area);
    const feasible=primary.length;
    const minTotal=primary.map(({hub:h})=>({candidateId:h.candidateId,name:h.center.name,coord:h.center.coord,observedAt:h.sources[0].observedAt,maxRawMinutes:h.maxRawMinutes,rawRangeMinutes:h.rawRangeMinutes,totalMinutes:h.members.reduce((sum,m)=>sum+m.rawMinutes,0)}))
      .sort((a,b)=>a.totalMinutes-b.totalMinutes||a.candidateId.localeCompare(b.candidateId))[0]??null;
    const dominatedCount=feasible-pareto;
    await Promise.all(hubs.map(async(h,i)=>{h.rank=i+1;h.explanation=await this.explain(h,weather?.description??"无可用目标时段预报",profiles.find(p=>p.candidateId===h.candidateId),hubs[i+1]);}));
    for(const h of hubs)for(const [i,l] of h.members.entries()){
      const m=members[i],care=careOf(m);if(!care)continue;
      const rule=CARE_RULES[care];
      h.explanation.evidence.push(`${m.displayName}：${["transit","walking"].includes(m.travelMode)?`候选端步行 ${l.route.candidateSideWalkingMinutes?.toFixed(1)} 分钟（上限 ${rule.maxWalk} 分钟），换乘 ${l.route.transfers} 次（上限 ${rule.maxTransfers} 次）`:"驾车或骑行不检查步行、换乘上限"}。只控制步行时长与换乘次数，不核验电梯或无障碍设施。`);
    }
    const comparisonSummary=(h?:Hub)=>h?{candidateId:h.candidateId,name:h.center.name,maxRawMinutes:h.maxRawMinutes,totalMinutes:h.members.reduce((s,l)=>s+l.rawMinutes,0),careMembers:h.members.flatMap((l,i)=>{const care=careOf(members[i]);return care?[{memberId:l.memberId,care,walkingMinutes:l.route.walkingMinutes??null,candidateSideWalkingMinutes:l.route.candidateSideWalkingMinutes??null,transfers:l.route.transfers,rawMinutes:l.rawMinutes,...(l.route.planIndex!==undefined?{planIndex:l.route.planIndex,planCount:l.route.planCount}:{})}]:[];})}:null;
    const others=(h:Hub)=>h.members.reduce((s,l,i)=>s+(careOf(members[i])?0:l.rawMinutes),0);
    const careComparison=hasCare?{withCare:comparisonSummary(hubs[0]),withoutCare:comparisonSummary(normal),changedWinner:hubs[0]&&normal?hubs[0].candidateId!==normal.candidateId:null,otherMembersDeltaMinutes:hubs[0]&&normal?others(hubs[0])-others(normal):null}:null;
    const q=this.lbs.q;
    const individual=members.slice(0,3).flatMap(m=>{
      const minutes=Math.min(60,budget(m));
      const cached=this.lbs.store.peek<{area:NonNullable<CoverageArea>;observedAt:string}>("qianyu-isochrone",q.isoShape(m.anchor!.coord!,m.travelMode,minutes));
      return cached?[{memberId:m.memberId,minutes,travelMode:m.travelMode,...cached}]:[];
    });
    const intersection=individual.length===Math.min(3,members.length)?intersectAreas(individual.map(i=>i.area)):null;
    const official=individual.length?{provider:"qianyu",geometryCrs:"GCJ-02",individual:individual.map(({observedAt:_,...v})=>v),intersection,scope:isoScope(members,individual,intersection),observedAt:individual.map(i=>i.observedAt).sort()[0]}:null;
    const personalMaps=hubs.flatMap(h=>{
      const p={...h.center,category:h.center.category??"region"};
      const stops=[...new Map([p,...h.microItinerary].filter(s=>s.poiId).map(s=>[s.poiId,s])).values()];
      const cached=this.lbs.store.peek<Pick<SpatialComputeResult["personalMaps"][number],"schemaUrl"|"qrCodeUrl"|"lineList"|"observedAt">>("personal-map",q.mapRequest(p.name,stops));
      if(!cached)return [];
      h.deeplinks.personalMapUrl=cached.schemaUrl;
      return [{...cached,candidateId:h.candidateId,navigationUrl:this.links.navigation(p,"walking"),taxiUrl:this.links.taxi(p)}];
    });
    for(const [key,hits] of [["profile",profiles.length],["isochrone",individual.length],["personal-map",personalMaps.length]] as const)for(let i=0;i<hits;i++)meter("qianyu/"+key,"cacheHits");
    const active=auditContext.getStore()!;finish();
    const physicalCalls=Object.values(active.interfaces).reduce((sum,meter)=>sum+meter.sent,0);
    const cacheHits=Object.values(active.interfaces).reduce((sum,meter)=>sum+meter.cacheHits,0);
    const totalMs=Object.values(stageMs).reduce((sum,ms)=>sum+ms,0);
    const audit={dateTime:submit.dateTime,searches,lbsCalls:this.lbs.store.usage("job",job,"lbs"),checked,feasible,dominatedCount,minTotal,checkedCandidates,distancesMeters:hubs.flatMap((a,i)=>hubs.slice(i+1).map(b=>Math.round(meters(a.center.coord,b.center.coord)))),basicSearchLimit:3,lbsLimit:64,stageMs,totalMs,physicalCalls,cacheHits,interfaces:active.interfaces,qianyu:{profileHits:profiles.length,isochroneHits:individual.length,personalMapHits:personalMaps.length,creditsConsumed:active.credits},funnel:{seeds:centers.length,seedChecks:coarseCalls,placesFound:pois.length,publicPool:pool.length,attempted:checked,checked,feasible,pareto,displayed:hubs.length}};
    const status=hubs.length?"completed" as const:!choices.length||diagnostics.some(d=>d.reason==="unknown")?"insufficientData" as const:"noFeasible" as const;
    const poiStatus=pool.length?"fresh" as const:"unavailable" as const;
    const weatherStatus=weather?"fresh" as const:submit.weatherPolicy==="ignore"?"ignored" as const:"unavailable" as const;
    const scoreConfidence=hubs.length>0&&pool.length>0&&(weather!==null||submit.weatherPolicy==="ignore")?"full" as const:"reduced" as const;
    const missing:string[]=[];
    if(!hubs.length)missing.push("没有满足所有成员时间与关怀约束的候选地点");
    if(!pool.length)missing.push("没有可用的候选地点证据");
    if(weather===null&&submit.weatherPolicy!=="ignore")missing.push("目标时段天气证据不可用，可能超出预报窗口");
    if(diagnostics.some(d=>d.reason==="overLimit"))missing.push("部分成员路线超过时间上限");
    if(diagnostics.some(d=>d.reason==="careLimit"))missing.push("部分候选不满足关怀条件");
    const summary=status==="completed"?undefined:`${missing.slice(0,2).join("；")||"当前数据不足以确认可行方案"}。`;
    const suggestions=status==="completed"?undefined:["适当放宽时间预算后重新计算","调整关怀条件或交通方式","检查地点和目标日期是否准确"];
    const confidenceNote=scoreConfidence==="full"?`逐人真实路网、候选地点与目标时段天气证据齐全；千舆客群活力为按需增强项（已缓存 ${profiles.length} 个候选）。`:`当前结果缺少${missing.slice(0,3).join("、")||"完整证据"}。`;
    const result=ResultSchema.parse({jobId:job,mode,careComparison,status,audit:{...audit,original:originalCheck,fullComparison,durationMinutes:submit.durationMinutes,weatherPolicy:submit.weatherPolicy},scoreConfidence,confidenceNote,summary,suggestions,dataStatus:{poiEnrichment:poiStatus,weather:weatherStatus,qianyu:profiles.length||official?"fresh":"unavailable"},weights,candidates:hubs,coverage:area,diagnostics,qianyuIsochrones:official,qianyuProfiles:profiles.filter(p=>hubs.some(h=>h.candidateId===p.candidateId)),personalMaps});
    return result;
  }
}
const locationKey=(c:Coord)=>`${c.lon},${c.lat}`;
type CoverageArea=NonNullable<SpatialComputeResult["coverage"]>["intersection"];
