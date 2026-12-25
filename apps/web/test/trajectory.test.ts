import test from "node:test";
import assert from "node:assert/strict";
import {
  computeGeometricMidpoint,
  computeMemberProgress,
  prepareTrack,
  sampleTrackAtClock,
  sampleTrackAtProgress,
} from "../src/amap/trajectory.ts";

test("prepareTrack deduplicates coincident vertices and computes positive arc length", () => {
  const track = prepareTrack({
    id: "m1",
    label: "发起人",
    shortLabel: "M1",
    mode: "transit",
    color: "#0D9488",
    rawMinutes: 30,
    path: [
      [116.4, 39.9],
      [116.4, 39.9],
      [116.41, 39.9],
      [116.41, 39.91],
    ],
  });
  assert.ok(track);
  assert.equal(track.points.length, 3);
  assert.ok(track.totalMeters > 1500 && track.totalMeters < 2500);
  assert.equal(track.cumMeters[0], 0);
  assert.equal(track.cumMeters[2], track.totalMeters);
});

test("sampleTrackAtProgress interpolates smoothly along arc length with growing passedPath", () => {
  const track = prepareTrack({
    id: "m2",
    label: "同行人 2",
    shortLabel: "M2",
    mode: "driving",
    color: "#6366F1",
    rawMinutes: 20,
    path: [
      [116.4, 39.9],
      [116.41, 39.9],
      [116.42, 39.9],
    ],
  })!;

  const start = sampleTrackAtProgress(track, 0);
  assert.deepEqual(start.position, [116.4, 39.9]);
  assert.ok(Math.abs(start.headingDeg - 90) < 1);

  const mid = sampleTrackAtProgress(track, 0.5);
  assert.ok(Math.abs(mid.position[0] - 116.41) < 1e-5);
  assert.ok(Math.abs(mid.position[1] - 39.9) < 1e-5);
  assert.ok(mid.passedPath.length >= 2);

  const end = sampleTrackAtProgress(track, 1);
  assert.deepEqual(end.position, [116.42, 39.9]);
  assert.equal(end.passedPath.length, 3);
});

test("computeMemberProgress distinguishes realtime arrival order vs synchronized convergence", () => {
  const fastRealtime = computeMemberProgress(20, 50, 25, "realtime");
  assert.equal(fastRealtime.arrived, true);
  assert.equal(fastRealtime.progress, 1);
  assert.equal(fastRealtime.remaining, 0);

  const slowRealtime = computeMemberProgress(50, 50, 25, "realtime");
  assert.equal(slowRealtime.arrived, false);
  assert.equal(slowRealtime.progress, 0.5);
  assert.equal(slowRealtime.remaining, 25);

  const fastSync = computeMemberProgress(20, 50, 25, "sync");
  assert.equal(fastSync.arrived, false);
  assert.equal(fastSync.progress, 0.5);
  assert.equal(fastSync.remaining, 10);
});

test("sampleTrackAtClock integrates clock progression and arrival state", () => {
  const track = prepareTrack({
    id: "m3",
    label: "同行人 3",
    shortLabel: "M3",
    mode: "bicycling",
    color: "#F59E0B",
    rawMinutes: 30,
    path: [
      [116.3, 40.0],
      [116.35, 40.0],
    ],
  })!;

  const half = sampleTrackAtClock(track, 60, 15, "realtime");
  assert.equal(half.arrived, false);
  assert.ok(Math.abs(half.position[0] - 116.325) < 1e-5);
  assert.equal(half.remainingMinutes, 15);

  const done = sampleTrackAtClock(track, 60, 40, "realtime");
  assert.equal(done.arrived, true);
  assert.deepEqual(done.position, [116.35, 40.0]);
  assert.equal(done.remainingMinutes, 0);
});

test("computeGeometricMidpoint returns centroid and non-zero offset from shifted road hub", () => {
  const result = computeGeometricMidpoint(
    [
      { lon: 116.3, lat: 40.0, crs: "GCJ-02" },
      { lon: 116.5, lat: 40.0, crs: "GCJ-02" },
    ],
    { lon: 116.4, lat: 40.01, crs: "GCJ-02" },
  );
  assert.ok(result);
  assert.ok(Math.abs(result.midpoint.lon - 116.4) < 1e-6);
  assert.ok(Math.abs(result.midpoint.lat - 40.0) < 1e-6);
  assert.ok(result.offsetMeters > 1000 && result.offsetMeters < 1200);
  assert.equal(
    computeGeometricMidpoint([{ lon: 116.3, lat: 40.0, crs: "GCJ-02" }], { lon: 116.4, lat: 40.0, crs: "GCJ-02" }),
    null,
  );
});

