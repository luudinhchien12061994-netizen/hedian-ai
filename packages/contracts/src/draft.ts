import {z} from "zod";

export function beijingClock(instant=Date.now()){
  return new Date(instant+8*3600000).toISOString().slice(0,16);
}
/** Next sensible slot in Beijing time, at least an hour away: 合聚 → 18:30 dinner; 合栖 → weekday 08:30 commute. */
export function nextMeetupSlot(mode:"heju"|"hexie"="heju",instant=Date.now(),presetId?:string){
  const family=presetId==="beijing-family",team=presetId==="beijing-team";
  const [hour,minute]=family?[12,0]:mode==="hexie"?[8,30]:[18,30];
  const wall=new Date(instant+8*3600000);
  for(let day=0;day<9;day++){
    const slot=Date.UTC(wall.getUTCFullYear(),wall.getUTCMonth(),wall.getUTCDate()+day,hour,minute)-8*3600000;
    const weekday=new Date(slot+8*3600000).getUTCDay();
    const weekend=weekday===0||weekday===6;
    if(slot-instant<3600000||((mode==="hexie"||team)&&weekend)||(family&&!weekend))continue;
    if(family&&slot-instant>3.5*86400000)return nextMeetupSlot("heju",instant);
    return beijingClock(slot);
  }
  return beijingClock(instant+3600000);
}
export function appointment(value:string){
  const instant=Date.parse(value+":00+08:00");
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)||!Number.isFinite(instant)||beijingClock(instant)!==value)throw Error("请确认有效的北京时间");
  return value+":00+08:00";
}

const care=z.enum(["elder","child","mobility"]);
function spokenCare(s:string){return /坐轮椅|行动不便/.test(s)?"mobility" as const:/推婴儿车|带娃|推童车/.test(s)?"child" as const:/带老人|带长辈|带上?爸妈|爸妈腿脚不好/.test(s)?"elder" as const:undefined;}
const CARE_STRIP_RE=/(?:带老人|带长辈|带上?爸妈|爸妈腿脚不好|推婴儿车|推童车|带娃|坐轮椅|行动不便)的?/g;
const ADD_MEMBER_PREFIX_RE=/^(?:请|帮我)?\s*(?:再加|多加|新增|加(?:一个|一位|一名|个人)?(?:\s*[^，,；;\s]{0,12}\s*(?:朋友|好友))?\s*从|加\s*[^，,；;从\s]{1,12}\s*从)/;
const NON_PERSON_DEPARTURE_SUBJECT_RE=/^(?:把|将|让)?(?:时间|聚会时间|出发时间|集合时间|日期|地点|门店|原店|活动|预算|人均|上限|行程上限|出行上限|路上时间|时长|人数|模式|天气|室内|偏好|路线|方案|方式|出行方式)$/;
const MODE_ONLY_RE=/^(?:乘坐|乘|坐)?(?:地铁|公交|公共交通|驾车|开车|自驾|骑自行车|骑行|骑车|步行|走路)$/;
const CITY_NAMES_RE=/(?:北京|上海|广州|深圳|武汉|杭州|成都|南京|重庆|天津|苏州|西安|长沙|郑州|青岛|宁波|无锡|厦门|福州|济南|合肥|昆明|大连|沈阳|哈尔滨|长春|石家庄|太原|南昌|南宁|贵阳|兰州|海口|乌鲁木齐|珠海|佛山|东莞|惠州|中山|绍兴|嘉兴|温州|金华|常州|南通|徐州|扬州|烟台)(?![东西南北中]?路|大道|街|道|巷|桥|胡同)/g;

const row=z.strictObject({name:z.string().max(80),address:z.string().max(160),travelMode:z.enum(["walking","transit","driving","bicycling"]),care:care.optional(),maxMinutes:z.int().min(1).max(240).optional()});

export function travelChange(text:string){
  const match=text.trim().match(/^(?:请|帮我)?(?:把|让)?([^，,。；]{1,40}?)\s*(?:从\s*(?:乘坐|乘|坐)?(?:地铁|公交|公共交通|开车|自驾|驾车|步行|走路|骑车|骑行|骑自行车)\s*)?(?:改成|改为|换成|改坐|改乘|改用|改)\s*(?:乘坐|乘|坐)?(地铁|公交|公共交通|开车|自驾|驾车|步行|走路|骑车|骑行|骑自行车)(?:[，,。\s]*(?:其他|其余)(?:人|成员|条件)?(?:都|均)?不变)?[。！!]?$/);
  if(!match)return null;
  const label=match[2];
  const travelMode:z.infer<typeof row>["travelMode"]=/骑/.test(label)?"bicycling":/开车|驾/.test(label)?"driving":/步行|走路/.test(label)?"walking":"transit";
  return {name:match[1].trim(),travelMode,label:travelMode==="transit"?"公共交通":label};
}

type ParsedDeparture={
  name:string;
  address:string;
  travelMode:z.infer<typeof row>["travelMode"];
  method:string;
  care?:z.infer<typeof care>;
};

