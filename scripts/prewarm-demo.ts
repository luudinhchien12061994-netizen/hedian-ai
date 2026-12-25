import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import {SubmitSchema} from "../packages/contracts/src/index.ts";
import {grid} from "../packages/spatial-core/src/index.ts";
import {buildApp} from "../apps/api/src/server.ts";
import {presets} from "../apps/api/src/presets.ts";
import {Plaza} from "../apps/api/src/plaza.ts";
import {ApiFault,now,uid} from "../apps/api/src/store.ts";

process.env.QIANYU_LBS_FALLBACK="false";
process.env.LLM_API_KEY="";
const {app,store,jobs,lbs}=await buildApp({
  dbPath:fileURLToPath(new URL("../data/hedian.db",import.meta.url)),
  cap:Math.min(5260,Number(process.env.QIANYU_CREDIT_HARD_CAP??8000)),
  recoverJobs:false
});
const before=store.credits();
const budget=Math.max(0,5260-before.consumed);
const submit=SubmitSchema.parse({dateTime:now()});
async function enrich(id:string,kind:string,candidate?:string){
  const deadline=Date.now()+20*60000;
  for(;;){
    try{
      await jobs.enrich(id,kind,candidate);
      if(kind!=="qianyu-isochrone"||jobs.result(id).qianyuIsochrones?.individual.length===Math.min(3,JSON.parse(jobs.lookup(id).input_json).members.length))return;
      if(Date.now()>deadline)throw Error("Incomplete isochrone set");
    }catch(e){
      if(!(e instanceof ApiFault&&e.code==="QIANYU_PENDING")||Date.now()>deadline)throw e;
    }
    await sleep(2000);
  }
}
async function compute(roomId:string){
  const {jobId}=jobs.start(roomId,submit,uid("warm"));
  while(["queued","running"].includes(jobs.lookup(jobId).status))await sleep(200);
  const result=jobs.result(jobId);
  assert.equal(result.status,"completed","No verified shortlist");
  assert.ok(result.candidates.length>=1&&result.candidates.length<=3,"No verified shortlist");
  return result;
}
function mapKey(hub:any){
  const point={...hub.center,category:hub.center.category??"region"};
  const points=[...new Map([point,...hub.microItinerary].filter(s=>s.poiId).map(s=>[s.poiId,s])).values()];
  return [point,lbs.q.mapRequest(hub.center.name,points)] as const;
}
function assertIsochroneCache(preset:typeof presets[number]){
  for(const member of preset.anchors.slice(0,3)){
    const minutes=60;
    assert.ok(store.peek("qianyu-isochrone",lbs.q.isoShape(grid(member.coord).coord,member.travelMode,minutes)),
      `Missing pre-existing ${preset.presetId} isochrone cache; refusing new credits`);
  }
}
try{
  assert.ok(before.consumed>=3753&&before.consumed<=5260,"Unexpected starting Qianyu balance; stop before any spend");
  assert.equal(before.reserved,0,"Existing Qianyu reservation must be reconciled first");
  const plaza=new Plaza(jobs),beijing=presets.find(p=>p.presetId==="beijing")!;
  assertIsochroneCache(beijing);
  const {session}=plaza.launch(beijing,"演示");
  const first=await compute(session.room.roomId);
  assert.equal(first.candidates.length,3,"Expected three Beijing candidates");
  const missingProfiles=first.candidates.filter(h=>!lbs.q.peekProfile(h.center.coord));
  const estimated=missingProfiles.length*500;
  assert.ok(before.consumed+estimated<=Math.max(5253,before.consumed),`Profile backfill would exceed 5,253 credits (${estimated})`);
  for(const hub of missingProfiles)await enrich(first.jobId,"qianyu-profile",hub.candidateId);
  const ranked=await compute(session.room.roomId);
  const [,mapRequest]=mapKey(ranked.candidates[0]);
  const cachedMap=store.peek("personal-map",mapRequest);
  assert.ok(before.consumed+estimated+(cachedMap?0:1)<=before.consumed+budget,"Personal map exceeds the incremental budget");
  if(!cachedMap)await enrich(ranked.jobId,"personal-map",ranked.candidates[0].candidateId);
  const beijingBeforeRepeat=store.credits().consumed;
  const beijingRepeat=await compute(session.room.roomId);
  assert.equal(store.credits().consumed,beijingBeforeRepeat,"Beijing recompute incurred Qianyu spend");
  assert.equal(beijingRepeat.qianyuProfiles.length,3);
  assert.ok(beijingRepeat.weights.vibrancy>0);
  assert.ok(beijingRepeat.personalMaps.some(m=>m.candidateId===beijingRepeat.candidates[0].candidateId));
  assert.ok(["shopping","food","cafe"].includes(beijingRepeat.candidates[0].center.category??""));
  assert.ok(beijingRepeat.candidates[0].microItinerary.length>=2);
  assert.ok(beijingRepeat.candidates[0].microItinerary.every(s=>s.walkFromPreviousMinutes<=15));
  await enrich(beijingRepeat.jobId,"qianyu-isochrone");
  assert.equal(jobs.result(beijingRepeat.jobId).qianyuIsochrones?.individual.length,3);

  const shenzhen=presets.find(p=>p.presetId==="shenzhen")!;
  assertIsochroneCache(shenzhen);
  const shenzhenSession=plaza.launch(shenzhen,"演示");
  const shenzhenResult=await compute(shenzhenSession.session.room.roomId);
  assert.equal(shenzhenResult.candidates.length,2,"Expected two Shenzhen candidates");
  for(const hub of shenzhenResult.candidates)assert.ok(lbs.q.peekProfile(hub.center.coord),"Missing pre-existing Shenzhen profile cache");
  const [,szMapRequest]=mapKey(shenzhenResult.candidates[0]);
  assert.ok(store.peek("personal-map",szMapRequest),"Missing pre-existing Shenzhen Top 1 personal-map cache");
  const shenzhenBeforeRepeat=store.credits().consumed;
  const shenzhenRepeat=await compute(shenzhenSession.session.room.roomId);
  assert.equal(store.credits().consumed,shenzhenBeforeRepeat,"Shenzhen recompute incurred Qianyu spend");
  assert.equal(shenzhenRepeat.qianyuProfiles.length,2);
  assert.ok(shenzhenRepeat.weights.vibrancy>0);
  assert.ok(shenzhenRepeat.personalMaps.some(m=>m.candidateId===shenzhenRepeat.candidates[0].candidateId));
  await enrich(shenzhenRepeat.jobId,"qianyu-isochrone");
  assert.equal(jobs.result(shenzhenRepeat.jobId).qianyuIsochrones?.individual.length,2);

  assert.ok(store.credits().consumed-before.consumed<=budget);
  assert.ok(store.credits().consumed<=5260);
  assert.equal(store.credits().reserved,0);
  console.log(JSON.stringify({
    before,after:store.credits(),
    beijing:{hubs:beijingRepeat.candidates.map(h=>({name:h.center.name,category:h.center.category,vibrancy:h.score.vibrancy,stops:h.microItinerary.map(s=>({name:s.name,category:s.category,walk:s.walkFromPreviousMinutes}))})),weights:beijingRepeat.weights,isochrones:3,profiles:3,personalMap:true},
    shenzhen:{hubs:shenzhenRepeat.candidates.map(h=>({name:h.center.name,category:h.center.category,vibrancy:h.score.vibrancy})),weights:shenzhenRepeat.weights,isochrones:2,profiles:2,personalMap:true},
    incrementalSpend:store.credits().consumed-before.consumed
  }));
}finally{
  await app.close();
}
