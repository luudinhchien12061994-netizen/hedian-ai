import type { Coord, XY } from "@hedian/contracts";

export type PlaybackSyncMode = "realtime" | "sync";

export interface MidpointComparison {
  midpoint: Coord;
  offsetMeters: number;
}

/** Compute the naive arithmetic geographic midpoint and its offset in meters from the true road-network hub. */
export function computeGeometricMidpoint(
  memberCoords: Coord[],
  hubCoord: Coord,
): MidpointComparison | null {
  if (memberCoords.length < 2) return null;
  let lonSum = 0;
  let latSum = 0;
  for (const c of memberCoords) {
    lonSum += c.lon;
    latSum += c.lat;
  }
  const midpoint: Coord = {
    lon: lonSum / memberCoords.length,
    lat: latSum / memberCoords.length,
    crs: "GCJ-02",
  };
  const offsetMeters = segmentMeters([midpoint.lon, midpoint.lat], [hubCoord.lon, hubCoord.lat]);
  return { midpoint, offsetMeters };
}

export interface PreparedTrack {
  id: string;
  label: string;
  shortLabel: string;
  mode: "driving" | "transit" | "walking" | "bicycling";
  color: string;
  rawMinutes: number;
  points: XY[];
  cumMeters: number[];
  totalMeters: number;
}

export interface SampledTrackState {
  position: XY;
  headingDeg: number;
  progress: number;
  arrived: boolean;
  elapsedMinutes: number;
  remainingMinutes: number;
  passedPath: XY[];
}

function segmentMeters(a: XY, b: XY): number {
  const latRad = ((a[1] + b[1]) * 0.5 * Math.PI) / 180;
  const dx = (b[0] - a[0]) * 111320 * Math.cos(latRad);
  const dy = (b[1] - a[1]) * 110540;
  return Math.hypot(dx, dy);
}

function segmentHeadingDeg(a: XY, b: XY): number {
  const latRad = ((a[1] + b[1]) * 0.5 * Math.PI) / 180;
  const dx = (b[0] - a[0]) * 111320 * Math.cos(latRad);
  const dy = (b[1] - a[1]) * 110540;
  if (Math.hypot(dx, dy) < 1e-3) return 0;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

/** Deduplicate adjacent near-identical points and precompute cumulative arc length in meters. */
export function prepareTrack(input: {
  id: string;
  label: string;
  shortLabel: string;
  mode: PreparedTrack["mode"];
  color: string;
  rawMinutes: number;
  path: XY[];
}): PreparedTrack | null {
  const cleaned: XY[] = [];
  for (const pt of input.path) {
    if (!Array.isArray(pt) || pt.length < 2 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
      continue;
    }
    const prev = cleaned[cleaned.length - 1];
    if (!prev || segmentMeters(prev, pt) >= 0.5) {
      cleaned.push([pt[0], pt[1]]);
    }
  }
  if (cleaned.length < 2) {
    if (input.path.length >= 2) {
      cleaned.length = 0;
      cleaned.push([input.path[0][0], input.path[0][1]], [input.path[input.path.length - 1][0], input.path[input.path.length - 1][1]]);
    } else {
      return null;
    }
  }

  const cumMeters = new Array<number>(cleaned.length);
  cumMeters[0] = 0;
  for (let i = 1; i < cleaned.length; i++) {
    cumMeters[i] = cumMeters[i - 1] + segmentMeters(cleaned[i - 1], cleaned[i]);
  }

  return {
    id: input.id,
    label: input.label,
    shortLabel: input.shortLabel,
    mode: input.mode,
    color: input.color,
    rawMinutes: Math.max(0.5, input.rawMinutes),
    points: cleaned,
    cumMeters,
    totalMeters: cumMeters[cumMeters.length - 1],
  };
}

/** Compute progress [0, 1] for a member under realtime speed race or synchronized convergence. */
export function computeMemberProgress(
  rawMinutes: number,
  maxMinutes: number,
  clockMinutes: number,
  syncMode: PlaybackSyncMode,
): { progress: number; arrived: boolean; memberElapsed: number; remaining: number } {
  const safeRaw = Math.max(0.5, rawMinutes);
  const safeMax = Math.max(0.5, maxMinutes);
  const clampedClock = Math.max(0, Math.min(safeMax, clockMinutes));

  if (syncMode === "sync") {
    const progress = clampedClock / safeMax;
    const memberElapsed = progress * safeRaw;
    return {
      progress,
      arrived: progress >= 0.999,
      memberElapsed,
      remaining: Math.max(0, safeRaw - memberElapsed),
    };
  }

  const progress = Math.min(1, clampedClock / safeRaw);
  const arrived = clampedClock >= safeRaw - 1e-4;
  return {
    progress,
    arrived,
    memberElapsed: Math.min(safeRaw, clampedClock),
    remaining: Math.max(0, safeRaw - clampedClock),
  };
}

/** Sample interpolated position, heading, and growing passed polyline along arc length. */
export function sampleTrackAtProgress(
  track: PreparedTrack,
  progress: number,
  includePassedPath = true,
): { position: XY; headingDeg: number; passedPath: XY[] } {
  const p = Math.max(0, Math.min(1, progress));
  const pts = track.points;
  const cum = track.cumMeters;

  if (p <= 0 || track.totalMeters <= 0) {
    const headingDeg = segmentHeadingDeg(pts[0], pts[Math.min(1, pts.length - 1)]);
    return {
      position: pts[0],
      headingDeg,
      passedPath: includePassedPath ? [pts[0], pts[0]] : [],
    };
  }

  if (p >= 1) {
    const last = pts[pts.length - 1];
    const prev = pts[Math.max(0, pts.length - 2)];
    return {
      position: last,
      headingDeg: segmentHeadingDeg(prev, last),
      passedPath: includePassedPath ? pts.slice() : [],
    };
  }

  const target = p * track.totalMeters;
  let lo = 0;
  let hi = cum.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= target) lo = mid;
    else hi = mid;
  }

  const segStart = cum[lo];
  const segLen = Math.max(1e-6, cum[hi] - segStart);
  const frac = Math.max(0, Math.min(1, (target - segStart) / segLen));
  const a = pts[lo];
  const b = pts[hi];
  const position: XY = [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
  const headingDeg = segmentHeadingDeg(a, b);

  let passedPath: XY[] = [];
  if (includePassedPath) {
    passedPath = pts.slice(0, lo + 1);
    passedPath.push(position);
  }

  return { position, headingDeg, passedPath };
}

