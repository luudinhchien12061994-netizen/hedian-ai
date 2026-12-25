import {randomBytes} from "node:crypto";
import type {Member,MemberInput,MemberPatch,Room,Settings,SpatialComputeResult} from "@hedian/contracts";
import { grid } from "@hedian/spatial-core";
import {fail,hash,now,Store,uid} from "./store.ts";
import {equalTokenHashes} from "./security.ts";
import type {FastifyRequest,FastifyReply} from "fastify";

export type Actor={memberId:string;role:"owner"|"member"};
export const defaults:Settings={maxMembers:12,expiresInHours:72,allowReveal:true,requireVote:true};
const cityKey=(city:string,adcode?:string)=>{
  if(city.trim())return city.trim().replace(/市$/,"");
  if(adcode&&/^\d{6}$/.test(adcode))return ["11","12","31","50"].includes(adcode.slice(0,2))?adcode.slice(0,2):adcode.slice(0,4);
  return "";
};
export class Rooms {
  store:Store;
  constructor(store:Store){this.store=store;}
  get(id:string):Room {
    const r=this.store.one("SELECT * FROM rooms WHERE room_id=?",id);
    if(!r)fail(404,"ROOM_NOT_FOUND","房间不存在");
    if(r.expires_at<=now())fail(410,"ROOM_EXPIRED","房间已过期");
    return {roomId:id,title:r.title,mode:r.mode,status:r.status,version:r.version,settings:JSON.parse(r.settings_json),createdAt:r.created_at,expiresAt:r.expires_at};
  }
  currentMember(req:FastifyRequest,id:string){
    const token=req.cookies["hd_"+id],digest=token&&hash(token);
    return digest&&this.store.all("SELECT member_id,role,session_hash FROM room_members WHERE room_id=? AND session_hash IS NOT NULL",id)
      .find(member=>equalTokenHashes(digest,member.session_hash));
  }
  actor(req:FastifyRequest,id:string,owner=false):Actor {
    this.get(id);
    const r=this.currentMember(req,id);
    if(!r)fail(401,"NO_SESSION","请先加入房间");
    if(owner&&r.role!=="owner")fail(403,"OWNER_REQUIRED","仅房主可执行此操作");
    return {memberId:r.member_id,role:r.role};
  }
  issue(req:FastifyRequest,reply:FastifyReply,id:string,token:string){
    const forwarded=String(req.headers["x-forwarded-proto"]??"").split(",")[0].trim().toLowerCase();
    const isHttps=req.protocol==="https"||process.env.COOKIE_SECURE==="true"||(process.env.PUBLIC_ORIGIN?.startsWith("https://")&&forwarded==="https");
    reply.setCookie("hd_"+id,token,{httpOnly:true,sameSite:"lax",secure:isHttps,path:"/api/v1",expires:new Date(this.get(id).expiresAt)});
  }
  manages(row:Record<string,any>,actor:Actor){return row.member_id===actor.memberId||(actor.role==="owner"&&!row.session_hash);}
  member(r:Record<string,any>,actor?:Actor):Member {
    const full=!actor||this.manages(r,actor)||r.reveal_level==="grid";
    const rawCoord=r.anchor_coord_json?JSON.parse(r.anchor_coord_json):null;
    const coord=rawCoord?{...rawCoord,lon:Number(Number(rawCoord.lon).toFixed(5)),lat:Number(Number(rawCoord.lat).toFixed(5))}:undefined;
    const anchor=!r.anchor_grid_key?null:full?{label:r.anchor_label,coord,gridKey:r.anchor_grid_key,precision:"grid-500m" as const,city:r.city||undefined,district:r.district||undefined,adcode:r.adcode||undefined}:r.reveal_level==="district"?{label:r.district||r.city||"所在行政区"}:null;
    return {memberId:r.member_id,role:r.role,displayName:r.display_name,travelMode:r.travel_mode,maxMinutes:r.max_minutes,hardMaxMinutes:r.hard_max_minutes,preferences:JSON.parse(r.preferences_json),revealLevel:r.reveal_level,anchor};
  }
  rows(id:string){return this.store.all("SELECT * FROM room_members WHERE room_id=? ORDER BY rowid",id);}
  pendingSeats(id:string):Record<string,string>{
    // An expired link can no longer be claimed, so it must not block a decision.
    return Object.fromEntries(this.store.all('SELECT member_id,expires_at FROM seat_invitations JOIN room_members USING(member_id) WHERE room_id=? AND expires_at>?',id,now()).map(r=>[r.member_id,r.expires_at]));
  }
  invitedSeat(id:string,token:string){
    this.get(id);
    const row=this.store.one(`SELECT m.*,s.expires_at FROM seat_invitations s JOIN room_members m USING(member_id)
      WHERE m.room_id=? AND m.role='member' AND s.token_hash=? AND s.expires_at>?`,id,hash(token),now());
    if(!row)fail(410,'SEAT_EXPIRED','专属邀请已失效或已使用，请联系房主重新邀请');
    return row;
  }
  bump(id:string){this.store.run("UPDATE rooms SET version=version+1 WHERE room_id=?",id);return this.get(id).version;}
  add(id:string,input:MemberInput,role:"member"|"owner",token:string|null,publicLabel=false){
    const room=this.get(id),rows=this.rows(id);
    if(rows.length>=room.settings.maxMembers)fail(409,"ROOM_FULL","房间人数已满");
    if(input.anchor?.city&&rows.some(r=>r.city&&cityKey(r.city,r.adcode)!==cityKey(input.anchor!.city!,input.anchor!.adcode)))fail(422,"CITY_MISMATCH","成员必须位于同一城市");
    const mid=uid("member"),a=input.anchor,g=a&&grid(a.coord),date=now();
    this.store.run("INSERT INTO room_members VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",mid,id,input.displayName,g?.gridKey??null,a?(publicLabel?a.label:a.district||a.city||"约500米网格"):null,g?JSON.stringify(g.coord):null,input.travelMode??"transit",input.maxMinutes??null,input.hardMaxMinutes??null,role,token?hash(token):null,JSON.stringify(input.preferences??{categories:[],avoid:[]}),room.settings.allowReveal?(input.revealLevel??"district"):"hidden",date,date,a?.city??null,a?.district??null,a?.adcode??null);
    this.bump(id);return this.member(this.store.one("SELECT * FROM room_members WHERE member_id=?",mid));
  }
  create(title:string,mode:Room["mode"],input:MemberInput,settings:Settings=defaults,publicLabel=false){
    return this.store.tx(()=>{
      const id=uid("room"),token=randomBytes(32).toString("base64url"),shareToken=randomBytes(24).toString("base64url");
      settings={...settings,maxMembers:mode==="hexie"?2:settings.maxMembers};
      this.store.run("INSERT INTO rooms VALUES(?,?,?,?,1,'collecting',?,?,?,NULL)",id,hash(shareToken),mode,title,JSON.stringify(settings),now(),new Date(Date.now()+settings.expiresInHours*3600000).toISOString());
      const member=this.add(id,input,"owner",token,publicLabel);
      return {session:{room:this.get(id),member,shareToken},token};
    });
  }
  patch(id:string,mid:string,actor:Actor,input:MemberPatch){
    const row=this.store.one("SELECT * FROM room_members WHERE room_id=? AND member_id=?",id,mid);
    if(!row)fail(404,"MEMBER_NOT_FOUND","成员不存在");
    if(!this.manages(row,actor))fail(403,"FORBIDDEN","无权修改此成员");
    if(this.pendingSeats(id)[mid])fail(409,'SEAT_RESERVED','请先撤销席位邀请再修改');
    const a=input.anchor;
    if(a?.city&&this.rows(id).some(r=>r.member_id!==mid&&r.city&&r.city!==a.city))fail(422,"CITY_MISMATCH","成员必须位于同一城市");
    const g=a&&grid(a.coord),moved=!!(g&&g.gridKey!==row.anchor_grid_key);
    const updated=[input.displayName??row.display_name,g?.gridKey??row.anchor_grid_key,a?(a.district||a.city||"约500米网格"):row.anchor_label,g?JSON.stringify(g.coord):row.anchor_coord_json,input.travelMode??row.travel_mode,input.maxMinutes??row.max_minutes,input.hardMaxMinutes??row.hard_max_minutes,input.preferences?JSON.stringify(input.preferences):row.preferences_json,this.get(id).settings.allowReveal?(input.revealLevel??row.reveal_level):"hidden",now(),a?(a.city??(moved?null:row.city)):row.city,a?(a.district??(moved?null:row.district)):row.district,a?(a.adcode??(moved?null:row.adcode)):row.adcode,mid];
    this.store.run("UPDATE room_members SET display_name=?,anchor_grid_key=?,anchor_label=?,anchor_coord_json=?,travel_mode=?,max_minutes=?,hard_max_minutes=?,preferences_json=?,reveal_level=?,updated_at=?,city=?,district=?,adcode=? WHERE member_id=?",...updated);
    return {member:this.member(this.store.one("SELECT * FROM room_members WHERE member_id=?",mid)),version:this.bump(id)};
  }
  projectResult(id:string,actor:Actor,source:SpatialComputeResult):SpatialComputeResult {
    const result=structuredClone(source),rows=this.rows(id);
    const visible=new Set(rows.filter(r=>this.manages(r,actor)||r.reveal_level==="grid").map(r=>r.member_id));
    result.permissionVersion=this.get(id).version;
    const clip=(value:{individual:{memberId:string}[];intersection:unknown}|null)=>{
      if(!value)return false;
      const before=value.individual.length;
      value.individual=value.individual.filter(a=>visible.has(a.memberId));
      if(before===value.individual.length)return false;
      value.intersection=null;
      return true;
    };
    clip(result.coverage);
    const iso=result.qianyuIsochrones;
    if(clip(iso)&&iso?.scope){iso.scope={...iso.scope,complete:false,state:"redacted",coveredMemberIds:iso.individual.map(i=>i.memberId)};}
    for(const c of result.candidates){
      clip(c.isochrones);
      for(const m of c.members)if(!visible.has(m.memberId)){m.route.polyline=null;m.navigationDeeplink=null;}
    }
    return result;
  }
}
