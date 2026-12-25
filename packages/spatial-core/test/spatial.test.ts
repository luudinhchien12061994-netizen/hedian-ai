import {test} from "node:test";
import assert from "node:assert/strict";
import {burden,coverage,enu,geometricMedian,grid,intersectAreas,itinerary,livingCircle15,paretoFront,point,rankScores,seeds,unionCells,weatherSeverity} from "../src/index.ts";
import type {XY} from "@hedian/contracts";
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-6,`${a} differs from ${b}`);
test("GCJ-02 local frame, stable half-kilometre band",()=>{
  const origin=point(116,40),p=point(116.01,40.01),frame=enu(origin);
  const [x,y]=frame.project(p);near(x,1113.2*Math.cos(40*Math.PI/180));near(y,1105.4);
  assert.deepEqual(frame.unproject([x,y]),p);
  const g=grid(p);assert.equal(grid(g.coord).gridKey,g.gridKey);
  assert.ok(Math.hypot(...enu(p).project(g.coord))<360);assert.notDeepEqual(g.coord,p);
});
test("median seeding honours unequal budgets",()=>{
  const ps:XY[]=[[0,0],[10,0],[30,0]];
  near(geometricMedian(ps)[0],10);near(geometricMedian(ps,[10,1,1])[0],0);
  near(geometricMedian([[0,0],[1,0],[2,0]],[1,1,10])[0],2);
  const selected=seeds(ps.map(([x])=>({coord:point(116+x/100,40),travelMode:"driving",maxMinutes:45})));
  assert.ok(selected.length>=1&&selected.length<=3);
});
test("burden, population variance, group renormalization and Jhome",()=>{
  assert.deepEqual(burden("transit",30,2,10,50),{burdenMinutes:43.5,normalizedBurden:.87});
  near(burden("walking",30,2,8,null).normalizedBurden,1);
  const o={normalized:[.5,1],weather:.2,vibrancy:.3,preference:.6,livingCircle15:.25};
  const J=.4+.2*.0625+.1*.5+.1*.75+.08*.2+.07*.7+.05*.4;
  near(rankScores([o],"heju").scores[0].total,J);
  near(rankScores([o],"hexie").scores[0].total,.85*J+.15*.75);
  const group=rankScores([o,{...o,weather:null,vibrancy:null,preference:null,livingCircle15:null}],"hexie");
  near(group.weights.tMax,.5);near(group.scores[0].total,group.scores[1].total);
  near(weatherSeverity("大雨",null,null)!,1);
});
test("coverage alone can decide a commute tie, but unknown coverage cannot decide either direction",()=>{
  assert.deepEqual(paretoFront([[.4,.5,0],[.4,.5,.25],[.4,.5,0]]),[true,false,true]);
  assert.deepEqual(paretoFront([[.2,.3,null],[.4,.5,0],[.6,.7,null]]),[true,true,true]);
});
test("single-member ranking renormalizes missing dimensions to unit weight",()=>{
  const result=rankScores([{normalized:[.4],weather:null,preference:null,vibrancy:null,livingCircle15:null}],"heju");
  near(Object.values(result.weights).reduce((sum,value)=>sum+value,0),1);
  near(result.weights.tMax,.5);
  near(result.weights.variance,.25);near(result.weights.range,.125);near(result.weights.tMean,.125);
  near(result.weights.weather,0);near(result.weights.preference,0);near(result.weights.vibrancy,0);
  near(result.weights.livingCircle15,0);
  near(result.scores[0].total,.25);
});
test("union preserves disconnected cells and polygon intersection is geometric",()=>{
  const a=point(116,40),b=point(117,40),joined=unionCells([a,b,a]);
  assert.equal(joined.coordinates.length,2);assert.deepEqual(intersectAreas([joined,unionCells([b])]),unionCells([b]));
  const shell:XY[]=[[0,0],[3,0],[3,3],[0,3],[0,0]],hole:XY[]=[[1,1],[1,2],[2,2],[2,1],[1,1]];
  assert.equal(intersectAreas([{type:"MultiPolygon",coordinates:[[shell,hole]]},{type:"MultiPolygon",coordinates:[[hole]]}]).coordinates.length,0);
  assert.equal(coverage(["a"],[]).intersection,null);
  assert.deepEqual(coverage(["a","b"],[{coord:a,reachable:[true,null]}]).intersection?.coordinates,[]);
});
test("micro itinerary includes verified legs within horizon and L15 is an observed lower bound",()=>{
  const place=(id:string,category:string)=>({poiId:id,name:id,coord:point(116,40),category});
  const start=place("a","culture"),stops=[place("b","food"),place("c","park")];
  assert.deepEqual(itinerary(start,stops,100,()=>5,["park"]).map(p=>p.poiId),["a","c"]);
  assert.equal(itinerary(start,stops,180,()=>null,[]).length,1);
  assert.equal(livingCircle15(["food","park"],[{category:"park",minutes:15}]),.5);
  assert.equal(livingCircle15(["food"],[{category:"food",minutes:null}]),null);
});