export function sampleTrackAtClock(
  track: PreparedTrack,
  maxMinutes: number,
  clockMinutes: number,
  syncMode: PlaybackSyncMode,
  includePassedPath = true,
): SampledTrackState {
  const { progress, arrived, memberElapsed, remaining } = computeMemberProgress(
    track.rawMinutes,
    maxMinutes,
    clockMinutes,
    syncMode,
  );
  const { position, headingDeg, passedPath } = sampleTrackAtProgress(track, progress, includePassedPath);
  return {
    position,
    headingDeg,
    progress,
    arrived,
    elapsedMinutes: memberElapsed,
    remainingMinutes: remaining,
    passedPath,
  };
}

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

function validPoint(p: XY): boolean {
  return Array.isArray(p) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90 &&
    Number.isFinite(p[0]) && Number.isFinite(p[1]);
}

function wrapLon(lon: number): number {
  return lon > 180 ? lon - 360 : lon < -180 ? lon + 360 : lon;
}

function interpolatePoint(a: XY, b: XY, t: number): XY {
  if (t <= 0) return [...a];
  if (t >= 1) return [...b];
  return [wrapLon(a[0] + t * wrapLon(b[0] - a[0])), a[1] + t * (b[1] - a[1])];
}

function smoothPath(points: XY[], iterations: number, ring: boolean): XY[] {
  let pts = points.filter(validPoint).map((p): XY => [...p]);
  const trimClosure = () => {
    while (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  };
  if (ring) trimClosure();
  if (pts.length < (ring ? 4 : 3)) return pts;
  const rounds = Math.min(4, Math.max(0, Math.trunc(finiteOr(iterations, 2))));
  for (let pass = 0; pass < rounds; pass++) {
    const next: XY[] = ring ? [] : [pts[0]];
    for (let i = 0; i < pts.length - (ring ? 0 : 1); i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      next.push(interpolatePoint(a, b, 0.25), interpolatePoint(a, b, 0.75));
    }
    if (!ring) next.push(pts[pts.length - 1]);
    pts = next;
    if (ring) trimClosure();
  }
  return pts;
}

export function chaikinSmoothRing(points: XY[], iterations = 2): XY[] {
  return smoothPath(points, iterations, true);
}

export function chaikinSmoothPolyline(points: XY[], iterations = 2): XY[] {
  return smoothPath(points, iterations, false);
}

function cumulativeLengths(points: XY[]): number[] {
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    cum.push(cum[i - 1] + segmentMeters(a, [a[0] + wrapLon(b[0] - a[0]), b[1]]));
  }
  return cum;
}

function segmentAt(cum: number[], distance: number): number {
  let lo = 0, hi = cum.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (cum[mid] <= distance) lo = mid;
    else hi = mid;
  }
  return lo;
}

