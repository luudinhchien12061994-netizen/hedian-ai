import {appointment,MemberSchema,nextMeetupSlot,SubmitSchema} from "@hedian/contracts";
import {grid} from "@hedian/spatial-core";
import {AgentOrchestrator,type Snapshot} from "./engine.ts";
import {presets} from "./presets.ts";
import {uid} from "./store.ts";

export function presetSnapshot(p:typeof presets[number],dateTime:string):Snapshot {
  const members=p.anchors.map((a,i)=>{
    const cell=grid(a.coord),coord={...cell.coord,lon:Number(cell.coord.lon.toFixed(5)),lat:Number(cell.coord.lat.toFixed(5))};
    return MemberSchema.parse({memberId:`warmup_${p.presetId}_${i}`,displayName:p.personas[i],role:i?"member":"owner",
      travelMode:a.travelMode,maxMinutes:p.mode==="heju"?100:75,hardMaxMinutes:null,revealLevel:"grid",
      anchor:{label:a.label,coord,gridKey:cell.gridKey,precision:"grid-500m",city:a.city,district:a.district,adcode:a.adcode},
      preferences:{categories:p.mode==="heju"?["shopping","food","cafe"]:["market","pharmacy","park","transport"],avoid:[],...(a.care?{care:a.care}:{})}});
  });
  return {mode:p.mode,version:1,members,submit:SubmitSchema.parse({dateTime:appointment(dateTime)})};
}

// The caller supplies an Amap-only adapter: compute reads Qianyu caches but never purchases data.
export async function warmPresets(engine:AgentOrchestrator,instant=Date.now(),stopped=()=>false){
  const round=uid("warmup");
  for(const p of presets){
    const slots=new Set([nextMeetupSlot(p.mode,instant),nextMeetupSlot(p.mode,instant,p.presetId)]);
    for(const slot of slots){
      if(stopped())return;
      try{
        const snapshot=presetSnapshot(p,slot),job=`${round}_${p.presetId}_${slot}`;
        for(const m of snapshot.members)await engine.lbs.reverseGeocode(m.anchor!.coord!,job);
        try{await engine.compute(job,snapshot,()=>{});}catch{ /* midpoint routes remain useful when a forecast is unavailable */ }
        const origins=snapshot.members.map(m=>grid(m.anchor!.coord!).coord);
        const midpoint={lon:origins.reduce((s,c)=>s+c.lon,0)/origins.length,lat:origins.reduce((s,c)=>s+c.lat,0)/origins.length,crs:"GCJ-02" as const};
        await Promise.allSettled(snapshot.members.map((m,i)=>engine.lbs.route(
          p.mode==="heju"?origins[i]:midpoint,p.mode==="heju"?midpoint:origins[i],m.travelMode,p.city,
          snapshot.submit.dateTime,`${job}_midpoint`,false)));
      }catch{
        // A missing forecast or one unavailable preset must not stop the remaining cache work.
      }
    }
  }
}
