import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Store} from "../src/store.ts";
import {parsePolygon,QianyuAdapter} from "../src/qianyu.ts";

test("disk cache survives restart, deduplicates concurrent misses and expires",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"hedian-cache-")),file=join(dir,"test.db");
  let s=new Store(file);
  try{
    let loads=0;
    const get=()=>s.cached("poi",["x"],async()=>++loads);
    assert.deepEqual(await Promise.all([get(),get(),get()]),[1,1,1]);
    s.db.close();s=new Store(file);assert.equal(await get(),1);
    s.run("UPDATE cache_entries SET expires_at='2000'");assert.equal(await get(),2);
    assert.equal(s.one("PRAGMA journal_mode").journal_mode,"wal");
    assert.equal(s.one("PRAGMA foreign_keys").foreign_keys,1);
  }finally{s.db.close();rmSync(dir,{recursive:true});}
});
test("physical calls observe 200ms default spacing, quotas count only dispatch",async()=>{
  const s=new Store(":memory:"),times:number[]=[];
  try{
    await Promise.all([1,2,3].map(()=>s.physical("basicSearch","job",async()=>{times.push(Date.now());})));
    assert.ok(times[1]-times[0]>=200&&times[2]-times[1]>=200);
    assert.equal(s.quota().providers.basicSearch.qps,5);
    await assert.rejects(s.physical("basicSearch","job",async()=>assert.fail()),/预算/);
    assert.equal(s.quota().providers.basicSearch.monthUsed,3);
    s.spacing=0;
    await s.physical("weather","job",async()=>1);
    await assert.rejects(s.physical("weather","job",async()=>1),/预算/);
    for(let i=0;i<64;i++)await s.physical("lbs","job",async()=>1);
    await assert.rejects(s.physical("lbs","job",async()=>1),/预算/);
  }finally{s.db.close();}
});
test("credit ceiling counts uncertain calls, releases explicit rejections, settles once",async()=>{
  const s=new Store(":memory:",10,0);
  try{
    const reservation=s.reserve("first",7,"test");
    assert.throws(()=>s.reserve("second",4,"test"),/积分/);
    s.settle(reservation,"consume");s.settle(reservation,"release");
    assert.equal(s.credits().remaining,3);
    const q=new QianyuAdapter(s,async()=>{throw Error("timeout");},"mock");
    await assert.rejects(q.call("lbs/ip-location",{},1));
    q.http=async()=>Response.json({code:1001});
    await assert.rejects(q.call("lbs/ip-location",{},1));
    assert.equal(s.credits().reserved,1);assert.equal(s.credits().consumed,7);
    await assert.rejects(q.personalMap("test",[],"job"),/公共地点/);
  }finally{s.db.close();}
});
test("Qianyu polygons accept rings, nested MultiPolygon, GeoJSON and semicolon strings",()=>{
  const ring=[[1,1],[2,1],[2,2]],expected=[[[...ring,[1,1]]]];
  for(const input of [ring,[ring],[[ring]],{type:"Polygon",coordinates:[ring]},{polygon:"1,1;2,1;2,2"}])assert.deepEqual(parsePolygon(input).coordinates,expected);
  assert.throws(()=>parsePolygon({polygon:"bad"}));
});
