import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Compass,
  Crosshair,
  Eye,
  GitCompare,
  Layers,
  Maximize2,
  Moon,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Sun,
} from "lucide-react";
import type {
  Area,
  Coord,
  Hub,
  MapConfig,
  Member,
  Mode,
  SpatialComputeResult,
  XY,
} from "@hedian/contracts";
import { loadAmapSdk } from "./loader";
import { TOUR_ANCHORS, TOUR_EVENT, type TourAction } from "../content/story";
import { MEMBER_PALETTE, TRAVEL_MODE_META } from "../lib/constants";
import {
  chaikinSmoothPolyline,
  chaikinSmoothRing,
  computeGeometricMidpoint,
  computeSmartViewport,
  decimatePath,
  prepareTrack,
  resolveLabelCollisions,
  sampleCometTrail,
  sampleTrackAtClock,
  sampleTrackAtProgress,
  strokeProfileForMode,
  type LabelBox,
  type LabelPlacement,
  type LabelRect,
  type MidpointComparison,
  type ModeStrokeProfile,
  type PlaybackSyncMode,
  type PreparedTrack,
  type TrailSample,
  type ViewportBox,
} from "./trajectory";

interface Props {
  active?: boolean;
  computing?: boolean;
  computeProgress?: { stage: string; message: string; percent: number } | null;
  hovered: string | null;
  onHover: (id: string | null) => void;
  mapConfig: MapConfig | null;
  mode: Mode;
  members: Member[];
  result: SpatialComputeResult | null;
  selectedHubId: string | null;
  onSelectHub: (candidateId: string) => void;
  focusPoint?: { coord: Coord; label: string; key: number } | null;
  pickModeLabel: string | null;
  onPickCoord: (coord: Coord) => void;
  onCancelPick: () => void;
}

interface AmapPixelLike {
  x?: number;
  y?: number;
  getX?: () => number;
  getY?: () => number;
}

interface ManagedLabel {
  id: string;
  kind: "hub" | "traveler" | "member" | "stop" | "midpoint";
  basePriority: number;
  anchorEl: HTMLDivElement;
  leaderEl: HTMLSpanElement;
  bodyEl: HTMLDivElement;
  getCoord: () => XY;
  isVisible: () => boolean;
  cachedW: number;
  cachedH: number;
  sizeDirty: boolean;
  hubCandidateId?: string;
  memberId?: string;
  stopOrder?: number;
  lastScreenX: number;
  lastScreenY: number;
  lastDx: number;
  lastDy: number;
  lastHidden: boolean;
}

interface AnimatedRouteHandle {
  track: PreparedTrack;
  profile: ModeStrokeProfile;
  baseLine: any;
  activeGlow: any;
  activeLine: any;
  marker: any;
  rootEl: HTMLDivElement;
  headingEl: HTMLSpanElement;
  etaEl: HTMLSpanElement;
  lastPosition: XY;
  lastHeadingDeg: number;
  lastArrived: boolean;
  lastShown: boolean;
  lastProgress: number;
  currentProgress: number;
}

interface ItineraryAnimHandle {
  track: PreparedTrack;
  activeLine: any;
  marker: any;
  visible: boolean;
  currentProgress: number;
  lastPosition: XY;
}

interface MemberMarkerHandle {
  memberId: string;
  badgeEl: HTMLDivElement;
  label: ManagedLabel;
}

interface StopMarkerHandle {
  order: number;
  coord: Coord;
  badgeEl: HTMLDivElement;
  label: ManagedLabel;
}

interface HubMarkerHandle {
  candidateId: string;
  active: boolean;
  badgeEl: HTMLDivElement;
  label: ManagedLabel;
}

const BASE_TRAVEL_SECONDS = 9.0;
const POST_HOLD_SECONDS = 2.6;
const MAX_COMET_STEPS = 28;
const CIRCLED_NUMS = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"] as const;

const DARK_PALETTE_LIFT: Record<string, string> = {
  "#0D9488": "#2DD4BF",
  "#4F46E5": "#818CF8",
  "#E11D48": "#FB7185",
  "#D97706": "#FBBF24",
  "#0284C7": "#38BDF8",
  "#7C3AED": "#A78BFA",
  "#059669": "#34D399",
  "#EA580C": "#FB923C",
};

function resolveThemeColor(baseHex: string, dark: boolean): string {
  if (!dark) return baseHex;
  return DARK_PALETTE_LIFT[baseHex.toUpperCase()] ?? baseHex;
}

function projectToContainer(map: any, xy: XY): [number, number] | null {
  if (!map || typeof map.lngLatToContainer !== "function") return null;
  try {
    const px: AmapPixelLike | null | undefined = map.lngLatToContainer(xy);
    if (!px) return null;
    const x = typeof px.getX === "function" ? px.getX() : px.x;
    const y = typeof px.getY === "function" ? px.getY() : px.y;
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
      return null;
    }
    return [x, y];
  } catch {
    return null;
  }
}

/** HUD 遮挡带：顶部工具条 / 底部播放面板。智能视野只在剩余的「无遮挡带」里构图。 */
const SMART_VIEW_PAD = { top: 112, bottom: 222, left: 44, right: 44 };
const MOBILE_VIEW_PAD = { top: 76, bottom: 120, left: 24, right: 24 };
const SMART_VIEW_MAX_ZOOM = 15.2;

/**
 * 实测式取景：AMap setBounds 在 3D 俯仰下会保守地缩得很远（实测北京 4 人局停在 10.85 级，
 * 主角挤在中间 220×120px）。这里把包围盒四角投影到屏幕像素：
 *   1) 迭代求缩放，使屏幕包围盒填满无遮挡带；
 *   2) 每次平移后重新投影，用「屏幕包围盒中心」而非地理盒心对齐（透视下两者不重合）；
 *   3) 仍越界就逐步缩小，直到四边都落在无遮挡带内。
 * 投影失败返回 null，由调用方回退 setBounds。只在 immediately 场景调用（会瞬时改相机）。
 */
function solveSmartView(map: any, box: ViewportBox, width: number, height: number, basePad: typeof SMART_VIEW_PAD): { zoom: number; center: XY } | null {
  if (typeof map?.setZoomAndCenter !== "function" || typeof map?.getZoom !== "function") return null;
  if (!(width > 0 && height > 0)) return null;
  // 小容器按比例收缩 HUD 留白，保证用真实剩余尺寸求解
  const padScaleY = Math.min(1, (height * 0.55) / (basePad.top + basePad.bottom));
  const padScaleX = Math.min(1, (width * 0.3) / (basePad.left + basePad.right));
  const pad = {
    top: basePad.top * padScaleY,
    bottom: basePad.bottom * padScaleY,
    left: basePad.left * padScaleX,
    right: basePad.right * padScaleX,
  };
  const availW = width - pad.left - pad.right;
  const availH = height - pad.top - pad.bottom;
  const desiredX = pad.left + availW / 2;
  const desiredY = pad.top + availH / 2;
  const corners: XY[] = [
    [box.minLon, box.minLat],
    [box.maxLon, box.minLat],
    [box.minLon, box.maxLat],
    [box.maxLon, box.maxLat],
  ];
  const measure = () => {
    const px = corners.map((c) => projectToContainer(map, c));
    if (px.some((p) => !p)) return null;
    const xs = px.map((p) => p![0]);
    const ys = px.map((p) => p![1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    return { w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, minX, maxX, minY, maxY };
  };
  const lngLatAt = (x: number, y: number): XY | null => {
    if (typeof map.containerToLngLat !== "function" || !window.AMap?.Pixel) return null;
    try {
      const ll = map.containerToLngLat(new window.AMap.Pixel(x, y));
      const lng = typeof ll?.getLng === "function" ? ll.getLng() : ll?.lng;
      const lat = typeof ll?.getLat === "function" ? ll.getLat() : ll?.lat;
      return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
    } catch {
      return null;
    }
  };

  try {
    let zoom = Number(map.getZoom()) || 11;
    let center: XY = [(box.minLon + box.maxLon) / 2, (box.minLat + box.maxLat) / 2];
    map.setZoomAndCenter(zoom, center, true);

    // 1) 求缩放：亚像素盒先放大再测；只用可测轴
    for (let i = 0; i < 6; i++) {
      const m = measure();
      if (!m) return null;
      const ratios: number[] = [];
      if (m.w > 1) ratios.push(availW / m.w);
      if (m.h > 1) ratios.push(availH / m.h);
      const next = Math.max(4, Math.min(SMART_VIEW_MAX_ZOOM, ratios.length ? zoom + Math.log2(Math.min(...ratios)) : zoom + 3));
      if (Math.abs(next - zoom) < 0.02) break;
      zoom = next;
      map.setZoomAndCenter(zoom, center, true);
    }

    // 2)+3) 按屏幕包围盒中心对齐无遮挡带中心，重投影校验四边，越界则缩小
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        const m = measure();
        if (!m) return null;
        const dx = m.cx - desiredX;
        const dy = m.cy - desiredY;
        if (Math.abs(dx) < 1.5 && Math.abs(dy) < 1.5) break;
        const shifted = lngLatAt(width / 2 + dx, height / 2 + dy);
        if (!shifted) break;
        center = shifted;
        map.setZoomAndCenter(zoom, center, true);
      }
      const m = measure();
      if (!m) return null;
      const fits = m.minX >= pad.left - 2 && m.maxX <= width - pad.right + 2 && m.minY >= pad.top - 2 && m.maxY <= height - pad.bottom + 2;
      if (fits || zoom <= 4) break;
      zoom = Math.max(4, zoom - 0.15);
      map.setZoomAndCenter(zoom, center, true);
    }
    return { zoom, center };
  } catch {
    return null;
  }
}

function smoothAreaRings(area: Area, soften = false): XY[][][] {
  const result: XY[][][] = [];
  for (const poly of area.coordinates) {
    if (!poly?.[0] || poly[0].length < 4) continue;
    const rings: XY[][] = [];
    for (const ring of poly) {
      if (!ring || ring.length < 4) continue;
      // Soften jagged high-density grid isochrones before Chaikin smoothing so edges look clean.
      const baseRing = soften && ring.length > 84 ? decimatePath(ring, 84) : ring;
      const smoothed = chaikinSmoothRing(baseRing, 2);
      const compact = smoothed.length > 220 ? decimatePath(smoothed, 220) : smoothed;
      if (compact.length >= 3) {
        const first = compact[0];
        const last = compact[compact.length - 1];
        const closed =
          first[0] === last[0] && first[1] === last[1] ? compact : [...compact, first];
        rings.push(closed);
      }
    }
    if (rings.length) result.push(rings);
  }
  return result;
}

function createVehicleSvg(mode: PreparedTrack["mode"]): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "hd-traveler-icon");

  const addPath = (d: string, fill = "currentColor", stroke = "none", strokeWidth = "0") => {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", d);
    p.setAttribute("fill", fill);
    if (stroke !== "none") {
      p.setAttribute("stroke", stroke);
      p.setAttribute("stroke-width", strokeWidth);
      p.setAttribute("stroke-linecap", "round");
      p.setAttribute("stroke-linejoin", "round");
    }
    svg.appendChild(p);
  };

  const addCircle = (cx: string, cy: string, r: string, fill = "currentColor", stroke = "none") => {
    const c = document.createElementNS(ns, "circle");
    c.setAttribute("cx", cx);
    c.setAttribute("cy", cy);
    c.setAttribute("r", r);
    c.setAttribute("fill", fill);
    if (stroke !== "none") {
      c.setAttribute("stroke", stroke);
      c.setAttribute("stroke-width", "1.4");
    }
    svg.appendChild(c);
  };

  if (mode === "transit") {
    // Sleek Metro / High-Speed Rail front silhouette
    addPath("M4 2.5C4 1.7 4.7 1 5.5 1h5c.8 0 1.5.7 1.5 1.5V10.5c0 .9-.7 1.5-1.5 1.5h-5C4.7 12 4 11.4 4 10.5V2.5Z", "none", "currentColor", "1.4");
    addPath("M5.5 3.5h5v3h-5v-3Z", "currentColor");
    addCircle("6", "9.4", "0.9");
    addCircle("10", "9.4", "0.9");
    addPath("M5.5 12.2L4 14.5M10.5 12.2L12 14.5", "none", "currentColor", "1.4");
  } else if (mode === "driving") {
    // Sleek car silhouette
    addPath("M2.2 8.2L3.6 4.6C3.9 3.9 4.5 3.5 5.2 3.5h5.6c.7 0 1.3.4 1.6 1.1l1.4 3.6", "none", "currentColor", "1.4");
    addPath("M1.8 8.2h12.4c.4 0 .8.4.8.8v2.6c0 .4-.4.8-.8.8H1.8c-.4 0-.8-.4-.8-.8V9c0-.4.4-.8.8-.8Z", "currentColor");
    addCircle("4.4", "12.5", "1.3", "#071118", "currentColor");
    addCircle("11.6", "12.5", "1.3", "#071118", "currentColor");
  } else if (mode === "bicycling") {
    // Crisp bicycle
    addCircle("3.8", "11.2", "2.4", "none", "currentColor");
    addCircle("12.2", "11.2", "2.4", "none", "currentColor");
    addPath("M3.8 11.2L7 6.2h3.1l2.1 5M7 6.2L8.4 11.2h-4.6M9.6 4.4h2", "none", "currentColor", "1.35");
  } else {
    // Walking figure
    addCircle("8.4", "3", "1.5");
    addPath("M8.2 5.2L6.8 9.2l-2 4.6M8.2 5.2l1.8 3.2 2.2 1.2M7.6 8.8l2.2 1.8 1 3.4M6.8 6.4L4.6 8.2", "none", "currentColor", "1.45");
  }

  return svg;
}

function createManagedLabelAnchor(leaderColor: string): {
  anchorEl: HTMLDivElement;
  leaderEl: HTMLSpanElement;
  bodyEl: HTMLDivElement;
} {
  const anchorEl = document.createElement("div");
  anchorEl.className = "hd-label-anchor";

  const leaderEl = document.createElement("span");
  leaderEl.className = "hd-label-leader";
  leaderEl.style.setProperty("--hd-leader", leaderColor);

  const bodyEl = document.createElement("div");
  bodyEl.className = "hd-label-body";
  bodyEl.style.display = "flex";

  anchorEl.append(leaderEl, bodyEl);
  return { anchorEl, leaderEl, bodyEl };
}

