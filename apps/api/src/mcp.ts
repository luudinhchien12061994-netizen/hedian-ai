import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {StdioServerTransport} from "@modelcontextprotocol/sdk/server/stdio.js";
import {JobSchema,JobStateSchema,SessionSchema,SubmitSchema,appointment,nextMeetupSlot,parseDraft,TravelModeSchema,ResolvedSchema,VenueSchema,MemberResponseSchema,checkLimits,checkRouteLimits,type MemberInput} from "@hedian/contracts";
import {setTimeout as sleep} from "node:timers/promises";
import {burden,paretoFront,rankScores} from "@hedian/spatial-core";
import {z} from "zod";
import {pathToFileURL} from "node:url";

const server=new McpServer({name:"hedian-local",version:"1.0.0"});
const content=(value:unknown)=>({content:[{type:"text" as const,text:JSON.stringify(value)}]});
const draftInput=z.strictObject({text:z.string().trim().min(1).max(1200)});
const runDraft=({text}:z.infer<typeof draftInput>)=>content(parseDraft(text));
const detour=z.int().min(0).max(240).optional();
const customTrip=z.strictObject({
  city:z.string().trim().min(2).max(32),originalName:z.string().trim().min(2).max(80).optional(),
  members:z.array(z.strictObject({station:z.string().trim().min(2).max(60),mode:TravelModeSchema,maxMinutes:z.int().min(1).max(240),maxExtraMinutes:detour})).min(2).max(12),
});
const fairInput=z.strictObject({presetId:z.enum(["beijing","shanghai","hangzhou","chengdu","shenzhen"]).optional(),custom:customTrip.optional(),dateTime:SubmitSchema.shape.dateTime.optional()});
export async function findFairMeetingPoint(input:z.infer<typeof fairInput>,http:typeof fetch=fetch){
  // Use a fresh room of public station anchors and the running API's shared quota ledger.
  const port=Number(process.env.PORT||3001);
  if(!Number.isInteger(port)||port<1||port>65535)return {isError:true,...content({error:"本机 API 端口无效"})};
  const base=`http://127.0.0.1:${port}/api/v1`,signal=AbortSignal.timeout(90000);
  const post=(path:string,body:unknown,cookie?:string)=>http(base+path,{method:'POST',headers:{'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body),signal,redirect:'error'});
  const custom=input.custom;
  if(!!custom===!!input.presetId)return {isError:true,...content({error:'presetId 和 custom 必须且只能提供一个'})};
  try{
    const members:MemberInput[]=[];
    let originalPoiId:string|undefined;
    if(custom){
      if(!custom.originalName&&custom.members.some(m=>m.maxExtraMinutes!=null))return {isError:true,...content({error:'个人绕行上限需要原店全名'})};
      if(custom.originalName){
        const venues=await post('/geo/venues',{city:custom.city,keywords:custom.originalName});
        if(!venues.ok)throw Error();
        const exact=VenueSchema.array().parse(await venues.json()).filter(v=>v.name===custom.originalName);
        if(exact.length!==1)return {isError:true,...content({error:'未唯一匹配原店，请核对城市和分店全名'})};
        originalPoiId=exact[0].poiId;
      }
      for(const [index,m] of custom.members.entries()){
        const res=await post('/geo/resolve',{address:m.station,city:custom.city});
        if(!res.ok)return {isError:true,...content({error:`第 ${index+1} 个公共站点无法解析`})};
        const {coord,city,district,adcode}=ResolvedSchema.parse(await res.json());
        if(city.replace(/市$/,'')!==custom.city.replace(/市$/,''))return {isError:true,...content({error:`第 ${index+1} 个站点与指定城市不符`})};
        members.push({displayName:`成员 ${index+1}`,anchor:{label:'公共站点',coord,city,district,adcode},travelMode:m.mode,maxMinutes:m.maxMinutes,revealLevel:'hidden'});
      }
    }
    const launched=custom?await post('/rooms',{title:'跨区约见试算',mode:'heju',creator:members[0]}):await post(`/presets/${input.presetId}/launch`,{});
    if(!launched.ok)throw Error();
    const {room,member}=SessionSchema.parse(await launched.json());
    const cookie=launched.headers.getSetCookie().map(s=>s.split(";")[0]).find(s=>s.startsWith(`hd_${room.roomId}=`));
    if(!cookie)throw Error();
    const memberIds=[member.memberId];
    for(const m of members.slice(1)){
      const added=await post(`/rooms/${encodeURIComponent(room.roomId)}/members`,m,cookie);
      if(!added.ok)throw Error();
      memberIds.push(MemberResponseSchema.parse(await added.json()).member.memberId);
    }
    const dateTime=input.dateTime??appointment(nextMeetupSlot(room.mode));
    const response=await post(`/rooms/${encodeURIComponent(room.roomId)}/spatial-computations`,{dateTime,originalPoiId,fullComparison:!!originalPoiId,options:{includeDeeplinks:false,includeIsochrones:false}},cookie);
    if(!response.ok)throw Error();
    const {jobId}=JobSchema.parse(await response.json());
    for(;;){
      const poll=await http(`${base}/spatial-computations/${encodeURIComponent(jobId)}`,{headers:{cookie},signal,redirect:"error"});
      if(!poll.ok)throw Error();
      const state=JobStateSchema.parse(await poll.json());
      if('candidates' in state){
        const limits=Object.fromEntries(custom?.members.flatMap((m,i)=>m.maxExtraMinutes==null?[]:[[memberIds[i],m.maxExtraMinutes]])??[]);
        const eligible=state.candidates.filter(c=>c.feasible&&checkLimits(state,c.members,{limits,group:null}).ok);
        return content({presetId:input.presetId,dateTime,status:state.status,
          ...(custom?{basis:'公共站点试算，不代表本人同意',original:state.audit?.original?.place.name,excludedByLimits:state.candidates.length-eligible.length}:{}),
          candidates:eligible.map(c=>({name:c.center.name,poiId:c.center.poiId,coord:c.center.coord,farthestMinutes:c.maxRawMinutes,spreadMinutes:c.rawRangeMinutes,members:c.members.map(m=>({mode:m.route.mode,minutes:m.rawMinutes,timeBasis:m.route.timeBasis}))}))});
      }
      if(state.status==="failed")throw Error();
      await sleep(500,undefined,{signal});
    }
  }catch{return {isError:true,...content({error:"本机合点 API 未能完成计算，请检查服务状态或稍后重试。"})};}
}
const compareInput=z.strictObject({
    members:z.array(z.strictObject({mode:TravelModeSchema,maxMinutes:z.number().positive().max(240),originalMinutes:z.number().nonnegative().optional(),maxExtraMinutes:detour})).min(2).max(12),
    places:z.array(z.strictObject({name:z.string().trim().min(1).max(160),legs:z.array(z.strictObject({
      minutes:z.number().nonnegative(),transfers:z.int().nonnegative().nullable(),walkingMinutes:z.number().nonnegative().nullable()
    })).min(2).max(12)})).min(1).max(12)
});
export const playgroundTools=[
  {name:"draft_meetup",description:"按北京时间解析可编辑的同城组局草稿。",playgroundSupported:true,inputSchema:{type:"object",additionalProperties:false,required:["text"],properties:{text:{type:"string",minLength:1,maxLength:1200}}},example:{text:"周五18点望京地铁、西二旗驾车、国贸地铁聚餐"}},
  {name:"compare_routes",description:"按成员时间和个人绕行上限比较调用方输入路线，展示硬约束过滤、Pareto 前沿和 Minimax 公平排序。",playgroundSupported:true,inputSchema:z.toJSONSchema(compareInput),example:{members:[{mode:"transit",maxMinutes:50,originalMinutes:35,maxExtraMinutes:8},{mode:"driving",maxMinutes:45,originalMinutes:20,maxExtraMinutes:8}],places:[{name:"调用方输入试算·个人绕行超限",legs:[{minutes:35,transfers:0,walkingMinutes:2},{minutes:28.2,transfers:0,walkingMinutes:2}]},{name:"调用方输入试算·可行但被支配",legs:[{minutes:35,transfers:0,walkingMinutes:2},{minutes:25,transfers:0,walkingMinutes:2}]},{name:"调用方输入试算·Pareto 前沿最优",legs:[{minutes:30,transfers:0,walkingMinutes:2},{minutes:20,transfers:0,walkingMinutes:2}]}]}},
  {name:"find_fair_meeting_point",description:"本地实算：选择预设或自选城市及公共站点，可选原店全名和绕行上限。",playgroundSupported:false,inputSchema:z.toJSONSchema(fairInput),example:{presetId:"beijing"}},
] as const;
function compareRoutes({members,places}:z.infer<typeof compareInput>){
  if(places.some(p=>p.legs.length!==members.length))return {isError:true,...content({error:"每个候选都需要完整的逐人成员路线"})};
  if(members.some(m=>m.maxExtraMinutes!=null&&m.originalMinutes==null))return {isError:true,...content({error:'设置个人绕行上限时必须提供对应原店用时'})};
  const original=members.map((m,i)=>({memberId:String(i+1),rawMinutes:m.originalMinutes??null}));
  const limits=Object.fromEntries(members.flatMap((m,i)=>m.maxExtraMinutes==null?[]:[[String(i+1),m.maxExtraMinutes]]));
  const rejected:{name:string;member:number;reason:"detour"|"timeLimit";overSeconds:number}[]=[];
  const feasible=places.filter(p=>{
    const times=p.legs.map((leg,i)=>({memberId:String(i+1),rawMinutes:leg.minutes}));
    const check=checkRouteLimits(original,null,times,{limits,group:null});
    for(const e of check.excess)if(e.seconds!=null)rejected.push({name:p.name,member:Number(e.memberId),reason:"detour",overSeconds:e.seconds});
    let timeExceeded=false;
    p.legs.forEach((leg,i)=>{
      const seconds=Math.ceil((leg.minutes-members[i].maxMinutes)*60);
      if(seconds>0){timeExceeded=true;rejected.push({name:p.name,member:i+1,reason:"timeLimit",overSeconds:seconds});}
    });
    return check.ok&&!timeExceeded;
  });
  const normalized=feasible.map(p=>p.legs.map((r,i)=>burden(members[i].mode,r.minutes,r.transfers,r.walkingMinutes,members[i].maxMinutes).normalizedBurden));
  const {scores}=rankScores(normalized.map(normalized=>({normalized,weather:null,preference:null,vibrancy:null,livingCircle15:null})),"heju");
  const front=paretoFront(normalized);
  return content({basis:"调用方提供的路线试算，不代表本人同意",rejected,candidates:feasible.map((p,i)=>({name:p.name,minutes:p.legs.map(r=>r.minutes),score:scores[i].total,paretoFront:front[i]})).sort((a,b)=>a.score-b.score||a.name.localeCompare(b.name))});
}
export function playground(raw:unknown){
  const call=z.strictObject({jsonrpc:z.literal("2.0"),id:z.union([z.string().max(80),z.int()]),method:z.enum(["tools/list","tools/call"]),params:z.unknown().optional()}).parse(raw);
  if(call.method==="tools/list")return {jsonrpc:"2.0",id:call.id,result:{tools:playgroundTools}};
  const parsed=z.strictObject({name:z.string(),arguments:z.unknown()}).safeParse(call.params);
  const runnable=playgroundTools.filter(tool=>tool.playgroundSupported).map(tool=>tool.name);
  if(!parsed.success||!runnable.includes(parsed.data.name as (typeof runnable)[number])){
    const isStdioOnly=parsed.success&&playgroundTools.some(tool=>tool.name===parsed.data.name&&!tool.playgroundSupported);
    return {jsonrpc:"2.0",id:call.id,error:{code:-32602,message:isStdioOnly?"该工具仅支持本地 stdio MCP，在线 Playground 请试跑 draft_meetup 或 compare_routes":"无效的工具名称",data:{availableTools:runnable}}};
  }
  try{
    const result=parsed.data.name==="draft_meetup"?runDraft(draftInput.parse(parsed.data.arguments)):compareRoutes(compareInput.parse(parsed.data.arguments));
    return {jsonrpc:"2.0",id:call.id,result};
  }catch(error){
    return {jsonrpc:"2.0",id:call.id,error:{code:-32602,message:"工具参数无效",data:{detail:error instanceof Error?error.message:undefined}}};
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  server.registerTool("draft_meetup",{description:"按北京时间解析可编辑同城组局草稿。",inputSchema:draftInput.shape},runDraft);
  server.registerTool("compare_routes",{description:playgroundTools[1].description,inputSchema:compareInput.shape},compareRoutes);
  server.registerTool("find_fair_meeting_point",{description:playgroundTools[2].description,inputSchema:fairInput.shape},args=>findFairMeetingPoint(args));
  await server.connect(new StdioServerTransport());
}
