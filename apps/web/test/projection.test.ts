import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptsResult, acceptsSnapshot, barPercent } from '../src/lib/projection.ts';
import { savingVerdict } from '@hedian/contracts';

test('projection requires the same visit, room, job and permission floor', () => {
  const scope = {room:'room', job:'job', epoch:2};
  const result = {jobId:'job', permissionVersion:4};
  assert.ok(acceptsResult(scope, scope, 4, result));
  for (const request of [{...scope, epoch:1}, {...scope, room:'other'}, {...scope, job:'older'}]) {
    assert.equal(acceptsResult(scope, request, 3, result), false);
  }
  assert.equal(acceptsResult(scope, scope, 3, {...result, jobId:'older'}), false);
  assert.equal(acceptsResult(scope, scope, 5, result), false);
  assert.equal(acceptsResult(scope, scope, 1, {jobId:'job'}), false);
  assert.ok(acceptsResult(scope, scope, 0, {jobId:'job'}));
});

test('bars use raw minutes, including zero and sub-percent trips', () => {
  assert.equal(barPercent(0, 50), 0);
  assert.equal(barPercent(0.125, 50), 0.25);
  assert.equal(barPercent(12.49, 100), 12.49);
});

test('snapshot rejects prior visits, stale permissions and out-of-order room events', () => {
  const scope = {room:'r', job:'j', epoch:3};
  assert.ok(acceptsSnapshot(scope, scope, 'r', 6, 17, 6, 17));
  assert.equal(acceptsSnapshot(scope, {...scope, epoch:2}, 'r', 7, 18, 6, 17), false);
  assert.equal(acceptsSnapshot(scope, scope, 's', 7, 18, 6, 17), false);
  assert.equal(acceptsSnapshot(scope, scope, 'r', 5, 18, 6, 17), false);
  assert.equal(acceptsSnapshot(scope, scope, 'r', 7, 16, 6, 17), false);
});

test('one second changes the evaluation verdict in both directions', () => {
  assert.equal(savingVerdict(1/60), 'better');
  assert.equal(savingVerdict(0), 'tied');
  assert.equal(savingVerdict(-1/60), 'worse');
});