function pointAt(points: XY[], cum: number[], distance: number): XY {
  if (distance <= 0) return [...points[0]];
  if (distance >= cum[cum.length - 1]) return [...points[points.length - 1]];
  const i = segmentAt(cum, distance);
  return interpolatePoint(points[i], points[i + 1], (distance - cum[i]) / (cum[i + 1] - cum[i]));
}

function forwardHeading(a: XY, b: XY): number | undefined {
  const end: XY = [a[0] + wrapLon(b[0] - a[0]), b[1]];
  return segmentMeters(a, end) < 1e-3 ? undefined : segmentHeadingDeg(a, end);
}

export interface TrailSample { point: XY; alpha: number; widthScale: number; headingDeg: number; }

export function sampleCometTrail(
  track: PreparedTrack,
  progress: number,
  options?: { lengthMeters?: number; steps?: number },
): TrailSample[] {
  let points = track.points, cum = track.cumMeters;
  if (!points.every(validPoint)) {
    points = points.filter(validPoint);
    cum = cumulativeLengths(points);
  } else if (cum.length !== points.length || cum[0] !== 0 || points.some((p, i) => i > 0 &&
    (!Number.isFinite(cum[i]) || cum[i] < cum[i - 1] || Math.abs(p[0] - points[i - 1][0]) > 180))) {
    cum = cumulativeLengths(points);
  }
  if (!points.length) return [];
  const total = cum[cum.length - 1];
  const head = Math.min(1, Math.max(0, Number.isNaN(progress) ? 0 : progress)) * total;
  const length = Math.min(head, Math.max(0, finiteOr(options?.lengthMeters, Math.min(total, 900))));
  const count = length > 0 ? Math.max(4, Math.min(64, Math.trunc(finiteOr(options?.steps, 24)))) : 1;
  const samples: TrailSample[] = [];
  const headings: (number | undefined)[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1);
    const point = pointAt(points, cum, head - length * t);
    samples.push({ point, alpha: 1 - t, widthScale: 1 - 0.75 * t, headingDeg: 0 });
    if (i > 0) headings.push(forwardHeading(point, samples[i - 1].point));
  }
  // Fill coincident samples from the closest usable sampled segment, including the tail tip.
  let next = headings.findIndex(h => h !== undefined), prev = -1;
  let fallback = 0;
  if (next < 0) {
    const start = segmentAt(cum, head);
    for (let offset = 0; offset < points.length - 1; offset++) {
      const left = start - offset, right = start + offset;
      const heading = (left >= 0 ? forwardHeading(points[left], points[left + 1]) : undefined) ??
        (right + 1 < points.length ? forwardHeading(points[right], points[right + 1]) : undefined);
      if (heading !== undefined) { fallback = heading; break; }
    }
  }
  for (let i = 0; i < count; i++) {
    if (next === i && i < headings.length) {
      prev = i;
      do { next++; } while (next < headings.length && headings[next] === undefined);
    }
    const nearest = next >= 0 && next < headings.length && (prev < 0 || next - i < i - prev) ? next : prev;
    samples[i].headingDeg = headings[nearest] ?? fallback;
  }
  return samples;
}

export interface LabelRect { x: number; y: number; w: number; h: number; }
export interface LabelBox extends LabelRect { id: string; priority: number; preferredDy?: number; }
export interface LabelPlacement { id: string; dx: number; dy: number; hidden: boolean; leader: boolean; }

const labelDirections = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