function parseDeparture(clause:string):ParsedDeparture|null{
  const trimmed=clause.trim();
  if(!trimmed||ADD_MEMBER_PREFIX_RE.test(trimmed))return null;
  const memberCare=spokenCare(trimmed);
  const cleaned=trimmed.replace(CARE_STRIP_RE,"").replace(/\s+/g," ").trim()
    .replace(/(?:骑(?:上|着)?\s*(?:共享)?单车|骑共享自行车|共享单车)(?=(?:出发)?$)/,'骑行');
  const match=cleaned.match(/(?:^|\s)([^，,；;从\s]{1,16})\s*从\s*(.+?)(?:出发)?\s*(?:(?:乘坐|乘|坐)?(地铁|公交|公共交通|驾车|开车|自驾|骑自行车|骑行|骑车|步行|走路))?(?:出发)?$/);
  if(!match)return null;
  const name=match[1].trim(),address=match[2].trim(),method=match[3]??"";
  if(!name||!address||NON_PERSON_DEPARTURE_SUBJECT_RE.test(name))return null;
  if(/(?:改成|改为|换成|改到|调到|调整到|调整为|变成|设为)/.test(address)||MODE_ONLY_RE.test(address))return null;
  const travelMode:ParsedDeparture["travelMode"]=/驾车|开车|自驾/.test(method)?"driving":/骑/.test(method)?"bicycling":/步行|走路/.test(method)?"walking":"transit";
  return {name,address,travelMode,method,...(memberCare?{care:memberCare}:{})};
}

type ParsedTripLimit={name:string;shared:boolean;minutes:number;inline?:ParsedDeparture};

// A bare limit immediately following a departure belongs to that traveller.
function tripLimit(clause:string):ParsedTripLimit|null{
  const trimmed=clause.trim();
  if(!trimmed)return null;
  if(/绕行|绕路|多走|多花|多坐|多跑|净增|原店|原定|本来想去|比原来|比之前|全组|合计|总耗时|总时间|加起来|极差|差距|相差/.test(trimmed))return null;
  if(/人均|预算|消费|花费|费用|价位|价格|单价|总价|金额|车费|路费|打车费|过路费|停车费|门票|茶位|餐标|AA|[￥¥]|\d+(?:\.\d+)?\s*(?:元|块|块钱|rmb)/i.test(trimmed))return null;
  if(/换乘|转车|倒车|转线|坐几站|站数|距离|半径|直线|人数|候选|评分|星级|\d+(?:\.\d+)?\s*(?:次|站|公里|千米|km|米|人|位|家|处|条|星|个(?:人|朋友|成员|同行人|候选|地点|地方|店|商场|方案))/i.test(trimmed))return null;
  if(/出站步行|末段步行|最后步行|下车步行|出站走|下车走|步行时间|步行时长|步行距离|步行上限|走路时间|走路上限|少走路|少步行/.test(trimmed))return null;
  if(/(?:步行|走路|徒步)/.test(trimmed)){
    const inlineWalkMode=/从[^，,；;]+?(?:步行|走路)(?:出发)?\s*(?:不能超过|不超过|最多|限时|上限|控制在)/.test(trimmed)
      &&!/地铁|公交|公共交通|开车|驾车|自驾|骑车|骑行|骑自行车/.test(trimmed);
    if(!inlineWalkMode)return null;
  }
  if(/微行程|(?:活动|聚会|聚餐|用餐|吃饭|喝茶|喝咖啡|看展|逛街|游玩|停留|逗留|会议|开会|团建|总)时长|(?:活动|聚餐|用餐|吃饭|游玩|停留|逗留|等位|排队|停车)(?:时间)?\s*(?:不能超过|不超过|最多|限时|上限|控制在)/.test(trimmed))return null;

  const match=trimmed.match(
    /^(.*?)\s*(?:不能超过|不超过|最多|限时|上限|控制在)\s*(?:从\s*\d+(?:\.\d+)?\s*(?:个?\s*小时|分钟?|分)?\s*)?(?:调到|调整到|调整为|改为|改成|设为|定为|为|是)?\s*(?:(\d+(?:\.\d+)?)\s*个?\s*半\s*小时|(\d+(?:\.\d+)?)\s*个?\s*小时(?:\s*(?:(\d+(?:\.\d+)?)\s*(?:分钟?)?|(半)))?|半\s*个?\s*小时|(\d+(?:\.\d+)?)\s*(?:分钟?)?)\s*(?:以内|之内|内)?$/
  );
  if(!match)return null;
  const minutes=
    match[2]!==undefined?Number(match[2])*60+30:
    match[3]!==undefined?Number(match[3])*60+(match[4]!==undefined?Number(match[4]):match[5]?30:0):
    match[6]!==undefined?Number(match[6]):30;

  const rawPrefix=match[1].trim();
  if(rawPrefix.includes("从")){
    if(ADD_MEMBER_PREFIX_RE.test(rawPrefix))return null;
    const dep=parseDeparture(rawPrefix);
    if(!dep)return null;
    return {name:dep.name,shared:false,minutes,inline:dep};
  }

  let subject=rawPrefix.replace(/^(?:请|帮我|麻烦)?\s*(?:把|让|将|给)\s*/,"").trim();
  for(let i=0;i<2;i++){
    subject=subject.replace(
      /\s*(?:的)?\s*(?:各自|个人|单程|全程)?\s*(?:(?:路上|路程|行程|出行|通勤|车程|乘车|坐车|开车|骑车)(?:时间|时长|耗时)?|时间|时长|耗时|上限)\s*(?:都|均|也|各自)?\s*$/,
      ""
    ).trim();
  }
  subject=subject.replace(/\s*(?:的|都|均|各自)\s*$/,"").trim();

  if(!subject)return {name:"",shared:false,minutes};
  if(/^(?:(?:我们|咱们)?\s*(?:每个?人|所有人|全员|大家|全部成员|全体成员|全体|各自)|统一|共同)$/.test(subject)
    ||/(?:每个?人|所有人|全员|大家|全部成员|全体)$/.test(subject)){
    return {name:"",shared:true,minutes};
  }
  if(
    subject.length>16||
    /[\s:：]|\d{4}-\d{2}-\d{2}|\d{1,2}[:：点]\d{0,2}/.test(subject)||
    /^(?:今天|今晚|明天|明晚|后天|周[一二三四五六日天]|星期[一二三四五六日天]|聚会|聚餐|活动|吃饭|喝茶|喝咖啡|看展|逛街|游玩|玩|逛|聊天|开会|会议|团建|停留|逗留|等位|排队|停车|迟到|提前|出发|到达|集合|全程|总共|一共|整个|这次|本次|房间|微行程|步行|走路|地铁|公交|开车|骑车|室内|室外)$/.test(subject)
  ){
    return null;
  }
  return {name:subject,shared:false,minutes};
}