import type { Coord, XY } from "@hedian/contracts";
import {
  chaikinSmoothRing, chaikinSmoothPolyline, sampleCometTrail, resolveLabelCollisions,
  computeSmartViewport, strokeProfileForMode, decimatePath,
} from "../src/amap/trajectory.ts";

const coord = (lon: number, lat: number): Coord => ({ lon, lat, crs: "GCJ-02" });
const route = (path: XY[]) => prepareTrack({ id: "r", label: "R", shortLabel: "R", mode: "driving", color: "red", rawMinutes: 10, path })!;
const near = (actual: number, expected: number, tolerance = 1e-8) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);

test("Chaikin ring cuts all corners, strips explicit closure and bounds iterations", () => {
  const square: XY[] = [[0, 0], [4, 0], [4, 4], [0, 4]];
  const closed = [...square, square[0]];
  assert.deepEqual(chaikinSmoothRing(closed, 1), [[1, 0], [3, 0], [4, 1], [4, 3], [3, 4], [1, 4], [0, 3], [0, 1]]);
  assert.deepEqual(chaikinSmoothRing(closed, -2), square);
  assert.equal(chaikinSmoothRing(square, NaN).length, 16);
  assert.equal(chaikinSmoothRing(square, 80).length, 64);
  assert.deepEqual(closed, [...square, [0, 0]]);
});

test("Chaikin open path keeps endpoints and interpolates short dateline edges", () => {
  const line: XY[] = [[179, 0], [-179, 0], [-178, 2]];
  assert.deepEqual(chaikinSmoothPolyline(line, 1), [[179, 0], [179.5, 0], [-179.5, 0], [-178.75, 0.5], [-178.25, 1.5], [-178, 2]]);
  assert.deepEqual(chaikinSmoothPolyline(line), chaikinSmoothPolyline(line, NaN));
  for (const smooth of [chaikinSmoothPolyline, chaikinSmoothRing]) {
    assert.deepEqual(smooth([]), []);
    const singleton: XY[] = [[-1, -2]];
    const copy = smooth([...singleton, [NaN, -4]]);
    assert.deepEqual(copy, singleton);
    assert.notEqual(copy[0], singleton[0]);
  }
  assert.deepEqual(chaikinSmoothRing([[0, 0], [1, 0], [0, 1]]), [[0, 0], [1, 0], [0, 1]]);
});

test("comet samples backwards at equal arc distances through a turn with forward headings", () => {
  const track = route([[0, 0], [300 / 111320, 0], [300 / 111320, 200 / 110540]]);
  const samples = sampleCometTrail(track, 1, { lengthMeters: 300, steps: 4 });
  assert.equal(samples.length, 4);
  near(samples[0].point[1] * 110540, 200);
  near(samples[1].point[1] * 110540, 100);
  near(samples[2].point[0] * 111320, 300);
  near(samples[2].point[1], 0);
  near(samples[3].point[0] * 111320, 200);
  assert.deepEqual(samples.map(s => Math.round(s.headingDeg) % 360), [0, 0, 90, 90]);
  assert.deepEqual(samples.map(s => s.widthScale), [1, 0.75, 0.5, 0.25]);
  samples.forEach((s, i) => near(s.alpha, 1 - i / 3));
});

test("comet clamps progress, sample count, tail length and NaN options", () => {
  const track = route([[0, 0], [0.02, 0]]);
  for (const p of [0, -1, NaN]) assert.deepEqual(sampleCometTrail(track, p), [{ point: [0, 0], alpha: 1, widthScale: 1, headingDeg: 90 }]);
  const trail = sampleCometTrail(track, 2, { steps: NaN, lengthMeters: NaN });
  assert.equal(trail.length, 24);
  near((trail[0].point[0] - trail[23].point[0]) * 111320, 900);
  assert.equal(sampleCometTrail(track, 0.1, { steps: 2 }).length, 4);
  const early = sampleCometTrail(track, 0.1, { steps: 100 });
  assert.equal(early.length, 64);
  assert.deepEqual(early.at(-1)!.point, track.points[0]);
  assert.deepEqual(sampleCometTrail(track, 0.3, { lengthMeters: -1 })[0].point, sampleTrackAtProgress(track, 0.3).position);
});

