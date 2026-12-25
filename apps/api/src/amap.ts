import {CARE_RULES,type Care,type Coord,type TravelMode,type XY} from "@hedian/contracts";
import { grid,point,weatherSeverity,type Place } from "@hedian/spatial-core";
import { ApiFault,Store,fail,now,type RouteBudget } from "./store.ts";
import { location,QianyuAdapter,type HttpFetch } from "./qianyu.ts";
import {meter} from "./compute-audit.ts";

const numeric=(v:unknown)=>((typeof v==="string"&&v.trim()!=="")||typeof v==="number")&&Number.isFinite(Number(v))?Number(v):null;
const string=(v:unknown)=>typeof v==="string"?v:"";
const coord=(v:unknown)=>{
  const [lon,lat]=string(v).split(",").map(numeric);
  if(lon==null||lat==null||Math.abs(lon)>180||Math.abs(lat)>90) return null;
  return point(lon,lat);
};
export const category=(s:string)=>{
  for(const [key,pattern] of Object.entries({cafe:/咖啡/,market:/市场|超市/,pharmacy:/药房|药店/,transport:/车站|地铁站|公交站/,park:/公园广场|景区|公园$/,culture:/博物馆|美术馆|文化馆|展览|图书馆|展馆/,shopping:/商场|购物中心|商厦/,food:/餐饮|餐厅|饭店/}))if(pattern.test(s))return key;
  return "other";
};
export type Route={status:"ok";timeBasis?:"requested"|"queryTime";rawMinutes:number;distanceMeters:number;walkingMinutes:number|null;accessWalk?:number|null;egressWalk?:number|null;measuredWalk?:number|null;measuredTransfers?:number|null;walkingMeters:number|null;transfers:number|null;polyline:XY[]|null;observedAt:string;planIndex?:number;planCount?:number;plainRoute?:Route}|{status:"noRoute"|"unknown"};
function parsePath(path:any,mode:TravelMode):Route {
  if(!path)return {status:"unknown"};
  const seconds=numeric(path.duration),distance=numeric(path.distance);
  if(seconds===null||distance===null||seconds<0||distance<0)return {status:"unknown"};
  let transfers:number|null=mode==="transit"?null:0,walk=numeric(path.walking_distance),walkSeconds:number|null=null;
  const polyline:XY[]=[];
  let measuredWalk:number|null=null,measuredTransfers:number|null=null,accessWalk:number|null=null,egressWalk:number|null=null;
  let transitEvidenceComplete=false,transitLastIsVehicle=false;
  const line=(s:unknown)=>{for(const pair of string(s).split(";")){const p=coord(pair),last=polyline.at(-1);if(p&&(!last||p.lon!==last[0]||p.lat!==last[1]))polyline.push([p.lon,p.lat]);}};
  if(mode==="transit"){
    let vehicles=0,complete=true,vehicleComplete=true;
    let sideSeconds:number|null=null,sideComplete=true;
    for(const segment of Array.isArray(path.segments)?path.segments:[]){
      if(!segment||typeof segment!=="object"){vehicleComplete=false;continue;}
      for(const step of segment.walking?.steps??[])line(step.polyline);
      const walking=numeric(segment.walking?.duration);
      if(segment.walking&&!Array.isArray(segment.walking)&&Object.keys(segment.walking).length&&(walking===null||walking<0))complete=false;
      if(segment.taxi?.distance||segment.coach?.id)vehicleComplete=false;
      if(walking!==null)walkSeconds=(walkSeconds??0)+walking;
      const bus=segment.bus?.buslines?.[0];
      if(walking!==null&&walking>=0)sideSeconds=(sideSeconds??0)+walking;
      else if(Object.keys(segment.walking??{}).length)sideComplete=false;
      if(bus||segment.railway?.id){
        if(!vehicles&&sideComplete&&sideSeconds!==null)accessWalk=sideSeconds/60;
        sideSeconds=null;sideComplete=true;
      }
      if(bus){vehicles++;line(bus.polyline);}
      if(segment.railway?.id){vehicles++;line(segment.railway.polyline);}
    }
    if(Array.isArray(path.segments))transfers=Math.max(0,vehicles-1);
    if(vehicles&&vehicleComplete)measuredTransfers=transfers;
    if(vehicles&&vehicleComplete&&sideComplete&&sideSeconds!==null)egressWalk=sideSeconds/60;
    if(!vehicleComplete)accessWalk=null;
    if(vehicles&&complete)measuredWalk=walkSeconds===null?(walk===0?0:null):walkSeconds/60;
    transitEvidenceComplete=vehicles>0&&vehicleComplete;
    const last=Array.isArray(path.segments)?path.segments.at(-1):undefined;
    transitLastIsVehicle=!!(last&&!last.walking&&(last.bus?.buslines?.length||last.railway?.id));
  }else for(const step of path.steps??[])line(step.polyline);
  if(!polyline.length)line(path.polyline);
  if(mode==="walking"){walk=distance;walkSeconds=seconds;}
  if(mode==="transit"&&transitEvidenceComplete&&transitLastIsVehicle)egressWalk=0;
  return {status:"ok",accessWalk,egressWalk,rawMinutes:seconds/60,distanceMeters:distance,walkingMinutes:walkSeconds!==null?walkSeconds/60:walk!==null?walk/75:null,measuredWalk:mode==="walking"?seconds/60:measuredWalk,measuredTransfers:mode==="transit"?measuredTransfers:0,walkingMeters:walk,transfers,polyline:polyline.length?polyline:null,observedAt:now()};
}
export function parseRoute(result:any,mode:TravelMode,care?:Care,careSide:"access"|"egress"="egress"):Route {
  const paths=mode==="transit"?result?.route?.transits:(result?.route??result?.data)?.paths;
  if(!Array.isArray(paths))return {status:"unknown"};
  if(!paths.length)return {status:"noRoute"};
  if(mode!=="transit"||!care)return parsePath(paths[0],mode);
  const parsed=paths.map((path:any)=>parsePath(path,mode));
  const rule=CARE_RULES[care];
  const eligible=parsed.flatMap((route,index)=>{
    if(route.status!=="ok")return [];
    const walk=careSide==="access"?route.accessWalk:route.egressWalk;
    return walk!==null&&walk!==undefined&&route.measuredTransfers!==null&&route.measuredTransfers!==undefined&&
      walk<=rule.maxWalk&&route.measuredTransfers<=rule.maxTransfers?[{route,index}]:[];
  }).sort((a,b)=>(a.route.status==="ok"?a.route.rawMinutes:Infinity)-(b.route.status==="ok"?b.route.rawMinutes:Infinity)||a.index-b.index);
  const chosen=eligible[0]??{route:parsed[0],index:0};
  if(chosen.route.status!=="ok")return chosen.route;
  const plainRoute=parsed[0];
  return {...chosen.route,planIndex:chosen.index,planCount:paths.length,timeBasis:"requested",
    ...(plainRoute.status==="ok"?{plainRoute:{...plainRoute,timeBasis:"requested" as const}}:{})};
}
export class AmapLbsAdapter {
  store:Store;http:HttpFetch;key:string;q:QianyuAdapter;fallback:boolean;
  constructor(store:Store,q:QianyuAdapter,http:HttpFetch=fetch,key=process.env.AMAP_WEB_KEY??"",fallback=process.env.QIANYU_LBS_FALLBACK==="true"){
    this.store=store;this.http=http;this.key=key;this.q=q;this.fallback=fallback;
  }
  async get(path:string,params:Record<string,string>,resource:"lbs"|"basicSearch"|"weather",job?:string|RouteBudget){
    if(!this.key)fail(503,"AMAP_UNAVAILABLE","高德服务未配置");
    const url=new URL(path,"https://restapi.amap.com");
    url.search=new URLSearchParams({...params,key:this.key}).toString();
    return this.store.physical(resource,job,async()=>{
      meter(path,"sent");
      const response=await this.http(url,{signal:AbortSignal.timeout(8500),redirect:"error"});
      const data=await response.json() as any;
      const emptyGeocode=path==="/v3/geocode/geo"&&(!Array.isArray(data.geocodes)||data.geocodes.length===0);
      const abroadPlace=path==="/v3/place/text"&&String(data.infocode)==="10045";
      if(!response.ok || (String(data.status)!=="1" && !(path.startsWith("/v4/")&&Number(data.errcode)===0) && !emptyGeocode && !abroadPlace))fail(502,"AMAP_UNAVAILABLE","高德暂时无法提供此数据");
      return data;
    });
  }
  private async withFallback<T>(main:()=>Promise<T>,backup:()=>Promise<T>):Promise<T>{
    try{return await main();}catch(e){if(!this.fallback || (e instanceof ApiFault&&e.status===429))throw e;return backup();}
  }
  places(data:any):Place[]{
    return (data?.pois??[]).flatMap((p:any)=>{
      const c=coord(p.location);
      const code=string(p.typecode),type=string(p.type);
      const rating=numeric(p.biz_ext?.rating),cost=numeric(p.biz_ext?.cost),businessArea=string(p.business_area).trim();
      const kind=code.startsWith("1203")||/住宅区|住宅小区/.test(type)?"residential":
        code.startsWith("05")?(/咖啡|茶艺|茶馆/.test(type)?"cafe":"food"):
        code.startsWith("0601")?"shopping":category(type);
      return c&&string(p.id)&&string(p.name)?[{name:p.name,coord:c,poiId:p.id,category:kind,address:string(p.address),adcode:string(p.adcode),city:string(p.city)||string(p.cityname)||string(p.province)||undefined,
        ...(rating!==null&&rating>0&&rating<=5?{rating}:{}),...(cost!==null&&cost>0&&cost<=5000?{cost}:{}),
        ...(businessArea?{businessArea}:{}),...(/^\d{6}$/.test(code)?{typecode:code}:{})}]:[];
    });
  }
  async suggest(query:string,city=""){
    if(!this.key)fail(503,"AMAP_UNAVAILABLE","高德服务未配置");
    const normalized=query.trim().replace(/\s+/g," ");
    const normalizedCity=city.trim().replace(/\s+/g," ");
    if(Array.from(normalized).length<2)fail(422,"INVALID_INPUT","搜索词至少需要 2 个字符");
    return this.store.cached("suggest",[normalized,normalizedCity],async()=>{
      const data=await this.store.physical("inputtips",undefined,async()=>{
        meter("/v3/assistant/inputtips","sent");
        const url=new URL("/v3/assistant/inputtips","https://restapi.amap.com");
        url.search=new URLSearchParams({keywords:normalized,...(normalizedCity?{city:normalizedCity}:{}),key:this.key}).toString();
        const response=await this.http(url,{signal:AbortSignal.timeout(8500),redirect:"error"});
        const body=await response.json() as any;
        if(!response.ok||String(body.status)!=="1")fail(502,"AMAP_UNAVAILABLE","高德暂时无法提供此数据");
        return body;
      });
      return (data.tips??[]).flatMap((tip:any)=>{
        const c=coord(tip.location);
        return c&&string(tip.name)?[{name:string(tip.name),address:string(tip.address),district:string(tip.district),coord:c,adcode:string(tip.adcode)}]:[];
      });
    });
  }
  async resolve(address:string,city=""){
    // Return the exact provider match to the submitting client; only the blurred result is durable.
    let exact:{coord:Coord;formattedAddress:string}|undefined;
    const cached=await this.store.cached("geocode",[address.trim(),city],async()=>{
      const data=await this.withFallback(()=>this.get("/v3/geocode/geo",{address,city},"lbs"),()=>this.q.geo(address,city));
      let g=data.geocodes?.[0],c=coord(g?.location);
      const normalize=(value:string)=>value.trim().replace(/(特别行政区|自治州|自治区|省|市|地区)$/u,"");
      const requested=normalize(city);
      const matchesCity=(value:any)=>!requested||[value?.city,value?.province,value?.district].some((v:any)=>normalize(string(v))===requested);
      if(c&&!matchesCity(g))c=null;
      if(!c){
        const result=await this.textSearch(address,city);
        const p=result.find(item=>matchesCity(item))??(requested?undefined:result[0]);
        if(!p)fail(422,"ADDRESS_NOT_FOUND",requested?`在指定城市${city}未找到匹配地点`:
          "没有匹配地点");
        c=p.coord;g={city,adcode:p.adcode,formatted_address:p.address||p.name};
      }
      const district=string(g.district),cityName=string(g.city)||string(g.province)||city;
      const snapped=grid(c);
      exact={coord:c,formattedAddress:string(g.formatted_address)||string(g.formattedAddress)||[cityName,district].join("")};
      return {coord:snapped.coord,gridKey:snapped.gridKey,formattedAddress:[cityName,district,"约500米网格"].filter(Boolean).join(" "),city:cityName,district,adcode:string(g.adcode)};
    });
    return {...cached,...exact,precision:exact?"provider" as const:"grid" as const};
  }
  reverseGeocode(p:Coord,job?:string){
    const cell=grid(p);
    return this.store.cached("regeo",cell.gridKey,async()=>{
      const result=await this.withFallback(()=>this.get("/v3/geocode/regeo",{location:location(cell.coord),extensions:"base"},"lbs",job),async()=>{
        const r=await this.q.regeocode(cell.coord,job);return {regeocode:{addressComponent:r.results?.[0]?.address}};
      });
      const a=result.regeocode?.addressComponent;
      if(!a?.adcode)fail(502,"CITY_UNKNOWN","无法确定行政区");
      return {city:string(a.city)||string(a.province),district:string(a.district),adcode:string(a.adcode)};
    });
  }
  textSearch(keywords:string,city:string,job?:string){
    return this.store.cached("poi",["text-v2",keywords,city],async()=>this.places(await this.withFallback(()=>this.get("/v3/place/text",{keywords,city,citylimit:city?"true":"false",offset:"10",extensions:"all"},"basicSearch",job),()=>this.q.textSearch(keywords,city,job))));
  }
  searchAround(p:Coord,types:string,job:string,radius=2000,sort="distance"){
    const shape=["around-v2",location(p),types,...(radius===2000&&sort==="distance"?[]:[radius,sort])];
    return this.store.cached("poi",shape,async()=>this.places(await this.get("/v3/place/around",{location:location(p),types,radius:String(radius),offset:"25",sortrule:sort,extensions:"all"},"basicSearch",job)));
  }
  distanceMatrix(origins:Coord[],to:Coord,job:string,date:string){
    return this.store.cached("distance",[origins.map(location),location(to),Math.floor(Date.parse(date)/1800000)],async()=>{
      const data=await this.get("/v3/distance",{origins:origins.map(location).join("|"),destination:location(to),type:"1"},"lbs",job);
      return origins.map((_,i)=>{const row=data.results?.find((r:any)=>Number(r.origin_id)===i+1);return row && Number(row.status??1)===1 && numeric(row.duration)!==null?Number(row.duration)/60:null;});
    });
  }
  async route(from:Coord,to:Coord,mode:TravelMode,city:string,date:string,job:string|RouteBudget,allowFallback=true,care?:Care,careSide:"access"|"egress"="egress"):Promise<Route>{
    const path={walking:"/v3/direction/walking",driving:"/v3/direction/driving",transit:"/v3/direction/transit/integrated",bicycling:"/v4/direction/bicycling"}[mode];
    const minute=Math.floor(Date.parse(date)/60000),bucket=Math.floor(minute/30);
    const canFallback=allowFallback&&this.fallback&&typeof job==="string"&&mode!=="transit"&&mode!=="bicycling";
    const endpoints=[location(from),location(to),mode,city];
    const careRoute=mode==="transit"&&care!==undefined;
    const transitBucket=Math.floor(minute/15);
    const shape=careRoute?[...endpoints,"amap-transit-care-v2",care,careSide,minute,CARE_RULES[care]]:[...endpoints,mode==="transit"?"amap-transit-v5":canFallback?"fallback-v3":"amap-v3",mode==="transit"?transitBucket:mode==="driving"?bucket:"static"];
    const endpoint=mode==="transit"?"route-transit":mode==="driving"?"route":"route-active";
    const timeBasis=mode==="transit"?"requested":"queryTime";
    // Only positive legacy observations from a compatible provider/time policy are reusable.
    const legacy=[...endpoints,bucket];
    const old=this.store.peek<Route>("route",[...legacy,"amap-only-v2",minute])??
      (mode==="transit"?this.store.peek<Route>("route",legacy):canFallback||mode==="bicycling"?this.store.peek<Route>("route",legacy):undefined);
    if(mode==="transit"&&!careRoute&&!this.store.peek(endpoint,shape)){
      const previous=this.store.peek<Route>(endpoint,[...endpoints,"amap-transit-v4",minute]);
      if(previous?.status==="ok"){meter(path,"cacheHits");return previous;}
      if(old?.status==="ok"){meter(path,"cacheHits");return {...old,timeBasis,measuredWalk:null,measuredTransfers:null};}
    }
    if(mode!=="transit"&&old?.status==="ok"&&!this.store.peek(endpoint,shape)){meter(path,"cacheHits");return {...old,timeBasis};}
    try{return await this.store.cached<Route>(endpoint,shape,async()=>{
      const params:Record<string,string>={origin:location(from),destination:location(to),city,extensions:"all"};
      if(mode==="transit"){
        const local=new Date(Date.parse(date)+8*3600000).toISOString();
        params.date=local.slice(0,10);params.time=local.slice(11,16);
      }
      const main=()=>this.get(path,params,"lbs",job);
      const result=canFallback?await this.withFallback(main,()=>this.q.direction(mode,from,to,city,job as string)):await main();
      const route=parseRoute(result,mode,careRoute?care:undefined,careSide);
      if(route.status==="unknown")fail(502,"INVALID_ROUTE","路线耗时无法核验");
      return route.status==="ok"?{...route,timeBasis}:route;
    });}catch{return {status:"unknown"};}
  }
  weather(adcode:string,date:string,job:string){
    const china=new Date(Date.parse(date)+8*3600000).toISOString(),day=china.slice(0,10),night=+china.slice(11,13)<6||+china.slice(11,13)>=18;
    return this.store.cached("weather",[adcode,day,night],async()=>{
      const result=await this.get("/v3/weather/weatherInfo",{city:adcode,extensions:"all"},"weather",job);
      const cast=result.forecasts?.[0]?.casts?.find((c:any)=>c.date===day);
      if(!cast)fail(502,"WEATHER_UNAVAILABLE","暂无目标日期天气预报");
      const prefix=night?"night":"day",description=string(cast[prefix+"weather"]);
      const wind=string(cast[prefix+"power"]).match(/\d+/)?.[0];
      return {description,severity:weatherSeverity(description,numeric(wind),numeric(cast[prefix+"temp"])),observedAt:now(),granularity:"city"};
    });
  }
}