function splitClauses(text:string){
  return text.trim().split(/[，,。；;！!\n]+/).map(s=>s.trim()).filter(Boolean);
}

function hasNonAddDeparture(text:string){
  for(const clause of splitClauses(text)){
    const limit=tripLimit(clause);
    if(limit?.inline)return true;
    if(parseDeparture(clause))return true;
  }
  return false;
}

function extractAddMembers(text:string):NonNullable<RoomCommand["addMembers"]>{
  const addMembers:NonNullable<RoomCommand["addMembers"]>=[];
  const memberPattern=/(?:再加|加|多加|新增)(?:一个|一位|一名)?\s*(?:(小林|[^，。；\s]{1,12})\s*)?(?:朋友|好友)?\s*从\s*([^，。；\s]+?)\s*(?:骑车|骑行|骑自行车|开车|自驾|驾车|坐地铁|乘地铁|坐公交|公共交通|步行|走路)/g;
  for(const match of text.matchAll(memberPattern)){
    const phrase=match[0],method=phrase.match(/骑车|骑行|骑自行车|开车|自驾|驾车|坐地铁|乘地铁|坐公交|公共交通|步行|走路/)?.[0];
    const address=match[2].replace(/^(?:一个|一位|一名)/,"");
    const name=match[1]&&!/^(?:一个|一位|一名)?(?:朋友|好友)$/.test(match[1])?match[1]:"新成员";
    addMembers.push({name,address,travelMode:/骑/.test(method??"")?"bicycling":/开车|自驾|驾车/.test(method??"")?"driving":/步行|走路/.test(method??"")?"walking":"transit"});
  }
  return addMembers;
}

export function bareTripLimits(text:string):number[]{
  if(hasNonAddDeparture(text))return [];
  const out:number[]=[];
  for(const clause of splitClauses(text)){
    const limit=tripLimit(clause);
    if(limit&&!limit.inline&&!limit.shared&&!limit.name)out.push(limit.minutes);
  }
  return out;
}

type PersonalChange={name:string;label:string;travelMode?:Draft['rows'][number]['travelMode'];care?:z.infer<typeof care>;maxMinutes?:number};
export function personalChanges(text:string){
  // A departure without an inline cap is a new-room draft, while an inline
  // cap such as “小吴从西湖坐地铁最多79分钟” is an editable room change.
  const hasPlainDeparture=splitClauses(text).some(clause=>!tripLimit(clause)&&parseDeparture(clause)!==null);
  if(hasPlainDeparture)return {changes:[] as PersonalChange[],rest:text.trim(),sharedLimits:[] as number[]};
  const changes:PersonalChange[]=[],rest:string[]=[],sharedLimits:number[]=[];
  for(const clause of splitClauses(text)){
    if(/^(?:其他|其余)(?:人|成员|条件)?(?:都|均)?不变$/.test(clause))continue;
    const travel=travelChange(clause);
    if(travel){changes.push(travel);continue;}
    const limit=tripLimit(clause);
    if(limit?.shared){sharedLimits.push(limit.minutes);continue;}
    if(limit?.inline){
      changes.push({name:limit.name,label:`行程上限 ${limit.minutes} 分钟`,maxMinutes:limit.minutes});
      continue;
    }
    if(limit&&!limit.inline&&limit.name){
      const target=limit.name.replace(CARE_STRIP_RE,"").trim();
      if(target){
        changes.push({name:target,label:`行程上限 ${limit.minutes} 分钟`,maxMinutes:limit.minutes});
        continue;
      }
    }
    const special=clause.match(/^(.{1,24}?)(带老人|带长辈|带上?爸妈|爸妈腿脚不好|推婴儿车|带娃|推童车|坐轮椅|行动不便)$/);
    if(special&&!special[1].includes("从")&&!ADD_MEMBER_PREFIX_RE.test(clause)){
      changes.push({name:special[1].trim(),care:spokenCare(special[2]),label:special[2]});
      continue;
    }
    rest.push(clause);
  }
  return {changes,rest:rest.join("，"),sharedLimits};
}

