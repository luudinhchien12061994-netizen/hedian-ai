import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { createHash,createHmac,randomBytes,randomUUID } from "node:crypto";
import { mkdirSync,readFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

export const now=()=>new Date().toISOString();
export const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
export const uid=(prefix:string)=>`${prefix}_${randomUUID()}`;
export class ApiFault extends Error {
  status:number; code:string;
  constructor(status:number,code:string,message:string) {super(message);this.status=status;this.code=code;}
}
export function fail(status:number,code:string,message:string):never {throw new ApiFault(status,code,message);}
const ttl={geocode:2592000,regeo:2592000,distance:21600,route:7200,"route-active":604800,"route-transit":86400,poi:86400,suggest:86400,weather:1800,"qianyu-isochrone":2592000,"qianyu-profile":2592000,"personal-map":86400};
type Resource="lbs"|"weather"|"basicSearch"|"inputtips"|"qianyu"|"mcpProtocol";
export type RouteBudget={key:string;remaining:number};
export class Store {
  db:DatabaseSync;
  secret:string;
  private flights=new Map<string,Promise<unknown>>();
  private queue:Promise<void>=Promise.resolve();
  cap:number;
  spacing:number;
  dailyCreditCap:number|null;
  constructor(path:string,cap=8000,spacing=Number(process.env.AMAP_REQUEST_SPACING_MS??200)) {
    if(path!==":memory:") mkdirSync(dirname(path),{recursive:true});
    this.db=new DatabaseSync(path);this.db.exec(readFileSync(new URL("./schema.sql",import.meta.url),"utf8"));
    this.tx(()=>{
      this.db.exec("CREATE TABLE IF NOT EXISTS qianyu_tasks(key TEXT PRIMARY KEY,receipt TEXT NOT NULL,reservation TEXT NOT NULL)");
      if(!this.all("PRAGMA table_info(qianyu_tasks)").some(col=>col.name==="request_json"))
        this.db.exec("ALTER TABLE qianyu_tasks ADD COLUMN request_json TEXT");
      if(!this.all("PRAGMA table_info(qianyu_ledger)").some(col=>col.name==="task_digest"))
        this.db.exec("ALTER TABLE qianyu_ledger ADD COLUMN task_digest TEXT");
      this.db.exec("CREATE INDEX IF NOT EXISTS idx_task_reserve ON qianyu_ledger(task_digest,id) WHERE action='reserve'");
      if(!this.all("PRAGMA table_info(compute_results)").some(col=>col.name==="baseline_json"))
        this.db.exec("ALTER TABLE compute_results ADD COLUMN baseline_json TEXT");
    });
    this.cap=Number.isSafeInteger(cap)&&cap>=0?Math.min(cap,17000):0;
    this.spacing=spacing;
    const daily=process.env.QIANYU_DAILY_CREDIT_CAP?.trim();
    this.dailyCreditCap=daily!==undefined&&/^\d+$/.test(daily)?Number(daily):null;
    this.run("INSERT OR IGNORE INTO app_secrets VALUES('cache_hmac',?)",randomBytes(32).toString("hex"));
    this.secret=this.one("SELECT value FROM app_secrets WHERE name='cache_hmac'").value;
    for(const [k,v] of Object.entries(ttl)) this.run("INSERT OR IGNORE INTO cache_ttl_policy VALUES(?,?,0)",k,v);
  }
  run(sql:string,...args:SQLInputValue[]){return this.db.prepare(sql).run(...args);}
  // SQLite rows have dynamic columns. Public projections are validated by the shared schemas.
  one(sql:string,...args:SQLInputValue[]):Record<string,any>{return this.db.prepare(sql).get(...args) as Record<string,any>;}
  all(sql:string,...args:SQLInputValue[]):Record<string,any>[]{return this.db.prepare(sql).all(...args);}
  tx<T>(fn:()=>T):T {
    if(this.db.isTransaction)return fn();
    this.db.exec("BEGIN IMMEDIATE");
    try{const v=fn();this.db.exec("COMMIT");return v;}catch(e){this.db.exec("ROLLBACK");throw e;}
  }
  digest(data:unknown){return createHmac("sha256",this.secret).update(JSON.stringify(data)).digest("hex");}
  usage(scope:string,period:string,resource:string):number{return this.one("SELECT used FROM quota_usage WHERE scope=? AND period_key=? AND resource=?",scope,period,resource)?.used??0;}
  count(scope:string,period:string,resource:string,cap=Infinity){
    if(this.usage(scope,period,resource)>=cap) fail(429,"QUOTA_EXHAUSTED","调用预算已用尽");
    this.run("INSERT INTO quota_usage VALUES(?,?,?,1) ON CONFLICT DO UPDATE SET used=used+1",scope,period,resource);
  }
  peek<T>(endpoint:keyof typeof ttl,shape:unknown):T|undefined {
    const row=this.one("SELECT response_json FROM cache_entries WHERE cache_key=? AND expires_at>?",`${endpoint}:${this.digest(shape)}`,now());
    return row?JSON.parse(row.response_json):undefined;
  }
  async cached<T>(endpoint:keyof typeof ttl,shape:unknown,load:()=>Promise<T>):Promise<T> {
    const digest=this.digest(shape),key=`${endpoint}:${digest}`;
    const cached=this.peek<T>(endpoint,shape),pending=this.flights.get(key);
    this.count("cache",now().slice(0,13),cached!==undefined||pending?"hit":"miss");
    if(cached!==undefined){meter(cachePath(endpoint,shape),"cacheHits");return cached;}
    if(pending) return pending as Promise<T>;
    return this.coalesce(key,async()=>{
      const result=await load(),stamp=now();
      const seconds=this.one("SELECT ttl_seconds FROM cache_ttl_policy WHERE endpoint=?",endpoint).ttl_seconds;
      this.run("INSERT OR REPLACE INTO cache_entries(cache_key,endpoint,request_shape_hash,response_json,source,observed_at,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?)",key,endpoint,digest,JSON.stringify(result),/qianyu|personal/.test(endpoint)?"qianyu":"amap",stamp,new Date(Date.now()+seconds*1000).toISOString(),stamp);
      return result;
    });
  }
  async coalesce<T>(key:string,load:()=>Promise<T>):Promise<T>{
    const pending=this.flights.get(key);
    if(pending)return pending as Promise<T>;
    const promise=load();
    this.flights.set(key,promise);
    try{return await promise;}finally{this.flights.delete(key);}
  }
  async physical<T>(resource:Resource,job:string|RouteBudget|undefined,send:()=>Promise<T>):Promise<T>{
    if(resource==="inputtips"){
      this.count("month",now().slice(0,7),resource,5000);
      this.count("day",now().slice(0,10),resource,500);
      return send();
    }
    let response!:Promise<T>;
    const dispatch=this.queue.then(async()=>{
      for(;;){
        const wait=this.tx(()=>{
          const last=this.one("SELECT updated_at_ms FROM rate_buckets WHERE bucket_key='global'")?.updated_at_ms??0;
          const delay=last+this.spacing-Date.now();
          if(delay>0)return delay;
          if(resource!=="qianyu"&&resource!=="mcpProtocol"){
            const month=now().slice(0,7),day=now().slice(0,10);
            this.count("month",month,resource,resource==="lbs"?150000:5000);
            if(typeof job==="string")this.count("job",job,resource,{lbs:64,weather:1,basicSearch:3}[resource]);
            else if(job){
              if(job.remaining<=0)fail(429,"QUOTA_EXHAUSTED","对照实验本轮预算已用尽");
              this.count("job",job.key,resource);
            }
            const cap=resource==="weather"?process.env.AMAP_WEATHER_DAILY_CAP:resource==="basicSearch"?process.env.AMAP_SEARCH_DAILY_CAP:undefined;
            if(cap)this.count("day",day,resource,Number(cap));
          }
          this.run("INSERT OR REPLACE INTO rate_buckets VALUES('global',1,0,2,?)",Date.now());
          return 0;
        });
        if(wait>0){await sleep(wait);continue;}
        if(typeof job==="object")job.remaining--;
        response=send();break;
      }
    });
    this.queue=dispatch.catch(()=>{});
    await dispatch;return response;
  }
  credits(){
    const row=this.one("SELECT coalesce(sum(CASE WHEN action='consume' THEN credits ELSE 0 END),0) consumed, coalesce(sum(CASE WHEN action='reserve' THEN credits ELSE -credits END),0) reserved FROM qianyu_ledger");
    const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
    const dailyConsumed=Number(this.one("SELECT coalesce(sum(credits),0) n FROM qianyu_ledger WHERE action='consume' AND substr(datetime(created_at,'+8 hours'),1,10)=?",day).n);
    const dailyReserved=Number(this.one(`SELECT coalesce(sum(r.credits),0) n FROM qianyu_ledger r WHERE r.action='reserve'
      AND substr(datetime(r.created_at,'+8 hours'),1,10)=? AND NOT EXISTS
      (SELECT 1 FROM qianyu_ledger s WHERE s.reservation_id=r.reservation_id AND s.action IN ('consume','release'))`,day).n);
    const dailyRemaining=this.dailyCreditCap===null?null:Math.max(0,this.dailyCreditCap-dailyConsumed-dailyReserved);
    return {consumed:Number(row.consumed),reserved:Number(row.reserved),limit:this.cap,remaining:Math.max(0,this.cap-row.consumed-row.reserved),contestBudget:17000,dailyConsumed,dailyLimit:this.dailyCreditCap,dailyRemaining};
  }
  reserve(request:string,cost:number,reason:string,taskDigest?:string){
    if(!Number.isSafeInteger(cost)||cost<=0)throw Error("Invalid credit reservation");
    return this.tx(()=>{
      if(this.one("SELECT 1 FROM qianyu_ledger WHERE request_id=? AND action='reserve'",request))fail(409,"PENDING_RECONCILIATION","该请求已预扣或完成");
      // A concurrent dispatcher may have chosen its request ID before the previous reserve committed.
      if(taskDigest&&this.one(`SELECT 1 FROM qianyu_ledger r WHERE r.task_digest=? AND r.action='reserve'
        AND NOT EXISTS (SELECT 1 FROM qianyu_ledger s WHERE s.reservation_id=r.reservation_id AND s.action IN ('release','consume'))`,taskDigest))
        fail(409,"PENDING_RECONCILIATION","该任务已有待对账的预留");
      const creditState=this.credits();
      if(creditState.remaining<cost)fail(429,"CREDIT_CAP","千舆积分预算不足");
      if(creditState.dailyRemaining!==null&&creditState.dailyRemaining<cost)fail(429,"CREDIT_CAP","今日千舆配额已达上限，已缓存数据照常可用");
      const id=uid("res");this.run("INSERT INTO qianyu_ledger(request_id,reservation_id,action,credits,reason,created_at,task_digest) VALUES(?,?,'reserve',?,?,?,?)",request,id,cost,reason,now(),taskDigest??null);return id;
    });
  }
  settle(id:string,action:"consume"|"release"){
    const write=this.run("INSERT INTO qianyu_ledger(request_id,reservation_id,action,credits,reason,created_at) SELECT request_id,reservation_id,?,credits,reason,? FROM qianyu_ledger WHERE reservation_id=? AND action='reserve' AND NOT EXISTS(SELECT 1 FROM qianyu_ledger WHERE reservation_id=? AND action IN ('consume','release'))",action,now(),id,id);
    const active=auditContext.getStore();
    if(active&&action==="consume"&&write.changes)active.credits+=Number(this.one("SELECT credits FROM qianyu_ledger WHERE reservation_id=? AND action='consume'",id)?.credits);
  }
  quota(){
    const meter=(resource:string,limit:number)=>({monthUsed:this.usage("month",now().slice(0,7),resource),monthLimit:limit,qps:this.spacing>0?Math.max(1,Math.round(1000/this.spacing)):5});
    const inputtips={monthUsed:this.usage("month",now().slice(0,7),"inputtips"),monthLimit:5000,
      dayUsed:this.usage("day",now().slice(0,10),"inputtips"),dayLimit:500};
    const rows=this.all("SELECT resource,sum(used) AS n FROM quota_usage WHERE scope='cache' AND period_key>=? GROUP BY resource",new Date(Date.now()-23*3600000).toISOString().slice(0,13));
    const total=rows.reduce((s,r)=>s+r.n,0);
    return {providers:{lbs:meter("lbs",150000),basicSearch:meter("basicSearch",5000),weather:meter("weather",5000),inputtips,qianyu:this.credits()},cache:{hitRate24h:total?(rows.find(r=>r.resource==="hit")?.n??0)/total:null,staleResponses24h:0},alerts:this.credits().remaining<500?["千舆分析预算不足 500 积分"]:[]};
  }
}
import {auditContext,cachePath,meter} from "./compute-audit.ts";
