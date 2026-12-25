import clipping from "polygon-clipping";
import {CARE_RULES} from "@hedian/contracts";
export {CARE_RULES};
import type {Area,Coord,Coverage,Mode,Score,Stop,TravelMode,Weights,XY} from "@hedian/contracts";

export const budgets = {walking:30,bicycling:40,transit:60,driving:45};
const speeds = {walking:4.5,bicycling:15,transit:20,driving:28};
export const mean = (values:number[])=>values.reduce((a,b)=>a+b,0)/values.length;
export const point = (lon:number,lat:number):Coord=>({lon,lat,crs:"GCJ-02"});
const cosLat = (lat:number)=>Math.cos(lat*Math.PI/180);
export function enu(origin:Coord) {
  const scale = 111320*cosLat(origin.lat);
  return {
    project:(p:Coord):XY=>[(p.lon-origin.lon)*scale,(p.lat-origin.lat)*110540],
    unproject:([x,y]:XY)=>point(origin.lon+x/scale,origin.lat+y/110540)
  };
}
export function grid(p:Coord) {
  const step=.0045, row=Math.floor(p.lat/step), lat=(row+.5)*step;
  const width=step/cosLat(lat), col=Math.floor(p.lon/width);
  const left=col*width,right=(col+1)*width,bottom=row*step,top=(row+1)*step;
  const ring:XY[]=[[left,bottom],[right,bottom],[right,top],[left,top],[left,bottom]];
  return {gridKey:`g500:${row}:${col}`,coord:point(Number(((col+.5)*width).toFixed(5)),Number(lat.toFixed(5))),ring};
}
export function geometricMedian(points:XY[],weights=points.map(()=>1)):XY {
  if (!points.length || weights.length!==points.length || weights.some(w=>!(w>0))) throw Error("Invalid weighted sample");
  let current:XY=[mean(points.map(p=>p[0])),mean(points.map(p=>p[1]))];
  for(let iter=0;iter<512;iter++) {
    let x=0,y=0,total=0,coincident=0;
    points.forEach(([a,b],i)=>{
      const distance=Math.hypot(current[0]-a,current[1]-b);
      if(distance<1e-9){coincident+=weights[i];return;}
      const w=weights[i]/distance;
      x+=a*w;y+=b*w;total+=w;
    });
    if(!total)return current;
    const residual=Math.hypot(x-total*current[0],y-total*current[1]);
    if(residual<=coincident)return current;
    const keep=coincident/residual;
    const next:XY=[(1-keep)*x/total+keep*current[0],(1-keep)*y/total+keep*current[1]];
    if(Math.hypot(next[0]-current[0],next[1]-current[1])<1e-8) return next;
    current=next;
  }
  return current;
}
export const meters = (a:Coord,b:Coord)=>Math.hypot(...enu(a).project(b));
export function seeds(members:{coord:Coord;travelMode:TravelMode;maxMinutes:number|null}[]) {
  const frame=enu(point(mean(members.map(m=>m.coord.lon)),mean(members.map(m=>m.coord.lat))));
  const points=members.map(m=>frame.project(m.coord));
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const fraction=(xs:number[],f:number)=>Math.min(...xs)+(Math.max(...xs)-Math.min(...xs))*f;
  const candidates=[geometricMedian(points),geometricMedian(points,members.map(m=>1/Math.max(15,m.maxMinutes??budgets[m.travelMode]))),...points];
  for(const x of [.25,.5,.75]) for(const y of [.25,.5,.75]) candidates.push([fraction(xs,x),fraction(ys,y)]);
  const cost=(p:Coord)=>Math.max(...members.map(m=>meters(p,m.coord)*.06/speeds[m.travelMode]/(m.maxMinutes??budgets[m.travelMode])));
  const ranked=[...new Map(candidates.map(p=>grid(frame.unproject(p))).map(g=>[g.gridKey,g.coord])).values()].sort((a,b)=>cost(a)-cost(b)).slice(0,12);
  const selected:Coord[]=[];
  for(const p of ranked) if(selected.every(q=>meters(q,p)>=500) && selected.length<3) selected.push(p);
  return selected;
}
// Product parameters, not medical or accessibility standards.
export function burden(mode:TravelMode,raw:number,transfers:number|null,walk:number|null,budget:number|null,care?:keyof typeof CARE_RULES|null) {
  const rule=care&&["transit","walking"].includes(mode)?CARE_RULES[care]:null;
  const burdenMinutes=raw+(mode==="transit"?(rule?.transferPenalty??5)*(transfers??0):0)+(rule?.walkWeight??{walking:0,transit:.35,driving:.15,bicycling:.1}[mode])*(walk??0);
  return {burdenMinutes,normalizedBurden:burdenMinutes/(budget??budgets[mode])};
}
export type Observations={normalized:number[];weather:number|null;vibrancy:number|null;preference:number|null;livingCircle15:number|null};
// All dimensions are costs. An unknown dimension prevents proof of dominance in either direction.
export function paretoFront(costs:(number|null)[][]):boolean[]{
  return costs.map(row=>!costs.some(other=>{
    if(other.length!==row.length)return false;
    let strictlyBetter=false;
    for(const [i,cost] of other.entries()){
      const peer=row[i];
      if(cost===null||peer===null||cost>peer)return false;
      if(cost<peer)strictlyBetter=true;
    }
    return strictlyBetter;
  }));
}
export function rankScores(group:Observations[],mode:Mode) {
  const weights:Weights={tMax:.4,variance:.2,range:.1,tMean:.1,weather:.08,vibrancy:.07,preference:.05,livingCircle15:0};
  for(const k of ["weather","vibrancy","preference"] as const) if(!group.length || group.some(c=>c[k]===null)) weights[k]=0;
  const sum=Object.values(weights).reduce((a,b)=>a+b);
  const home=mode==="hexie"&&group.length>0&&group.every(c=>c.livingCircle15!==null);
  for(const k of Object.keys(weights) as (keyof Weights)[]) weights[k]=weights[k]/sum*(home?.85:1);
  weights.livingCircle15=home?.15:0;
  const scores=group.map((o):Score=>{
    const xs=o.normalized,tMax=Math.max(...xs),tMean=mean(xs),variance=mean(xs.map(x=>(x-tMean)**2)),range=tMax-Math.min(...xs);
    const total=tMax*weights.tMax+tMean*weights.tMean+variance*weights.variance+range*weights.range+(o.weather??0)*weights.weather+(1-(o.vibrancy??0))*weights.vibrancy+(1-(o.preference??0))*weights.preference+(1-(o.livingCircle15??0))*weights.livingCircle15;
    return {total,tMax,tMean,variance,range,weatherPenalty:o.weather,vibrancy:o.vibrancy,preferenceMatch:o.preference,livingCircle15:o.livingCircle15};
  });
  return {weights,scores};
}
const area=(coordinates:XY[][][]):Area=>({type:"MultiPolygon",coordinates});
export function unionCells(points:Coord[]):Area {
  const rings=[...new Map(points.map(grid).map(g=>[g.gridKey,g.ring])).values()];
  return area(rings.length?clipping.union([rings[0]],...rings.slice(1).map(r=>[r])):[]);
}
export function intersectAreas(areas:Area[]):Area {
  return area(areas.length?clipping.intersection(areas[0].coordinates,...areas.slice(1).map(a=>a.coordinates)):[]);
}
export function coverage(ids:string[],samples:{coord:Coord;reachable:(boolean|null)[]}[]):Coverage {
  const unique=[...new Map(samples.map(s=>[grid(s.coord).gridKey,s])).values()];
  return {geometryCrs:"GCJ-02",resolutionMeters:500,approximation:"sampled-cell-union",sampleCount:unique.length,
    intersection:unique.length?unionCells(unique.filter(s=>ids.every((_,i)=>s.reachable[i]===true)).map(s=>s.coord)):null,
    individual:ids.map((memberId,i)=>({memberId,area:unique.length?unionCells(unique.filter(s=>s.reachable[i]===true).map(s=>s.coord)):null}))};
}
export type Place={name:string;coord:Coord;category:string;poiId?:string;address?:string;adcode?:string;city?:string;rating?:number;cost?:number;businessArea?:string;typecode?:string};
// Keep the preference/fairness order within each pass, while testing distinct areas first.
export function distinctAreas<T>(ordered:T[],coord:(item:T)=>Coord,minMeters=800) {
  const selected:T[]=[],nearby:T[]=[];
  for(const item of ordered){
    if(selected.every(other=>meters(coord(item),coord(other))>=minMeters))selected.push(item);
    else nearby.push(item);
  }
  return {selected,nearby};
}
export function itinerary(start:Place,others:Place[],minutes:number,walk:(a:Place,b:Place)=>number|null,requested:string[]):Stop[] {
  const stop=(p:Place,order:number,walkFromPreviousMinutes:number,stayMinutes:number):Stop=>({name:p.name,category:p.category,coord:p.coord,poiId:p.poiId,order,walkFromPreviousMinutes,stayMinutes});
  const initial=stop(start,1,0,Math.min(45,minutes));
  let best=[initial],hits=-1,bestWalk=Infinity;
  function visit(path:Stop[],used:number,walking:number) {
    const categories=new Set(path.map(s=>s.category));
    const value=requested.filter(k=>categories.has(k)).length;
    if(value>hits || (value===hits && (path.length>best.length || (path.length===best.length && walking<bestWalk)))) {best=path;hits=value;bestWalk=walking;}
    if(path.length===3) return;
    for(const p of others) {
      if(!p.poiId||p.category==="other"||categories.has(p.category)||path.some(s=>s.poiId===p.poiId||s.name===p.name)) continue;
      const leg=walk(path.at(-1)!,p);
      if(leg!==null&&leg>=0&&leg<=15&&used+leg+45<=minutes) visit([...path,stop(p,path.length+1,leg,45)],used+leg+45,walking+leg);
    }
  }
  visit([initial],initial.stayMinutes,0);
  return best;
}
export function livingCircle15(categories:string[],observations:{category:string;minutes:number|null}[]) {
  const selected=[...new Set(categories)];
  const known=observations.filter(o=>o.minutes!==null&&selected.includes(o.category));
  return selected.length&&known.length?selected.filter(k=>known.some(o=>o.category===k&&o.minutes!<=15)).length/selected.length:null;
}
export function weatherSeverity(phenomenon:string,wind:number|null,temp:number|null) {
  const clamp=(v:number)=>Math.max(0,Math.min(1,v));
  const terms:[number|null,number][]=[[phenomenon?(/雪|暴|大雨/.test(phenomenon)?1:/雨|雾/.test(phenomenon)?.6:0):null,.6],[wind===null?null:clamp((wind-3)/5),.25],[temp===null?null:clamp(Math.max(0,temp-30,5-temp)/10),.15]];
  const available=terms.filter(t=>t[0]!==null);
  return available.length?available.reduce((s,[v,w])=>s+v!*w,0)/available.reduce((s,[,w])=>s+w,0):null;
}