export const proposedVenue=(text:string)=>text.match(/(?:群里(?:有人)?(?:提议|提了|推荐|说去)|原定(?:地点|门店)?(?:是|在)?|本来想去)\s*[：:]?\s*([^，,；;。\n]{2,80})/)?.[1]?.trim();
const preferences=z.strictObject({categories:z.array(z.string().min(1).max(80)).max(20),avoid:z.array(z.string().min(1).max(80)).max(20),indoorRequired:z.boolean().optional()});
export const DraftSchema=z.strictObject({city:z.string().max(80),dateTime:z.string().max(16),rows:z.array(row).max(12),feedback:z.array(z.string().max(200)).max(12),mode:z.enum(["heju","hexie"]).optional(),preferences:preferences.optional(),defaultMaxMinutes:z.int().min(1).max(240).optional()});
export type Draft=z.infer<typeof DraftSchema>;
export const RoomCommandSchema=z.strictObject({
  selfCare:care.optional(),
  matched:z.boolean(),
  summary:z.string().max(240),
  patchPreferences:z.strictObject({
    categories:z.array(z.string().max(40)).max(10).optional(),
    avoid:z.array(z.string().max(40)).max(10).optional(),
    indoorRequired:z.boolean().optional()
  }).optional(),
  dateTime:z.string().max(16).optional(),
  durationMinutes:z.number().int().min(30).max(720).optional(),
  weatherPolicy:z.enum(["adaptive","ignore"]).optional(),
  addMembers:z.array(z.strictObject({
    name:z.string().min(1).max(80),
    address:z.string().min(1).max(160),
    travelMode:z.enum(["walking","transit","driving","bicycling"])
  })).max(4).optional()
});
export type RoomCommand=z.infer<typeof RoomCommandSchema>;
export const RoomCommandResultSchema=z.strictObject({
  applied:z.boolean(),
  source:z.enum(["model","rules"]),
  summary:z.string(),
  actions:z.array(z.string()),
  dateTime:z.string().optional(),
  durationMinutes:z.number().int().min(30).max(720).optional(),
  weatherPolicy:z.enum(["adaptive","ignore"]).optional(),
  version:z.number().int()
});
export type RoomCommandResult=z.infer<typeof RoomCommandResultSchema>;

export function isNewRoomCommand(text:string,roomCity="",now=Date.now()):boolean{
  if(hasNonAddDeparture(text))return true;
  if(/(?:帮我(?:们)?|我(?:们)?要)?(?:新建|创建|重开|另开)(?:一个|一间|个)?(?:房间|聚会|组局|局)/.test(text))return true;
  if(/(?:我(?:们)?要|帮我|新建|创建|组局|聚会).*?(?:从|分别|两个人|三个人|个朋友)/.test(text))return true;
  const addMembers=extractAddMembers(text);
  if(/从/.test(text)&&/和|以及|分别/.test(text)&&!addMembers.length)return true;
  const draftProbe=parseDraft(text,now);
  if(draftProbe.feedback.some(f=>f.includes("多个城市")))return true;
  if(draftProbe.city&&roomCity&&draftProbe.city.replace(/市$/,"")!==roomCity.replace(/市$/,""))return true;
  if(draftProbe.rows.length>=2&&!addMembers.length)return true;
  return false;
}

export function parseRoomCommand(text:string,now=Date.now()):RoomCommand{
  const categories:string[]=[];
  const add=(value:string)=>{if(!categories.includes(value))categories.push(value);};
  if(/咖啡|咖啡馆|茶饮|喝咖啡|喝茶|茶馆|茶楼/.test(text))add("cafe");
  if(/商场|购物|逛街/.test(text))add("shopping");
  if(/吃饭|餐厅|聚餐|正餐/.test(text))add("food");
  if(/公园|散步/.test(text))add("park");
  if(/看展|博物馆|文化/.test(text))add("culture");
  const patchPreferences:RoomCommand["patchPreferences"]={};
  if(categories.length)patchPreferences.categories=categories;
  if(/不要换乘|不换乘|直达/.test(text))patchPreferences.avoid=["transfers"];
  else if(/少换乘|避免换乘|别太折腾/.test(text))patchPreferences.avoid=["tooManyTransfers"];
  if(/改成室内|室内|不要露天/.test(text))patchPreferences.indoorRequired=true;
  if(/取消室内限制|不要求室内|室外也可以/.test(text))patchPreferences.indoorRequired=false;

  let dateTime:string|undefined;
  const relative=text.match(/(今天|今晚|明天|明晚|后天|周六|星期六|周日|星期日)/);
  const dayMatch=text.match(/\d{4}-\d{2}-\d{2}/);
  const weekdays:Record<string,number>={"周六":6,"星期六":6,"周日":0,"星期日":0};
  let date=dayMatch?.[0];
  if(!date&&relative){
    const base=new Date(now+8*3600000),current=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth(),base.getUTCDate()));
    if(weekdays[relative[0]]!==undefined){
      const delta=(weekdays[relative[0]]-current.getUTCDay()+7)%7||7;
      current.setUTCDate(current.getUTCDate()+delta);
    }else current.setUTCDate(current.getUTCDate()+(["今天","今晚"].includes(relative[0])?0:relative[0].startsWith("后")?2:1));
    date=current.toISOString().slice(0,10);
  }
  const time=text.match(/(凌晨|早上|上午|中午|下午|晚上?)?\s*(\d{1,2})(?:(?:[:：点时]\s*(\d{1,2})\s*分?)|([点时]半)|([点时]))/);
  if(date&&time){
    let hour=Number(time[2]),minute=Number(time[3]??(time[4]?30:0));
    if(["下午","晚","晚上","中午"].includes(time[1]??"")&&hour<12)hour+=12;
    if(time[1]==="凌晨"&&hour===12)hour=0;
    if(hour<24&&minute<60)dateTime=`${date}T${String(hour).padStart(2,"0")}:${String(minute).padStart(2,"0")}`;
  }

  const explicitActivityDuration=/微行程|(?:活动|聚会|聚餐|用餐|游玩|停留)时长/.test(text);
  const nonDurationContext=!explicitActivityDuration&&(
    /绕行|绕路|多走|多花|净增|不能超过|不超过|最多|限时|上限|控制在|路上|(?<!微)行程|出行|通勤|单程|步行|走路|出站|换乘|人均|预算|消费|金额|车费|评分/.test(text)
  );
  const durationMatch=nonDurationContext?null:text.match(/(?<![\d:：点时])\b(\d+)\s*(小时|小時|h|分钟|分)/i);
  const durationMinutes=durationMatch
    ?Number(durationMatch[1])*(/小时|小時|h/i.test(durationMatch[2])?60:1)
    :undefined;
  const weatherPolicy=/忽略天气|不看天气|天气不考虑/.test(text)?"ignore"
    :/开启天气自适应|考虑天气|天气自适应/.test(text)?"adaptive":undefined;

  const addMembers=extractAddMembers(text);
  const validDuration=durationMinutes!==undefined&&durationMinutes>=30&&durationMinutes<=720;
  const selfCare=spokenCare(text);
  const hasTweak=!!selfCare||Object.keys(patchPreferences).length>0||!!dateTime||validDuration||!!weatherPolicy||addMembers.length>0;
  const looksLikeDraft=isNewRoomCommand(text,"",now);
  const matched=hasTweak&&!looksLikeDraft;
  const summary=matched?"已识别当前房间微调":"未识别为当前房间微调指令";
  return RoomCommandSchema.parse({matched,summary,...(selfCare?{selfCare}:{}),...(Object.keys(patchPreferences).length?{patchPreferences}:{}),...(dateTime?{dateTime}:{}),
    ...(validDuration?{durationMinutes}:{}),...(weatherPolicy?{weatherPolicy}:{}),...(addMembers.length?{addMembers:addMembers.slice(0,4)}:{})});
}

