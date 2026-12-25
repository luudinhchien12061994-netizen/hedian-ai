import assert from "node:assert/strict";
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {after,test} from "node:test";
import {buildApp} from "../src/server.ts";

const webDist=mkdtempSync(join(tmpdir(),"hedian-static-"));
mkdirSync(join(webDist,"assets"));
const icons=["favicon.svg","favicon.ico","og-cover.png"];
const assets=["assets/main-BUWxEv_I.js","assets/index-A1bcDeF2.css"];
for(const file of ["index.html",...icons,...assets,"assets/plain.js"])writeFileSync(join(webDist,file),file);
const {app}=await buildApp({dbPath:":memory:",webDist,webKey:"",qianyuKey:"",cap:0,
  startupMcpProbe:false,autoWarmup:false,http:async()=>assert.fail("offline fixture")});
after(async()=>{
  try{await app.close();}finally{rmSync(webDist,{recursive:true,force:true});}
});

test("only fingerprinted assets are immutable for one year",async()=>{
  for(const file of assets){
    const res=await app.inject(`/${file}?v=2`);
    assert.equal(res.statusCode,200);
    assert.equal(res.headers["cache-control"],"public, max-age=31536000, immutable");
  }
  const plain=await app.inject("/assets/plain.js");
  assert.equal(plain.statusCode,200);
  assert.doesNotMatch(String(plain.headers["cache-control"]),/immutable/);
});

test("index and SPA deep links revalidate even with asset-like query strings",async()=>{
  for(const path of ["/","/index.html","/room/abc?next=map.json"]){
    const res=await app.inject(path);
    assert.equal(res.statusCode,200);
    assert.equal(res.body,"index.html");
    assert.equal(res.headers["cache-control"],"public, max-age=0, must-revalidate");
  }
});

test("root icons and social cover cache for one day",async()=>{
  for(const file of icons){
    const res=await app.inject("/"+file);
    assert.equal(res.statusCode,200);
    assert.equal(res.headers["cache-control"],"public, max-age=86400");
  }
});

test("missing assets and unknown API paths never fall through to HTML",async()=>{
  for(const path of ["/assets/not-a-file","/api/v1/missing","/api?x=1",
    ...["js","css","map","png","jpg","svg","ico","woff2","JSON"].map(ext=>`/missing.${ext}?v=1`)]){
    const res=await app.inject(path);
    assert.equal(res.statusCode,404,path);
    assert.equal(res.json().error.code,"NOT_FOUND");
  }
});
