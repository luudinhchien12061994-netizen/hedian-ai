import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from '../apps/api/node_modules/playwright-core/index.mjs';
import png from '../apps/web/node_modules/pngjs/lib/png.js';
// Keep real browser keys and model credentials out of mock runs even when .env is configured.
for(const key of ['AMAP_JS_KEY','AMAP_JS_SECURITY_CODE','AMAP_WEB_KEY','QIANYU_API_KEY','LLM_API_KEY','LLM_BASE_URL','PUBLIC_ORIGIN','COOKIE_SECURE'])process.env[key]='';
const {buildApp}=await import('../apps/api/src/server.ts');

const output=resolve(process.env.HEDIAN_SHOTS??'data/v9-shots');
mkdirSync(output,{recursive:true});
const errors=[];
const http=async input=>{
  const url=new URL(input),path=url.pathname;
  const point={name:'测试原店',id:'ORIGINAL',location:'116.48,39.97',cityname:'北京市',type:'公园',adcode:'110105'};
  if(path.endsWith('/geocode/geo'))return Response.json({status:'1',geocodes:[{city:'北京市',adcode:'110105',location:url.searchParams.get('address').includes('望京')?'116.47,39.98':'116.4,39.9'}]});
  if(path.includes('/place/'))return Response.json({status:'1',pois:[path.endsWith('text')&&url.searchParams.get('keywords')==='测试原店'?point:{...point,id:'B000TEST',location:'116.40,39.97',name:'测试新店公园'}]});
  if(path.includes('/direction/')){
    const a=url.searchParams.get('origin'),b=url.searchParams.get('destination');
    const duration=b.startsWith('116.48')?'600':'1200';
    const steps=[{polyline:`${a};${b}`}];
    const route={duration,distance:'2400',steps,segments:[{walking:{duration:'60',steps},bus:{buslines:[{polyline:steps[0].polyline}]}},{walking:{duration:'60',steps}}]};
    return Response.json({status:'1',route:{paths:[route],transits:[route]},data:{paths:[route]}});
  }
  if(path.includes('/regeo'))return Response.json({status:'1',regeocode:{addressComponent:{city:'北京市',adcode:'110105',district:'朝阳区'}}});
  if(path.includes('/distance'))return Response.json({status:'1',results:[{origin_id:'1',duration:'1200',status:'1'}]});
  return Response.json({status:'0'});
};
const {app}=await buildApp({dbPath:':memory:',cap:0,spacing:0,webKey:'fixture',qianyuKey:'',autoWarmup:false,startupMcpProbe:false,http});
const origin=await app.listen({host:'127.0.0.1',port:0});
const browser=await chromium.launch({channel:process.env.HEDIAN_BROWSER??'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
async function create(width,height,reduce=false){
  const context=await browser.newContext({viewport:{width,height},reducedMotion:reduce?'reduce':'no-preference'});
  const page=await context.newPage();
  // Cold calculations can legitimately take about 15 seconds; keep the acceptance
  // harness above that observed ceiling instead of mistaking a running job for a failure.
  page.setDefaultTimeout(20000);
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{if(msg.type()==='error'&&/THREE|WebGL|Uncaught/.test(msg.text()))errors.push(msg.text().slice(0,250));});
  return page;
}
async function shot(page,label){
  await page.screenshot({path:resolve(output,label+'.png')});
}
async function checkHome(width,height,reduce=false){
  const page=await create(width,height,reduce);
  const name=`${width}${reduce?'-reduced':''}`;
  await page.goto(process.env.HEDIAN_HOME??origin);
  await page.locator('[data-story-cta=demo]').waitFor();
  const trial=page.getByTestId('hero-trial');
  assert.match(await trial.innerText(),/超 44 秒/);
  const draft=page.getByLabel('组局需求',{exact:true});
  assert.ok(await draft.evaluate(el=>el.scrollHeight<=el.clientHeight),`${width} clipped placeholder`);
  if(width>=1024&&!reduce){
    await page.locator('.hd-city.is-ready canvas').waitFor({timeout:25000});
    const pixels=async()=>{
      const {data}=png.PNG.sync.read(await page.screenshot({clip:{x:Math.round(width*.57),y:110,width:Math.round(width*.36),height:280}}));
      const colors=new Set();
      for(let i=0;i<data.length;i+=40)colors.add(data.readUInt32BE(i));
      assert.ok(colors.size>150,`blank 3D view: ${colors.size} colors`);
      return data;
    };
    const first=await pixels();
    await page.locator('.hd-city-skip').click();
    await page.getByRole('button',{name:'重播开场'}).waitFor({timeout:18000});
    await page.waitForTimeout(450);
    const second=await pixels();
    assert.ok(!first.equals(second),'3D camera did not move');
    await shot(page,name+'-home');
    const coords=await page.locator('[data-pin]').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return [r.left,r.right,r.top,r.bottom];}));
    console.log(name,'pins',coords.map(r=>r.map(Math.round)));
    assert.equal(coords.length,5);
    assert.ok(coords.every(([l,r,t])=>l>width*.46&&r<width&&t>60));
    assert.equal(await page.locator('[data-pin=""][data-over=true]').count(),2);
    const staticCity=await page.locator('.hd-city canvas').screenshot();
    await page.locator('[data-hero-cap="10"]').click();
    await page.waitForTimeout(400);
    assert.equal(await page.locator('[data-pin=""][data-over=true]').count(),0);
    assert.ok(!staticCity.equals(await page.locator('.hd-city canvas').screenshot()),'3D colors did not respond to detour controls');
    await page.getByRole('button',{name:'重播开场'}).click();
    await page.getByRole('button',{name:'跳过开场'}).waitFor();
  }else{
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.hd-city canvas').count(),0);
    await shot(page,name+'-home');
  }
  await page.locator('[data-hero-cap="5"]').click();
  assert.match(await trial.innerText(),/1 \/ 6/);
  await page.locator('[data-hero-cap="10"]').click();
  assert.match(await trial.innerText(),/4 \/ 6/);
  await page.getByTestId('care-tradeoff').waitFor({state:'attached'});
  assert.match(await page.getByTestId('care-tradeoff').innerText(),/41 分 06 秒/);
  await page.locator('[data-story-cta=demo]').click();
  assert.match(await page.getByTestId('beijing-feasible-count').innerText(),/4 \/ 6/);
  for(const [id,curve] of [['beijing',[1,3,4,6]],['beijing-1',[1,1,1,6]]]){
    await page.locator(`[data-case-id="${id}"]`).click();
    for(const [i,cap] of ['5','8','10','unlimited'].entries()){
      await page.locator(`[data-detour-cap="${cap}"]`).click();
      assert.ok((await page.getByTestId('beijing-feasible-count').innerText()).includes(`${curve[i]} / 6`));
      if(cap==='8')await shot(page,name+'-'+id);
    }
  }
  await page.locator('[data-story-cta=chengdu]').click();
  const tea=page.getByTestId('chengdu-case');
  assert.match(await tea.innerText(),/超出 12 秒/);
  await shot(page,name+'-tea');
  await tea.getByRole('button',{name:'13 分钟'}).click();
  await tea.getByText('模拟阿陈拒绝').click();
  await tea.getByText(/房主不能定案/).waitFor();
  await tea.getByText('小周改乘公交').click();
  assert.match(await tea.innerText(),/38 分 06 秒/);
  await tea.getByText('模拟确认地点').click();
  await tea.getByText(/模拟定案/).waitFor();
  await page.locator('[data-story-cta=tour]').click();
  const guide=page.getByTestId('archive-guide');
  await guide.getByText(/下一幕/).click();
  await guide.getByText(/五城评测/).click();
  await page.getByRole('dialog').last().waitFor();
  await page.keyboard.press('Escape');
  await guide.getByLabel('退出评委导览').click();
  const overflow=await page.locator('[data-story-cta=demo]').evaluate(n=>{const root=n.closest('section').parentElement;return root.scrollWidth-root.clientWidth;});
  assert.equal(overflow,0,`${width} horizontal overflow`);
  if(width===375||width===768||reduce){
    if(reduce){
      await page.getByRole('button',{name:'进入工作台',exact:true}).click();
      await page.getByRole('button',{name:'3 分钟导览'}).click();
      const card=page.getByTestId('judge-tour-card');
      await card.getByText('1 / 6',{exact:true}).waitFor();
      await card.getByText('完整导览',{exact:true}).click();
      await card.getByText('1 / 14',{exact:true}).waitFor();
      await card.getByText('六步速览',{exact:true}).click();
      await card.getByText('1 / 6',{exact:true}).waitFor();
      await card.getByText('退出导览',{exact:true}).click();
      await page.getByRole('button',{name:'成都茶局建局'}).click();
    }else if(width===768){
      await tea.getByText('用原始需求建局',{exact:true}).click();
    }else{
      await page.getByText('填入成都示例',{exact:true}).click();
      assert.ok(await draft.evaluate(el=>el.scrollHeight<=el.clientHeight),'clipped Chengdu draft');
      await page.locator('[data-story-cta=create]').click();
    }
    await page.getByText('核对组局需求',{exact:true}).waitFor();
    for(const [i,name] of ['小林','小周','阿陈'].entries()){
      assert.equal(await page.getByLabel(`成员${i+1}姓名`).inputValue(),name);
      assert.equal(await page.getByLabel(`成员${i+1}个人最长路上时间`).inputValue(),i===2?'62':'79');
    }
    await shot(page,name+'-draft');
  }
  console.log(name,'home + archives OK');
  await page.context().close();
}
async function checkRoom(){
  const host=await create(1440,900,true);
  let guest=await create(390,844,true);
  await host.goto(origin);
  await host.getByLabel('组局需求',{exact:true}).fill('北京，明天晚上七点，我从国贸坐地铁，阿陈从望京地铁站骑共享单车');
  await host.locator('[data-story-cta=create]').click();
  await host.getByLabel('成员2姓名').waitFor();
  const slot=new Date(Date.now()+104*3600000).toISOString().slice(0,16);
  await host.getByLabel('出发时间（北京时间）').last().fill(slot);
  await host.getByLabel('原定地点',{exact:true}).last().fill('测试原店');
  await host.getByRole('button',{name:'查分店'}).last().click();
  await host.getByRole('button',{name:/测试原店/}).last().click();
  await host.getByRole('button',{name:'创建房间并进入沙盘'}).click();
  await host.getByTestId('meetup-decision').waitFor();
  const id=new URL(host.url()).searchParams.get('room'),path='/rooms/'+id;
  const snap=await (await host.request.get(origin+'/api/v1'+path)).json();
  const added={member:snap.members.find(m=>m.displayName==='阿陈')};
  assert.equal(added.member.travelMode,'bicycling');
  assert.equal(added.member.maxMinutes,90);
  assert.ok(Date.parse(snap.room.expiresAt)>=Date.parse(slot+':00+08:00')+4*3600000);
  await host.reload();
  await host.getByTestId('meetup-decision').waitFor();
  await host.context().grantPermissions(['clipboard-read','clipboard-write']);
  await host.bringToFront();
  await host.getByRole('button',{name:'邀请好友',exact:true}).click();
  await host.getByText('已复制链接',{exact:true}).waitFor();
  assert.equal(new URL(await host.evaluate(()=>navigator.clipboard.readText())).searchParams.get('join'),id);
  await host.getByRole('button',{name:'添加成员',exact:true}).click();
  const submit=host.getByRole('button',{name:'确认加入',exact:true});
  await submit.click({trial:true});
  await host.getByRole('button',{name:'取消',exact:true}).first().click();
  host.once('dialog',dialog=>dialog.dismiss());
  await host.getByRole('button',{name:'移除 阿陈'}).click();
  const input=host.locator('input[type=datetime-local]').first(),initial=await input.inputValue();
  assert.equal(initial,slot);
  await input.fill(initial.slice(0,11)+(initial.endsWith('19:00')?'18:00':'19:00'));
  await host.getByTestId('stale-routes').waitFor();
  assert.equal(await host.getByText('向成员征询这家').count(),0);
  assert.equal(await host.getByRole('button',{name:/选定这里/}).count(),0);
  assert.equal(await host.getByRole('button',{name:/投它/}).and(host.locator(':enabled')).count(),0);
  await input.fill(initial);
  await host.getByTestId('stale-routes').waitFor({state:'hidden'});
  await host.bringToFront();
  await host.getByRole('button',{name:'邀请阿陈接手'}).click();
  await host.getByAltText('阿陈的专属接手二维码').waitFor();
  await host.getByRole('button',{name:'复制专属邀请'}).click();
  await host.getByText('专属邀请已复制').waitFor();
  await host.getByText(/等待 1 人接手席位/).waitFor();
  const invite=await host.evaluate(()=>navigator.clipboard.readText());
  assert.equal(new URL(invite).origin,origin);
  await guest.goto(invite);
  await guest.getByRole('button',{name:'确认是我，接手席位'}).click();
  await guest.getByTestId('meetup-decision').waitFor();
  for(const visit of [()=>guest.reload(),()=>guest.goto(invite)]){
    await visit();
    await guest.getByTestId('meetup-decision').waitFor();
    assert.equal(new URL(guest.url()).searchParams.get('room'),id);
    assert.equal(await guest.locator('[data-story-cta]').count(),0);
  }
  await guest.context().grantPermissions(['clipboard-read','clipboard-write']);
  await guest.bringToFront();
  await guest.getByRole('button',{name:/^成员.*2/}).click();
  await guest.getByRole('button',{name:'换设备接手'}).click();
  await guest.getByRole('button',{name:'复制专属邀请'}).click();
  await guest.getByText('专属邀请已复制').waitFor();
  const transfer=await guest.evaluate(()=>navigator.clipboard.readText());
  const old=guest;
  guest=await create(390,844,true);
  await guest.goto(transfer);
  await guest.getByRole('button',{name:'确认是我，接手席位'}).click();
  await guest.getByTestId('meetup-decision').waitFor();
  await old.getByText(/本机席位已失效/).waitFor();
  await old.context().close();
  const claimed=await (await guest.request.get(origin+'/api/v1'+path)).json();
  assert.equal(claimed.members.length,2);assert.equal(claimed.selfMemberId,added.member.memberId);
  await host.getByText('独立加入 · 本人管理').waitFor();
  for(const page of [host,guest]){
    await page.getByTestId('meetup-decision').waitFor();
  }
  const owner=host.getByTestId('meetup-decision'),member=guest.getByTestId('meetup-decision');
  await guest.getByRole('button',{name:/测试原店/}).first().click();
  await host.getByRole('button',{name:/测试新店/}).first().click();
  await owner.getByText('向成员征询这家').click();
  await member.getByText('查看提议').click();
  await member.getByRole('heading',{name:'测试新店公园'}).waitFor();
  await shot(host,'host');await shot(guest,'guest');
  const decide=owner.getByRole('button',{name:/选定这里/});
  assert.ok(await decide.isDisabled());
  await member.getByText('暂不接受',{exact:true}).click();
  await owner.getByText(/有人暂不接受/).waitFor();
  await owner.getByTestId('decision-alternatives').getByRole('button',{name:/保留原店/}).click();
  await owner.getByRole('heading',{name:'测试原店'}).waitFor();
  await host.getByRole('button',{name:/测试新店/}).first().click();
  await owner.getByText(/有人暂不接受/).waitFor();
  await member.getByText('撤回表态').click();
  await owner.getByText(/等待 1 人/).waitFor();
  await member.getByText('接受增加').click();
  await owner.getByText('可确认集合地点').waitFor();
  await owner.getByText(/绕行协商/).click();
  await owner.getByLabel('全组净增上限').fill('30');
  await owner.getByText('同步至房间').click();
  await owner.getByText(/等待 1 人/).waitFor();
  await member.getByText(/你还未回复/).waitFor();
  assert.equal(await member.getByText(/房主征询/).count(),0);
  await member.getByText('接受增加').click();
  await decide.click();
  const meet=owner.locator('input[type=datetime-local]'),suggested=await meet.inputValue();
  await meet.fill(initial);
  assert.ok(await owner.getByRole('button',{name:'确认集合地点'}).isDisabled());
  await meet.fill(suggested);
  await owner.getByRole('button',{name:'确认集合地点'}).click();
  for(const page of [host,guest]){
    const final=page.getByTestId('final-meetup');
    await final.waitFor();
    const nav=new URL(await final.getByText('高德导航').getAttribute('href'));
    assert.equal(nav.hostname,'uri.amap.com');
    assert.equal(nav.searchParams.get('mode'),page===host?'bus':'ride');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await shot(page,page===host?'host-confirmed':'guest-confirmed');
  }
  await host.context().grantPermissions(['clipboard-read','clipboard-write']);
  await host.bringToFront();
  await host.getByText('复制集合通知').click();
  await host.getByText('集合通知已复制').waitFor();
  const notice=await host.evaluate(()=>navigator.clipboard.readText());
  assert.match(notice,/测试新店公园/);
  assert.match(notice,/uri.amap.com/);
  assert.doesNotMatch(notice,/阿陈|公共车站/);
  await host.getByTestId('final-meetup').getByText('团队报告').click();
  const report=host.locator('.hd-report-print');
  await report.waitFor();
  assert.match(await report.innerText(),/房主已确认\s*「测试新店公园」/);
  assert.match(await report.innerText(),/需本人许可 1 人，已接受 1 人/);
  assert.match(await report.innerText(),/独立加入 1 人/);
  assert.doesNotMatch(await report.innerText(),/双会话演练|阿陈/);
  await shot(host,'report');
  console.log('Two sessions: decline, withdrawal, approval, rule change, reapproval, confirmation and navigation link OK');
}
try {
  if(process.argv[2]==='poster'){
    const page=await create(1440,900);
    await page.addInitScript(()=>sessionStorage.setItem('hedian_city_intro','seen'));
    await page.goto(origin);
    const city=page.locator('.hd-city.is-ready');
    await city.waitFor({timeout:20000});
    await city.evaluate(el=>{
      for(const child of el.parentElement.children)if(child!==el)child.style.visibility='hidden';
      el.querySelectorAll('[data-pin]').forEach(pin=>pin.style.visibility='hidden');
    });
    await page.waitForTimeout(600);
    await city.screenshot({path:'apps/web/src/features/story/city-poster.jpg',quality:86});
  }else{
  if(process.argv[2]!=='room'){
    await checkHome(1440,900);
    await checkHome(1024,768);
    await checkHome(375,812);
    await checkHome(320,640);
    await checkHome(768,1024);
    await checkHome(1280,800,true);
  }
  if(process.argv[2]!=='home')await checkRoom();
  }
  assert.deepEqual(errors,[]);
}catch(e){
  for(const [i,context] of browser.contexts().entries())for(const page of context.pages())await shot(page,`failure-${i}`).catch(()=>{});
  console.error(errors);
  throw e;
}finally{
  await browser.close();
  await app.close();
}