function clampFeedback(items:string[]):string[]{
  const out:string[]=[],seen=new Set<string>();
  for(const raw of items){
    const s=raw.trim().slice(0,200);
    if(!s||seen.has(s))continue;
    seen.add(s);
    out.push(s);
    if(out.length>=12)break;
  }
  return out;
}

function extractDraftParts(text:string){
  const parts=text.trim().split(/[，,；;。\n]+/).map(s=>s.trim()).filter(Boolean);
  const sharedLimits=new Set<number>();
  const namedLimits=new Map<string,number[]>();
  const namedCares=new Map<string,z.infer<typeof care>>();
  const rows:Draft["rows"]=[];
  const extraNotes:string[]=[];
  let limitRangeError=false;
  let previous="";

  for(const clause of parts){
    const limit=tripLimit(clause);
    if(limit){
      const valid=Number.isInteger(limit.minutes)&&limit.minutes>=1&&limit.minutes<=240;
      if(!valid)limitRangeError=true;
      if(limit.inline){
        const dep=limit.inline;
        rows.push({name:dep.name,address:dep.address,travelMode:dep.travelMode,...(dep.care?{care:dep.care}:{})});
        if(!dep.method)extraNotes.push(`请确认${dep.name.slice(0,24)}的出行方式`);
        if(valid)namedLimits.set(dep.name,[...(namedLimits.get(dep.name)??[]),limit.minutes]);
        previous=dep.name;
      }else{
        const target=limit.shared?"":(limit.name||previous);
        previous="";
        if(valid){
          if(target)namedLimits.set(target,[...(namedLimits.get(target)??[]),limit.minutes]);
          else sharedLimits.add(limit.minutes);
        }
      }
      continue;
    }
    if(previous&&rows.length&&/^(?:带老人|带长辈|带上?爸妈|爸妈腿脚不好|推婴儿车|带娃|推童车|坐轮椅|行动不便)$/.test(clause)){
      const c=spokenCare(clause);
      if(c&&!rows[rows.length-1].care)rows[rows.length-1].care=c;
      continue;
    }
    const dep=parseDeparture(clause);
    if(dep){
      rows.push({name:dep.name,address:dep.address,travelMode:dep.travelMode,...(dep.care?{care:dep.care}:{})});
      if(!dep.method)extraNotes.push(`请确认${dep.name.slice(0,24)}的出行方式`);
      previous=dep.name;
      continue;
    }
    previous="";
    const special=clause.match(/^([^，,；;从\s]{1,16}?)(带老人|带长辈|带上?爸妈|爸妈腿脚不好|推婴儿车|带娃|推童车|坐轮椅|行动不便)$/);
    if(special&&!ADD_MEMBER_PREFIX_RE.test(clause)){
      const c=spokenCare(special[2]);
      if(c)namedCares.set(special[1].trim(),c);
      continue;
    }
    if(/步行|走路|活动|微行程|换乘|用餐/.test(clause)&&/(?:不能超过|不超过|最多|限时|上限|控制在)\s*\d+/.test(clause)&&!clause.includes("从")){
      extraNotes.push(`“${clause.slice(0,32)}”需另行核对，未计入行程上限`);
    }
  }
  return {parts,rows,sharedLimits,namedLimits,namedCares,limitRangeError,extraNotes};
}