test("comet handles stationary, malformed and dateline tracks", () => {
  const still = route([[2, -4], [2, -4]]);
  const stationary = [{ point: [2, -4], alpha: 1, widthScale: 1, headingDeg: 0 }];
  assert.deepEqual(sampleCometTrail(still, 1), stationary);
  assert.deepEqual(sampleCometTrail({ ...still, points: [], cumMeters: [] }, 1), []);
  assert.deepEqual(sampleCometTrail({ ...still, points: [[NaN, 1], [2, -4]] }, 0.5), stationary);
  const crossing = sampleCometTrail(route([[179.99, -4], [-179.99, -4]]), 0.5);
  near(Math.abs(crossing[0].point[0]), 180);
  assert.ok(crossing.every(s => Math.abs(s.point[0]) > 179.9 && s.headingDeg === 90));
  const repeated = { ...still, points: [[0, 0], [1, 0], [1, 0], [1, 0]] as XY[], cumMeters: [0, 111320, 111320, 111320], totalMeters: 111320 };
  assert.equal(sampleCometTrail(repeated, 1, { lengthMeters: 0 })[0].headingDeg, 90);
});

test("label priority preserves input order and ties, then hides exhausted candidates", () => {
  const box = { x: 10, y: 10, w: 10, h: 10 };
  const boxes = [1, 5, 5, 1, 0, 0].map((priority, i) => ({ ...box, id: String(i), priority }));
  const placements = resolveLabelCollisions(boxes, { w: 30, h: 30 }, { gap: 5, maxOffset: 10 });
  assert.deepEqual(placements.map(p => p.id), boxes.map(b => b.id));
  assert.deepEqual(placements.map(p => [p.dx, p.dy]), [[0, 10], [0, 0], [0, -10], [-10, 0], [10, 0], [0, 0]]);
  assert.deepEqual(placements.map(p => p.hidden), [false, false, false, false, false, true]);
  assert.deepEqual(placements.map(p => p.leader), [true, false, true, true, true, false]);
  assert.deepEqual(resolveLabelCollisions(boxes, { w: 10, h: 10 }, { maxOffset: 0 }).map(p => p.hidden), Array(6).fill(true));
});

test("label displacement respects corners, viewport edges and invalid input", () => {
  const box = { x: -4, y: -4, w: 10, h: 10, priority: NaN, id: "a" };
  assert.deepEqual(resolveLabelCollisions([]), []);
  const moved = resolveLabelCollisions([box], { w: 12, h: 12 }, { gap: NaN, maxOffset: NaN });
  assert.deepEqual(moved, [{ id: "a", dx: 4, dy: 4, hidden: false, leader: true }]);
  assert.equal(resolveLabelCollisions([box], { w: 12, h: 12 }, { gap: 4, maxOffset: 5 })[0].hidden, true);
  assert.equal(resolveLabelCollisions([{ ...box, x: NaN }])[0].hidden, true);
  assert.equal(resolveLabelCollisions([box], { w: NaN, h: 12 })[0].hidden, true);
});

test("a traveler pill floats above its head and clears it at a viewport edge", () => {
  for (const anchorY of [100, 8]) {
    const box = { id: "M3", x: 90, y: anchorY - 13, w: 60, h: 26, priority: 78, preferredDy: -28 };
    const head = { x: 109, y: anchorY - 11, w: 22, h: 22 };
    const [p] = resolveLabelCollisions([box], { w: 390, h: 580 }, { obstacles: [head] });
    assert.equal(p.hidden, false);
    assert.equal(p.leader, true);
    if (anchorY === 100) assert.equal(p.dy, -28);
    assert.ok(box.y + p.dy >= 0);
    assert.ok(box.x + p.dx >= head.x + head.w || box.x + p.dx + box.w <= head.x ||
      box.y + p.dy >= head.y + head.h || box.y + p.dy + box.h <= head.y);
  }
});