function createTravelerElement(track: PreparedTrack): {
  anchorEl: HTMLDivElement;
  leaderEl: HTMLSpanElement;
  bodyEl: HTMLDivElement;
  rootEl: HTMLDivElement;
  headingEl: HTMLSpanElement;
  etaEl: HTMLSpanElement;
} {
  const { anchorEl, leaderEl, bodyEl } = createManagedLabelAnchor(track.color);

  const rootEl = document.createElement("div");
  rootEl.className = "hd-traveler";
  rootEl.style.setProperty("--hd-color", track.color);
  rootEl.title = `${track.label} · ${TRAVEL_MODE_META[track.mode]?.label ?? track.mode}`;

  const badge = document.createElement("span");
  badge.className = "hd-traveler-badge";

  const headingEl = document.createElement("span");
  headingEl.className = "hd-traveler-heading";

  const iconSvg = createVehicleSvg(track.mode);
  badge.append(headingEl, iconSvg);

  const etaEl = document.createElement("span");
  etaEl.className = "hd-traveler-eta";
  etaEl.style.minWidth = `calc(${String(Math.ceil(track.rawMinutes)).length}ch + 1em)`;
  etaEl.textContent = `${Math.ceil(track.rawMinutes)}分`;

  rootEl.append(badge, etaEl);
  bodyEl.append(rootEl);

  return { anchorEl, leaderEl, bodyEl, rootEl, headingEl, etaEl };
}

function createHubPulseElement(): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "hd-hub-pulse";
  const ring1 = document.createElement("span");
  ring1.className = "hd-hub-pulse-ring";
  const ring2 = document.createElement("span");
  ring2.className = "hd-hub-pulse-ring hd-hub-pulse-ring--delay";
  el.append(ring1, ring2);
  return el;
}

