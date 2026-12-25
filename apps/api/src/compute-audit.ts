import {AsyncLocalStorage} from "node:async_hooks";

type Meter={sent:number;cacheHits:number};
export const auditContext=new AsyncLocalStorage<{interfaces:Record<string,Meter>;credits:number}>();
export function meter(key:string,field:keyof Meter){
  const active=auditContext.getStore();
  if(active)(active.interfaces[key]??={sent:0,cacheHits:0})[field]++;
}
export function cachePath(endpoint:string,shape:unknown){
  switch(endpoint){
    case "route-transit":return "/v3/direction/transit/integrated";
    case "route":case "route-active":return Array.isArray(shape)&&shape[2]==="bicycling"?"/v4/direction/bicycling":`/v3/direction/${Array.isArray(shape)?shape[2]:"driving"}`;
    case "poi":return Array.isArray(shape)&&shape[0]==="text-v2"?"/v3/place/text":"/v3/place/around";
    default:return ({regeo:"/v3/geocode/regeo",geocode:"/v3/geocode/geo",distance:"/v3/distance",weather:"/v3/weather/weatherInfo"} as Record<string,string>)[endpoint]??endpoint;
  }
}
