import test from 'node:test';
import assert from 'node:assert/strict';
import {EvaluationSchema} from '@hedian/contracts';
import {sample,nextSlot} from '../scripts/eval-sample.ts';
import {summarize} from '../scripts/eval-summary.ts';
import {buildApp} from '../src/server.ts';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {CareEvaluationSchema} from '@hedian/contracts';

test('anonymous evaluation is a strictly public archive and its aggregates reproduce',async()=>{
  const {app}=await buildApp({dbPath:':memory:',qianyuKey:'',recoverJobs:false});
  try{
    const res=await app.inject('/api/v1/evaluation');assert.equal(res.statusCode,200);
    const archive=EvaluationSchema.parse(res.json());
    assert.deepEqual(archive.groups.map(g=>g.members),sample().map(g=>g.members));
    assert.equal(archive.groups.length,15);
    assert.deepEqual(archive.summary,summarize(archive.groups));
    assert.equal(archive.amapCalls,archive.groups.flatMap(g=>Object.values(g.calls)).reduce((s,v)=>s+v,0));
    for(const group of archive.groups){
      const calls=(pattern:RegExp)=>Object.entries(group.calls).filter(([path])=>pattern.test(path)).reduce((sum,[,v])=>sum+v,0);
      assert.ok(calls(/^engine .*\/(direction\/|distance$)/)<=64);
      assert.ok(calls(/^engine .*\/place\//)<=3);
      assert.ok(calls(/^midpoint /)<=group.members.length);
      assert.equal(new Set(group.members.map(m=>m.station)).size,group.members.length);
      assert.equal(new Set(group.members.map(m=>m.travelMode)).size,3);
      if(group.top1&&group.minTotal){
        assert.ok(group.minTotal.totalMinutes!<=group.top1.totalMinutes!+1e-9);
        assert.equal(group.minTotal.overLimit,0);assert.equal(group.top1.overLimit,0);
      }
    }
    assert.equal(EvaluationSchema.safeParse({...archive,shareToken:'private'}).success,false);
  }finally{await app.close();}
});

test('next weekday uses the Beijing calendar and group comparisons retain missing pairs',()=>{
  assert.equal(nextSlot(new Date('2026-12-10T16:00:00Z')),'2026-12-14T18:30:00+08:00');
  const [g]=sample();assert.equal(new Set(g.members.map(m=>m.travelMode)).size,3);
  const p={name:'A',coord:g.members[0].coord,maxMinutes:10,spreadMinutes:2,totalMinutes:22,overLimit:0,observedAt:null};
  const groups=[{...g,top1:p,minTotal:{...p,maxMinutes:11,spreadMinutes:5,totalMinutes:20},midpoint:{...p,maxMinutes:14,overLimit:1}},
    {...g,top1:p,midpoint:{...p,maxMinutes:8}},g];
  const s=summarize(groups);assert.equal(s.midpointPairs,2);assert.equal(s.meanMaxSaving,1);assert.equal(s.medianMaxSaving,1);
  assert.equal(s.worse,1);assert.equal(s.better,1);assert.equal(s.extraTotalMinutes,2);assert.equal(s.spreadSavingMinutes,3);
  assert.equal(s.maxSavingMinutes,1);assert.equal(s.overLimit.midpoint,1);assert.equal(summarize([g]).meanMaxSaving,null);
});

test('care evaluation endpoint serves validated observations and returns 404 while unpublished',async()=>{
  const ready=await buildApp({dbPath:':memory:',qianyuKey:'',recoverJobs:false});
  try{
    const response=await ready.app.inject('/api/v1/evaluation/care');
    assert.equal(response.statusCode,200);
    const report=CareEvaluationSchema.parse(response.json());
    assert.equal(report.qianyuCredits,0);assert.equal(report.groups.length,6);
    assert.equal(report.groups.every(group=>group.members.filter(member=>member.care==="elder"&&member.travelMode==="transit").length===1),true);
    assert.equal(report.summary.noFeasibleCareGroups,report.groups.filter(group=>group.status==="noFeasible").length);
    assert.equal("noSolutionReasons" in report.summary,false);
    assert.equal(report.groups.find(group=>group.id==="hangzhou-2")?.status,"insufficientData");
  }finally{await ready.app.close();}

  const missing=await buildApp({dbPath:':memory:',qianyuKey:'',recoverJobs:false,careEvaluationPath:resolve(import.meta.dirname,`missing-${randomUUID()}.json`)});
  try{
    const response=await missing.app.inject('/api/v1/evaluation/care');
    assert.equal(response.statusCode,404);assert.equal(response.json().error.code,"EVALUATION_NOT_READY");
  }finally{await missing.app.close();}
});
