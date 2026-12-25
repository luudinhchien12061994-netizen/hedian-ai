// Node 24. This check uses saved route estimates and never calls a map service.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {withinAllowance,checkLimits,compareTrips} from '../packages/contracts/src/comparison.ts';

const load = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const sum = rows => rows.reduce((acc, n) => acc + n, 0);
const mean = rows => (sum(rows) / rows.length).toFixed(2);
const {first, recording, changed} = load('../docs/chengdu-run.json');

for (const run of [first, recording, changed]) {
  assert.equal(run.ranked.length, run.feasible);
  assert.equal(run.feasible + run.excluded.length, run.checked);
  assert.equal(run.credits, 0);
  assert.deepEqual(run.limitsMinutes, [79, 79, 62]);
  for (const place of run.ranked) {
    assert.equal(place.seconds.length, run.limitsMinutes.length);
    place.seconds.forEach((s, i) => assert.ok(Number.isInteger(s) && s >= 0 && s <= run.limitsMinutes[i] * 60));
  }
  const routes = Object.entries(run.interfaces).filter(([path]) => /\/(direction\/|distance$|geocode\/)/.test(path));
  assert.equal(sum(routes.map(([, counts]) => counts.sent)), run.lbsCalls);
}
assert.deepEqual(first.ranked, recording.ranked);
assert.deepEqual([first.lbsCalls, recording.lbsCalls, changed.lbsCalls], [19, 0, 26]);
assert.deepEqual([first.checked, first.feasible, changed.checked, changed.feasible], [7, 6, 7, 5]);
assert.deepEqual(first.modes, ['transit', 'driving', 'bicycling']);
assert.deepEqual(changed.modes, ['transit', 'transit', 'bicycling']);
const original = first.ranked.find(c => c.name === first.original);
const best = first.ranked[0];
const differences = best.seconds.map((s, i) => s - original.seconds[i]);
const maxSaved = Math.max(...original.seconds) - Math.max(...best.seconds);
const extra = sum(best.seconds) - sum(original.seconds);
assert.deepEqual(differences, [-703, 566, 732]);
assert.deepEqual([maxSaved, extra, original.lastWalkSeconds[0], best.lastWalkSeconds[0]], [102, 595, 612, 154]);
const comparison = {
  audit: {original: {candidateId: first.original}},
  candidates: first.ranked.map(c => ({candidateId: c.name, members: c.seconds.map(s => ({rawMinutes: s / 60}))})),
};
assert.equal(withinAllowance(comparison, 0)[0].candidateId, first.original);
assert.equal(withinAllowance(comparison, 10)[0].candidateId, best.name);
function replay(run,n){
  const candidates=run.ranked.map(c=>({candidateId:c.name,members:c.seconds.map((s,i)=>({memberId:String(i),rawMinutes:s/60}))}));
  const result={candidates,audit:{original:candidates.find(c=>c.candidateId===run.original)}};
  const limits={0:n,1:n,2:n};
  const checked=candidates.map(h=>checkLimits(result,h.members,{limits,group:10}));
  const allowed=candidates.filter((_,i)=>checked[i].ok);
  return {count:allowed.length,verdict:compareTrips(result,allowed[0]),excess:checked[0].excess};
}
assert.equal(replay(first,10).count,1);
assert.deepEqual(replay(first,12).excess,[{memberId:'2',seconds:12}]);
assert.equal(replay(first,12).verdict,'保留原店');
assert.equal(replay(first,13).verdict,'值得协商');
assert.deepEqual(replay(changed,10),{count:3,verdict:'全员省时',excess:[]});
const old=changed.ranked.find(c=>c.name===changed.original).seconds,current=changed.ranked[0].seconds;
assert.deepEqual([sum(old)-sum(current),Math.max(...old)-Math.max(...current)],[2286,1185]);
console.log('成都试算通过。12 分钟仍超出 12 秒。改乘后 3 处满足双重约定，首选相对同期原店合计节省 2286 秒。');
console.log(`成都 · 最长缩短 ${maxSaved} 秒，合计增加 ${extra} 秒，逐人变化 ${differences.join(' / ')} 秒。改乘后可行地点 ${first.feasible} → ${changed.feasible}。`);