function applyLimitsAndRowChecks(
  rows:Draft["rows"],
  sharedLimits:Set<number>,
  namedLimits:Map<string,number[]>,
  namedCares:Map<string,z.infer<typeof care>>,
  limitRangeError:boolean
){
  const warnings:string[]=[];
  let defaultMaxMinutes:number|undefined;
  for(const r of rows)delete r.maxMinutes;

  for(const [name,c] of namedCares){
    const matches=rows.filter(r=>r.name.trim()===name);
    if(matches.length===1&&!matches[0].care)matches[0].care=c;
  }

  if(limitRangeError)warnings.push("请核对行程上限，范围为 1 至 240 分钟的整数");
  if(sharedLimits.size===1)defaultMaxMinutes=sharedLimits.values().next().value;
  else if(sharedLimits.size>1)warnings.push("识别到多个不同的全员行程上限，请手动核对后再创建");

  const nameCounts=new Map<string,number>();
  for(const r of rows){
    const k=r.name.trim();
    if(k)nameCounts.set(k,(nameCounts.get(k)??0)+1);
  }
  const reportedDuplicates=new Set<string>();

  for(const [name,values] of namedLimits){
    const short=name.slice(0,24);
    const matches=rows.filter(r=>r.name.trim()===name);
    if(matches.length>1){
      warnings.push(`成员“${short}”重名，无法自动对应行程上限，请手动核对`);
      reportedDuplicates.add(name);
      continue;
    }
    const unique=new Set(values);
    if(unique.size>1){
      warnings.push(`成员“${short}”出现多个不同的行程上限，请手动核对`);
      continue;
    }
    if(matches.length===1)matches[0].maxMinutes=values[0];
    else warnings.push(`未找到成员“${short}”，请手动核对行程上限`);
  }

  for(const [name,count] of nameCounts){
    if(count>1&&!reportedDuplicates.has(name)){
      warnings.push(`成员“${name.slice(0,24)}”重名，请区分成员称呼后再创建`);
    }
  }

  return {defaultMaxMinutes,warnings};
}

export function parseDraft(text:string,now=Date.now()):Draft{
  const {parts,rows,sharedLimits,namedLimits,namedCares,limitRangeError,extraNotes}=extractDraftParts(text);
  const cities=new Set(Array.from(text.matchAll(CITY_NAMES_RE),m=>m[0]+"市"));
  const explicit=parts[0]?.match(/^([\u4e00-\u9fff]{2,8}市)(?:$|\s)/)?.[1];
  if(explicit&&!/^(?:超市|夜市|菜市|集市|都市|花市|早市|门市)$/.test(explicit))cities.add(explicit);
  const city=cities.size===1?[...cities][0]:!cities.size&&/望京.*西二旗/.test(text)?"北京市":"";
  const cityFeedback=!city?[cities.size?"出现多个城市，请选同城地点":"请填写所在城市"]:[];

  const relative=text.match(/今天|今晚|明天|明晚|后天/);
  const weekday=text.match(/(?:周|星期)([日天一二三四五六])/);
  const day=weekday?"日一二三四五六".indexOf(weekday[1].replace("天","日")):-1;
  const offset=day<0?0:(day-new Date(beijingClock(now)+"Z").getUTCDay()+7)%7;
  const date=text.match(/\d{4}-\d{2}-\d{2}/)?.[0]??(relative?beijingClock(now+["今","明","后"].indexOf(relative[0][0])*86400000).slice(0,10):weekday?beijingClock(now+offset*86400000).slice(0,10):"");
  const digits="零一二三四五六七八九";
  const words=text.replace(/([零一二两三四五六七八九十]+)(?=点)/g,(_,word:string)=>{
    const [tens,ones]=word.replace("两","二").split("十");
    return String(ones===undefined?digits.indexOf(tens):(tens?digits.indexOf(tens):1)*10+(ones?digits.indexOf(ones):0));
  });
  const time=words.match(/(凌晨|早上|上午|中午|下午|晚上?)?\s*(\d{1,2})(?:(?:[:：](\d{2}))|(?:点(半|[0-5]?\d分?)?))/);
  let dateTime="";
  if(time&&date){
    let hour=Number(time[2]);
    if(["下午","晚","晚上","中午"].includes(time[1])&&hour<12)hour+=12;
    const minute=time[4]==="半"?30:Number((time[3]??time[4]??"0").replace("分",""));
    if(hour>=0&&hour<24&&minute<60&&(time[1]||time[3]!==undefined||hour>12)){
      const value=`${date}T${String(hour).padStart(2,"0")}:${String(minute).padStart(2,"0")}`;
      try{appointment(value);dateTime=value;}catch{}
    }
  }
  const timeFeedback=!dateTime?["请确认聚会日期和具体时刻（北京时间）"]:[];

  if(!rows.length&&cities.size<=1){
    const hasPeopleIn=/(?:个人|人)(?:分别)?在/.test(words);
    const compact=(time?words.slice(time.index!+time[0].length):words)
      .replace(/^\s*[，,]?\s*(?:北京|上海|深圳|武汉|杭州|成都|南京|广州|重庆|天津|苏州|西安|长沙|郑州|青岛|宁波|无锡|厦门)市?[，,]?/,"")
      .replace(/^.*?(?:个人|人)(?:分别)?在/,"")
      .replace(/(?:双人合栖选片区|跨江约咖啡|聚餐)$/,"");
    const pieces=compact.split(/[、和与，,。；;]/).filter(p=>{
      const t=p.trim();
      if(!t||tripLimit(t))return false;
      if(/室内|换乘|怕雨|空调|别晒|分钟|小时|绕行|人均|预算|原店|消费|费用|金额|步行|走路|改成|改为|换成|调整|改到|去掉|不要|别去|只看|只要|忽略|开启|天气|想喝|想吃|想去|带老人|带长辈|带爸妈|爸妈|推婴儿车|带娃|坐轮椅|行动不便|其他|其余|喝咖啡|喝茶|逛商场|逛街|看展|散步|随便/.test(t))return false;
      return true;
    });
    const modeTaggedCount=pieces.filter(p=>/(?:地铁|驾车|骑行|步行)$/.test(p.trim())).length;
    if(pieces.length>=2&&pieces.every(p=>p.trim().length>0&&p.length<40)&&(hasPeopleIn||cities.size===1||modeTaggedCount>=2)){
      for(const p of pieces){
        const match=p.trim().match(/^(.+?)(地铁|驾车|骑行|步行)?$/)!;
        rows.push({name:`同行人 ${rows.length+1}`,address:match[1],travelMode:match[2]==="驾车"?"driving":match[2]==="骑行"?"bicycling":match[2]==="步行"?"walking":"transit"});
      }
      if(pieces.some(p=>!/(地铁|驾车|骑行|步行)$/.test(p.trim())))extraNotes.push("请确认默认公共交通方式");
    }
  }

  const cappedRows=rows.slice(0,12);
  const {defaultMaxMinutes,warnings}=applyLimitsAndRowChecks(cappedRows,sharedLimits,namedLimits,namedCares,limitRangeError);
  const memberFeedback=cappedRows.length<2?["请补齐至少两位成员及各自出发地，例如「小林从光谷广场坐地铁」"]:[];
  const feedback=clampFeedback([...warnings,...cityFeedback,...timeFeedback,...memberFeedback,...extraNotes]);

  const categories=Object.entries({cafe:/咖啡|下午茶|喝茶|茶馆|茶楼/,food:/聚餐|吃饭|火锅|烤肉|日料|西餐|正餐|约饭/,shopping:/逛街|商场|综合体/,culture:/看展|博物馆|艺术|书店/,park:/公园|散步|湖边/}).filter(([,pattern])=>pattern.test(text)).map(([key])=>key);
  const avoid=Object.entries({transfers:/不换乘|直达/,tooManyTransfers:/少换乘|别太折腾|少倒车/}).filter(([,pattern])=>pattern.test(text)).map(([key])=>key);
  return {city,dateTime,rows:cappedRows,feedback,mode:/合栖|租房|通勤|买房|选片区|住哪/.test(text)?"hexie":"heju",...(defaultMaxMinutes!==undefined?{defaultMaxMinutes}:{}),
    preferences:{categories,avoid,...(/室内|怕下?雨|空调|商场|别晒/.test(text)?{indoorRequired:true}:{})}};
}

