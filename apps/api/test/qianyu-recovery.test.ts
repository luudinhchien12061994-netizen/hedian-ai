import {test} from "node:test";
import assert from "node:assert/strict";
import {grid,point} from "@hedian/spatial-core";
import {location,profileWindow,QianyuAdapter} from "../src/qianyu.ts";
import {buildApp} from "../src/server.ts";
import {Store} from "../src/store.ts";

test("unrelated releases cannot resubmit an uncertain task",async t=>{
  const day=Date.parse("2026-12-07T15:59Z");
  t.mock.timers.enable({apis:["Date"],now:day});
  const s=new Store(":memory:",5000,0),requests:string[]=[];
  const q=new QianyuAdapter(s,async(_,init)=>{
    const {requestId,request}=JSON.parse(String(init?.body));requests.push(requestId);
    if(request.id==="timeout")throw Error("timeout");
    if(request.id==="gateway")return new Response("bad gateway",{status:502});
    if(request.id==="receipt")return Response.json({code:0,data:{}});
    return Response.json({code:1});
  },"mock");
  try{
    for(const id of ["timeout","gateway","receipt"])await assert.rejects(q.task("isochrone",{id},250,"room-a"));
    await assert.rejects(q.task("isochrone",{id:"other"},250,"room-b"));
    await assert.rejects(q.task("isochrone",{id:"other"},250,"room-b"));
    assert.notEqual(requests[3],requests[4]);
    for(const time of [day,day+32*86400000]){
      t.mock.timers.setTime(time);
      for(const id of ["timeout","gateway","receipt"])await assert.rejects(q.task("isochrone",{id},250,"room-a"),{code:"PENDING_RECONCILIATION"});
    }
    assert.equal(requests.length,5);assert.equal(s.credits().reserved,750);
  }finally{s.db.close();}
});

test("legacy uncertain reserve survives unrelated releases and a bucket change",async t=>{
  const day=Date.parse("2026-12-07T15:59Z"),request={location:"public-grid"},reason="task/submit/isochrone";
  t.mock.timers.enable({apis:["Date"],now:day});
  const s=new Store(":memory:",1000,0);
  try{
    s.settle(s.reserve("other-before",250,reason),"release");
    const digest=s.digest(["isochrone",request]);
    s.reserve(s.digest([digest,Math.floor(day/(30*86400000)),1]),250,reason);
    s.settle(s.reserve("other-after",250,reason),"release");
    t.mock.timers.setTime(day+32*86400000);
    const q=new QianyuAdapter(s,async()=>assert.fail("unexpected submission"),"mock");
    await assert.rejects(q.task("isochrone",request,250),{code:"PENDING_RECONCILIATION"});
    assert.equal(s.credits().reserved,250);
  }finally{s.db.close();}
});

test("profile resumes across Beijing midnight with its submitted window",async t=>{
  const day=Date.parse("2026-12-07T15:59Z");
  t.mock.timers.enable({apis:["Date"],now:day});
  const s=new Store(":memory:",500,0),coord=point(116.4,39.9);
  let submits=0,polls=0;
  const q=new QianyuAdapter(s,async input=>{
    const path=new URL(String(input)).pathname;
    if(path.includes("/submit/")){submits++;return Response.json({code:0,data:{taskId:"original"}});}
    if(path.endsWith("/status")){
      if(++polls===1)throw Error("disconnected");
      return Response.json({code:0,data:{status:2}});
    }
    assert.ok(path.endsWith("/result"));return Response.json({code:0,data:{result:{count:12}}});
  },"mock");
  try{
    await assert.rejects(q.submitTrafficProfile(coord,"a"),/disconnected/);
    const saved=JSON.parse(s.one("SELECT request_json FROM qianyu_tasks").request_json);
    assert.equal(saved.startTime,profileWindow(day).startTime);
    t.mock.timers.setTime(day+120000);
    assert.notEqual(profileWindow().endTime,saved.endTime);
    const result=await q.submitTrafficProfile(coord,"b");
    assert.deepEqual([result.startTime,result.endTime],[saved.startTime,saved.endTime]);
    assert.equal(submits,1);assert.equal(s.credits().consumed,500);assert.equal(s.credits().reserved,0);
  }finally{s.db.close();}
});

test("legacy dated profile receipt migrates after midnight",async t=>{
  const day=Date.parse("2026-12-07T15:59Z"),coord=point(116.4,39.9),dates=profileWindow(day);
  t.mock.timers.enable({apis:["Date"],now:day});
  const s=new Store(":memory:",500,0),paths:string[]=[];
  try{
    const request={area:{location:location(grid(coord).coord),radius:500},...dates,profileKeys:["sex","age","occupation"]};
    const reservation=s.reserve("old",500,"task/submit/traffic-profile");
    s.run("INSERT INTO qianyu_tasks(key,receipt,reservation) VALUES(?,?,?)",s.digest(["traffic-profile",request]),JSON.stringify({taskId:"old"}),reservation);
    t.mock.timers.setTime(day+3*86400000);
    const q=new QianyuAdapter(s,async input=>{
      const path=new URL(String(input)).pathname;paths.push(path.split("/").at(-1)!);
      return Response.json({code:0,data:path.endsWith("/status")?{status:2}:{result:{count:9}}});
    },"mock");
    const profile=await q.submitTrafficProfile(coord,"new");
    assert.deepEqual(paths,["status","result"]);assert.equal(profile.endTime,dates.endTime);assert.equal(s.credits().consumed,500);
  }finally{s.db.close();}
});

test("startup reconciles old receipts and preserves completed results for free retrieval",async t=>{
  const start=Date.parse("2026-12-07T15:00Z"),calls:string[]=[];
  t.mock.timers.enable({apis:["Date"],now:start});
  const {app,store,q}=await buildApp({dbPath:":memory:",spacing:0,cap:2000,qianyuKey:"mock",http:async(input,init)=>{
    const u=new URL(String(input)),id=u.searchParams.get("taskId")!;
    assert.equal(init?.method,"GET");calls.push(u.pathname.split("/").at(-1)+":"+id);
    if(u.pathname.endsWith("/result"))return Response.json({code:0,data:{result:{count:8}}});
    assert.ok(u.pathname.endsWith("/status"));
    if(id==="error")throw Error("temporary failure");
    return Response.json({code:0,data:{status:id==="done"?2:id==="failed"?3:1}});
  }});
  const seed=(id:string)=>{
    const reservation=store.reserve(id,100,"task/submit/test");
    store.run("INSERT INTO qianyu_tasks(key,receipt,reservation) VALUES(?,?,?)",store.digest(["test",{id}]),JSON.stringify({taskId:id}),reservation);
  };
  try{
    for(const id of ["done","failed","running","error"])seed(id);
    t.mock.timers.setTime(start+121000);seed("young");
    await app.ready();
    for(let i=0;i<10&&calls.length<4;i++)await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual([...calls].sort(),["status:done","status:error","status:failed","status:running"]);
    assert.equal(store.credits().consumed,100);assert.equal(store.credits().reserved,300);
    assert.equal(store.one("SELECT count(*) n FROM qianyu_tasks").n,4);
    calls.length=0;await q.reconcileTasks();
    assert.deepEqual([...calls].sort(),["status:error","status:running"]);
    assert.deepEqual(await q.task("test",{id:"done"},100),{count:8});
    assert.equal(calls.at(-1),"result:done");assert.equal(store.credits().consumed,100);
    assert.equal(store.one("SELECT count(*) n FROM qianyu_ledger WHERE action='reserve'").n,5);
  }finally{await app.close();}
});