const {groups} = load('../apps/api/src/evaluation.json');
assert.equal(groups.length, 15);
assert.equal(sum(groups.map(g => g.members.length)), 54);
assert.equal(sum(groups.map(g => sum(Object.values(g.calls)))), 707);
const saved = groups.map(g => g.midpoint.maxMinutes - g.top1.maxMinutes);
const vsTotal = groups.map(g => g.minTotal.maxMinutes - g.top1.maxMinutes);
const extraTotal = groups.map(g => g.top1.totalMinutes - g.minTotal.totalMinutes);
assert.equal(saved.filter(v => v > 0).length, 14);
assert.equal(vsTotal.filter(v => v > 0).length, 7);
assert.equal(vsTotal.filter(v => v === 0).length, 8);
assert.deepEqual([mean(saved), mean(vsTotal), mean(extraTotal)], ['10.92', '1.88', '3.72']);
const worse = groups.filter((_, i) => saved[i] < 0);
assert.deepEqual(worse.map(g => [g.id, Math.round(60 * (g.top1.maxMinutes - g.midpoint.maxMinutes))]), [['shenzhen-1', 569]]);
console.log(`五城 · 比中点最长行程组均缩短 ${mean(saved)} 分钟。比合计最短方案缩短 ${mean(vsTotal)} 分钟，全员多用 ${mean(extraTotal)} 分钟。`);

const care = load('../apps/api/src/evaluation-care.json').groups;
const pairs = care.filter(g => g.withCare && g.withoutCare);
const walkSaved = pairs.map(g => g.withoutCare.elderCandidateSideWalkingMinutes - g.withCare.elderCandidateSideWalkingMinutes);
assert.deepEqual([care.length, pairs.length, pairs.filter(g => g.withCare.candidateId !== g.withoutCare.candidateId).length], [6, 4, 2]);
assert.equal(mean(walkSaved), '4.86');
const trials=load('../docs/v7-trials.json');
const longest=s=>Math.max(...s);
const measures=trials.map(t=>{
  assert.equal(t.status,'completed');assert.ok(t.timeComparable);assert.equal(t.ranked.length,t.feasible);
  assert.equal(t.qianyu.creditsConsumed,0);assert.equal(t.midpoint.length,t.members.length);
  assert.ok(t.midpoint.every(Number.isFinite));
  for(const c of t.ranked){
    assert.equal(c.seconds.length,t.members.length);
    c.seconds.forEach((s,i)=>assert.ok(s>=0&&s<=60*t.members[i].limit));
  }
  const list=t.ranked.map(c=>c.seconds),top=list[0],total=[...list].sort((a,b)=>sum(a)-sum(b))[0];
  return {id:t.id,geo:longest(t.midpoint)-longest(top),total:longest(total)-longest(top),extra:sum(top)-sum(total),minimax:Math.min(...list.map(longest))-longest(top)};
});
assert.deepEqual([trials.length,...['members','checked','feasible'].map(k=>sum(trials.map(t=>k==='members'?t.members.length:t[k])))],[8,34,48,43]);
assert.deepEqual(measures.filter(m=>m.geo<0).map(m=>[m.id,m.geo]),[['beijing-family',-123],['shenzhen-1',-130]]);
assert.deepEqual(['geo','total','extra','minimax'].map(k=>sum(measures.map(m=>m[k]))),[4341,1407,2887,-55]);
console.table(measures);
console.log('V7 新增八组。单位为秒。geo、total、minimax 为直线中点、合计最短、最长行程最短三种基线的最长行程减合点最长行程。extra 为合点相对合计最短的全组净增。');
console.log(`关怀 · ${pairs.length} 组完成配对，长辈出站步行组均缩短 ${mean(walkSaved)} 分钟。其余样本保留无解和数据不足状态。`);