export function mergeModelDraft(text:string,rules:Draft,rawPrediction:unknown):Draft&{source:"model"}|null{
  if(!rawPrediction||typeof rawPrediction!=="object")return null;
  const candidate={...(rawPrediction as Record<string,unknown>)};
  delete candidate.defaultMaxMinutes;
  if(Array.isArray(candidate.feedback)){
    candidate.feedback=candidate.feedback
      .filter((item):item is string=>typeof item==="string")
      .map(item=>item.trim().slice(0,200))
      .filter(Boolean)
      .slice(0,12);
  }
  if(Array.isArray(candidate.rows)){
    candidate.rows=candidate.rows.slice(0,12).map(item=>{
      if(!item||typeof item!=="object")return item;
      const copy={...(item as Record<string,unknown>)};
      delete copy.maxMinutes;
      return copy;
    });
  }
  const parsed=DraftSchema.safeParse(candidate);
  if(!parsed.success)return null;
  const modelData=parsed.data;

  const normCity=(c:string)=>c.trim().replace(/市$/,"");
  const ruleMultiCity=rules.feedback.some(f=>f.includes("多个城市"));
  const modelMultiCity=!modelData.city.trim()&&modelData.feedback.some(f=>/多[个座]?城市|跨城|不同城市/.test(f));
  const cityConflict=Boolean(rules.city.trim()&&modelData.city.trim()&&normCity(rules.city)!==normCity(modelData.city));
  const isMultiCity=ruleMultiCity||modelMultiCity||cityConflict;
  const city=isMultiCity?"":(rules.city||modelData.city);

  let dateTime=rules.dateTime;
  if(!dateTime&&modelData.dateTime){
    try{appointment(modelData.dateTime);dateTime=modelData.dateTime;}catch{/* Ask for a valid time below. */}
  }

  const normAddr=(s:string)=>s.trim().replace(/\s+/g," ");
  const ruleNameCount=new Map<string,number>(),ruleAddrCount=new Map<string,number>();
  for(const r of rules.rows){
    const n=r.name.trim(),a=normAddr(r.address);
    if(n)ruleNameCount.set(n,(ruleNameCount.get(n)??0)+1);
    if(a)ruleAddrCount.set(a,(ruleAddrCount.get(a)??0)+1);
  }
  const modelNameCount=new Map<string,number>(),modelAddrCount=new Map<string,number>();
  for(const r of modelData.rows){
    const n=r.name.trim(),a=normAddr(r.address);
    if(n)modelNameCount.set(n,(modelNameCount.get(n)??0)+1);
    if(a)modelAddrCount.set(a,(modelAddrCount.get(a)??0)+1);
  }

  const usedModelIdx=new Set<number>();
  const resolvedModes=new Set<string>();
  const mergedRows:Draft["rows"]=rules.rows.map(ruleRow=>{
    const rn=ruleRow.name.trim(),ra=normAddr(ruleRow.address);
    let idx=-1;
    if(rn&&ruleNameCount.get(rn)===1&&modelNameCount.get(rn)===1){
      idx=modelData.rows.findIndex((m,i)=>!usedModelIdx.has(i)&&m.name.trim()===rn);
    }
    if(idx<0&&ra&&ruleAddrCount.get(ra)===1&&modelAddrCount.get(ra)===1){
      idx=modelData.rows.findIndex((m,i)=>!usedModelIdx.has(i)&&normAddr(m.address)===ra);
    }
    if(idx<0&&rn&&ra){
      idx=modelData.rows.findIndex((m,i)=>!usedModelIdx.has(i)&&m.name.trim()===rn&&(normAddr(m.address).includes(ra)||ra.includes(normAddr(m.address))));
    }
    const modelRow=idx>=0?modelData.rows[idx]:undefined;
    if(idx>=0)usedModelIdx.add(idx);
    const modeNeedsReview=rules.feedback.includes(`请确认${ruleRow.name.slice(0,24)}的出行方式`)||rules.feedback.includes(`请确认${ruleRow.name}的出行方式`);
    if(modelRow&&modeNeedsReview&&ruleNameCount.get(rn)===1&&modelRow.travelMode!==ruleRow.travelMode)
      resolvedModes.add(`请确认${ruleRow.name.slice(0,24)}的出行方式`);
    const resolvedCare=ruleRow.care??modelRow?.care;
    const {maxMinutes:_drop,...cleanRule}=ruleRow;
    return {
      ...cleanRule,
      ...(modelRow&&modeNeedsReview?{travelMode:modelRow.travelMode}:{}),
      ...(resolvedCare?{care:resolvedCare}:{})
    };
  });

  const allRulePlaceholders=rules.rows.length>0&&rules.rows.every(r=>/^同行人 \d+$/.test(r.name));
  for(let i=0;i<modelData.rows.length&&mergedRows.length<12;i++){
    if(usedModelIdx.has(i))continue;
    const mRow=modelData.rows[i];
    const ma=normAddr(mRow.address),mn=mRow.name.trim();
    if(!ma)continue;
    const alreadyCovered=mergedRows.some(existing=>{
      const ea=normAddr(existing.address),en=existing.name.trim();
      if(ea&&ma&&(ea===ma||ea.includes(ma)||ma.includes(ea))){
        if(allRulePlaceholders||!mn||/^同行人 \d+$/.test(mn)||en===mn)return true;
      }
      return Boolean(en&&mn&&!/^同行人 \d+$/.test(mn)&&en===mn&&ruleNameCount.get(en)===1);
    });
    if(alreadyCovered)continue;
    const {maxMinutes:_drop,...cleanModel}=mRow;
    mergedRows.push(cleanModel);
  }

  const extracted=extractDraftParts(text);
  const {defaultMaxMinutes,warnings}=applyLimitsAndRowChecks(
    mergedRows,
    extracted.sharedLimits,
    extracted.namedLimits,
    extracted.namedCares,
    extracted.limitRangeError
  );

  const cityNotes=isMultiCity?["出现多个城市，请选同城地点"]:!city?["请填写所在城市"]:[];
  const timeNotes=!dateTime?["请确认聚会日期和具体时刻（北京时间）"]:[];
  const memberNotes=mergedRows.length<2?["请补齐至少两位成员及各自出发地，例如「小林从光谷广场坐地铁」"]:[];
  const filteredRuleExtra=extracted.extraNotes.filter(note=>{
    if(resolvedModes.has(note))return false;
    if(note==="请确认默认公共交通方式"&&mergedRows.length>rules.rows.length)return false;
    return true;
  });
  const filteredModelFeedback=modelData.feedback.filter(msg=>{
    if(/行程上限|出行上限|最多.*分钟|上限.*分钟/.test(msg))return false;
    if(city&&/请填写.*城市|补充.*城市|缺少.*城市/.test(msg))return false;
    if(dateTime&&/日期|时刻|时间|dateTime/i.test(msg)&&/请确认|缺少|未提供|补充|留空|未提及/.test(msg))return false;
    if(/出行方式|交通方式|travelMode/i.test(msg))return false;
    if(mergedRows.length>=2&&/至少两位|补齐.*成员|缺少.*出发地/.test(msg))return false;
    return true;
  });

  const feedback=clampFeedback([
    ...warnings,
    ...cityNotes,
    ...timeNotes,
    ...memberNotes,
    ...filteredRuleExtra,
    ...filteredModelFeedback
  ]);

  const validated=DraftSchema.parse({
    ...rules,
    ...modelData,
    city,
    dateTime,
    rows:mergedRows,
    feedback,
    ...(defaultMaxMinutes!==undefined?{defaultMaxMinutes}:{}),
    preferences:{
      ...rules.preferences,
      ...modelData.preferences,
      categories:modelData.preferences?.categories?.length?modelData.preferences.categories:(rules.preferences?.categories??[]),
      avoid:modelData.preferences?.avoid?.length?modelData.preferences.avoid:(rules.preferences?.avoid??[])
    }
  });
  if(defaultMaxMinutes===undefined)delete validated.defaultMaxMinutes;
  return {...validated,source:"model"};
}
