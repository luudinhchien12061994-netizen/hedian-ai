import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

// Deliberately separate from the offline test suite: these calls use map quota.
if (!process.argv.includes('--live')) {
  console.log('仅预览。加 --live 将在本机合点创建南京公共站点试算，消耗普通高德额度。加 --repeat 可同时间再算一次。');
  process.exit(0);
}
const port = Number(process.env.PORT || 3009);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('无效端口');
const quota = async () => {
  const res = await fetch(`http://127.0.0.1:${port}/api/v1/health/quota`, {redirect:'error',signal:AbortSignal.timeout(4000)});
  if (!res.ok) throw Error('无法读取本地配额');
  const {providers} = await res.json();
  if (providers.qianyu.limit !== 0) throw Error('请先以 QIANYU_CREDIT_HARD_CAP=0 启动本地服务');
  return providers;
};
const custom = {city:'南京市', members:[
  {station:'南京南站',mode:'transit',maxMinutes:80},
  {station:'新街口地铁站',mode:'bicycling',maxMinutes:60},
  {station:'南京站',mode:'driving',maxMinutes:80},
]};
const client = new Client({name:'hedian-new-city',version:'1.0'});
const transport = new StdioClientTransport({command:process.execPath,
  args:[fileURLToPath(new URL('../src/mcp.ts',import.meta.url))],env:{PORT:String(port)}});
try {
  await client.connect(transport);
  let dateTime;
  for (let i=0; i<(process.argv.includes('--repeat')?2:1); i++) {
    const before = await quota();
    const started = performance.now();
    const res = await client.callTool({name:'find_fair_meeting_point',arguments:{custom,dateTime}}, {timeout:90000,resetTimeoutOnProgress:true});
    const elapsedMs = Math.round(performance.now()-started);
    const data = JSON.parse(res.content[0].text);
    const after = await quota();
    const usage = Object.fromEntries(['lbs','basicSearch','weather','inputtips'].map(k=>[k,after[k].monthUsed-before[k].monthUsed]));
    const credits = after.qianyu.consumed-before.qianyu.consumed;
    dateTime = data.dateTime;
    const first = data.candidates?.[0];
    console.log(JSON.stringify({run:i+1,observed:new Date().toISOString(),custom,dateTime,elapsedMs,usage,credits,
      status:data.status,error:data.error,count:data.candidates?.length,place:first?.name,legs:first?.members},null,2));
    if (res.isError || credits!==0 || !first || !data.candidates.every(c=>c.members.length===custom.members.length &&
      c.members.every((leg,j)=>leg.mode===custom.members[j].mode && Number.isFinite(leg.minutes) && leg.minutes>=0 && leg.minutes<=custom.members[j].maxMinutes))) {
      throw Error('未通过完整路线、时间预算或额度检查，请核对上方结果。');
    }
  }
} finally {
  await client.close();
}
