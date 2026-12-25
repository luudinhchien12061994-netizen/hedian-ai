import assert from "node:assert/strict";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
import {playground,playgroundTools} from "../src/mcp.ts";

test("stdio MCP negotiates, lists, runs both tools and reports invalid input",async()=>{
  const client=new Client({name:"hedian-acceptance",version:"1"});
  const transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL("../src/mcp.ts",import.meta.url))],env:{...process.env as Record<string,string>,ELECTRON_RUN_AS_NODE:"1"}});
  try{
    await client.connect(transport);
    assert.equal(client.getServerVersion()?.name,"hedian-local");
    assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),["compare_routes","draft_meetup","find_fair_meeting_point"]);
    const draft=await client.callTool({name:"draft_meetup",arguments:{text:"武汉市，2026-12-12 15:00，小林从光谷广场坐地铁，小周从江汉路开车"}});
    assert.match(JSON.stringify(draft.content),/光谷广场/);
    const members=[{mode:"transit",maxMinutes:45},{mode:"walking",maxMinutes:20}];
    const leg={minutes:15,transfers:0,walkingMinutes:2};
    const result=await client.callTool({name:"compare_routes",arguments:{members,places:[{name:"候选甲",legs:[leg,leg]},{name:"超时乙",legs:[leg,{...leg,minutes:30}]}]}});
    assert.match(JSON.stringify(result.content),/候选甲/);
    assert.match(JSON.stringify(result.content),/timeLimit/);
    const error=await client.callTool({name:"compare_routes",arguments:{members,places:[{name:"不完整",legs:[leg,leg,leg]}]}});
    assert.equal(error.isError,true);
  }finally{await client.close();}
});

test("local MCP uses the real HTTP computation endpoints with a private ephemeral session",async()=>{
  const {buildApp}=await import("../src/server.ts");
  const {app}=await buildApp({dbPath:":memory:",cap:0,spacing:0,webKey:"mock",http:async()=>Response.json({status:"0"})});
  const client=new Client({name:"local-acceptance",version:"1"});
  try{
    const base=new URL(await app.listen({host:"127.0.0.1",port:0}));
    const transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL("../src/mcp.ts",import.meta.url))],env:{...process.env as Record<string,string>,PORT:base.port,ELECTRON_RUN_AS_NODE:"1"}});
    await client.connect(transport);
    const out=await client.callTool({name:"find_fair_meeting_point",arguments:{presetId:"shenzhen"}});
    assert.ok(!out.isError);const text=(out.content as {text:string}[])[0].text,data=JSON.parse(text);
    assert.equal(data.status,"insufficientData");assert.deepEqual(data.candidates,[]);assert.doesNotMatch(text,/shareToken|cookie|hd_room_/);
  }finally{await client.close();await app.close();}
});

test("compare_routes playground shows hard filtering, Pareto membership and deterministic fairness scores",()=>{
  const example=playgroundTools.find(tool=>tool.name==="compare_routes")!;
  const response=playground({jsonrpc:"2.0",id:4,method:"tools/call",params:{name:example.name,arguments:example.example}});
  const result=JSON.parse((response as {result:{content:{text:string}[]}}).result.content[0].text);
  assert.match(result.basis,/调用方/);
  assert.deepEqual(result.rejected,[{name:"调用方输入试算·个人绕行超限",member:2,reason:"detour",overSeconds:12}]);
  assert.equal(result.candidates.length,2);
  assert.deepEqual(result.candidates.map((candidate:{paretoFront:boolean})=>candidate.paretoFront),[true,false]);
  assert.ok(result.candidates[0].score<result.candidates[1].score);
});

test("compare_routes reports a member time-limit rejection separately",()=>{
  const response=playground({jsonrpc:"2.0",id:5,method:"tools/call",params:{name:"compare_routes",arguments:{
    members:[{mode:"walking",maxMinutes:20},{mode:"driving",maxMinutes:45}],
    places:[{name:"超时地点",legs:[{minutes:20.25,transfers:0,walkingMinutes:20.25},{minutes:30,transfers:0,walkingMinutes:2}]}],
  }}});
  assert.deepEqual(JSON.parse((response as {result:{content:{text:string}[]}}).result.content[0].text).rejected,[{name:"超时地点",member:1,reason:"timeLimit",overSeconds:15}]);
});