export function resolveLabelCollisions(
  boxes: LabelBox[],
  bounds?: { w: number; h: number },
  options?: { gap?: number; maxOffset?: number; obstacles?: readonly LabelRect[] },
): LabelPlacement[] {
  const requestedGap = finiteOr(options?.gap, 4);
  const gap = requestedGap > 0 ? requestedGap : 4;
  const limit = Math.max(0, finiteOr(options?.maxOffset, 64));
  const results = boxes.map(({ id }) => ({ id, dx: 0, dy: 0, hidden: true, leader: false }));
  if (bounds && (![bounds.w, bounds.h].every(Number.isFinite) || bounds.w <= 0 || bounds.h <= 0)) return results;
  const order = boxes.map((_, i) => i).sort((a, b) => finiteOr(boxes[b].priority, 0) - finiteOr(boxes[a].priority, 0));
  const placed: LabelRect[] = [...options?.obstacles ?? []];
  for (const index of order) {
    const original = boxes[index];
    const preferredDy = Math.max(-limit, Math.min(limit, finiteOr(original.preferredDy, 0)));
    const b = { ...original, y: original.y + preferredDy };
    if (![b.x, b.y, b.w, b.h, b.x + b.w, b.y + b.h].every(Number.isFinite) || b.w <= 0 || b.h <= 0) continue;
    if (bounds && (b.w > bounds.w || b.h > bounds.h)) continue;
    // On each ray a blocked rectangle can first fit only after crossing a box or viewport edge.
    const radii = new Set([0]);
    function edge(delta: number) {
      const r = Math.ceil(Math.abs(delta) / gap) * gap;
      if (r <= limit + Math.abs(preferredDy)) radii.add(r);
    }
    if (bounds) { edge(b.x); edge(b.y); edge(bounds.w - b.w - b.x); edge(bounds.h - b.h - b.y); }
    for (const p of placed) {
      edge(p.x + p.w - b.x); edge(b.x + b.w - p.x);
      edge(p.y + p.h - b.y); edge(b.y + b.h - p.y);
    }
    search: for (const r of [...radii].sort((a, b) => a - b)) {
      for (const [sx, sy] of labelDirections) {
        const dx = sx * r || 0, dy = preferredDy + sy * r;
        const x = original.x + dx, y = original.y + dy;
        if (Math.hypot(dx, dy) > limit || !Number.isFinite(x + b.w) || !Number.isFinite(y + b.h)) continue;
        if (bounds && (x < 0 || y < 0 || x + b.w > bounds.w || y + b.h > bounds.h)) continue;
        if (placed.some(p => x < p.x + p.w && x + b.w > p.x && y < p.y + p.h && y + b.h > p.y)) continue;
        placed.push({ ...b, x, y });
        results[index] = { id: b.id, dx, dy, hidden: false, leader: Math.abs(dx) + Math.abs(dy) > gap * 1.5 };
        break search;
      }
    }
  }
  return results;
}

export interface ViewportBox { minLon: number; minLat: number; maxLon: number; maxLat: number; }

export function computeSmartViewport(memberCoords: Coord[], hubCoords: Coord[], paddingRatio = 0.12): ViewportBox | null {
  const coords = [...memberCoords, ...hubCoords.slice(0, 3)];
  if (!coords.length || coords.some(c => !c || !validPoint([c.lon, c.lat]))) return null;
  const lons = coords.map(c => c.lon).sort((a, b) => a - b);
  let minLon = lons[0], maxLon = lons[lons.length - 1];
  // Remove the widest empty longitude interval. A dateline box can end above +180.
  let widest = 360 - (maxLon - minLon);
  for (let i = 1; i < lons.length; i++) {
    if (lons[i] - lons[i - 1] > widest) {
      widest = lons[i] - lons[i - 1];
      minLon = lons[i]; maxLon = lons[i - 1] + 360;
    }
  }
  let minLat = coords[0].lat, maxLat = minLat;
  for (const c of coords) { minLat = Math.min(minLat, c.lat); maxLat = Math.max(maxLat, c.lat); }
  const ratio = Math.max(0, finiteOr(paddingRatio, 0.12));
  const padLon = maxLon - minLon < 1e-6 ? 0.002 : Math.min((360 - (maxLon - minLon)) / 2, (maxLon - minLon) * ratio);
  const padLat = maxLat - minLat < 1e-6 ? 0.002 : (maxLat - minLat) * ratio;
  return { minLon: minLon - padLon, maxLon: maxLon + padLon, minLat: Math.max(-90, minLat - padLat), maxLat: Math.min(90, maxLat + padLat) };
}

export interface ModeStrokeProfile {
  glowWidth: number; coreWidth: number; dashPattern: number[] | null;
  pulseHz: number; tailLengthMeters: number; headScale: number;
}

export function strokeProfileForMode(mode: PreparedTrack["mode"]): ModeStrokeProfile {
  switch (mode) {
    case "driving": return { glowWidth: 18, coreWidth: 6, dashPattern: null, pulseHz: 1.6, tailLengthMeters: 900, headScale: 1.15 };
    case "transit": return { glowWidth: 12, coreWidth: 4, dashPattern: [14, 10], pulseHz: 2.4, tailLengthMeters: 700, headScale: 1 };
    case "bicycling": return { glowWidth: 10, coreWidth: 3.5, dashPattern: [9, 7], pulseHz: 1.2, tailLengthMeters: 520, headScale: 0.9 };
    default: return { glowWidth: 8, coreWidth: 3, dashPattern: [4, 9], pulseHz: 0.9, tailLengthMeters: 380, headScale: 0.85 };
  }
}

export function decimatePath(points: XY[], maxPoints: number): XY[] {
  const pts = points.filter(validPoint);
  const count = Math.trunc(finiteOr(maxPoints, pts.length));
  if (count < 2 || pts.length <= count) return pts;
  const cum = cumulativeLengths(pts), total = cum[cum.length - 1];
  if (!total) return [pts[0], pts[pts.length - 1]];
  return Array.from({ length: count }, (_, i) => pointAt(pts, cum, total * (i / (count - 1))));
}