export function SpatialMapCanvas({
  active = true,
  computing = false,
  computeProgress = null,
  mapConfig,
  mode,
  members,
  result,
  selectedHubId,
  onSelectHub,
  focusPoint,
  hovered,
  onHover,
  pickModeLabel,
  onPickCoord,
  onCancelPick,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cometCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rippleLayerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const trafficLayerRef = useRef<any>(null);
  const overlaysRef = useRef<any[]>([]);
  const coreFocusRef = useRef<any[]>([]);
  const allFocusRef = useRef<any[]>([]);
  const animRoutesRef = useRef<AnimatedRouteHandle[]>([]);
  const itineraryAnimRef = useRef<ItineraryAnimHandle | null>(null);
  const hubPulseElRef = useRef<HTMLDivElement | null>(null);
  const stopFocusMarkerRef = useRef<any>(null);

  // Label collision & LOD registries
  const managedLabelsRef = useRef<ManagedLabel[]>([]);
  const memberMarkersRef = useRef<MemberMarkerHandle[]>([]);
  const stopMarkersRef = useRef<StopMarkerHandle[]>([]);
  const hubMarkersRef = useRef<HubMarkerHandle[]>([]);

  // Reusable zero-allocation scratch buffers for 60fps comet canvas
  const screenXRef = useRef<Float32Array>(new Float32Array(64));
  const screenYRef = useRef<Float32Array>(new Float32Array(64));
  const sampleAlphaRef = useRef<Float32Array>(new Float32Array(64));
  const sampleScaleRef = useRef<Float32Array>(new Float32Array(64));
  const cometRedrawRafRef = useRef<number>(0);
  const lastCollisionTsRef = useRef<number>(0);
  const canvasSizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 0, h: 0, dpr: 1 });

  // Camera narrative & user interaction tracking
  const userInteractedRef = useRef<boolean>(false);
  const programmaticCameraUntilRef = useRef<number>(0);
  const smartViewRef = useRef<{ key: string; zoom: number; center: XY } | null>(null);
  const allArrivedRef = useRef<boolean>(false);
  const lastWalkerFollowTsRef = useRef<number>(0);
  const focusedStopOrderRef = useRef<number | null>(null);
  const reducedMotionRef = useRef<boolean>(false);

  const pickHandlerRef = useRef<{
    active: boolean;
    cb: (coord: Coord) => void;
    onSelectHub: (candidateId: string) => void;
  }>({ active: false, cb: onPickCoord, onSelectHub });

  const [sdkState, setSdkState] = useState<"loading" | "ready" | "fallback">("loading");
  const [sdkError, setSdkError] = useState<string | null>(null);
  const [hasSize, setHasSize] = useState(false);

  // Default to Light Paper theme (unified with human-centric fairness UI); persist switch via sessionStorage
  const [is3D, setIs3D] = useState<boolean>(true);
  const [darkMap, setDarkMap] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.sessionStorage.getItem("hedian_map_theme") === "dark";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      window.sessionStorage.setItem("hedian_map_theme", darkMap ? "dark" : "light");
    } catch {
      // Ignore storage restrictions
    }
  }, [darkMap]);
  const [showLayerMenu, setShowLayerMenu] = useState<boolean>(false);
  const [layers, setLayers] = useState({
    anchors: true,
    isochrones: true,
    intersection: true,
    routes: true,
    itinerary: true,
  });
  const [preferOfficialIso, setPreferOfficialIso] = useState<boolean>(true);
  const [showMidpoint, setShowMidpoint] = useState<boolean>(true);
  const [showTraffic, setShowTraffic] = useState<boolean>(false);

  // 3D Trajectory Playback State
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [syncMode, setSyncMode] = useState<PlaybackSyncMode>("realtime");
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [orbit3D, setOrbit3D] = useState<boolean>(true);
  const [displayClock, setDisplayClock] = useState<number>(0);
  const [arrivedCount, setArrivedCount] = useState<number>(0);

  const clockRef = useRef<number>(0);
  const holdRef = useRef<number>(0);
  const orbitPhaseRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(false);
  const syncModeRef = useRef<PlaybackSyncMode>("realtime");
  const speedRef = useRef<1 | 2>(1);
  const orbit3DRef = useRef<boolean>(true);
  const is3DRef = useRef<boolean>(true);
  const darkMapRef = useRef<boolean>(darkMap);
  const appliedMapStyleRef = useRef<string | null>(null);
  const appliedCameraPoseRef = useRef<{ is3D: boolean; darkMap: boolean } | null>(null);
  const hoveredRef = useRef<string | null>(null);
  const selectedHubRef = useRef<Hub | null>(null);
  const activeRef = useRef<boolean>(active);

  activeRef.current = active;
  isPlayingRef.current = isPlaying;
  syncModeRef.current = syncMode;
  speedRef.current = speed;
  orbit3DRef.current = orbit3D;
  is3DRef.current = is3D;
  darkMapRef.current = darkMap;
  hoveredRef.current = hovered;
  pickHandlerRef.current = { active: Boolean(pickModeLabel), cb: onPickCoord, onSelectHub };

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = mq.matches;
    const onChange = (ev: MediaQueryListEvent) => {
      reducedMotionRef.current = ev.matches;
    };
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0 && entry.contentRect.height > 0) {
        setHasSize(true);
        observer.disconnect();
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const selectedHub: Hub | null = useMemo(() => {
    if (!result?.candidates.length) return null;
    return (
      result.candidates.find((c) => c.candidateId === selectedHubId) ??
      result.candidates[0]
    );
  }, [result, selectedHubId]);
  selectedHubRef.current = selectedHub;

  const memberColorMap = useMemo(() => {
    const m = new Map<string, string>();
    members.forEach((mem, idx) => {
      const base = MEMBER_PALETTE[idx % MEMBER_PALETTE.length];
      m.set(mem.memberId, resolveThemeColor(base, darkMap));
    });
    return m;
  }, [members, darkMap]);

  const preparedTracks: PreparedTrack[] = useMemo(() => {
    if (!selectedHub) return [];
    const list: PreparedTrack[] = [];
    selectedHub.members.forEach((leg, legIdx) => {
      const mIndex = members.findIndex((m) => m.memberId === leg.memberId);
      const member = mIndex >= 0 ? members[mIndex] : undefined;
      const fallbackColor = resolveThemeColor(MEMBER_PALETTE[legIdx % MEMBER_PALETTE.length], darkMap);
      const color = memberColorMap.get(leg.memberId) ?? fallbackColor;
      const memberCoord = member?.anchor?.coord;
      const rawPath: XY[] | null =
        leg.route.polyline && leg.route.polyline.length >= 2
          ? leg.route.polyline
          : memberCoord
            ? [
                [memberCoord.lon, memberCoord.lat],
                [selectedHub.center.coord.lon, selectedHub.center.coord.lat],
              ]
            : null;
      if (!rawPath) return;
      const track = prepareTrack({
        id: leg.memberId,
        label: member?.displayName ?? `同行人 ${legIdx + 1}`,
        shortLabel: `M${(mIndex >= 0 ? mIndex : legIdx) + 1}`,
        mode: leg.route.mode,
        color,
        rawMinutes: leg.rawMinutes,
        path: rawPath,
      });
      if (track) list.push(track);
    });
    return list;
  }, [selectedHub, members, memberColorMap, darkMap]);

  const maxMinutes = useMemo(
    () => Math.max(1, ...preparedTracks.map((t) => t.rawMinutes)),
    [preparedTracks],
  );

  const itineraryTrack: PreparedTrack | null = useMemo(() => {
    if (mode !== "heju" || !selectedHub || selectedHub.microItinerary.length < 2) return null;
    const rawPts: XY[] = selectedHub.microItinerary.map((s) => [s.coord.lon, s.coord.lat]);
    const smoothPts = rawPts.length >= 3 ? chaikinSmoothPolyline(rawPts, 1) : rawPts;
    const totalWalk = selectedHub.microItinerary.reduce(
      (sum, s) => sum + Math.max(0, s.walkFromPreviousMinutes),
      0,
    );
    return prepareTrack({
      id: "itinerary",
      label: "微行程步行",
      shortLabel: "步",
      mode: "walking",
      color: "#F5C65C",
      rawMinutes: Math.max(1, totalWalk),
      path: smoothPts,
    });
  }, [mode, selectedHub]);

  const midpointComparison: MidpointComparison | null = useMemo(() => {
    if (!selectedHub) return null;
    const coords = members
      .map((m) => m.anchor?.coord)
      .filter((c): c is Coord => Boolean(c));
    if (coords.length !== members.length || selectedHub.members.some(leg => !members.some(m => m.memberId === leg.memberId && m.anchor?.coord))) return null;
    return computeGeometricMidpoint(coords, selectedHub.center.coord);
  }, [members, selectedHub]);

  // Spawn one-shot arrival double-ring ripple or all-converged golden pulse (auto-cleaned on animationend)
  const spawnArrivalRipple = useCallback((coord: XY, color: string, isGoldBurst: boolean) => {
    if (reducedMotionRef.current || !activeRef.current) return;
    const layer = rippleLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;
    const pt = projectToContainer(map, coord);
    if (!pt) return;

    const host = document.createElement("div");
    host.className = isGoldBurst ? "hd-converge-gold-burst" : "hd-arrival-ripple";
    host.style.left = `${pt[0].toFixed(1)}px`;
    host.style.top = `${pt[1].toFixed(1)}px`;
    if (!isGoldBurst) {
      host.style.setProperty("--hd-color", color);
    }

    const r1 = document.createElement("span");
    r1.className = isGoldBurst ? "hd-converge-gold-ring" : "hd-arrival-ring";
    const r2 = document.createElement("span");
    r2.className = isGoldBurst
      ? "hd-converge-gold-ring hd-converge-gold-ring--second"
      : "hd-arrival-ring hd-arrival-ring--second";

    host.append(r1, r2);
    layer.appendChild(host);

    let removed = false;
    const cleanup = () => {
      if (removed) return;
      removed = true;
      host.remove();
    };
    r2.addEventListener("animationend", cleanup, { once: true });
    window.setTimeout(cleanup, 1750);
  }, []);

  // Sync canvas backing store dimensions with container & devicePixelRatio
  const syncCometCanvasSize = useCallback(() => {
    const canvas = cometCanvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const prev = canvasSizeRef.current;
    if (prev.w === w && prev.h === h && prev.dpr === dpr) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvasSizeRef.current = { w, h, dpr };
  }, []);

  // Draw 60fps luminous comet trails directly on the <canvas class="amap-comet-layer">
  const renderCometCanvas = useCallback((nowMs: number) => {
    if (!activeRef.current) return;
    const canvas = cometCanvasRef.current;
    const map = mapRef.current;
    if (!canvas || !map) return;

    syncCometCanvasSize();
    const { w, h, dpr } = canvasSizeRef.current;
    if (!w || !h) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const handles = animRoutesRef.current;
    if (!handles.length) return;

    const reduced = reducedMotionRef.current;
    const isDark = darkMapRef.current;
    const currentHovered = hoveredRef.current;
    const nowSec = nowMs * 0.001;
    const sxBuf = screenXRef.current;
    const syBuf = screenYRef.current;
    const alphaBuf = sampleAlphaRef.current;
    const scaleBuf = sampleScaleRef.current;

    const drawTrailSamples = (
      samples: TrailSample[],
      color: string,
      profile: ModeStrokeProfile,
      dimmed: boolean,
      boosted: boolean,
    ) => {
      const count = Math.min(samples.length, sxBuf.length);
      if (count < 2) return;

      let validCount = 0;
      let headIdx = 0;
      let maxAlpha = -1;
      for (let i = 0; i < count; i++) {
        const pt = projectToContainer(map, samples[i].point);
        if (!pt) continue;
        sxBuf[validCount] = pt[0];
        syBuf[validCount] = pt[1];
        alphaBuf[validCount] = samples[i].alpha;
        scaleBuf[validCount] = samples[i].widthScale;
        if (samples[i].alpha >= maxAlpha) {
          maxAlpha = samples[i].alpha;
          headIdx = validCount;
        }
        validCount++;
      }
      if (validCount < 2) return;

      const opacityMul = dimmed ? 0.22 : 1;
      const widthBoost = boosted ? 1.25 : 1;

      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (isDark) {
        ctx.globalCompositeOperation = "lighter";
      }

      // Layer 1: Wide diffused outer glow
      ctx.setLineDash([]);
      ctx.strokeStyle = color;
      for (let i = 0; i < validCount - 1; i++) {
        const segAlpha = (alphaBuf[i] + alphaBuf[i + 1]) * 0.5;
        if (segAlpha <= 0.015) continue;
        const segScale = (scaleBuf[i] + scaleBuf[i + 1]) * 0.5;
        ctx.globalAlpha = Math.min(1, segAlpha * (isDark ? 0.3 : 0.2) * opacityMul);
        ctx.lineWidth = Math.max(2, profile.glowWidth * segScale * widthBoost);
        ctx.beginPath();
        ctx.moveTo(sxBuf[i], syBuf[i]);
        ctx.lineTo(sxBuf[i + 1], syBuf[i + 1]);
        ctx.stroke();
      }

      // Layer 2: Saturated mode-profiled comet body
      if (profile.dashPattern && profile.dashPattern.length > 0) {
        ctx.setLineDash(profile.dashPattern);
      } else {
        ctx.setLineDash([]);
      }
      ctx.strokeStyle = color;
      for (let i = 0; i < validCount - 1; i++) {
        const segAlpha = (alphaBuf[i] + alphaBuf[i + 1]) * 0.5;
        if (segAlpha <= 0.02) continue;
        const segScale = (scaleBuf[i] + scaleBuf[i + 1]) * 0.5;
        ctx.globalAlpha = Math.min(1, segAlpha * 0.94 * opacityMul);
        ctx.lineWidth = Math.max(1.4, profile.coreWidth * segScale * widthBoost);
        ctx.beginPath();
        ctx.moveTo(sxBuf[i], syBuf[i]);
        ctx.lineTo(sxBuf[i + 1], syBuf[i + 1]);
        ctx.stroke();
      }

      // Layer 3: Bright white incandescent core near head
      ctx.setLineDash([]);
      ctx.strokeStyle = isDark ? "#FFFDF5" : "#FFFFFF";
      for (let i = 0; i < validCount - 1; i++) {
        const segAlpha = (alphaBuf[i] + alphaBuf[i + 1]) * 0.5;
        if (segAlpha < 0.42) continue;
        const segScale = (scaleBuf[i] + scaleBuf[i + 1]) * 0.5;
        ctx.globalAlpha = Math.min(1, Math.pow(segAlpha, 1.75) * 0.96 * opacityMul);
        ctx.lineWidth = Math.max(1.1, profile.coreWidth * 0.46 * segScale * widthBoost);
        ctx.beginPath();
        ctx.moveTo(sxBuf[i], syBuf[i]);
        ctx.lineTo(sxBuf[i + 1], syBuf[i + 1]);
        ctx.stroke();
      }

      // Keep the halo inside the protected 22px footprint, including on hover.
      const hx = sxBuf[headIdx];
      const hy = syBuf[headIdx];
      const pulse = 0.5 + 0.5 * Math.sin(nowSec * Math.PI * 2 * Math.max(0.5, profile.pulseHz));
      const radius = (3.9 + pulse * 0.55) * profile.headScale;
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.globalAlpha = opacityMul;
      ctx.beginPath();
      ctx.arc(hx, hy, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(hx, hy, 1.7 * profile.headScale, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    if (reduced) {
      // Prefers-reduced-motion: draw clean static passed routes only (no comet animation)
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const h of handles) {
        if (h.currentProgress <= 0.005) continue;
        const sampled = sampleTrackAtProgress(h.track, h.currentProgress, true);
        if (sampled.passedPath.length < 2) continue;
        const pts = sampled.passedPath.length > 180 ? decimatePath(sampled.passedPath, 180) : sampled.passedPath;
        ctx.strokeStyle = h.track.color;
        ctx.lineWidth = Math.max(2.5, h.profile.coreWidth * 1.25);
        ctx.globalAlpha = currentHovered && currentHovered !== h.track.id ? 0.25 : 0.88;
        ctx.setLineDash(h.profile.dashPattern ?? []);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < pts.length; i++) {
          const p = projectToContainer(map, pts[i]);
          if (!p) continue;
          if (!started) {
            ctx.moveTo(p[0], p[1]);
            started = true;
          } else {
            ctx.lineTo(p[0], p[1]);
          }
        }
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    // 拖尾按「屏幕像素」定长：城市级缩放下 900m 只有 ~20px，几乎看不见。
    // 取 max(档位米数, ~150px 对应米数)，并不超过整条路线的 40%。
    const res = typeof map.getResolution === "function" ? Number(map.getResolution()) : NaN;
    const metersPerPx = Number.isFinite(res) && res > 0 ? res : 0;
    for (const h of handles) {
      if (h.currentProgress <= 0.008) continue;
      const screenTail = metersPerPx * 150 * h.profile.headScale;
      const samples = sampleCometTrail(h.track, h.currentProgress, {
        lengthMeters: Math.min(Math.max(h.profile.tailLengthMeters, screenTail), Math.max(h.profile.tailLengthMeters, h.track.totalMeters * 0.4)),
        steps: MAX_COMET_STEPS,
      });
      if (samples.length < 2) continue;
      const active = currentHovered === h.track.id;
      const dimmed = currentHovered !== null && !active;
      drawTrailSamples(samples, h.track.color, h.profile, dimmed, active);
    }

    // Golden walking comet for post-arrival micro-itinerary relay
    const itin = itineraryAnimRef.current;
    if (itin && itin.visible && itin.currentProgress > 0.01) {
      const itinProfile = strokeProfileForMode("walking");
      const itinSamples = sampleCometTrail(itin.track, itin.currentProgress, {
        lengthMeters: Math.max(240, itinProfile.tailLengthMeters),
        steps: 20,
      });
      if (itinSamples.length >= 2) {
        drawTrailSamples(itinSamples, "#F5C65C", itinProfile, false, false);
      }
    }
  }, [syncCometCanvasSize]);

  const scheduleCometRedraw = useCallback(() => {
    if (!activeRef.current || cometRedrawRafRef.current) return;
    cometRedrawRafRef.current = requestAnimationFrame((ts) => {
      cometRedrawRafRef.current = 0;
      if (!activeRef.current) return;
      renderCometCanvas(ts);
    });
  }, [renderCometCanvas]);

  // LOD grading: member origin dots, micro-itinerary compact/expanded badges, idle hub detail
  const syncLabelLod = useCallback((inItinerary: boolean) => {
    const map = mapRef.current;
    const zoom = typeof map?.getZoom === "function" ? Number(map.getZoom()) : 12;
    const activePlayback = isPlayingRef.current || (clockRef.current > 0.05 && clockRef.current < maxMinutes);
    const currentHovered = hoveredRef.current;
    let changed = false;

    for (const m of memberMarkersRef.current) {
      const shouldMinimal = activePlayback && currentHovered !== m.memberId;
      const had = m.badgeEl.classList.contains("hd-marker-member--minimal");
      if (shouldMinimal !== had) {
        m.badgeEl.classList.toggle("hd-marker-member--minimal", shouldMinimal);
        m.label.basePriority = shouldMinimal ? 30 : 58;
        m.label.sizeDirty = true;
        changed = true;
      }
    }

    for (const s of stopMarkersRef.current) {
      const shouldExpand = inItinerary || zoom >= 14.2 || focusedStopOrderRef.current === s.order;
      const wasExpanded = s.badgeEl.classList.contains("hd-marker-stop--expanded");
      if (shouldExpand !== wasExpanded) {
        s.badgeEl.classList.toggle("hd-marker-stop--expanded", shouldExpand);
        s.badgeEl.classList.toggle("hd-marker-stop--compact", !shouldExpand);
        s.label.basePriority = shouldExpand ? 74 : 62;
        s.label.sizeDirty = true;
        changed = true;
      }
    }

    for (const h of hubMarkersRef.current) {
      if (h.active) continue;
      const showName = zoom >= 13.5;
      const had = h.badgeEl.classList.contains("hd-marker-hub--show-name");
      if (showName !== had) {
        h.badgeEl.classList.toggle("hd-marker-hub--show-name", showName);
        h.label.sizeDirty = true;
        changed = true;
      }
    }

    return changed;
  }, [maxMinutes]);

  // Resolve screen-space label collisions and apply translate3d + 1px slanted leader lines
  const runLabelCollisions = useCallback((force = false) => {
    if (!activeRef.current) return;
    const now = performance.now();
    if (!force && now - lastCollisionTsRef.current < 85) return;
    lastCollisionTsRef.current = now;

    const map = mapRef.current;
    const container = containerRef.current;
    const items = managedLabelsRef.current;
    if (!map || !container || !items.length) return;

    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;

    const boxes: LabelBox[] = [];
    const obstacles: LabelRect[] = [];
    const protect = (point: [number, number] | null, radius: number) => {
      if (point) obstacles.push({ x: point[0] - radius, y: point[1] - radius, w: radius * 2, h: radius * 2 });
    };
    for (const route of animRoutesRef.current) {
      if (route.currentProgress > 0.005) protect(projectToContainer(map, route.lastPosition), 11);
    }
    const walker = itineraryAnimRef.current;
    if (walker?.visible) protect(projectToContainer(map, walker.lastPosition), 11);
    const activeById = new Map<string, ManagedLabel>();
    const currentHovered = hoveredRef.current;

    for (const item of items) {
      if (!item.isVisible()) {
        item.lastHidden = true;
        item.bodyEl.classList.add("hd-label--hidden");
        item.leaderEl.style.opacity = "0";
        continue;
      }
      const pt = projectToContainer(map, item.getCoord());
      if (!pt) continue;
      if (item.kind === "hub" || item.kind === "midpoint") protect(pt, 6);
      item.lastScreenX = pt[0];
      item.lastScreenY = pt[1];

      if (item.sizeDirty || item.cachedW <= 0 || item.cachedH <= 0) {
        const inner = item.bodyEl.firstElementChild as HTMLElement | null;
        if (inner) {
          const rect = inner.getBoundingClientRect();
          item.cachedW = Math.max(18, Math.round(rect.width || inner.offsetWidth || 64));
          item.cachedH = Math.max(18, Math.round(rect.height || inner.offsetHeight || 24));
        } else {
          item.cachedW = 64;
          item.cachedH = 24;
        }
        item.sizeDirty = false;
      }

      let priority = item.basePriority;
      if (currentHovered && item.memberId === currentHovered) {
        priority += 25;
      }

      // resolveLabelCollisions uses top-left (x, y) coordinates for AABB collision & viewport bounds
      const topLeftX = pt[0] - item.cachedW * 0.5;
      const topLeftY =
        item.kind === "hub" || item.kind === "midpoint"
          ? pt[1] - item.cachedH
          : pt[1] - item.cachedH * 0.5;

      // Allow for the pill ring and small differences in transformed badge edges.
      const padding = 3;
      boxes.push({
        id: item.id,
        x: topLeftX - padding,
        y: topLeftY - padding,
        w: item.cachedW + 2 * padding,
        h: item.cachedH + 2 * padding,
        priority,
        preferredDy: item.kind === "traveler" ? -Math.ceil(item.cachedH / 2) - 15 :
          item.kind === "midpoint" || item.kind === "hub" ? -12 : 0,
      });
      activeById.set(item.id, item);
    }

    if (!boxes.length) return;
    const placements: LabelPlacement[] = resolveLabelCollisions(
      boxes,
      { w, h },
      { gap: 4, maxOffset: 128, obstacles },
    );

    for (const p of placements) {
      const item = activeById.get(p.id);
      if (!item) continue;

      item.lastDx = p.dx;
      item.lastDy = p.dy;
      item.lastHidden = p.hidden;

      item.bodyEl.style.setProperty("--hd-dx", `${p.dx.toFixed(1)}px`);
      item.bodyEl.style.setProperty("--hd-dy", `${p.dy.toFixed(1)}px`);
      item.bodyEl.classList.toggle("hd-label--hidden", p.hidden);

      const halfW = item.cachedW / 2;
      const halfH = item.cachedH / 2;
      const cy = item.kind === "hub" || item.kind === "midpoint" ? p.dy - halfH : p.dy;
      const endX = Math.max(p.dx - halfW, Math.min(0, p.dx + halfW));
      const endY = Math.max(cy - halfH, Math.min(0, cy + halfH));
      const dist = Math.hypot(endX, endY);
      if (p.leader && !p.hidden && dist > 2) {
        const angleDeg = (Math.atan2(endY, endX) * 180) / Math.PI;
        item.leaderEl.style.width = `${dist.toFixed(1)}px`;
        item.leaderEl.style.transform = `rotate(${angleDeg.toFixed(1)}deg)`;
        item.leaderEl.style.opacity = "1";
      } else {
        item.leaderEl.style.opacity = "0";
      }
    }
  }, []);

  // Smart Viewport: frame members + TOP1-3 hubs using computeSmartViewport (not pulled out by outer isochrones)
  const fitSmart = useCallback((immediately = false) => {
    const map = mapRef.current;
    const AMap = window.AMap;
    if (!activeRef.current || !map || !containerRef.current?.clientWidth) return;

    const memberCoords = members
      .map((m) => m.anchor?.coord)
      .filter((c): c is Coord => Boolean(c));
    const hubCoords = (result?.candidates ?? []).slice(0, 3).map((c) => c.center.coord);
    const box: ViewportBox | null = computeSmartViewport(memberCoords, hubCoords, 0.12);

    programmaticCameraUntilRef.current = performance.now() + (immediately ? 200 : 750);

    const el = containerRef.current;
    if (box) {
      // 缓存键带上俯仰/旋转：切换 2D/3D 或手动旋转后必须重新实测
      const pitch = typeof map.getPitch === "function" ? Math.round(Number(map.getPitch()) || 0) : 0;
      const rotation = typeof map.getRotation === "function" ? Math.round(Number(map.getRotation()) || 0) : 0;
      const key = [box.minLon, box.minLat, box.maxLon, box.maxLat].map((v) => v.toFixed(5)).join(",") + `@${el.clientWidth}x${el.clientHeight}|p${pitch}|r${rotation}`;
      const cached = smartViewRef.current;
      if (!immediately && cached?.key === key) {
        // 循环复位等动画场景：复用已实测的构图，平滑拉回
        try {
          map.setZoomAndCenter(cached.zoom, cached.center, false, 750);
        } catch {
          // Guard AMap internal projection errors during transitions
        }
      } else {
        const pad = window.matchMedia("(max-width: 639px)").matches ? MOBILE_VIEW_PAD : SMART_VIEW_PAD;
        const solved = solveSmartView(map, box, el.clientWidth, el.clientHeight, pad);
        if (solved) smartViewRef.current = { key, ...solved };
        else if (AMap?.Bounds && typeof map.setBounds === "function") {
          try {
            map.setBounds(new AMap.Bounds([box.minLon, box.minLat], [box.maxLon, box.maxLat]), immediately, [pad.top, pad.right, pad.bottom, pad.left]);
          } catch {
            // Guard AMap setBounds errors
          }
        }
      }
    } else if (coreFocusRef.current.length) {
      try {
        map.setFitView(coreFocusRef.current, immediately, [74, 48, 136, 48], 15);
      } catch {
        // Guard AMap setFitView errors
      }
    }

    window.setTimeout(() => {
      syncLabelLod(holdRef.current > 0);
      runLabelCollisions(true);
      scheduleCometRedraw();
    }, immediately ? 60 : 320);
  }, [members, result, syncLabelLod, runLabelCollisions, scheduleCometRedraw]);

  // Full Isochrone Overview button action (includes outer isochrone polygons)
  const fitAll = useCallback(() => {
    const map = mapRef.current;
    if (!activeRef.current || !map || !containerRef.current?.clientWidth) return;
    const targets = allFocusRef.current.length ? allFocusRef.current : coreFocusRef.current;
    if (!targets.length) return;
    userInteractedRef.current = true;
    setOrbit3D(false);
    try {
      map.setFitView(targets, false, [68, 40, 128, 40], 15);
    } catch {
      // Guard AMap setFitView errors
    }
  }, []);

  // Apply one frame of trajectory playback directly to AMap markers, heading pointers, comet canvas & narrative camera
  const applyFrame = useCallback(
    (clock: number, postRatio: number, forcePath: boolean, nowMs = performance.now()) => {
      const handles = animRoutesRef.current;
      const map = mapRef.current;
      if (!activeRef.current || !map) return 0;
      let mapRotation = 0;
      try {
        mapRotation = typeof map?.getRotation === "function" ? Number(map.getRotation()) : 0;
      } catch {
        mapRotation = 0;
      }
      let arrived = 0;

      for (const h of handles) {
        const sample = sampleTrackAtClock(
          h.track,
          maxMinutes,
          clock,
          syncModeRef.current,
          false,
        );
        if (sample.arrived) arrived++;

        h.currentProgress = sample.progress;
        h.lastPosition = sample.position;
        h.lastHeadingDeg = sample.headingDeg;
        try {
          h.marker.setPosition(sample.position);
        } catch {
          // Guard AMap internal marker state
        }

        // Rotate directional triangle pointer on the vehicle badge
        const screenHeading = (sample.headingDeg + mapRotation + 360) % 360;
        h.headingEl.style.transform = `rotate(${screenHeading.toFixed(1)}deg)`;

        if (sample.arrived !== h.lastArrived) {
          const justArrived = !h.lastArrived && sample.arrived;
          h.lastArrived = sample.arrived;
          h.rootEl.classList.toggle("hd-traveler--arrived", sample.arrived);
          if (justArrived && !forcePath && clock > 0.05) {
            spawnArrivalRipple(sample.position, h.track.color, false);
          }
        }
        h.etaEl.textContent = sample.arrived
          ? `✓ ${Math.round(h.track.rawMinutes)}分`
          : `${Math.max(1, Math.ceil(sample.remainingMinutes))}分`;

        // Update faint AMap wake line sparingly (main 60fps glow is rendered on <canvas class="amap-comet-layer">)
        const needsPath =
          forcePath ||
          Math.abs(sample.progress - h.lastProgress) >= 0.035 ||
          (sample.arrived && h.lastProgress < 1);
        if (needsPath) {
          h.lastProgress = sample.progress;
          try {
            if (sample.progress < 0.01) {
              if (h.lastShown) {
                h.activeLine.hide();
                h.activeGlow.hide();
                h.lastShown = false;
              }
            } else {
              const full = sampleTrackAtClock(
                h.track,
                maxMinutes,
                clock,
                syncModeRef.current,
                true,
              );
              const wakePath = full.passedPath.length > 160 ? decimatePath(full.passedPath, 160) : full.passedPath;
              h.activeGlow.setPath(wakePath);
              h.activeLine.setPath(wakePath);
              if (!h.lastShown) {
                h.activeGlow.show();
                h.activeLine.show();
                h.lastShown = true;
              }
            }
          } catch {
            // Guard AMap polyline updates during hide/destroy
          }
        }
      }

      const allArrived = handles.length > 0 && arrived === handles.length;
      if (hubPulseElRef.current) {
        hubPulseElRef.current.classList.toggle("hd-hub-pulse--active", arrived > 0 && !allArrived);
        hubPulseElRef.current.classList.toggle("hd-hub-pulse--converged", allArrived);
      }

      // All-converged golden pulse + Camera Narrative push-in to street level
      if (allArrived && !allArrivedRef.current && !forcePath && clock > 0.05) {
        allArrivedRef.current = true;
        const hub = selectedHubRef.current;
        if (hub) {
          const hubPos: XY = [hub.center.coord.lon, hub.center.coord.lat];
          spawnArrivalRipple(hubPos, "#F5C65C", true);

          if (
            map &&
            !userInteractedRef.current &&
            orbit3DRef.current &&
            !reducedMotionRef.current
          ) {
            programmaticCameraUntilRef.current = nowMs + 1150;
            try {
              map.setZoomAndCenter(14.8, hubPos, false, 950);
              if (is3DRef.current) {
                map.setPitch(darkMapRef.current ? 58 : 54, false, 900);
              }
            } catch {
              // Guard AMap camera transition errors
            }
          }
        }
      } else if (!allArrived && allArrivedRef.current) {
        allArrivedRef.current = false;
      }

      // Post-arrival micro-itinerary golden walker + camera follow narrative
      const itin = itineraryAnimRef.current;
      const inItinerary = Boolean(itin && postRatio > 0.02);
      if (itin) {
        if (postRatio > 0.02) {
          const clampedRatio = Math.min(1, postRatio);
          const sample = sampleTrackAtProgress(itin.track, clampedRatio, true);
          itin.currentProgress = clampedRatio;
          itin.lastPosition = sample.position;
          try {
            itin.marker.setPosition(sample.position);
            itin.activeLine.setPath(sample.passedPath);
            if (!itin.visible) {
              itin.activeLine.show();
              itin.marker.show();
              itin.visible = true;
            }
          } catch {
            // Guard AMap itinerary overlay updates
          }
          if (
            map &&
            !forcePath &&
            !userInteractedRef.current &&
            orbit3DRef.current &&
            !reducedMotionRef.current &&
            nowMs - lastWalkerFollowTsRef.current >= 480
          ) {
            lastWalkerFollowTsRef.current = nowMs;
            programmaticCameraUntilRef.current = nowMs + 560;
            try {
              map.setZoomAndCenter(15.4, sample.position, false, 480);
            } catch {
              // Guard AMap camera follow errors
            }
          }
        } else if (itin.visible) {
          try {
            itin.currentProgress = 0;
            itin.activeLine.hide();
            itin.marker.hide();
          } catch {
            // Guard AMap hide errors
          }
          itin.visible = false;
        }
      }

      const lodChanged = syncLabelLod(inItinerary);
      runLabelCollisions(forcePath || lodChanged || isPlayingRef.current);
      renderCometCanvas(nowMs);

      return arrived;
    },
    [maxMinutes, spawnArrivalRipple, syncLabelLod, runLabelCollisions, renderCometCanvas],
  );

  const cameraCallbacks = useRef({ syncLabelLod, runLabelCollisions, scheduleCometRedraw, syncCometCanvasSize });
  cameraCallbacks.current = { syncLabelLod, runLabelCollisions, scheduleCometRedraw, syncCometCanvasSize };
  const [mapGeneration, setMapGeneration] = useState(0);
  // Initialize Amap 2.0 WebGL Map
  useEffect(() => {
    if (!mapConfig || !hasSize) return;
    if (!mapConfig.jsKey) {
      setSdkState("fallback");
      setSdkError("未配置 AMAP_JS_KEY，已启用内置矢量推演画布");
      return;
    }

    let cancelled = false;
    loadAmapSdk(mapConfig.jsKey, mapConfig.securityProxyPath)
      .then((AMap) => {
        if (cancelled || !containerRef.current) return;
        const initDark = darkMapRef.current;
        const initStyle = initDark ? "amap://styles/dark" : "amap://styles/whitesmoke";
        const map = new AMap.Map(containerRef.current, {
          viewMode: "3D",
          zoom: 11.8,
          pitch: is3DRef.current ? (initDark ? 56 : 52) : 0,
          rotation: is3DRef.current ? -6 : 0,
          center: [116.397428, 39.90923],
          mapStyle: initStyle,
          showBuildingBlock: true,
          skyColor: initDark ? "#071118" : "#E2E8F0",
        });
        appliedMapStyleRef.current = initStyle;
        appliedCameraPoseRef.current = { is3D: is3DRef.current, darkMap: initDark };
        map.addControl(new AMap.Scale({ position: "LB" }));

        const yieldOrbit = () => {
          if (performance.now() < programmaticCameraUntilRef.current) return;
          userInteractedRef.current = true;
          setOrbit3D(false);
        };
        const onCameraMove = () => {
          if (!activeRef.current) return;
          cameraCallbacks.current.scheduleCometRedraw();
          cameraCallbacks.current.runLabelCollisions(false);
        };
        const onCameraSettle = () => {
          if (!activeRef.current) return;
          cameraCallbacks.current.syncLabelLod(holdRef.current > 0);
          cameraCallbacks.current.runLabelCollisions(true);
          cameraCallbacks.current.scheduleCometRedraw();
        };

        map.on("dragstart", yieldOrbit);
        map.on("zoomstart", yieldOrbit);
        map.on("rotatestart", yieldOrbit);
        map.on("mapmove", onCameraMove);
        map.on("zoomchange", onCameraMove);
        map.on("rotatechange", onCameraMove);
        map.on("pitchchange", onCameraMove);
        map.on("moveend", onCameraSettle);
        map.on("zoomend", onCameraSettle);

        map.on("click", (e: any) => {
          if (pickHandlerRef.current.active && e?.lnglat) {
            pickHandlerRef.current.cb({
              lon: Number(e.lnglat.getLng().toFixed(6)),
              lat: Number(e.lnglat.getLat().toFixed(6)),
              crs: "GCJ-02",
              source: "amap-js",
            });
            return;
          }
          // Hit-test clickable TOP1/2/3 hub labels (markers use pointer-events: none so map drags stay smooth)
          const px = e?.pixel;
          const cx = typeof px?.getX === "function" ? px.getX() : px?.x;
          const cy = typeof px?.getY === "function" ? px.getY() : px?.y;
          if (typeof cx === "number" && typeof cy === "number") {
            for (const item of managedLabelsRef.current) {
              if (item.kind !== "hub" || !item.hubCandidateId || item.lastHidden) continue;
              const lx = item.lastScreenX + item.lastDx;
              const ly = item.lastScreenY + item.lastDy - item.cachedH * 0.5;
              const halfW = Math.max(32, item.cachedW * 0.55);
              const halfH = Math.max(18, item.cachedH * 0.65);
              if (Math.abs(cx - lx) <= halfW && Math.abs(cy - ly) <= halfH) {
                pickHandlerRef.current.onSelectHub(item.hubCandidateId);
                return;
              }
            }
          }
        });

        mapRef.current = map;
        cameraCallbacks.current.syncCometCanvasSize();
        setMapGeneration(n => n + 1);
        setSdkState("ready");
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setSdkState("fallback");
        setSdkError(err.message);
      });

    return () => {
      cancelled = true;
      if (cometRedrawRafRef.current) {
        cancelAnimationFrame(cometRedrawRafRef.current);
        cometRedrawRafRef.current = 0;
      }
      if (mapRef.current) {
        try {
          if (trafficLayerRef.current) {
            mapRef.current.remove(trafficLayerRef.current);
            trafficLayerRef.current = null;
          }
          mapRef.current.destroy();
        } catch {
          // Guard AMap destroy errors on rapid unmount
        }
        mapRef.current = null;
        appliedMapStyleRef.current = null;
        appliedCameraPoseRef.current = null;
      }
    };
  }, [mapConfig, hasSize]);

  // Sync 2D/3D pitch & map theme (skip redundant call right after map construction to avoid AMap 2.0 WebGL style/camera boot race)
  useEffect(() => {
    const map = mapRef.current;
    if (!active || !map || sdkState !== "ready") return;
    const prev = appliedCameraPoseRef.current;
    if (prev && prev.is3D === is3D && prev.darkMap === darkMap) return;
    appliedCameraPoseRef.current = { is3D, darkMap };
    programmaticCameraUntilRef.current = performance.now() + 450;
    try {
      map.setPitch(is3D ? (darkMap ? 56 : 52) : 0, false, 350);
      map.setRotation(is3D ? -6 : 0, false, 350);
    } catch {
      // Guard AMap pitch/rotation errors
    }
  }, [active, is3D, darkMap, sdkState]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || sdkState !== "ready") return;
    const nextStyle = darkMap ? "amap://styles/dark" : "amap://styles/whitesmoke";
    if (appliedMapStyleRef.current === nextStyle) return;
    appliedMapStyleRef.current = nextStyle;
    try {
      map.setMapStyle(nextStyle);
    } catch {
      // Guard AMap setMapStyle errors
    }
    if (activeRef.current) scheduleCometRedraw();
  }, [darkMap, sdkState, scheduleCometRedraw]);

  // Toggle AMap live traffic tile layer (client-side JS SDK only, zero backend calls, default off)
  useEffect(() => {
    const map = mapRef.current;
    const AMap = window.AMap;
    if (!map || !AMap || sdkState !== "ready") return;
    if (showTraffic) {
      try {
        if (!trafficLayerRef.current && AMap.TileLayer?.Traffic) {
          trafficLayerRef.current = new AMap.TileLayer.Traffic({
            zIndex: 8,
            opacity: 0.82,
            autoRefresh: true,
            interval: 180,
          });
        }
        if (trafficLayerRef.current) {
          map.add(trafficLayerRef.current);
          trafficLayerRef.current.show?.();
        }
      } catch {
        // Guard AMap Traffic tile layer errors
      }
    } else if (trafficLayerRef.current) {
      try {
        trafficLayerRef.current.hide?.();
        map.remove(trafficLayerRef.current);
      } catch {
        // Guard AMap remove errors
      }
      trafficLayerRef.current = null;
    }
  }, [showTraffic, sdkState, mapGeneration]);

  // Freeze / resume cleanly when mobile hides or shows the map pane (O2)
  useEffect(() => {
    if (!active) {
      if (cometRedrawRafRef.current) {
        cancelAnimationFrame(cometRedrawRafRef.current);
        cometRedrawRafRef.current = 0;
      }
      return;
    }
    if (sdkState === "ready" && mapRef.current) {
      try {
        mapRef.current.resize?.();
      } catch {
        // Guard AMap resize errors
      }
      syncCometCanvasSize();
      if (animRoutesRef.current.length) {
        const count = applyFrame(clockRef.current, holdRef.current > 0 ? 1 : 0, true);
        setArrivedCount(count);
      }
      fitSmart(true);
    }
  }, [active, sdkState, syncCometCanvasSize, applyFrame, fitSmart]);

  // Smoothly fly camera to clicked micro-itinerary / living-circle stop with amber pulse
  useEffect(() => {
    const map = mapRef.current;
    const AMap = window.AMap;
    if (!focusPoint || !map || !AMap || sdkState !== "ready") return;
    userInteractedRef.current = true;
    setOrbit3D(false);

    // Match focused stop order so LOD expands its bubble immediately
    const matchedStop = selectedHub?.microItinerary.find(
      (s) =>
        Math.abs(s.coord.lon - focusPoint.coord.lon) < 1e-4 &&
        Math.abs(s.coord.lat - focusPoint.coord.lat) < 1e-4,
    );
    focusedStopOrderRef.current = matchedStop?.order ?? null;

    map.setZoomAndCenter(15.2, [focusPoint.coord.lon, focusPoint.coord.lat], false, 520);
    if (stopFocusMarkerRef.current) {
      map.remove(stopFocusMarkerRef.current);
      stopFocusMarkerRef.current = null;
    }
    const ring = document.createElement("div");
    ring.className = "hd-stop-focus-ring";
    const marker = new AMap.Marker({
      position: [focusPoint.coord.lon, focusPoint.coord.lat],
      anchor: "center",
      offset: new AMap.Pixel(0, 0),
      zIndex: 120,
      content: ring,
    });
    map.add(marker);
    stopFocusMarkerRef.current = marker;
    syncLabelLod(holdRef.current > 0);
    runLabelCollisions(true);

    const timer = window.setTimeout(() => {
      focusedStopOrderRef.current = null;
      if (stopFocusMarkerRef.current === marker && mapRef.current) {
        mapRef.current.remove(marker);
        stopFocusMarkerRef.current = null;
      }
      syncLabelLod(holdRef.current > 0);
      runLabelCollisions(true);
    }, 4500);
    return () => {
      window.clearTimeout(timer);
      if (stopFocusMarkerRef.current === marker && mapRef.current) {
        mapRef.current.remove(marker);
        stopFocusMarkerRef.current = null;
      }
    };
  }, [focusPoint, sdkState, selectedHub, syncLabelLod, runLabelCollisions]);

  // Resize observer keeps AMap, comet canvas, and smart viewport synchronized
  useEffect(() => {
    if (sdkState !== "ready" || !containerRef.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!activeRef.current) return;
      if (entry.contentRect.width && entry.contentRect.height) {
        try {
          mapRef.current?.resize?.();
        } catch {
          // Guard AMap resize errors
        }
        syncCometCanvasSize();
        fitSmart(true);
      }
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [sdkState, syncCometCanvasSize, fitSmart]);

  // Reset and auto-start trajectory playback whenever the active candidate hub changes
  useEffect(() => {
    userInteractedRef.current = false;
    allArrivedRef.current = false;
    lastWalkerFollowTsRef.current = 0;

    if (!selectedHub || !preparedTracks.length || !layers.routes) {
      setIsPlaying(false);
      clockRef.current = 0;
      holdRef.current = 0;
      setDisplayClock(0);
      setArrivedCount(0);
      return;
    }
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    reducedMotionRef.current = Boolean(reduced);
    if (reduced) {
      clockRef.current = maxMinutes;
      holdRef.current = 0;
      setDisplayClock(maxMinutes);
      setArrivedCount(preparedTracks.length);
      setIsPlaying(false);
    } else {
      clockRef.current = 0;
      holdRef.current = 0;
      orbitPhaseRef.current = 0;
      setDisplayClock(0);
      setArrivedCount(0);
      setIsPlaying(true);
    }
  }, [selectedHub?.candidateId, preparedTracks.length, maxMinutes, layers.routes]);

  // Render AMap overlays whenever members, result, selectedHub, theme, or layer toggles change
  useEffect(() => {
    const map = mapRef.current;
    const AMap = window.AMap;
    if (!map || !AMap || sdkState !== "ready") return;

    if (overlaysRef.current.length) {
      try {
        map.remove(overlaysRef.current);
      } catch {
        // Guard AMap remove errors
      }
      overlaysRef.current = [];
    }

    const added: any[] = [];
    coreFocusRef.current = [];
    allFocusRef.current = [];
    animRoutesRef.current = [];
    itineraryAnimRef.current = null;
    hubPulseElRef.current = null;
    managedLabelsRef.current = [];
    memberMarkersRef.current = [];
    stopMarkersRef.current = [];
    hubMarkersRef.current = [];

    const addAreaPolygons = (
      area: Area | null | undefined,
      opts: {
        fillColor: string;
        fillOpacity: number;
        strokeColor: string;
        strokeOpacity: number;
        strokeWeight: number;
        strokeStyle?: "solid" | "dashed";
        zIndex: number;
        soften?: boolean;
      },
    ) => {
      if (!area?.coordinates?.length) return;
      const smoothedPolys = smoothAreaRings(area, Boolean(opts.soften));
      for (const rings of smoothedPolys) {
        const p = new AMap.Polygon({
          path: rings,
          fillColor: opts.fillColor,
          fillOpacity: opts.fillOpacity,
          strokeColor: opts.strokeColor,
          strokeOpacity: opts.strokeOpacity,
          strokeWeight: opts.strokeWeight,
          strokeStyle: opts.strokeStyle ?? "solid",
          zIndex: opts.zIndex,
          bubble: true,
        });
        added.push(p);
        allFocusRef.current.push(p);
      }
    };

    const useOfficial =
      preferOfficialIso && Boolean(result?.qianyuIsochrones?.individual?.length);
    const isoSource = useOfficial
      ? result?.qianyuIsochrones
      : selectedHub?.isochrones ?? result?.coverage;

    // 1. De-noised Individual Reachability Isochrones (O13: softened official polygons, subtle translucent veil)
    if (layers.isochrones && isoSource?.individual) {
      for (const item of isoSource.individual) {
        const color = memberColorMap.get(item.memberId) ?? (darkMap ? "#2DD4BF" : "#0D9488");
        addAreaPolygons(item.area, {
          fillColor: color,
          fillOpacity: darkMap ? (useOfficial ? 0.028 : 0.024) : useOfficial ? 0.022 : 0.02,
          strokeColor: color,
          strokeOpacity: darkMap ? (useOfficial ? 0.22 : 0.28) : useOfficial ? 0.24 : 0.28,
          strokeWeight: useOfficial ? 0.9 : 0.85,
          strokeStyle: useOfficial ? "solid" : "dashed",
          zIndex: 12,
          soften: useOfficial,
        });
      }
    }

    // 2. Emerald Fair Intersection Zone (high clarity against softened outer isochrones)
    if (layers.intersection && isoSource?.intersection) {
      addAreaPolygons(isoSource.intersection, {
        fillColor: "#10B981",
        fillOpacity: darkMap ? 0.26 : 0.23,
        strokeColor: darkMap ? "#61EBC4" : "#047857",
        strokeOpacity: darkMap ? 0.92 : 0.9,
        strokeWeight: darkMap ? 2.6 : 2.4,
        strokeStyle: "solid",
        zIndex: 22,
        soften: useOfficial,
      });
    }

    // 3. Member 500m Privacy Blur Circles & LOD Origin Badges
    if (layers.anchors) {
      members.forEach((m, idx) => {
        const c = m.anchor?.coord;
        if (!c) return;
        const color = memberColorMap.get(m.memberId) ?? resolveThemeColor(MEMBER_PALETTE[0], darkMap);
        const circle = new AMap.Circle({
          center: [c.lon, c.lat],
          radius: 500,
          fillColor: color,
          fillOpacity: darkMap ? 0.12 : 0.11,
          strokeColor: color,
          strokeOpacity: darkMap ? 0.55 : 0.5,
          strokeWeight: 1.5,
          strokeStyle: "dashed",
          zIndex: 28,
          bubble: true,
        });
        added.push(circle);

        const { anchorEl, leaderEl, bodyEl } = createManagedLabelAnchor(color);
        const badgeEl = document.createElement("div");
        badgeEl.className = "hd-marker-member";
        badgeEl.style.setProperty("--hd-color", color);

        const dotEl = document.createElement("span");
        dotEl.className = "hd-marker-dot";
        dotEl.textContent = `M${idx + 1}`;

        const textEl = document.createElement("span");
        textEl.className = "hd-marker-member-text";
        textEl.textContent = m.displayName;

        badgeEl.append(dotEl, textEl);
        bodyEl.append(badgeEl);

        const marker = new AMap.Marker({
          position: [c.lon, c.lat],
          anchor: "center",
          offset: new AMap.Pixel(0, 0),
          zIndex: 60,
          content: anchorEl,
          clickable: false,
          bubble: true,
        });
        added.push(marker);
        coreFocusRef.current.push(marker);
        allFocusRef.current.push(marker);

        const coordXy: XY = [c.lon, c.lat];
        const managed: ManagedLabel = {
          id: `member:${m.memberId}`,
          kind: "member",
          basePriority: 58,
          anchorEl,
          leaderEl,
          bodyEl,
          getCoord: () => coordXy,
          isVisible: () => true,
          cachedW: 0,
          cachedH: 0,
          sizeDirty: true,
          memberId: m.memberId,
          lastScreenX: 0,
          lastScreenY: 0,
          lastDx: 0,
          lastDy: 0,
          lastHidden: false,
        };
        managedLabelsRef.current.push(managed);
        memberMarkersRef.current.push({ memberId: m.memberId, badgeEl, label: managed });
      });
    }

    // 4. Multi-Member Convergence Guide Rails + Dynamic Traveler Capsules (Comets drawn on <canvas>)
    if (layers.routes && selectedHub && preparedTracks.length) {
      for (const track of preparedTracks) {
        const profile = strokeProfileForMode(track.mode);
        const isDashed = Boolean(profile.dashPattern?.length) || track.mode === "walking" || track.mode === "bicycling";
        const guidePath = track.points.length > 240 ? decimatePath(track.points, 240) : track.points;

        // Subtle translucent planned guide rail underneath the 60fps comet canvas
        const baseLine = new AMap.Polyline({
          path: guidePath,
          strokeColor: track.color,
          strokeWeight: Math.max(2.4, profile.coreWidth * 0.65),
          strokeOpacity: darkMap ? 0.22 : 0.19,
          strokeStyle: isDashed ? "dashed" : "solid",
          strokeDasharray: profile.dashPattern ?? undefined,
          zIndex: 34,
          lineJoin: "round",
          lineCap: "round",
          bubble: true,
        });

        // Soft passed-corridor wake (kept very low opacity so comet canvas shines on top)
        const activeGlow = new AMap.Polyline({
          path: [track.points[0], track.points[1]],
          strokeColor: track.color,
          strokeWeight: Math.max(5.5, profile.glowWidth * 0.55),
          strokeOpacity: darkMap ? 0.14 : 0.12,
          zIndex: 42,
          lineJoin: "round",
          lineCap: "round",
          bubble: true,
        });

        const activeLine = new AMap.Polyline({
          path: [track.points[0], track.points[1]],
          strokeColor: track.color,
          strokeWeight: Math.max(2.2, profile.coreWidth * 0.65),
          strokeOpacity: darkMap ? 0.34 : 0.32,
          strokeStyle: isDashed ? "dashed" : "solid",
          strokeDasharray: profile.dashPattern ?? undefined,
          zIndex: 46,
          lineJoin: "round",
          lineCap: "round",
          bubble: true,
        });

        const { anchorEl, leaderEl, bodyEl, rootEl, headingEl, etaEl } = createTravelerElement(track);
        const marker = new AMap.Marker({
          position: track.points[0],
          anchor: "center",
          offset: new AMap.Pixel(0, 0),
          zIndex: 115,
          content: anchorEl,
          clickable: false,
          bubble: true,
        });

        baseLine.on("mouseover", () => onHover(track.id));
        baseLine.on("mouseout", () => onHover(null));
        activeLine.on("mouseover", () => onHover(track.id));
        activeLine.on("mouseout", () => onHover(null));

        added.push(baseLine, activeGlow, activeLine, marker);
        coreFocusRef.current.push(baseLine);
        allFocusRef.current.push(baseLine);

        const handle: AnimatedRouteHandle = {
          track,
          profile,
          baseLine,
          activeGlow,
          activeLine,
          marker,
          rootEl,
          headingEl,
          etaEl,
          lastPosition: track.points[0],
          lastHeadingDeg: 0,
          lastArrived: false,
          lastShown: true,
          lastProgress: -1,
          currentProgress: 0,
        };
        animRoutesRef.current.push(handle);

        managedLabelsRef.current.push({
          id: `traveler:${track.id}`,
          kind: "traveler",
          basePriority: 78,
          anchorEl,
          leaderEl,
          bodyEl,
          getCoord: () => handle.lastPosition,
          isVisible: () => !handle.lastArrived && handle.currentProgress > 0.005,
          cachedW: 64,
          cachedH: 26,
          sizeDirty: true,
          memberId: track.id,
          lastScreenX: 0,
          lastScreenY: 0,
          lastDx: 0,
          lastDy: 0,
          lastHidden: false,
        });
      }

      // Convergence Ripple Pulse under TOP 1 hub
      const pulseEl = createHubPulseElement();
      const pulseMarker = new AMap.Marker({
        position: [selectedHub.center.coord.lon, selectedHub.center.coord.lat],
        anchor: "center",
        offset: new AMap.Pixel(0, 0),
        zIndex: 82,
        content: pulseEl,
        clickable: false,
        bubble: true,
      });
      hubPulseElRef.current = pulseEl;
      added.push(pulseMarker);
    }

    // 5. Micro-Itinerary Walking Chain + Post-Arrival Golden Walker + LOD Stop Badges
    if (mode === "heju" && layers.itinerary && selectedHub && selectedHub.microItinerary.length > 1) {
      const stopCoords = itineraryTrack
        ? itineraryTrack.points
        : selectedHub.microItinerary.map((s) => [s.coord.lon, s.coord.lat] as XY);
      const chain = new AMap.Polyline({
        path: stopCoords,
        strokeColor: darkMap ? "#F5C65C" : "#D97706",
        strokeWeight: 2.6,
        strokeOpacity: darkMap ? 0.42 : 0.44,
        strokeStyle: "dashed",
        zIndex: 44,
        bubble: true,
      });
      added.push(chain);

      if (itineraryTrack) {
        const activeItin = new AMap.Polyline({
          path: [itineraryTrack.points[0], itineraryTrack.points[1]],
          strokeColor: "#F5C65C",
          strokeWeight: 4,
          strokeOpacity: 0.72,
          zIndex: 52,
          lineJoin: "round",
          lineCap: "round",
          bubble: true,
        });
        const walkerEl = document.createElement("div");
        walkerEl.className = "hd-walker-orb";
        const walkerMarker = new AMap.Marker({
          position: itineraryTrack.points[0],
          anchor: "center",
          offset: new AMap.Pixel(0, 0),
          zIndex: 118,
          content: walkerEl,
          clickable: false,
          bubble: true,
        });
        activeItin.hide();
        walkerMarker.hide();
        added.push(activeItin, walkerMarker);
        itineraryAnimRef.current = {
          track: itineraryTrack,
          activeLine: activeItin,
          marker: walkerMarker,
          visible: false,
          currentProgress: 0,
          lastPosition: itineraryTrack.points[0],
        };
      }

      selectedHub.microItinerary.slice(1).forEach((stop) => {
        const stopColor = darkMap ? "#F5C65C" : "#D97706";
        const { anchorEl, leaderEl, bodyEl } = createManagedLabelAnchor(stopColor);
        const badgeEl = document.createElement("div");
        badgeEl.className = "hd-marker-stop hd-marker-stop--compact";

        const glyphEl = document.createElement("span");
        glyphEl.className = "hd-marker-stop-glyph";
        glyphEl.textContent = CIRCLED_NUMS[stop.order - 1] ?? `#${stop.order}`;

        const detailEl = document.createElement("span");
        detailEl.className = "hd-marker-stop-detail";
        const orderSpan = document.createElement("span");
        orderSpan.textContent = `#${stop.order}`;
        const nameSpan = document.createElement("span");
        nameSpan.textContent = stop.name;
        const walkSpan = document.createElement("span");
        walkSpan.style.opacity = "0.78";
        walkSpan.textContent = `步行${Math.round(stop.walkFromPreviousMinutes)}分`;
        detailEl.append(orderSpan, nameSpan, walkSpan);

        badgeEl.append(glyphEl, detailEl);
        bodyEl.append(badgeEl);

        const stopMarker = new AMap.Marker({
          position: [stop.coord.lon, stop.coord.lat],
          anchor: "center",
          offset: new AMap.Pixel(0, 0),
          zIndex: 66,
          content: anchorEl,
          clickable: false,
          bubble: true,
        });
        added.push(stopMarker);

        const coordXy: XY = [stop.coord.lon, stop.coord.lat];
        const managed: ManagedLabel = {
          id: `stop:${stop.order}`,
          kind: "stop",
          basePriority: 62,
          anchorEl,
          leaderEl,
          bodyEl,
          getCoord: () => coordXy,
          isVisible: () => true,
          cachedW: 24,
          cachedH: 24,
          sizeDirty: true,
          stopOrder: stop.order,
          lastScreenX: 0,
          lastScreenY: 0,
          lastDx: 0,
          lastDy: 0,
          lastHidden: false,
        };
        managedLabelsRef.current.push(managed);
        stopMarkersRef.current.push({
          order: stop.order,
          coord: stop.coord,
          badgeEl,
          label: managed,
        });
      });
    }

    const original=result?.audit?.original;
    if(original&&!result?.candidates.some(h=>h.candidateId===original.candidateId)){
      const label=document.createElement('div');
      label.className='hd-marker-hub hd-marker-hub--idle';
      label.textContent=`原店 · ${original.place.name}`;
      const marker=new AMap.Marker({position:[original.place.coord.lon,original.place.coord.lat],content:label,anchor:'bottom-center',zIndex:77});
      added.push(marker);coreFocusRef.current.push(marker);allFocusRef.current.push(marker);
    }
    if (result?.candidates.length) {
      for (const hub of result.candidates) {
        const active = hub.candidateId === selectedHub?.candidateId;
        if(result.audit?.fullComparison&&!active&&hub.candidateId!==original?.candidateId&&hub!==result.candidates[0])continue;
        const leaderColor = active ? (darkMap ? "#F5C65C" : "#0D9488") : darkMap ? "#61EBC4" : "#0D9488";
        const { anchorEl, leaderEl, bodyEl } = createManagedLabelAnchor(leaderColor);

        const badgeEl = document.createElement("div");
        badgeEl.className = `hd-marker-hub ${
          active ? "hd-marker-hub--active" : "hd-marker-hub--idle"
        }`;

        const rankSpan = document.createElement("span");
        rankSpan.className = "hd-marker-hub-rank";
        rankSpan.textContent = original?.candidateId===hub.candidateId?'原店':active?'当前':`TOP ${hub.rank}`;

        const nameSpan = document.createElement("span");
        nameSpan.className = "hd-marker-hub-name";
        nameSpan.textContent = hub.center.name;

        badgeEl.append(rankSpan, nameSpan);
        bodyEl.append(badgeEl);

        const hubMarker = new AMap.Marker({
          position: [hub.center.coord.lon, hub.center.coord.lat],
          anchor: "center",
          offset: new AMap.Pixel(0, 0),
          zIndex: active ? 98 : 78,
          content: anchorEl,
          clickable: true,
          bubble: true,
        });
        hubMarker.on("click", () => onSelectHub(hub.candidateId));
        added.push(hubMarker);
        coreFocusRef.current.push(hubMarker);
        allFocusRef.current.push(hubMarker);

        const coordXy: XY = [hub.center.coord.lon, hub.center.coord.lat];
        const managed: ManagedLabel = {
          id: `hub:${hub.candidateId}`,
          kind: "hub",
          basePriority: active ? 100 : Math.max(80, 92 - hub.rank * 3),
          anchorEl,
          leaderEl,
          bodyEl,
          getCoord: () => coordXy,
          isVisible: () => true,
          cachedW: 0,
          cachedH: 0,
          sizeDirty: true,
          hubCandidateId: hub.candidateId,
          lastScreenX: 0,
          lastScreenY: 0,
          lastDx: 0,
          lastDy: 0,
          lastHidden: false,
        };
        managedLabelsRef.current.push(managed);
        hubMarkersRef.current.push({
          candidateId: hub.candidateId,
          active,
          badgeEl,
          label: managed,
        });
      }
    }

    // 7. Naive Geometric Midpoint vs Road-Network Fair Hub Comparison Overlay
    if (showMidpoint && midpointComparison && selectedHub) {
      const mid = midpointComparison.midpoint;
      const offsetKm = (midpointComparison.offsetMeters / 1000).toFixed(2);
      const compareLine = new AMap.Polyline({
        path: [
          [mid.lon, mid.lat],
          [selectedHub.center.coord.lon, selectedHub.center.coord.lat],
        ],
        strokeColor: "#FB7185",
        strokeWeight: 2.6,
        strokeStyle: "dashed",
        strokeOpacity: 0.9,
        zIndex: 70,
        bubble: true,
      });

      const { anchorEl, leaderEl, bodyEl } = createManagedLabelAnchor("#FB7185");
      const midEl = document.createElement("div");
      midEl.className = "hd-marker-midpoint";
      const dot = document.createElement("span");
      dot.className = "hd-marker-midpoint-dot";
      const label = document.createElement("span");
      label.textContent = `直线中点 · 偏 ${offsetKm} 公里`;
      midEl.append(dot, label);
      bodyEl.append(midEl);

      const midMarker = new AMap.Marker({
        position: [mid.lon, mid.lat],
        anchor: "center",
        offset: new AMap.Pixel(0, 0),
        zIndex: 92,
        content: anchorEl,
        clickable: false,
        bubble: true,
      });
      added.push(compareLine, midMarker);
      coreFocusRef.current.push(midMarker);
      allFocusRef.current.push(midMarker);

      const midXy: XY = [mid.lon, mid.lat];
      managedLabelsRef.current.push({
        id: "midpoint",
        kind: "midpoint",
        basePriority: 96,
        anchorEl,
        leaderEl,
        bodyEl,
        getCoord: () => midXy,
        isVisible: () => true,
        cachedW: 0,
        cachedH: 0,
        sizeDirty: true,
        lastScreenX: 0,
        lastScreenY: 0,
        lastDx: 0,
        lastDy: 0,
        lastHidden: false,
      });
    }

    if (added.length) {
      try {
        map.add(added);
      } catch {
        // Guard AMap overlay add errors
      }
      overlaysRef.current = added;
      if (activeRef.current) {
        const count = applyFrame(clockRef.current, holdRef.current > 0 ? 1 : 0, true);
        setArrivedCount(count);
        fitSmart(true);
      }
    }
  }, [
    sdkState,
    members,
    memberColorMap,
    result,
    selectedHub,
    preparedTracks,
    itineraryTrack,
    layers,
    mode,
    preferOfficialIso,
    showMidpoint,
    midpointComparison,
    mapGeneration,
    darkMap,
    onSelectHub,
    onHover,
    applyFrame,
    fitSmart,
  ]);

  // 60fps Trajectory Animation Loop (O2: frozen immediately when map pane is hidden on mobile or behind intro)
  useEffect(() => {
    if (!active || !isPlaying || !preparedTracks.length || !layers.routes) return;

    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSync = lastTs;

    const tick = (ts: number) => {
      if (!activeRef.current) return;
      const dt = Math.min(0.1, (ts - lastTs) / 1000);
      lastTs = ts;

      const travelSeconds = BASE_TRAVEL_SECONDS / speedRef.current;
      const holdSeconds = POST_HOLD_SECONDS / (speedRef.current === 2 ? 1.5 : 1);
      let looped = false;

      if (clockRef.current < maxMinutes) {
        clockRef.current = Math.min(
          maxMinutes,
          clockRef.current + (dt / travelSeconds) * maxMinutes,
        );
        holdRef.current = 0;
      } else {
        holdRef.current += dt;
        if (holdRef.current >= holdSeconds) {
          clockRef.current = 0;
          holdRef.current = 0;
          allArrivedRef.current = false;
          looped = true;
        }
      }

      if (looped && sdkState === "ready" && !userInteractedRef.current && orbit3DRef.current && !reducedMotionRef.current) {
        fitSmart(false);
      }

      const postRatio = holdRef.current > 0 ? Math.min(1, holdRef.current / (holdSeconds * 0.82)) : 0;
      const arrived =
        sdkState === "ready"
          ? applyFrame(clockRef.current, postRatio, looped, ts)
          : preparedTracks.filter(
              (t) =>
                sampleTrackAtClock(t, maxMinutes, clockRef.current, syncModeRef.current, false)
                  .arrived,
            ).length;

      // Gentle 3D camera orbit during trajectory playback (auto-yields on user interaction)
      if (
        sdkState === "ready" &&
        is3DRef.current &&
        orbit3DRef.current &&
        !userInteractedRef.current &&
        mapRef.current &&
        holdRef.current === 0 &&
        ts >= programmaticCameraUntilRef.current
      ) {
        orbitPhaseRef.current += dt * 0.24;
        try {
          mapRef.current.setRotation(-6 + Math.sin(orbitPhaseRef.current) * 12, true);
        } catch {
          // Guard AMap WebGL rotation errors
        }
      }

      if (ts - lastUiSync >= 65 || clockRef.current === 0 || clockRef.current >= maxMinutes) {
        lastUiSync = ts;
        setDisplayClock(clockRef.current);
        setArrivedCount(arrived);
      }

      if (isPlayingRef.current && activeRef.current) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [active, isPlaying, preparedTracks, maxMinutes, layers.routes, sdkState, applyFrame, fitSmart]);

  // Re-apply frame immediately when switching sync mode or pausing/resuming
  useEffect(() => {
    if (!preparedTracks.length || !layers.routes) return;
    if (sdkState === "ready") {
      const arrived = applyFrame(clockRef.current, holdRef.current > 0 ? 1 : 0, true);
      setArrivedCount(arrived);
    }
  }, [syncMode, isPlaying, preparedTracks.length, layers.routes, sdkState, applyFrame]);

  // Bidirectional hover spotlight on routes, travelers & comet canvas
  useEffect(() => {
    for (const h of animRoutesRef.current) {
      const active = h.track.id === hovered;
      const dim = hovered !== null && !active;
      h.baseLine.setOptions({
        strokeWeight: active ? 4.4 : Math.max(2.4, h.profile.coreWidth * 0.65),
        strokeOpacity: dim ? 0.08 : active ? 0.44 : darkMap ? 0.22 : 0.19,
      });
      h.activeLine.setOptions({
        strokeWeight: active ? 4.8 : Math.max(2.2, h.profile.coreWidth * 0.65),
        zIndex: active ? 58 : 46,
        strokeOpacity: dim ? 0.12 : active ? 0.62 : darkMap ? 0.34 : 0.32,
      });
      h.activeGlow.setOptions({
        strokeWeight: active ? Math.max(8, h.profile.glowWidth * 0.72) : Math.max(5.5, h.profile.glowWidth * 0.55),
        zIndex: active ? 56 : 42,
        strokeOpacity: dim ? 0.05 : active ? 0.26 : darkMap ? 0.14 : 0.12,
      });
      h.rootEl.classList.toggle("hd-traveler--active", active);
      h.rootEl.classList.toggle("hd-traveler--dim", dim);
    }
    syncLabelLod(holdRef.current > 0);
    runLabelCollisions(true);
    scheduleCometRedraw();
  }, [hovered, selectedHub, layers, sdkState, members, result, darkMap, syncLabelLod, runLabelCollisions, scheduleCometRedraw]);

  const handleTogglePlay = () => {
    if (!preparedTracks.length) return;
    if (!isPlaying && clockRef.current >= maxMinutes) {
      clockRef.current = 0;
      holdRef.current = 0;
      allArrivedRef.current = false;
      setDisplayClock(0);
      if (sdkState === "ready") {
        setArrivedCount(applyFrame(0, 0, true));
      }
    }
    setIsPlaying((v) => !v);
  };

  const handleReplay = () => {
    if (!preparedTracks.length) return;
    userInteractedRef.current = false;
    allArrivedRef.current = false;
    clockRef.current = 0;
    holdRef.current = 0;
    setDisplayClock(0);
    if (sdkState === "ready") {
      fitSmart(false);
      setArrivedCount(applyFrame(0, 0, true));
    }
    setIsPlaying(true);
  };

  const handleScrub = (nextClock: number) => {
    setIsPlaying(false);
    clockRef.current = nextClock;
    holdRef.current = nextClock >= maxMinutes ? 1 : 0;
    allArrivedRef.current = nextClock >= maxMinutes;
    setDisplayClock(nextClock);
    if (sdkState === "ready") {
      setArrivedCount(applyFrame(nextClock, nextClock >= maxMinutes ? 1 : 0, true));
    } else {
      setArrivedCount(
        preparedTracks.filter(
          (t) => sampleTrackAtClock(t, maxMinutes, nextClock, syncMode, false).arrived,
        ).length,
      );
    }
  };

  const officialAvailable = Boolean(result?.qianyuIsochrones?.individual?.length);
  const showPlaybackHud = Boolean(selectedHub && preparedTracks.length > 0 && layers.routes);

  // Listen to JudgeTour mapLayer actions (display-only, never triggers paid API calls)
  useEffect(() => {
    const onTourAction = (ev: Event) => {
      const action = (ev as CustomEvent<TourAction>).detail;
      if (!action || action.kind !== "mapLayer") return;
      if (action.layer === "midpoint") {
        setShowMidpoint(true);
      } else if (action.layer === "trajectory") {
        setLayers((prev) => ({ ...prev, routes: true }));
        if (!reducedMotionRef.current && preparedTracks.length > 0 && !isPlayingRef.current) {
          allArrivedRef.current = false;
          clockRef.current = 0;
          holdRef.current = 0;
          setDisplayClock(0);
          setIsPlaying(true);
        }
      } else if (action.layer === "qianyuIso") {
        setLayers((prev) => ({ ...prev, isochrones: true, intersection: true }));
        setPreferOfficialIso(true);
      }
    };
    window.addEventListener(TOUR_EVENT, onTourAction);
    return () => window.removeEventListener(TOUR_EVENT, onTourAction);
  }, [preparedTracks.length]);

  return (
    <div
      className={`hd-map-root relative isolate z-0 h-full w-full overflow-hidden ${!active ? "hd-map-frozen" : ""}`}
      data-map-theme={darkMap ? "dark" : "light"}
    >
      {/* Real Amap JS API 2.0 WebGL Mount */}
      <div
        ref={containerRef}
        className={`h-full w-full ${pickModeLabel ? "cursor-crosshair" : ""}`}
      />

      {/* 60fps Luminous Comet Trail Canvas (above map tiles/rails, below HUD & popups) */}
      {sdkState === "ready" && (
        <canvas
          ref={cometCanvasRef}
          className="amap-comet-layer"
          aria-hidden="true"
        />
      )}

      {/* One-Shot Per-Member Arrival Ripples & All-Converged Golden Burst Layer */}
      {sdkState === "ready" && (
        <div
          ref={rippleLayerRef}
          className="amap-ripple-layer"
          aria-hidden="true"
        />
      )}

      {/* Interactive Vector Fallback Canvas if JS SDK is loading or offline */}
      {sdkState !== "ready" && (
        <FallbackSpatialSvg
          loading={sdkState === "loading"}
          error={sdkError}
          darkMap={darkMap}
          members={members}
          memberColorMap={memberColorMap}
          result={result}
          selectedHub={selectedHub}
          comparison={showMidpoint ? midpointComparison : null}
          preparedTracks={preparedTracks}
          maxMinutes={maxMinutes}
          clockMinutes={displayClock}
          syncMode={syncMode}
          onSelectHub={onSelectHub}
          pickActive={Boolean(pickModeLabel)}
          onPickCoord={onPickCoord}
        />
      )}

      {/* Map Pick Anchor Floating Banner */}
      {pickModeLabel && (
        <div className="hd-map-hud pointer-events-auto absolute top-2 left-1/2 z-30 flex w-max max-w-[96%] -translate-x-1/2 items-center gap-2 rounded-full px-2 py-1 text-[11px] font-medium sm:top-4 sm:gap-3 sm:px-4 sm:py-2 sm:text-xs">
          <Crosshair className="h-4 w-4 animate-pulse" style={{ color: "var(--map-hud-accent)" }} />
          <span>为「{pickModeLabel}」点选出发位置<span className="hidden sm:inline">，将自动模糊到 500 米范围</span></span>
          <button
            type="button"
            onClick={onCancelPick}
            className="hd-map-hud-chip rounded-full px-2.5 py-0.5 text-[11px]"
          >
            退出点选
          </button>
        </div>
      )}

      {/* Recomputing Status Pill on Map when old result is visible */}
      {computing && selectedHub && !pickModeLabel && (
        <div className="hd-map-hud pointer-events-none absolute top-13 left-1/2 z-30 flex w-max max-w-[92%] -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1 text-[11px] font-semibold sm:top-3">
          <span className="h-2 w-2 animate-ping rounded-full bg-teal-400" />
          <span style={{ color: "var(--map-hud-accent)" }}>
            正在重新计算… {computeProgress?.percent ?? 10}%
          </span>
          <span className="hidden opacity-80 sm:inline">
            （{computeProgress?.message ?? "核对最新路线"}）
          </span>
        </div>
      )}

      {/* Top Map Controls Bar (refined glassmorphic floating HUD) */}
      <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex flex-col gap-1.5 sm:inset-x-3.5 sm:top-3">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 whitespace-nowrap sm:gap-1.5">
          <div className="hd-map-pill hidden items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] sm:flex">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: mode === "heju" ? "var(--map-accent)" : "var(--map-gold)" }}
            />
            <span className="font-semibold tracking-tight">
              {mode === "heju" ? "合聚 · 多人见面" : "合栖 · 双人选片区"}
            </span>
          </div>

          {officialAvailable && (
            <button
              type="button"
              data-tour={TOUR_ANCHORS.qianyuIso}
              onClick={() => setPreferOfficialIso((v) => !v)}
              aria-pressed={preferOfficialIso}
              className={`hd-map-btn flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-semibold sm:px-2.5 ${
                preferOfficialIso ? "hd-map-btn--active" : ""
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>{preferOfficialIso ? <>千舆<span className="hidden sm:inline">可达</span>等时圈</> : "500 米采样可达面"}</span>
            </button>
          )}

          {midpointComparison && (
            <button
              type="button"
              data-tour={TOUR_ANCHORS.mapMidpoint}
              onClick={() => setShowMidpoint((v) => !v)}
              aria-pressed={showMidpoint}
              title="对比直线中点与合点 AI 真实路网推荐地点的偏离距离"
              className={`flex items-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-semibold shadow-sm backdrop-blur-md transition sm:px-2.5 ${
                showMidpoint
                  ? "border-rose-500/80 bg-rose-600/92 text-white hover:bg-rose-600"
                  : "hd-map-btn"
              }`}
            >
              <GitCompare className="h-3 w-3" />
              <span>
                {showMidpoint
                  ? `直线中点偏离 ${(midpointComparison.offsetMeters / 1000).toFixed(1)} 公里`
                  : "对比直线中点"}
              </span>
            </button>
          )}
        </div>

        {/* Row 2: Right-Aligned Map View & Layer Controls */}
        <div className="pointer-events-auto flex items-center justify-end gap-1 whitespace-nowrap">
        {sdkState === "ready" && (
          <>
            <button
              type="button"
              onClick={() => setIs3D((v) => !v)}
              title="切换 2D / 3D 城市楼宇视角"
              className={`hd-map-btn flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-semibold sm:px-2.5 ${
                is3D ? "hd-map-btn--active" : ""
              }`}
            >
              <Box className="h-3 w-3" />
              <span>{is3D ? "3D" : "2D"}<span className="hidden sm:inline">{is3D ? " WebGL" : " 平面"}</span></span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMap((v) => !v)}
              title="一键切换浅色纸图 / 暗夜立体主题"
              className={`hd-map-btn flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium sm:px-2.5 ${
                darkMap ? "hd-map-btn--gold" : ""
              }`}
            >
              {darkMap ? <Sun className="h-3 w-3" /> : <Moon className="h-3 w-3" />}
              <span className="sm:hidden">主题</span><span className="hidden sm:inline">{darkMap ? "浅色纸图" : "暗夜立体"}</span>
            </button>

            <button
              type="button"
              onClick={fitAll}
              title="全览所有外围等时圈与路线范围"
              className="hd-map-btn flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium sm:px-2.5"
            >
              <Maximize2 className="h-3 w-3" />
              <span>全览<span className="hidden sm:inline">等时圈</span></span>
            </button>
          </>
        )}

        <div className="relative">
          <button
            type="button"
            data-testid="map-layer-menu-btn"
            aria-expanded={showLayerMenu}
            onClick={() => setShowLayerMenu((v) => !v)}
            className="hd-map-btn flex min-h-[40px] items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium sm:min-h-0 sm:px-2.5"
          >
            <Layers className="h-3 w-3" style={{ color: "var(--map-accent)" }} />
            <span>图层</span>
            {showTraffic && (
              <span
                aria-label="已开启实时路况"
                className="h-1.5 w-1.5 rounded-full bg-amber-400"
              />
            )}
          </button>

          {showLayerMenu && (
            <div className="hd-map-popover absolute right-0 mt-2 w-52 rounded-2xl p-3 text-xs">
              <div className="mb-2 flex items-center justify-between font-semibold">
                <span>空间分析图层</span>
                <Eye className="h-3.5 w-3.5" style={{ color: "var(--map-text-muted)" }} />
              </div>
              {(
                [
                  ["anchors", "出发地（模糊到 500 米）"],
                  ["isochrones", "每人可达范围"],
                  ["intersection", "大家都能到的重叠区"],
                  ["routes", "各人真实路线"],
                  ["itinerary", "顺路步行路线"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="hd-map-popover-row flex min-h-[36px] cursor-pointer items-center justify-between rounded-lg px-1.5 py-1.5"
                >
                  <span style={{ color: "var(--map-text-secondary)" }}>{label}</span>
                  <input
                    type="checkbox"
                    checked={layers[key]}
                    onChange={(e) =>
                      setLayers((prev) => ({ ...prev, [key]: e.target.checked }))
                    }
                    className="h-4 w-4 accent-teal-500"
                  />
                </label>
              ))}
              <div className="my-1.5 border-t border-white/10" />
              <label className="hd-map-popover-row flex min-h-[36px] cursor-pointer items-center justify-between rounded-lg px-1.5 py-1.5">
                <span style={{ color: "var(--map-text-primary)" }}>实时路况</span>
                <input
                  type="checkbox"
                  data-testid="toggle-traffic-layer"
                  checked={showTraffic}
                  onChange={(e) => setShowTraffic(e.target.checked)}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
            </div>
          )}
        </div>
        </div>
      </div>

      {/* Bottom Dock: 3D Trajectory Playback HUD + Legend Bar (clears AMap copyright watermark on both mobile & desktop) */}
      <div className="pointer-events-none absolute right-2 bottom-7 left-2 z-20 flex flex-col gap-1 sm:right-3.5 sm:bottom-7 sm:left-3.5 sm:gap-1.5">
        {showPlaybackHud && (
          <div
            data-tour={TOUR_ANCHORS.trajectory}
            aria-label="3D 轨迹动画演示控制栏"
            className="hd-map-hud pointer-events-auto flex flex-col gap-1 rounded-xl px-2 py-1 text-[11px] sm:gap-1.5 sm:rounded-2xl sm:px-3 sm:py-2 sm:text-xs"
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-teal-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 transition hover:bg-teal-300"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{isPlaying ? "暂停推演" : "轨迹演示"}</span>
              </button>

              <button
                type="button"
                onClick={handleReplay}
                title="从 0 分钟重新播放多人汇合轨迹"
                aria-label="重播轨迹演示"
                className="hd-map-hud-chip inline-flex shrink-0 items-center justify-center rounded-xl p-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>

              <input
                type="range"
                aria-label="轨迹演示时间轴"
                min={0}
                max={maxMinutes}
                step={0.1}
                value={Math.min(maxMinutes, displayClock)}
                onChange={(e) => handleScrub(Number(e.target.value))}
                className="h-1.5 min-w-0 flex-1 cursor-pointer accent-teal-400"
              />

              <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums" style={{ color: "var(--map-hud-accent)" }}>
                {Math.min(Math.round(displayClock), Math.round(maxMinutes))}/{Math.round(maxMinutes)} 分钟
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {arrivedCount}/{preparedTracks.length} 已汇合
                <span className="hidden sm:inline">{arrivedCount === preparedTracks.length ? " · 全员到达" : " · 按真实路线时速回放"}</span>
              </span>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSyncMode((m) => (m === "realtime" ? "sync" : "realtime"))}
                  title={
                    syncMode === "realtime"
                      ? "当前：按真实行程分钟同步出发（先到先达）"
                      : "当前：所有成员按比例齐头并进同时抵达"
                  }
                  className="hd-map-hud-chip rounded-lg px-2 py-0.5 text-[11px] font-medium"
                >
                  {syncMode === "realtime" ? "真实时速" : "同步汇合"}
                </button>

                <button
                  type="button"
                  onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))}
                  title="切换轨迹播放倍速"
                  className="hd-map-hud-chip rounded-lg px-2 py-0.5 font-mono text-[11px] font-semibold"
                  style={{ color: "var(--map-hud-gold)" }}
                >
                  {speed}x
                </button>

                {sdkState === "ready" && is3D && (
                  <button
                    type="button"
                    onClick={() => {
                      setOrbit3D((v) => {
                        const next = !v;
                        if (next) userInteractedRef.current = false;
                        return next;
                      });
                    }}
                    title="播放时 3D 镜头叙事与缓慢环绕，拖拽地图自动让权"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition ${
                      orbit3D
                        ? "border-teal-400/50 bg-teal-500/20 text-teal-200"
                        : "hd-map-hud-chip opacity-80"
                    }`}
                  >
                    <Orbit className="h-3 w-3" />
                    <span>3D 巡航</span>
                  </button>
                )}
              </div>
            </div>

            {/* Synchronized Per-Member Live Progress Strip */}
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 border-t border-white/10 pt-1 sm:grid-cols-4 sm:gap-1.5 sm:pt-1.5">
              {preparedTracks.slice(0, 4).map((t) => {
                const st = sampleTrackAtClock(t, maxMinutes, displayClock, syncMode, false);
                const pct = Math.round(st.progress * 100);
                return (
                  <div
                    key={t.id}
                    onMouseEnter={() => onHover(t.id)}
                    onMouseLeave={() => onHover(null)}
                    className={`grid cursor-pointer grid-cols-[auto_minmax(16px,1fr)_auto] items-center gap-x-1.5 rounded-lg px-1 py-0.5 transition sm:block sm:px-2 sm:py-1 ${
                      hovered === t.id ? "bg-white/18 ring-1 ring-teal-400/70" : "bg-white/6 hover:bg-white/12"
                    }`}
                  >
                    <div className="contents items-center justify-between gap-1 text-[10px] sm:flex">
                      <span className="col-start-1 row-start-1 max-w-[3.5rem] truncate font-bold text-slate-100" title={`${t.shortLabel} · ${t.label}`}>
                        {t.label}
                      </span>
                      <span className={`col-start-3 row-start-1 shrink-0 ${st.arrived ? "font-semibold text-emerald-300" : "font-mono text-slate-300"}`}>
                        {st.arrived ? `✓ ${Math.round(t.rawMinutes)}分` : `${Math.min(Math.round(st.elapsedMinutes), Math.round(t.rawMinutes))}/${Math.round(t.rawMinutes)}分`}
                      </span>
                    </div>
                    <div className="col-start-2 row-start-1 h-1 w-full overflow-hidden rounded-full bg-white/15 sm:mt-1">
                      <div
                        className="h-full rounded-full transition-[width] duration-75"
                        style={{ width: `${pct}%`, backgroundColor: st.arrived ? "#34D399" : t.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {showTraffic && (
          <div
            data-testid="traffic-layer-note-mobile"
            className="hd-map-pill pointer-events-auto flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] sm:hidden"
            style={{ color: "var(--map-text-primary)" }}
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
            <span>高德实时路况 · 仅供参考，排序按路线接口返回的分钟</span>
          </div>
        )}

        <div className="hidden flex-wrap items-center justify-between gap-2 sm:flex">
          <div className="flex flex-wrap items-center gap-2">
            <div className="hd-map-pill pointer-events-auto flex flex-wrap items-center gap-3 rounded-xl px-3 py-1.5 text-[11px]" style={{ color: "var(--map-text-secondary)" }}>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border border-dashed border-teal-400 bg-teal-400/20" />
                出发地（模糊到 500 米）
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-emerald-400 bg-emerald-400/35" />
                大家都能按时到的区域
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-indigo-400" />
                驾车 / 公交路线
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-amber-400" />
                骑行 / 步行路线
              </span>
            </div>

            {showTraffic && (
              <div
                data-testid="traffic-layer-note"
                className="hd-map-pill pointer-events-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-medium"
                style={{ color: "var(--map-text-primary)" }}
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
                <span>高德实时路况 · 仅供参考，排序按路线接口返回的分钟</span>
              </div>
            )}
          </div>

          {selectedHub && (
            <div className="hd-map-hud pointer-events-auto flex min-w-0 max-w-full flex-wrap items-center gap-2 rounded-lg px-3 py-1.5 text-[11px]">
              <Compass className="h-3.5 w-3.5" style={{ color: "var(--map-hud-gold)" }} />
              <span>
                <strong>{result?.audit?.original?.candidateId===selectedHub.candidateId?'原店':'当前方案'} · {selectedHub.center.name}</strong>
              </span>
              <span className="opacity-40">|</span>
              <span className="font-semibold" style={{ color: "var(--map-hud-accent)" }}>
                最远 {selectedHub.maxRawMinutes.toFixed(0)} 分钟 · 快慢差{" "}
                {selectedHub.rawRangeMinutes.toFixed(0)} 分钟
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function FallbackSpatialSvg({
  loading,
  error,
  darkMap,
  members,
  memberColorMap,
  result,
  selectedHub,
  comparison,
  preparedTracks,
  maxMinutes,
  clockMinutes,
  syncMode,
  onSelectHub,
  pickActive,
  onPickCoord,
}: {
  loading: boolean;
  error: string | null;
  darkMap: boolean;
  members: Member[];
  memberColorMap: Map<string, string>;
  result: SpatialComputeResult | null;
  selectedHub: Hub | null;
  comparison: MidpointComparison | null;
  preparedTracks: PreparedTrack[];
  maxMinutes: number;
  clockMinutes: number;
  syncMode: PlaybackSyncMode;
  onSelectHub: (id: string) => void;
  pickActive: boolean;
  onPickCoord: (c: Coord) => void;
}) {
  const memberCoords = members
    .map((m) => m.anchor?.coord)
    .filter((c): c is Coord => Boolean(c));
  const hubCoords = (result?.candidates ?? []).slice(0, 3).map((c) => c.center.coord);
  const smartBox = computeSmartViewport(memberCoords, hubCoords, 0.14);

  let minLon = 116.3;
  let maxLon = 116.5;
  let minLat = 39.85;
  let maxLat = 40.02;

  if (smartBox) {
    minLon = smartBox.minLon;
    maxLon = smartBox.maxLon;
    minLat = smartBox.minLat;
    maxLat = smartBox.maxLat;
  } else {
    const coords: Array<{ lon: number; lat: number }> = [...memberCoords, ...hubCoords];
    selectedHub?.members.forEach((leg) =>
      leg.route.polyline?.forEach(([lon, lat]) => coords.push({ lon, lat })),
    );
    if (coords.length) {
      minLon = Math.min(...coords.map((c) => c.lon)) - 0.02;
      maxLon = Math.max(...coords.map((c) => c.lon)) + 0.02;
      minLat = Math.min(...coords.map((c) => c.lat)) - 0.02;
      maxLat = Math.max(...coords.map((c) => c.lat)) + 0.02;
    }
  }

  const project = (lon: number, lat: number) => {
    const x = ((lon - minLon) / Math.max(0.001, maxLon - minLon)) * 800;
    const y = (1 - (lat - minLat) / Math.max(0.001, maxLat - minLat)) * 600;
    return [x, y] as const;
  };
  const midPoint = comparison && project(comparison.midpoint.lon, comparison.midpoint.lat);
  const hubPoint = selectedHub && project(selectedHub.center.coord.lon, selectedHub.center.coord.lat);

  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center"
      style={{ backgroundColor: "var(--map-fallback-bg)" }}
    >
      <svg
        viewBox="0 0 800 600"
        className={`h-full w-full ${pickActive ? "cursor-crosshair" : ""}`}
        onClick={(e) => {
          if (!pickActive) return;
          const matrix = e.currentTarget.getScreenCTM();
          if (!matrix) return;
          const local = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
          const rx = local.x / 800;
          const ry = local.y / 600;
          if (rx < 0 || ry < 0 || rx > 1 || ry > 1) return;
          onPickCoord({
            lon: Number((minLon + rx * (maxLon - minLon)).toFixed(6)),
            lat: Number((maxLat - ry * (maxLat - minLat)).toFixed(6)),
            crs: "GCJ-02",
            source: "amap-js",
          });
        }}
      >
        <defs>
          <pattern id="hd-grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path
              d="M 40 0 L 0 0 0 40"
              fill="none"
              stroke={darkMap ? "rgba(97,235,196,0.08)" : "rgba(15,23,42,0.06)"}
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="800" height="600" fill="url(#hd-grid)" />

        {comparison && midPoint && hubPoint && (
          <g stroke={darkMap ? "#FB7185" : "#BE123C"}>
            <line x1={midPoint[0]} y1={midPoint[1]} x2={hubPoint[0]} y2={hubPoint[1]} strokeWidth="2.5" strokeDasharray="5 4" />
            <circle cx={midPoint[0]} cy={midPoint[1]} r="4" fill={darkMap ? "#FFE4E6" : "#FFFFFF"} strokeWidth="2">
              <title>直线中点偏离 {(comparison.offsetMeters / 1000).toFixed(1)} 公里</title>
            </circle>
          </g>
        )}

        {preparedTracks.map((track) => {
          const fullPts = track.points.map(([lon, lat]) => project(lon, lat).join(",")).join(" ");
          const sample = sampleTrackAtClock(track, maxMinutes, clockMinutes, syncMode, true);
          const passedPts = sample.passedPath
            .map(([lon, lat]) => project(lon, lat).join(","))
            .join(" ");
          const [tx, ty] = project(sample.position[0], sample.position[1]);
          return (
            <g key={track.id}>
              <polyline
                points={fullPts}
                fill="none"
                stroke={track.color}
                strokeOpacity="0.22"
                strokeWidth="3"
                strokeLinecap="round"
              />
              {sample.passedPath.length >= 2 && (
                <polyline
                  points={passedPts}
                  fill="none"
                  stroke={track.color}
                  strokeWidth="4.2"
                  strokeLinecap="round"
                  className="hd-svg-trail"
                />
              )}
              <circle
                cx={tx}
                cy={ty}
                r="7"
                fill={track.color}
                stroke={darkMap ? "#F5C65C" : "#FFFFFF"}
                strokeWidth="2.2"
              />
            </g>
          );
        })}

        {members.map((m, idx) => {
          if (!m.anchor?.coord) return null;
          const [x, y] = project(m.anchor.coord.lon, m.anchor.coord.lat);
          const color = memberColorMap.get(m.memberId) ?? (darkMap ? "#2DD4BF" : "#0D9488");
          return (
            <g key={m.memberId}>
              <circle
                cx={x}
                cy={y}
                r="22"
                fill={color}
                fillOpacity="0.14"
                stroke={color}
                strokeDasharray="4 3"
              />
              <circle cx={x} cy={y} r="7" fill={color} stroke="#ffffff" strokeWidth="2" />
              <text
                x={x + 12}
                y={y + 4}
                fontSize="12"
                fontWeight="600"
                fill={darkMap ? "#ECFFF9" : "#0F172A"}
              >
                M{idx + 1}
                <title>{m.displayName}</title>
              </text>
            </g>
          );
        })}

        {result?.candidates.map((hub) => {
          const [x, y] = project(hub.center.coord.lon, hub.center.coord.lat);
          const active = hub.candidateId === selectedHub?.candidateId;
          const original=hub.candidateId===result.audit?.original?.candidateId;
          if(result.audit?.fullComparison&&!active&&!original)return null;
          return (
            <g
              key={hub.candidateId}
              className="cursor-pointer"
              onClick={(ev) => {
                ev.stopPropagation();
                onSelectHub(hub.candidateId);
              }}
            >
              <circle
                cx={x}
                cy={y}
                r={active ? 13 : 9}
                fill={active ? (darkMap ? "#0F4C4C" : "#0D9488") : darkMap ? "#071118" : "#FFFFFF"}
                stroke={active ? (darkMap ? "#F5C65C" : "#0D9488") : darkMap ? "#61EBC4" : "#0D9488"}
                strokeWidth="3"
              />
              <text
                x={x + 15}
                y={y + 4}
                fontSize="12"
                fontWeight="700"
                fill={darkMap ? "#FDE68A" : "#0F766E"}
              >
                {original?'原店':active?'当前':`TOP ${hub.rank}`}
                <title>{hub.center.name}</title>
              </text>
            </g>
          );
        })}
      </svg>

      <div className="hd-map-pill pointer-events-none absolute bottom-14 rounded-full px-4 py-1.5 text-xs">
        {loading ? "正在加载高德 JS API 2.0 WebGL 引擎…" : error ?? "矢量空间沙盘"}
      </div>
    </div>
  );
}
