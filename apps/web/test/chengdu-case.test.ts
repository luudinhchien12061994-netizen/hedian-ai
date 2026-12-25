import test from 'node:test';
import assert from 'node:assert/strict';
import { chengduCase } from '../src/features/story/chengduCaseMath.ts';

test('Chengdu compares within each run and enforces personal and net caps separately',()=>{
  const first=chengduCase(false,12);
  assert.deepEqual(first.rows.map(row=>row.delta),[-703,566,732]);
  assert.deepEqual([first.longest,first.net,first.extra],[-102,595,1298]);
  assert.equal(first.rows[2].excess,12);
  assert.equal(first.eligible,false);
  assert.equal(chengduCase(false,10).count,1);
  assert.equal(chengduCase(false,13).eligible,true);
  const after=chengduCase(true,10);
  assert.deepEqual([after.net,after.longest,after.count,after.extra],[-2286,-1185,3,0]);
  assert.equal(after.rows[1].before,4426);
  assert.equal(after.rows.every(row=>row.delta<0),true);
});