test("dense midpoint, TOP 1, stop and four traveler pills leave all anchor footprints clear", () => {
  const anchors = [[195, 220], [202, 217], [182, 222], [198, 211], [191, 228], [206, 226]];
  const obstacles = anchors.map(([x, y], i) => {
    const r = i < 2 ? 6 : 11;
    return { x: x - r, y: y - r, w: 2 * r, h: 2 * r };
  });
  const boxes = [...anchors, [205, 230]].map(([x, y], i) => {
    const w = [130, 112, 62, 62, 62, 62, 24][i];
    return { id: ["TOP 1", "midpoint", "M1", "M2", "M3", "M4", "stop"][i], x: x - w / 2,
      y: y - (i < 2 ? 26 : 13), w, h: 26, preferredDy: i < 2 ? -12 : i < 6 ? -28 : 0,
      priority: [100, 96, 78, 78, 78, 78, 62][i] };
  });
  const placements = resolveLabelCollisions(boxes, { w: 390, h: 580 }, { obstacles, maxOffset: 128 });
  const occupied = [...obstacles];
  placements.forEach((p, i) => {
    const { x, y, w, h } = boxes[i];
    const rect = { x: x + p.dx, y: y + p.dy, w, h };
    assert.equal(p.hidden, false, p.id);
    assert.equal(p.leader, true, p.id);
    for (const other of occupied) {
      assert.ok(rect.x >= other.x + other.w || rect.x + w <= other.x ||
        rect.y >= other.y + other.h || rect.y + h <= other.y, `${p.id} overlaps a label or anchor`);
    }
    occupied.push(rect);
  });
});

test("viewport pads member anchors and up to three ranked hubs", () => {
  const box = computeSmartViewport([coord(-4, -2)], [coord(0, 1), coord(4, -1), coord(2, 2), coord(100, 50)])!;
  assert.deepEqual(box, { minLon: -4.96, maxLon: 4.96, minLat: -2.48, maxLat: 2.48 });
  assert.deepEqual(computeSmartViewport([coord(-4, -2), coord(4, 2)], [], NaN), box);
  assert.deepEqual(computeSmartViewport([coord(-4, -2), coord(4, 2)], [], -1), { minLon: -4, maxLon: 4, minLat: -2, maxLat: 2 });
});

test("viewport handles empty, invalid, coincident, polar and dateline coordinates", () => {
  assert.equal(computeSmartViewport([], []), null);
  assert.equal(computeSmartViewport([coord(0, NaN)], [coord(1, 1)]), null);
  assert.equal(computeSmartViewport([coord(181, 0)], []), null);
  const point = coord(-15, 90);
  assert.deepEqual(computeSmartViewport([point], [point]), { minLon: -15.002, maxLon: -14.998, minLat: 89.998, maxLat: 90 });
  const cross = computeSmartViewport([], [coord(-179.5, 10), coord(179.5, 11)], 0)!;
  assert.deepEqual(cross, { minLon: 179.5, maxLon: 180.5, minLat: 10, maxLat: 11 });
});

test("mode strokes have independent dash arrays and distinct travel profiles", () => {
  const profiles = (["driving", "transit", "bicycling", "walking"] as const).map(strokeProfileForMode);
  assert.deepEqual(profiles.map(p => [p.glowWidth, p.coreWidth, p.dashPattern, p.pulseHz, p.tailLengthMeters, p.headScale]), [
    [18, 6, null, 1.6, 900, 1.15], [12, 4, [14, 10], 2.4, 700, 1],
    [10, 3.5, [9, 7], 1.2, 520, 0.9], [8, 3, [4, 9], 0.9, 380, 0.85],
  ]);
  profiles[1].dashPattern!.pop();
  assert.deepEqual(strokeProfileForMode("transit").dashPattern, [14, 10]);
});

test("decimation keeps endpoints and resamples by arc length including dateline crossings", () => {
  const points: XY[] = [[179, 0], [179, 0], [179.25, 0], [-179, 0]];
  assert.deepEqual(decimatePath(points, 3), [[179, 0], [180, 0], [-179, 0]]);
  assert.deepEqual(decimatePath(points, 2), [points[0], points[3]]);
  for (const max of [-10, 0, 1, 4, NaN]) assert.deepEqual(decimatePath(points, max), points);
  assert.deepEqual(decimatePath([], 2), []);
  assert.deepEqual(decimatePath([[NaN, 0], [0, -1]], 2), [[0, -1]]);
  assert.deepEqual(decimatePath([[0, 0], [0, 0], [0, 0]], 2), [[0, 0], [0, 0]]);
});
