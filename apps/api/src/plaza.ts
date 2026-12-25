import {appointment,nextMeetupSlot,CardSchema,CloneSchema,PlazaQuerySchema,PublishSchema,SubmitSchema,type Card,type MemberInput,type Session,type Job} from "@hedian/contracts";
import type {z} from "zod";
import {Jobs} from "./jobs.ts";
import {presets} from "./presets.ts";
import {showcase} from "./showcase.ts";
import {fail,now,uid} from "./store.ts";

export class Plaza {
  jobs:Jobs;
  constructor(jobs:Jobs){
    this.jobs=jobs;
    this.store.tx(()=>{
      for(const p of presets){
        const id="showcase_"+p.presetId,row=this.store.one("SELECT * FROM community_cards WHERE card_id=?",id);
        if(!row)this.save({cardId:id,title:p.title,description:p.description,mode:p.mode,city:p.city,cityAdcode:p.cityAdcode,anchorCount:p.anchorCount,tags:["示范模板",p.presetId==="beijing-team"?"团队团建":p.presetId==="beijing-family"?"关怀出行":p.mode==="hexie"?"通勤":"周末","路网核验"],cloneCount:0,showcase:true,...(showcase[p.presetId]??{createdAt:now(),fairnessSummary:null,publicHub:null})},null);
        else if(JSON.parse(row.sanitized_result_json).fairnessSummary===null&&showcase[p.presetId]){
          const card={...JSON.parse(row.sanitized_result_json),...showcase[p.presetId]};
          this.store.run("UPDATE community_cards SET sanitized_result_json=?,created_at=? WHERE card_id=?",JSON.stringify(card),card.createdAt,id);
        }
      }
    });
  }
  get store(){return this.jobs.store;}
  private publicCard(row:Record<string,any>):Card{
    const card:Card={...JSON.parse(row.sanitized_result_json),cloneCount:row.clone_count};
    return card.showcase&&!card.fairnessSummary?{...card,publicHub:null}:card;
  }
  save(card:Card,job:string|null){
    CardSchema.parse(card);
    this.store.run("INSERT INTO community_cards VALUES(?,?,?,?,?,?,?,?,?,0,?)",card.cardId,job,card.mode,card.title,card.description,card.cityAdcode,JSON.stringify(card.tags),JSON.stringify(card),"public",card.createdAt);
    return card;
  }
  card(id:string):Card {
    const r=this.store.one("SELECT * FROM community_cards WHERE card_id=? AND visibility='public'",id);
    if(!r)fail(404,"CARD_NOT_FOUND","广场卡片不存在");
    return this.publicCard(r);
  }
  list(query:z.infer<typeof PlazaQuerySchema>){
    const cards=this.store.all("SELECT sanitized_result_json,clone_count FROM community_cards WHERE visibility='public'").map(r=>this.publicCard(r)).filter(c=>(!query.mode||c.mode===query.mode)&&(!query.cityAdcode||c.cityAdcode===query.cityAdcode)&&(!query.category||c.tags.includes(query.category)));
    cards.sort((a,b)=>(query.sort==="popular"?b.cloneCount-a.cloneCount:query.sort==="fairness"?(a.fairnessSummary?.maxNormalizedBurden??Infinity)-(b.fairnessSummary?.maxNormalizedBurden??Infinity):0)||b.createdAt.localeCompare(a.createdAt)||a.cardId.localeCompare(b.cardId));
    const start=query.cursor?cards.findIndex(c=>c.cardId===query.cursor)+1:0;
    const items=cards.slice(start,start+query.limit);return {items,nextCursor:start+items.length<cards.length?items.at(-1)!.cardId:null};
  }
  publish(body:z.infer<typeof PublishSchema>){
    const job=this.jobs.lookup(body.jobId),result=this.jobs.result(body.jobId);
    const hub=body.candidateId?result.candidates.find(c=>c.candidateId===body.candidateId):result.candidates[0];
    if(body.candidateId&&!hub)fail(422,"INVALID_CANDIDATE","候选不属于此任务");
    if(!hub)fail(422,"NO_CANDIDATE","尚无可发布的公共会合点");
    const members=JSON.parse(job.input_json).members;
    return this.save({cardId:uid("card"),title:body.title,description:body.description??"",mode:result.mode,city:members[0].anchor.city||"本地",cityAdcode:members[0].anchor.adcode||"",anchorCount:members.length,fairnessSummary:{maxNormalizedBurden:hub.score.tMax,range:hub.score.range},tags:body.tags,createdAt:now(),cloneCount:0,showcase:false,publicHub:hub.center.poiId?{name:hub.center.name,coord:hub.center.coord}:null},body.jobId);
  }
  launch(p:typeof presets[number],displayName?:string){
    // Demo personas make the public-station example read like a real group; a caller-supplied name still wins for the owner.
    const inputs=p.anchors.map((a,i):MemberInput=>({displayName:(i===0?displayName:undefined)??p.personas[i]??`同行人 ${i+1}`,anchor:{label:a.label,coord:a.coord,city:a.city,district:a.district,adcode:a.adcode},travelMode:a.travelMode,maxMinutes:p.mode==="heju"?100:75,revealLevel:"grid",preferences:{categories:p.mode==="heju"?["shopping","food","cafe"]:["market","pharmacy","park","transport"],avoid:[],...(a.care?{care:a.care}:{})}}));
    const out=this.jobs.rooms.create(p.title,p.mode,inputs[0],undefined,true),id=out.session.room.roomId;
    for(const member of inputs.slice(1))this.jobs.rooms.add(id,member,"member",null,true);
    out.session.room=this.jobs.rooms.get(id);return out;
  }
  clone(id:string,body:z.infer<typeof CloneSchema>,request:string):{room:Session;job?:Job;token:string}{
    const card=this.card(id),preset=presets.find(p=>id==="showcase_"+p.presetId);
    const validCats=new Set(card.mode==="hexie"?["market","pharmacy","park","transport"]:["food","cafe","culture","shopping","park"]);
    const canonical=card.tags.filter(t=>validCats.has(t));
    const cats=canonical.length?canonical:(card.mode==="hexie"?["market","pharmacy","park","transport"]:["food","cafe"]);
    const inputs=body.replaceAnchors.map((a,i):MemberInput=>({displayName:i?`同行人 ${i+1}`:body.displayName,anchor:{coord:a.coord,label:a.label,city:a.city,district:a.district,adcode:a.adcode},travelMode:a.travelMode,preferences:{categories:cats,avoid:[],...(a.care?{care:a.care}:{})}}));
    const cloned=preset&&!inputs.length?this.launch(preset,body.displayName):this.jobs.rooms.create(card.title,card.mode,inputs[0]??{displayName:body.displayName});
    const roomId=cloned.session.room.roomId;
    for(const m of inputs.slice(1))this.jobs.rooms.add(roomId,m,"member",null);
    const job=this.jobs.rooms.rows(roomId).length>=2?this.jobs.start(roomId,SubmitSchema.parse({dateTime:body.dateTime??appointment(nextMeetupSlot(card.mode,Date.now(),preset?.presetId))}),request):undefined;
    cloned.session.room=this.jobs.rooms.get(roomId);
    this.store.run("INSERT INTO community_clones VALUES(?,?,?,?,?)",uid("clone"),id,roomId,job?.jobId??null,now());
    this.store.run("UPDATE community_cards SET clone_count=clone_count+1 WHERE card_id=?",id);
    return {room:cloned.session,job,token:cloned.token};
  }
}
