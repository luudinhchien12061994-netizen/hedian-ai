import * as T from "three";

/** 四个出发地锚点（对外结构保持不变：label / x / z / color） */
export const anchors = [
  { label: "望京 · 公交", x: 8, z: -6, color: 0x55ffe1 },
  { label: "西二旗 · 驾车", x: -10, z: -7, color: 0x939dff },
  { label: "国贸 · 公交", x: 10, z: 6, color: 0xff7396 },
  { label: "中关村 · 骑行", x: -9, z: 7, color: 0xffbb65 },
];

/** 公平会合点（路网枢纽，React 侧用它做标签投影） */
export const hub = new T.Vector3(1.1, 0.4, 2.7);

const TAU = Math.PI * 2;
const G = 0.06; // 地面高度
const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
const riverZ = (x: number) => Math.sin(x * 0.13) * 1.8 - 0.5;
const BRIDGE_X = -3; // 斜拉桥中轴（水面倒影 shader 与桥体共用）

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const VERT = `varying vec2 st; varying vec3 pos;
void main(){ st = uv; pos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** 通用加色流光材质：fragment 里可用 time / ink / st / pos / cameraPosition 与自定义 float uniform。 */
function shaderMaterial(
  fragment: string,
  color: number,
  extra: Record<string, number> = {},
  opts: Partial<T.ShaderMaterialParameters> = {},
) {
  const uniforms: Record<string, { value: number | T.Color }> = {
    time: { value: 0 },
    ink: { value: new T.Color(color) },
  };
  const decl: string[] = [];
  for (const key of Object.keys(extra)) {
    uniforms[key] = { value: extra[key] };
    decl.push(`uniform float ${key};`);
  }
  return new T.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: `uniform float time; uniform vec3 ink; varying vec2 st; varying vec3 pos; ${decl.join(" ")} void main(){ ${fragment} }`,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    ...opts,
  });
}

function basic(color: number, gain = 1) {
  return new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(gain) });
}

/** 圆角光点精灵：车流与浮尘共用，避免默认方块点。 */
function radialSprite() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.3, "rgba(255,255,255,0.5)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

type FacadeStyle = "glass" | "stone" | "retail";

/** 程序化幕墙贴图：512×1024 漫反射 + 独立自发光图，做出幕墙肋条 / 错落办公灯层 / 底商暖光橱窗。 */
function facadeMaterial(style: FacadeStyle, random: () => number) {
  const W = style === "retail" ? 256 : 512;
  const H = style === "retail" ? 512 : 1024;
  const albedo = document.createElement("canvas");
  albedo.width = W;
  albedo.height = H;
  const a = albedo.getContext("2d")!;
  const glow = document.createElement("canvas");
  glow.width = W;
  glow.height = H;
  const g = glow.getContext("2d")!;

  a.fillStyle = style === "stone" ? "#141b21" : style === "retail" ? "#151d24" : "#0c1822";
  a.fillRect(0, 0, W, H);
  g.fillStyle = "#000000";
  g.fillRect(0, 0, W, H);

  const floorH = style === "retail" ? 44 : 32;
  const colW = style === "stone" ? 34 : 24;
  const shopH = style === "retail" ? 72 : 86;

  // 竖向环境渐变，避免整片平板感
  const depth = a.createLinearGradient(0, H, 0, 0);
  depth.addColorStop(0, "rgba(0,0,0,0.52)");
  depth.addColorStop(0.55, "rgba(255,255,255,0.02)");
  depth.addColorStop(1, "rgba(126,206,236,0.08)");
  a.fillStyle = depth;
  a.fillRect(0, 0, W, H);

  // 窗格：暖光办公室 / 冷光办公层 / 暗玻璃 / 深色藻井
  for (let y = H - shopH - floorH; y > 0; y -= floorH) {
    const officeFloor = random() > 0.87;
    for (let x = 4; x < W - 4; x += colW) {
      const n = random();
      const cw = colW - 6;
      const ch = floorH - 12;
      let color = "#101f2a";
      if (n > 0.945) color = "#ffd3a4";
      else if (n > 0.845) color = "#a7e4ff";
      else if (n > 0.62) color = "#2d4756";
      a.fillStyle = color;
      a.fillRect(x + 3, y + 6, cw, ch);
      if (n > 0.845) {
        g.fillStyle = n > 0.945 ? "#ffcf9f" : "#9fdcf7";
        g.globalAlpha = n > 0.945 ? 0.95 : 0.72;
        g.fillRect(x + 3, y + 6, cw, ch);
        g.globalAlpha = 1;
      }
      // 窗框高光
      a.fillStyle = "rgba(140,205,230,0.055)";
      a.fillRect(x + 3, y + 6, cw, 1);
    }
    // 楼板线
    a.fillStyle = "#1b3340";
    a.fillRect(0, y + floorH - 5, W, 4);
    a.fillStyle = "#2c5263";
    a.fillRect(0, y + floorH - 6, W, 1);
    if (officeFloor) {
      g.fillStyle = "#5fb4d6";
      g.globalAlpha = 0.16;
      g.fillRect(0, y + 8, W, floorH - 16);
      g.globalAlpha = 1;
    }
  }

  // 竖向幕墙肋条
  a.fillStyle = "rgba(9,22,30,0.86)";
  for (let x = 0; x < W; x += colW) a.fillRect(x, 0, 2, H - shopH);
  a.fillStyle = "rgba(126,196,222,0.11)";
  for (let x = 0; x < W; x += colW) a.fillRect(x + 2, 0, 1, H - shopH);

  // 冠部亮带
  a.fillStyle = "rgba(150,215,235,0.13)";
  a.fillRect(0, 0, W, 9);
  g.fillStyle = "#3d7f96";
  g.globalAlpha = 0.22;
  g.fillRect(0, 0, W, 5);
  g.globalAlpha = 1;

  // 底商橱窗：暖金 + 冷蓝交替
  const shopY = H - shopH;
  a.fillStyle = "#1a222a";
  a.fillRect(0, shopY, W, shopH);
  for (let x = 0; x < W; x += 46) {
    const warm = random() > 0.34;
    a.fillStyle = warm ? "#f0a75f" : "#79c8e4";
    a.globalAlpha = 0.78;
    a.fillRect(x + 6, shopY + 16, 34, shopH - 32);
    a.globalAlpha = 1;
    g.fillStyle = warm ? "#ffb877" : "#8fdcf5";
    g.globalAlpha = 0.88;
    g.fillRect(x + 6, shopY + 16, 34, shopH - 32);
    g.globalAlpha = 1;
  }
  a.fillStyle = "#0b1218";
  a.fillRect(0, H - 6, W, 6);

  const mapTex = new T.CanvasTexture(albedo);
  mapTex.colorSpace = T.SRGBColorSpace;
  mapTex.anisotropy = 8;
  mapTex.wrapS = mapTex.wrapT = T.RepeatWrapping;
  const glowTex = new T.CanvasTexture(glow);
  glowTex.colorSpace = T.SRGBColorSpace;
  glowTex.anisotropy = 4;
  glowTex.wrapS = glowTex.wrapT = T.RepeatWrapping;

  const glassLike = style !== "stone";
  return new T.MeshStandardMaterial({
    map: mapTex,
    emissiveMap: glowTex,
    emissive: 0xffffff,
    emissiveIntensity: style === "glass" ? 0.92 : style === "retail" ? 0.8 : 0.66,
    metalness: glassLike ? 0.58 : 0.22,
    roughness: glassLike ? 0.27 : 0.66,
    envMapIntensity: glassLike ? 1.05 : 0.5,
  });
}

export function buildCity(scene: T.Scene) {
  const random = rng(106);
  const temp = new T.Vector3();
  const dot = radialSprite();

  const mesh = (geo: T.BufferGeometry, mat: T.Material, parent: T.Object3D = scene) => {
    const item = new T.Mesh(geo, mat);
    parent.add(item);
    return item;
  };
  const line = (points: T.Vector3[], mat: T.LineBasicMaterial, parent: T.Object3D = scene) => {
    const item = new T.Line(new T.BufferGeometry().setFromPoints(points), mat);
    parent.add(item);
    return item;
  };
  /** 任意两点之间的圆柱：用于桥墩、A 字塔柱、桅杆。 */
  const strut = (a: T.Vector3, b: T.Vector3, radius: number, mat: T.Material, parent: T.Object3D = scene) => {
    const dir = new T.Vector3().subVectors(b, a);
    const len = Math.max(0.001, dir.length());
    const item = mesh(new T.CylinderGeometry(radius, radius, len, 6, 1, false), mat, parent);
    item.position.copy(a).addScaledVector(dir, 0.5);
    item.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
    return item;
  };

  // ---------------------------------------------------------------- 天空与地面
  const skyMat = new T.ShaderMaterial({
    uniforms: {
      top: { value: new T.Color(0x03070c) },
      mid: { value: new T.Color(0x081722) },
      glowColor: { value: new T.Color(0x1b5d68) },
    },
    vertexShader: `varying vec3 vW;
void main(){ vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vW; uniform vec3 top; uniform vec3 mid; uniform vec3 glowColor;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 dir = normalize(vW);
  float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 col = mix(mid, top, pow(h, 0.62));
  float horizon = pow(max(0.0, 1.0 - abs(dir.y) * 3.6), 3.2);
  col += glowColor * horizon * 0.5;
  vec2 uv = dir.xz / max(0.16, abs(dir.y) + 0.38);
  float star = step(0.9976, hash(floor(uv * 210.0)));
  col += vec3(0.72, 0.9, 1.0) * star * smoothstep(0.06, 0.55, dir.y) * 0.6;
  gl_FragColor = vec4(col, 1.0);
}`,
    side: T.BackSide,
    depthWrite: false,
    fog: false,
  });
  const sky = mesh(new T.SphereGeometry(132, 32, 20), skyMat);
  sky.frustumCulled = false;

  const asphalt = new T.MeshStandardMaterial({ color: 0x111e26, roughness: 0.82, metalness: 0.1 });
  const ground = mesh(new T.BoxGeometry(1, 1, 1), asphalt);
  ground.scale.set(124, 0.2, 94);
  ground.position.y = -0.16;
  ground.receiveShadow = true;

  // 注意：自定义 shader 输出的是线性色，OutputPass 会再做 sRGB 转换，所以这里的 alpha 要非常克制
  const glowFloor = shaderMaterial(
    `float r = length(pos.xy) * 2.0;
float a = (1.0 - smoothstep(0.0, 1.0, r)) * 0.022 + (1.0 - smoothstep(0.0, 0.3, r)) * 0.018;
gl_FragColor = vec4(ink, a * (0.8 + 0.2 * sin(time * 0.5)));`,
    0x2fd6bd,
    {},
    { side: T.FrontSide },
  );
  const floorGlow = mesh(new T.PlaneGeometry(1, 1), glowFloor);
  floorGlow.rotation.x = -Math.PI / 2;
  floorGlow.scale.set(150, 120, 1);
  floorGlow.position.set(0, G + 0.005, 0);
  floorGlow.renderOrder = 1;

  // ---------------------------------------------------------------- 道路
  const lane = new T.LineBasicMaterial({ color: 0x3c5f68, transparent: true, opacity: 0.72 });
  const roads: T.LineCurve3[] = [];
  const road = (a: T.Vector3, b: T.Vector3) => {
    roads.push(new T.LineCurve3(a, b));
    line([a, b], lane);
  };
  for (let z = -22; z <= 22; z += 4) {
    if (Math.abs(z) < 4) continue;
    road(V(-38, 0.04, z), V(38, 0.04, z));
  }
  for (let x = -36; x <= 36; x += 4) {
    road(V(x, 0.04, -24), V(x, 0.04, riverZ(x) - 1.6));
    road(V(x, 0.04, riverZ(x) + 1.6), V(x, 0.04, 24));
  }
  line(Array.from({ length: 121 }, (_, i) => V(27 * Math.cos((i * TAU) / 120), 0.05, 18 * Math.sin((i * TAU) / 120))), lane);

  // ---------------------------------------------------------------- 河道（菲涅尔水面 + 滨水光带）
  const waters: number[] = [];
  const waterIdx: number[] = [];
  for (let i = 0; i <= 100; i++) {
    const x = -54 + i * 1.08;
    const z = riverZ(x);
    waters.push(x, 0.07, z - 1.55, x, 0.07, z + 1.55);
    if (i) waterIdx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  }
  const waterGeo = new T.BufferGeometry();
  waterGeo.setAttribute("position", new T.Float32BufferAttribute(waters, 3));
  waterGeo.setIndex(waterIdx);
  // 多频有机水纹（沿流向拉伸的分形噪声）+ 深夜青靛水体 + 岸线城市灯光倒影 + 斜拉桥灯带倒影
  const water = new T.ShaderMaterial({
    uniforms: { time: { value: 0 }, ink: { value: new T.Color(0x4fd2d0) } },
    vertexShader: VERT,
    fragmentShader: `uniform float time; uniform vec3 ink; varying vec2 st; varying vec3 pos;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float waves(vec2 p){
  vec2 q = vec2(p.x * 0.85, p.y * 2.1);
  float h = noise(q * 1.1 + vec2(time * 0.32, 0.0)) * 0.5;
  h += noise(q * 2.7 + vec2(-time * 0.21, time * 0.07) + 3.1) * 0.27;
  h += noise(q * 5.9 + vec2(time * 0.55, -time * 0.12) + 7.7) * 0.15;
  h += noise(q * 12.3 + vec2(-time * 0.38, time * 0.29) + 1.9) * 0.08;
  return h;
}
void main(){
  vec2 p = pos.xz; // 水面网格为单位变换，pos 即世界坐标
  float h = waves(p);
  float hx = waves(p + vec2(0.04, 0.0)) - h;
  float hz = waves(p + vec2(0.0, 0.04)) - h;
  vec3 nrm = normalize(vec3(-hx * 9.0, 1.0, -hz * 9.0));
  vec3 viewDir = normalize(cameraPosition - pos);
  float fres = pow(1.0 - max(0.0, dot(nrm, viewDir)), 4.0);
  float center = sin(p.x * 0.13) * 1.8 - 0.5;
  float e = clamp(abs(p.y - center) / 1.55, 0.0, 1.0);
  vec3 deep = vec3(0.003, 0.011, 0.03);
  vec3 teal = vec3(0.006, 0.038, 0.052);
  vec3 col = mix(deep, teal, smoothstep(0.0, 1.0, e) * 0.55 + h * 0.35);
  col += vec3(0.035, 0.1, 0.15) * fres * 0.6;
  vec3 r = reflect(-viewDir, nrm);
  float spec = pow(max(0.0, dot(r, normalize(vec3(-0.4, 0.55, -0.73)))), 90.0);
  col += vec3(0.6, 0.85, 1.0) * spec * 0.3;
  // 岸线城市灯光倒影：暖金 / 冰蓝竖向碎光，只在近岸出现
  float cell = floor(p.x * 1.35);
  float side = step(center, p.y);
  float hc = hash(vec2(cell, side * 17.0));
  float lx = fract(p.x * 1.35) - 0.5 + (h - 0.5) * 0.35;
  float streak = exp(-lx * lx * 46.0) * step(0.42, hc);
  float flick = 0.55 + 0.45 * sin(p.y * 15.0 + h * 11.0 - time * 1.7 + hc * 6.28);
  vec3 cityTint = mix(vec3(1.0, 0.6, 0.26), vec3(0.32, 0.82, 1.0), step(0.7, hash(vec2(cell + 3.0, side))));
  col += cityTint * streak * flick * smoothstep(0.35, 1.0, e) * 0.16;
  // 斜拉桥琥珀 / 青色灯带倒影
  vec2 b = p - vec2(${BRIDGE_X.toFixed(2)}, ${riverZ(BRIDGE_X).toFixed(3)});
  float bx = abs(b.x + (h - 0.5) * 0.16);
  float d1 = (bx - 0.62) / 0.06;
  float d2 = (bx - 0.36) / 0.05;
  float band = exp(-d1 * d1) + exp(-d2 * d2) * 0.45;
  float broken = smoothstep(0.3, 0.75, noise(vec2(b.x * 5.0, b.y * 6.5 - time * 1.1)));
  vec3 bTint = b.x < 0.0 ? vec3(1.0, 0.62, 0.28) : vec3(0.35, 0.88, 1.0);
  col += bTint * band * broken * 0.34;
  col += ink * fres * 0.05;
  gl_FragColor = vec4(col, 1.0);
}`,
    side: T.DoubleSide,
  });
  mesh(waterGeo, water);

  const bank = new T.LineBasicMaterial({ color: new T.Color(0x27b59c).multiplyScalar(1.4) });
  for (const side of [-1, 1]) {
    line(
      Array.from({ length: 101 }, (_, i) => {
        const x = -54 + i * 1.08;
        return V(x, 0.11, riverZ(x) + side * 1.62);
      }),
      bank,
    );
  }

  // ---------------------------------------------------------------- 汇聚路径（先建，用于给建筑让出走廊）
  const trailCurves = anchors.map((a) => {
    const dx = hub.x - a.x;
    const dz = hub.z - a.z;
    const len = Math.max(0.001, Math.hypot(dx, dz));
    const nx = -dz / len;
    const nz = dx / len;
    const bend = a.x > 0 ? 1.1 : -1.1;
    return new T.CatmullRomCurve3(
      [
        V(a.x, 0.62, a.z),
        V(a.x + dx * 0.16 + nx * bend, 1.9, a.z + dz * 0.16 + nz * bend),
        V(a.x + dx * 0.42 + nx * bend * 0.55, 3.3, a.z + dz * 0.42 + nz * bend * 0.55),
        V(a.x + dx * 0.66, 3.0, a.z + dz * 0.66),
        V(a.x + dx * 0.87, 2.0, a.z + dz * 0.87),
        V(hub.x, 1.75, hub.z),
      ],
      false,
      "catmullrom",
      0.42,
    );
  });
  const corridor: Array<[number, number]> = [];
  for (const c of trailCurves) {
    for (let i = 0; i <= 56; i++) {
      const p = c.getPoint(i / 56);
      corridor.push([p.x, p.z]);
    }
  }
  const nearCorridor = (x: number, z: number, r: number) => {
    const rr = r * r;
    for (const [cx, cz] of corridor) if ((cx - x) * (cx - x) + (cz - z) * (cz - z) < rr) return true;
    return false;
  };

  // ---------------------------------------------------------------- 材质与批次
  const glass = facadeMaterial("glass", random);
  const stone = facadeMaterial("stone", random);
  const retail = facadeMaterial("retail", random);
  const roof = new T.MeshStandardMaterial({ color: 0x253742, metalness: 0.42, roughness: 0.58 });
  const trim = basic(0x66e0c6, 1.15);
  const ledge = new T.MeshStandardMaterial({ color: 0x2b3a44, metalness: 0.3, roughness: 0.7 });
  const mast = basic(0xffd59c, 1.3);
  const leaf = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0.0, envMapIntensity: 0.35 });
  const bark = new T.MeshStandardMaterial({ color: 0x1f1c18, roughness: 0.94 });

  const cut = new T.Shape();
  [
    [-0.4, -0.5],
    [0.32, -0.5],
    [0.5, -0.32],
    [0.5, 0.34],
    [0.34, 0.5],
    [-0.34, 0.5],
    [-0.5, 0.36],
    [-0.5, -0.34],
  ].forEach(([x, y], i) => (i ? cut.lineTo(x, y) : cut.moveTo(x, y)));
  cut.closePath();
  const chamfer = new T.ExtrudeGeometry(cut, { depth: 1, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.5, 0);

  const box = new T.BoxGeometry(1, 1, 1);
  const B = { glass: 0, stone: 1, retail: 2, trim: 3, ledge: 4, canopy: 5, trunk: 6, mast: 7 };

  const batchGeo: T.BufferGeometry[] = [box, box, chamfer, chamfer, box, new T.SphereGeometry(1, 10, 8), new T.CylinderGeometry(0.06, 0.085, 1, 6), box];
  const batchMat: Array<T.Material | T.Material[]> = [
    [glass, glass, roof, roof, glass, glass],
    [stone, stone, roof, roof, stone, stone],
    [roof, retail],
    [roof, trim],
    ledge,
    leaf,
    bark,
    mast,
  ];
  const batchCast = [true, true, true, false, false, true, false, false];
  const matrices: T.Matrix4[][] = batchGeo.map(() => []);
  const leafColors: T.Color[] = [];

  const block = (batch: number, x: number, y: number, z: number, w: number, h: number, d: number, rotY = 0, rotX = 0) => {
    const m = new T.Matrix4();
    const q = new T.Quaternion().setFromEuler(new T.Euler(rotX, rotY, 0));
    m.compose(V(x, y, z), q, V(w, h, d));
    matrices[batch].push(m);
  };

  const palette = [0x133330, 0x183f3a, 0x102c2b, 0x1d4942, 0x15372f];
  const plantTree = (x: number, z: number, s: number) => {
    const h = 0.52 * s;
    block(B.trunk, x, G + h / 2, z, 1, h, 1);
    for (let k = 0; k < 3; k++) {
      const r = (1 - k * 0.25) * 0.62 * s;
      block(B.canopy, x + (random() - 0.5) * 0.14, G + h + 0.1 + k * 0.24 * s, z + (random() - 0.5) * 0.14, r, r * 0.78, r);
      leafColors.push(new T.Color(palette[(leafColors.length + (random() > 0.5 ? 1 : 0)) % palette.length]));
    }
  };

  // ---------------------------------------------------------------- 四座地标塔（手工天际线）
  const landmarks = [
    { x: 22, z: 8, clear: 4.2 },
    { x: -16, z: -14, clear: 3.8 },
    { x: 12, z: -17, clear: 4.0 },
    { x: -24, z: 14, clear: 3.6 },
  ];

  const landmarkMats = [glass, glass, stone, glass];

  // A：八角收腰地标塔 + 尖顶
  const towerA = new T.Group();
  towerA.position.set(22, 0, 8);
  scene.add(towerA);
  mesh(chamfer, retail, towerA).position.y = 0.55;
  const aMain = mesh(new T.CylinderGeometry(1.62, 1.9, 9.4, 8, 1, false), landmarkMats[0], towerA);
  aMain.position.y = G + 1.0 + 4.7;
  aMain.rotation.y = Math.PI / 8;
  aMain.castShadow = true;
  const aTop = mesh(new T.CylinderGeometry(1.12, 1.5, 2.1, 8, 1, false), landmarkMats[0], towerA);
  aTop.position.y = G + 1.0 + 9.4 + 1.05;
  aTop.rotation.y = Math.PI / 8;
  const aCrown = mesh(new T.TorusGeometry(1.06, 0.035, 8, 48), basic(0x8ff6e4, 1.5), towerA);
  aCrown.position.y = G + 1.0 + 9.4 + 2.2;
  aCrown.rotation.x = Math.PI / 2;
  mesh(new T.CylinderGeometry(0.04, 0.14, 3.4, 6), basic(0xd8fff7, 1.2), towerA).position.y = G + 1.0 + 9.4 + 2.2 + 1.7;

  // B：方塔 + 两级退台 + 斜面玻璃天灯 + 发光檐口 + 细尖塔（与塔身等比，取代旧四棱锥“巫师帽”）
  const towerB = new T.Group();
  towerB.position.set(-16, 0, -14);
  scene.add(towerB);
  const bMain = mesh(new T.CylinderGeometry(1.42, 1.66, 9.6, 4, 1, false), landmarkMats[2], towerB);
  bMain.position.y = G + 4.8;
  bMain.rotation.y = Math.PI / 4;
  bMain.castShadow = true;
  const crownGlass = new T.MeshStandardMaterial({ color: 0x0e1c26, metalness: 0.82, roughness: 0.18, envMapIntensity: 1.2 });
  const lanternMat = new T.MeshStandardMaterial({
    color: 0x142a34,
    emissive: 0x8fdcf5,
    emissiveIntensity: 0.62,
    metalness: 0.45,
    roughness: 0.14,
  });
  const cornice = basic(0xbfe9ff, 1.15);
  const bTop = G + 9.6;
  const square = (rTop: number, rBot: number, h: number, mat: T.Material, y: number) => {
    const m = mesh(new T.CylinderGeometry(rTop, rBot, h, 4, 1, false), mat, towerB);
    m.position.y = y;
    m.rotation.y = Math.PI / 4;
    return m;
  };
  square(1.47, 1.47, 0.07, cornice, bTop + 0.035);
  square(1.14, 1.18, 0.95, crownGlass, bTop + 0.475).castShadow = true;
  square(1.2, 1.2, 0.05, cornice, bTop + 0.975);
  square(0.86, 0.9, 0.8, crownGlass, bTop + 1.35).castShadow = true;
  square(0.92, 0.92, 0.05, cornice, bTop + 1.775);
  square(0.44, 0.7, 0.75, lanternMat, bTop + 2.125);
  square(0.47, 0.47, 0.04, basic(0xffd59c, 1.25), bTop + 2.52);
  mesh(new T.CylinderGeometry(0.1, 0.15, 0.18, 8), crownGlass, towerB).position.y = bTop + 2.63;
  mesh(new T.CylinderGeometry(0.02, 0.05, 1.9, 6), basic(0xcfe6ff, 1.1), towerB).position.y = bTop + 2.72 + 0.95;

  // C：双塔 + 空中连廊
  const towerC = new T.Group();
  towerC.position.set(12, 0, -17);
  scene.add(towerC);
  for (const side of [-1, 1]) {
    const t = mesh(box, glass, towerC);
    t.scale.set(1.55, 10.4, 1.55);
    t.position.set(side * 1.35, G + 5.2, 0);
    t.castShadow = true;
    const cap = mesh(box, trim, towerC);
    cap.scale.set(1.6, 0.12, 1.6);
    cap.position.set(side * 1.35, G + 10.45, 0);
  }
  const link = mesh(box, glass, towerC);
  link.scale.set(2.0, 0.5, 0.72);
  link.position.set(0, G + 6.6, 0);

  // D：阶梯退台金融塔
  const towerD = new T.Group();
  towerD.position.set(-24, 0, 14);
  scene.add(towerD);
  const tiers = [
    { w: 3.4, h: 4.2, y: 2.1 },
    { w: 2.7, h: 3.6, y: 4.2 + 1.8 },
    { w: 2.0, h: 3.2, y: 7.8 + 1.6 },
    { w: 1.2, h: 2.4, y: 11.0 + 1.2 },
  ];
  tiers.forEach((t, i) => {
    const m = mesh(chamfer, i % 2 === 0 ? glass : stone, towerD);
    m.scale.set(t.w, t.h, t.w);
    m.position.y = G + t.y;
    m.castShadow = true;
    const band = mesh(chamfer, trim, towerD);
    band.scale.set(t.w * 1.02, 0.06, t.w * 1.02);
    band.position.y = G + t.y + t.h / 2 + 0.02;
  });

  const lights: T.Mesh[] = [];
  const aviation = basic(0xff5a5a, 1.7);
  const beaconsAt: Array<[number, number, number]> = [
    [22, G + 1.0 + 9.4 + 2.2 + 3.5, 8],
    [-16, G + 9.6 + 2.72 + 1.9 + 0.08, -14],
    [12, G + 10.7, -17],
    [-24, G + 13.5, 14],
  ];
  for (const [x, y, z] of beaconsAt) {
    const l = mesh(new T.SphereGeometry(0.09, 8, 6), aviation);
    l.position.set(x, y, z);
    lights.push(l);
  }

  // ---------------------------------------------------------------- 街区建筑（天际线梯度 + 六类原型）
  const cbd = [
    { x: 22, z: 8, r: 13, h: 1.0 },
    { x: -16, z: -14, r: 14, h: 0.84 },
    { x: 4, z: -19, r: 11, h: 0.62 },
    { x: -24, z: 14, r: 11, h: 0.7 },
  ];
  const district = (x: number, z: number) => {
    let m = 0.2;
    for (const c of cbd) m = Math.max(m, c.h * Math.exp(-(((x - c.x) ** 2 + (z - c.z) ** 2) / (2 * c.r * c.r))));
    return m;
  };

  for (let gx = -31; gx <= 31; gx += 4.2) {
    for (let gz = -21; gz <= 27; gz += 4.2) {
      const x = gx + (random() - 0.5) * 1.2;
      const z = gz + (random() - 0.5) * 1.2;
      if (Math.abs(z - riverZ(x)) < 3.5) continue;
      if (Math.hypot(x - hub.x, z - hub.z) < 4.5) continue;
      if (anchors.some((a) => Math.hypot(x - a.x, z - a.z) < 2.8)) continue;
      if (landmarks.some((l) => Math.hypot(x - l.x, z - l.z) < l.clear)) continue;
      if (nearCorridor(x, z, 1.7)) continue;

      const d = district(x, z);
      if (random() > 0.2 + d * 0.8) {
        if (random() > 0.45) plantTree(x + random() * 1.6 - 0.8, z + random() * 1.6 - 0.8, 0.85 + random() * 0.5);
        else {
          const h = 0.5 + random() * 0.6;
          block(B.retail, x, G + h / 2, z, 2.5, h, 2.05);
          block(B.trim, x, G + h + 0.03, z, 2.52, 0.05, 2.07);
        }
        continue;
      }

      const h = (1.0 + random() * 2.1) * (0.6 + d * 1.2);
      const w = 2.0 + random() * 0.8;
      const dp = 1.9 + random() * 0.7;
      const kind = random();

      if (kind < 0.17) {
        // 阶梯退台塔
        const t1 = h * 0.56;
        const t2 = h * 0.3;
        const t3 = h * 0.19;
        block(B.glass, x, G + t1 / 2, z, w, t1, dp);
        block(B.glass, x, G + t1 + t2 / 2, z, w * 0.74, t2, dp * 0.74);
        block(B.glass, x, G + t1 + t2 + t3 / 2, z, w * 0.5, t3, dp * 0.5);
        block(B.trim, x, G + h + 0.03, z, w * 0.52, 0.05, dp * 0.52);
        block(B.mast, x, G + h + 0.42, z, 0.035, 0.84, 0.035);
      } else if (kind < 0.43) {
        // 玻璃板楼 + 斜切冠 + 裙房
        block(B.glass, x, G + h / 2, z, w, h, dp);
        block(B.trim, x, G + h + 0.02, z, w * 1.03, 0.05, dp * 1.03);
        block(B.glass, x + w * 0.16, G + h + 0.34, z, w * 0.62, 0.55, dp * 0.88, 0, 0.2);
        block(B.retail, x, G + 0.28, z, w * 1.32, 0.56, dp * 1.28);
      } else if (kind < 0.58) {
        // 双塔 + 连廊
        for (const o of [-1, 1]) block(B.glass, x + o * w * 0.27, G + h / 2, z, w * 0.46, h, dp * 0.92);
        block(B.stone, x, G + h * 0.64, z, w * 0.6, 0.16, dp * 0.46);
      } else if (kind < 0.75) {
        // 商业综合体 + 采光天窗
        const bh = 0.9 + random() * 0.7;
        block(B.retail, x, G + bh / 2, z, w * 1.16, bh, dp * 1.1);
        block(B.trim, x, G + bh + 0.05, z, w * 0.72, 0.05, dp * 0.66);
        block(B.trim, x, G + bh + 0.12, z, w * 0.56, 0.05, dp * 0.5);
      } else if (kind < 0.9) {
        // 住宅板楼 + 阳台层次
        const rh = 1.2 + random() * 1.2;
        block(B.stone, x, G + rh / 2, z, w * 1.04, rh, dp * 0.82);
        for (let k = 1; k < 4; k++) block(B.ledge, x, G + (rh * k) / 4, z, w * 1.08, 0.045, dp * 0.84);
      } else {
        // 小体量街区 + 屋顶设备
        const sh = 0.7 + random() * 0.9;
        block(B.stone, x, G + sh / 2, z, 2.35, sh, 2.15);
        block(B.trim, x, G + sh + 0.03, z, 2.37, 0.04, 2.17);
        block(B.ledge, x + 0.4, G + sh + 0.16, z - 0.3, 0.7, 0.3, 0.6);
      }
    }
  }

  // 滨河绿化带
  for (let i = 0; i < 46; i++) {
    const x = -30 + random() * 60;
    const side = random() > 0.5 ? 1 : -1;
    const z = riverZ(x) + side * (2.3 + random() * 2.6);
    if (Math.hypot(x - hub.x, z - hub.z) < 5.5) continue;
    if (anchors.some((a) => Math.hypot(x - a.x, z - a.z) < 2.2)) continue;
    plantTree(x, z, 0.9 + random() * 0.6);
  }

  // ---------------------------------------------------------------- 斜拉桥（枪灰钢 A 字双塔 + 琥珀/青双色路缘灯带 + 塔顶信标 + 河中桥墩）
  const bridgeX = BRIDGE_X;
  const bridgeZ = riverZ(bridgeX);
  const steel = new T.MeshStandardMaterial({ color: 0x2c3842, metalness: 0.72, roughness: 0.35, envMapIntensity: 0.9 });
  const deckSteel = new T.MeshStandardMaterial({ color: 0x18212a, metalness: 0.72, roughness: 0.35, envMapIntensity: 0.8 });
  const amber = basic(0xffb45c, 1.5);
  const cyan = basic(0x6fe9ff, 1.3);
  const bridge = new T.Group();
  bridge.position.set(bridgeX, 0, bridgeZ);
  scene.add(bridge);
  const deck = mesh(box, deckSteel, bridge);
  deck.scale.set(1.15, 0.15, 7.0);
  deck.position.y = 0.42;
  deck.castShadow = true;
  for (const side of [-1, 1]) {
    const rail = mesh(box, steel, bridge);
    rail.scale.set(0.05, 0.22, 7.0);
    rail.position.set(side * 0.55, 0.56, 0);
    // 路缘导光条：西侧暖琥珀 / 东侧冷青
    const guide = mesh(box, side < 0 ? amber : cyan, bridge);
    guide.scale.set(0.035, 0.028, 6.9);
    guide.position.set(side * 0.49, 0.51, 0);
    // 桥面侧檐细光（从河面看过去的桥身轮廓线）
    const fascia = mesh(box, side < 0 ? amber : cyan, bridge);
    fascia.scale.set(0.02, 0.02, 6.96);
    fascia.position.set(side * 0.585, 0.4, 0);
  }
  for (const end of [-1, 1]) {
    const z = end * 1.72;
    for (const side of [-1, 1]) {
      const pier = mesh(new T.CylinderGeometry(0.2, 0.26, 0.9, 8), steel, bridge);
      pier.position.set(side * 0.34, 0.0, z);
    }
  }
  // 河中桥墩 + 水线冷光环（与水面 shader 中的倒影光带对位）
  const waterline = basic(0x6fe9ff, 1.2);
  for (const z of [-0.78, 0.78]) {
    for (const side of [-1, 1]) {
      const pier = mesh(new T.CylinderGeometry(0.11, 0.14, 0.3, 10), steel, bridge);
      pier.position.set(side * 0.34, 0.21, z);
      const ring = mesh(new T.TorusGeometry(0.17, 0.01, 6, 28), waterline, bridge);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(side * 0.34, 0.085, z);
    }
  }
  const cablePts: number[] = [];
  const apexBeacons: T.Mesh[] = [];
  for (const end of [-1, 1]) {
    const zPylon = end * 2.35;
    for (const side of [-1, 1]) {
      const foot = V(side * 0.58, 0.5, zPylon);
      const top = V(side * 0.16, 3.6, zPylon);
      strut(foot, top, 0.055, steel, bridge);
      for (const span of [-1, -0.66, -0.33, 0.33, 0.66, 1]) {
        const tz = zPylon + span * 2.6;
        if (Math.abs(tz) > 3.45) continue;
        cablePts.push(top.x, top.y, top.z, side * 0.52, 0.46, tz);
      }
    }
    // A 字横梁 + 塔冠 + 顶端信标（北塔金 / 南塔青）
    strut(V(-0.377, 2.0, zPylon), V(0.377, 2.0, zPylon), 0.035, steel, bridge);
    const cap = mesh(box, steel, bridge);
    cap.scale.set(0.46, 0.12, 0.14);
    cap.position.set(0, 3.62, zPylon);
    const beacon = mesh(new T.SphereGeometry(0.075, 12, 10), basic(end < 0 ? 0xffc76a : 0x7ff3ff, 2.0), bridge);
    beacon.position.set(0, 3.77, zPylon);
    apexBeacons.push(beacon);
  }
  const cables = new T.LineSegments(
    new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(cablePts, 3)),
    new T.LineBasicMaterial({ color: 0x7fc9d8, transparent: true, opacity: 0.46 }),
  );
  bridge.add(cables);
  const lampGeo = new T.BoxGeometry(0.05, 0.05, 0.05);
  const lampMeshCount = 26;
  const lamps = new T.InstancedMesh(lampGeo, basic(0xffffff, 1.5), lampMeshCount);
  const warmLamp = new T.Color(0xffcf94);
  const coolLamp = new T.Color(0xa6f2ff);
  let lampIdx = 0;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 13; i++) {
      const m = new T.Matrix4().setPosition(side * 0.56, 0.62, -3.0 + i * 0.5);
      lamps.setMatrixAt(lampIdx, m);
      lamps.setColorAt(lampIdx++, side < 0 ? warmLamp : coolLamp);
    }
  }
  if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  bridge.add(lamps);
  // 桥面中线（车流沿此行驶，抬到桥面之上才不会被桥体遮住）
  road(V(bridgeX, 0.51, bridgeZ - 3.35), V(bridgeX, 0.51, bridgeZ + 3.35));

  // 桥头小公园
  for (let i = 0; i < 8; i++) {
    const x = bridgeX - 3.4 + random() * 1.2;
    const z = bridgeZ - 3.8 + i * 1.05;
    if (Math.hypot(x - hub.x, z - hub.z) > 4) plantTree(x, z, 0.85 + random() * 0.4);
  }

  // ---------------------------------------------------------------- 车流（红尾灯 + 冰蓝车头灯）
  const trafficCount = 132;
  const trafficPos = new Float32Array(trafficCount * 3);
  const trafficCols: number[] = [];
  for (let i = 0; i < trafficCount; i++) {
    new T.Color(i % 3 === 0 ? 0xff8e63 : 0x9df3ff).multiplyScalar(1.9).toArray(trafficCols, i * 3);
  }
  const trafficGeo = new T.BufferGeometry();
  trafficGeo.setAttribute("position", new T.BufferAttribute(trafficPos, 3));
  trafficGeo.setAttribute("color", new T.Float32BufferAttribute(trafficCols, 3));
  const traffic = new T.Points(
    trafficGeo,
    new T.PointsMaterial({
      size: 0.26,
      map: dot,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      sizeAttenuation: true,
    }),
  );
  traffic.frustumCulled = false;
  scene.add(traffic);

  // ---------------------------------------------------------------- 四座出发地信标（全息罗盘 + 双陀螺仪）
  const gyroGeo = new T.TorusGeometry(0.52, 0.014, 6, 56);
  const gyroOuterGeo = new T.TorusGeometry(0.68, 0.01, 6, 64);
  const coreGeo = new T.OctahedronGeometry(0.24, 0);
  const discGeo = new T.CylinderGeometry(1.06, 1.16, 0.1, 44, 1, false);
  const darkMetal = new T.MeshStandardMaterial({ color: 0x1b2c34, metalness: 0.72, roughness: 0.36 });

  const beacons = anchors.map((a, i) => {
    const group = new T.Group();
    group.position.set(a.x, 0, a.z);
    scene.add(group);

    const lit = basic(a.color, 1.45);
    const glow = basic(a.color, 1.9);

    const disc = mesh(discGeo, darkMetal, group);
    disc.position.y = 0.11;
    disc.receiveShadow = true;
    const inner = mesh(new T.TorusGeometry(0.96, 0.02, 8, 64), lit, group);
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.17;

    // 精密罗盘刻度：虚线圆环 + 指针
    const dashed = new T.LineDashedMaterial({ color: a.color, dashSize: 0.16, gapSize: 0.1, transparent: true, opacity: 0.85 });
    const compass = line(
      Array.from({ length: 97 }, (_, j) => V(0.8 * Math.cos((j * TAU) / 96), 0.2, 0.8 * Math.sin((j * TAU) / 96))),
      dashed,
      group,
    );
    compass.computeLineDistances();
    const needle = mesh(new T.BoxGeometry(0.04, 0.03, 0.62), lit, group);
    needle.position.set(0, 0.21, 0.16);

    // 悬浮双陀螺仪 + 核心
    const gyro1 = mesh(gyroGeo, glow, group);
    gyro1.position.y = 1.5;
    const gyro2 = mesh(gyroOuterGeo, lit, group);
    gyro2.position.y = 1.5;
    gyro2.rotation.x = Math.PI / 2;
    const core = mesh(coreGeo, glow, group);
    core.position.y = 1.5;
    core.scale.set(1, 1.5, 1);

    // 克制呼吸光环
    const halo = shaderMaterial(
      `vec2 p = st * 2.0 - 1.0; float r = length(p);
if (r > 1.0) discard;
float ringA = 1.0 - smoothstep(0.0, 0.03, abs(r - 0.9));
float ringB = 1.0 - smoothstep(0.0, 0.02, abs(r - 0.62));
float breathe = 0.55 + 0.45 * sin(time * 1.35 + ${i.toFixed(2)});
float a = ringA * (0.14 + 0.2 * breathe) + ringB * 0.1 + (1.0 - smoothstep(0.2, 1.0, r)) * 0.03;
gl_FragColor = vec4(ink, a);`,
      a.color,
      {},
      { side: T.FrontSide },
    );
    const haloMesh = mesh(new T.PlaneGeometry(2.6, 2.6), halo, group);
    haloMesh.rotation.x = -Math.PI / 2;
    haloMesh.position.y = 0.12;

    // 等时圈（视觉降噪：只留 3 圈 + 扫描）
    const reach = shaderMaterial(
      `vec2 p = st * 2.0 - 1.0; float ang = atan(p.y, p.x); float r = length(p);
float radius = 0.84 + 0.045 * sin(ang * 3.0) + 0.03 * cos(ang * 5.0);
if (r > radius) discard;
float rings = 0.0;
for (int k = 1; k <= 3; k++) {
  float rr = float(k) / 3.35;
  rings += 1.0 - smoothstep(0.0, 0.018, abs(r - rr));
}
float rim = smoothstep(radius - 0.03, radius, r);
float scan = pow(fract(r * 1.3 - time * 0.2), 11.0);
float a = 0.01 + rings * 0.07 + rim * 0.34 + scan * 0.07;
gl_FragColor = vec4(ink * (0.8 + rim * 1.3), a);`,
      a.color,
      {},
      { side: T.FrontSide },
    );
    const reachMesh = mesh(new T.PlaneGeometry(23, 23), reach, group);
    reachMesh.rotation.x = -Math.PI / 2;
    reachMesh.position.y = 0.09 + i * 0.012;

    // 路径：半透明导轨 + 流光彗星
    const curve = trailCurves[i];
    const corridorMat = shaderMaterial(
      `float dash = step(0.46, fract(st.x * 24.0 - time * 0.12));
float edge = smoothstep(0.0, 0.34, sin(st.y * 3.14159265));
gl_FragColor = vec4(ink, dash * edge * 0.07);`,
      a.color,
    );
    const corridorTube = mesh(new T.TubeGeometry(curve, 110, 0.062, 7, false), corridorMat);

    const flowMat = shaderMaterial(
      `float head = fract(time * speed + phase);
float d = head - st.x;
if (d < 0.0) d += 1.0;
float tail = exp(-d * 3.1);
float hot = exp(-d * 21.0);
float edge = smoothstep(0.0, 0.3, sin(st.y * 3.14159265));
float a = (tail * 0.66 + hot * 1.35) * (0.4 + 0.6 * edge);
gl_FragColor = vec4(ink * (1.0 + hot * 2.1), a * 0.9);`,
      a.color,
      { speed: 0.42 + i * 0.05, phase: i * 0.24 },
    );
    const flowTube = mesh(new T.TubeGeometry(curve, 130, 0.045, 7, false), flowMat);

    return { lit,glow,dashed,group, needle, compass, gyro1, gyro2, core, halo, haloMesh, reach, reachMesh, corridorMat, corridorTube, flowMat, flowTube };
  });

  // ---------------------------------------------------------------- 中央合点：水晶穹顶地标 + 精密双轨星环
  const center = new T.Group();
  center.position.set(hub.x, G, hub.z);
  scene.add(center);

  const pedestal = mesh(new T.CylinderGeometry(0.94, 1.08, 0.2, 48, 1, false), darkMetal, center);
  pedestal.position.y = 0.1;
  pedestal.receiveShadow = true;
  const podiumRing = mesh(new T.TorusGeometry(0.88, 0.016, 8, 72), basic(0x53ffda, 1.5), center);
  podiumRing.rotation.x = -Math.PI / 2;
  podiumRing.position.y = 0.2;

  const domeMat = new T.ShaderMaterial({
    uniforms: { time: { value: 0 }, ink: { value: new T.Color(0x53ffda) } },
    vertexShader: `varying vec3 vN; varying vec3 vW;
void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform float time; uniform vec3 ink; varying vec3 vN; varying vec3 vW;
void main(){
  vec3 viewDir = normalize(cameraPosition - vW);
  float fres = pow(1.0 - clamp(dot(normalize(vN), viewDir), 0.0, 1.0), 2.3);
  float bands = 0.5 + 0.5 * sin(vW.y * 22.0 - time * 1.1);
  vec3 col = mix(vec3(0.02, 0.1, 0.125), ink * 1.25, fres * 0.85 + bands * 0.08);
  gl_FragColor = vec4(col, 0.18 + fres * 0.66 + bands * 0.05);
}`,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const dome = mesh(new T.SphereGeometry(0.96, 40, 22, 0, TAU, 0, Math.PI / 2), domeMat, center);
  dome.position.y = 0.2;

  const coreMat = basic(0xa8fff0, 1.6);
  const coreMesh = mesh(new T.IcosahedronGeometry(0.32, 1), coreMat, center);
  coreMesh.position.y = 0.62;

  const orbitA = mesh(new T.TorusGeometry(1.16, 0.012, 8, 84), basic(0xffcf7a, 1.5), center);
  orbitA.position.y = 1.06;
  orbitA.rotation.set(1.1, 0, 0.32);
  const orbitB = mesh(new T.TorusGeometry(1.44, 0.008, 8, 84), basic(0x9dfff0, 1.3), center);
  orbitB.position.y = 1.06;
  orbitB.rotation.set(0.42, 0.7, 1.12);

  const columnMat = shaderMaterial(
    `float v = st.y;
float core = pow(1.0 - v, 2.4) * 0.2 + pow(1.0 - v, 9.0) * 0.16;
float flicker = 0.86 + 0.14 * sin(time * 1.7);
gl_FragColor = vec4(ink * (1.0 + core * 1.4), core * flicker);`,
    0x63ffdf,
  );
  const column = mesh(new T.CylinderGeometry(0.16, 0.8, 4.2, 24, 1, true), columnMat, center);
  column.position.y = 0.85 + 2.1;

  const rippleMat = shaderMaterial(
    `vec2 p = st * 2.0 - 1.0; float r = length(p);
if (r > 1.0) discard;
float t = fract(time * 0.5);
float ring = (1.0 - smoothstep(0.0, 0.028, abs(r - t))) * (1.0 - t);
float ring2 = (1.0 - smoothstep(0.0, 0.02, abs(r - fract(t + 0.5)))) * (1.0 - fract(t + 0.5)) * 0.6;
gl_FragColor = vec4(ink * (1.0 + ring * 1.8), ring * 0.4 + ring2 * 0.26);`,
    0x53ffda,
    {},
    { side: T.FrontSide },
  );
  const ripple = mesh(new T.PlaneGeometry(10, 10), rippleMat);
  ripple.rotation.x = -Math.PI / 2;
  ripple.position.set(hub.x, G + 0.03, hub.z);

  // 微行程：金色步行光链
  const stopPts = [
    V(hub.x + 1.85, G + 0.07, hub.z + 1.35),
    V(hub.x + 2.6, G + 0.07, hub.z + 2.05),
    V(hub.x + 3.45, G + 0.07, hub.z + 1.65),
    V(hub.x + 4.2, G + 0.07, hub.z + 2.55),
  ];
  const walkCurve = new T.CatmullRomCurve3(stopPts, false, "catmullrom", 0.5);
  const walkMat = new T.LineBasicMaterial({ color: 0xffc368, transparent: true, opacity: 0.82 });
  const walkLine = line(walkCurve.getPoints(48), walkMat);
  const stopRings = stopPts.map((p) => {
    const r = mesh(new T.TorusGeometry(0.18, 0.024, 8, 26), basic(0xffc368, 1.6));
    r.rotation.x = -Math.PI / 2;
    r.position.copy(p);
    return r;
  });
  const walker = mesh(new T.SphereGeometry(0.09, 12, 10), basic(0xffe0a3, 2.0));
  const walkerHalo = mesh(
    new T.PlaneGeometry(0.9, 0.9),
    shaderMaterial(
      `vec2 p = st * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
float a = (1.0 - smoothstep(0.0, 1.0, r)) * 0.34; gl_FragColor = vec4(ink, a);`,
      0xffc368,
      {},
      { side: T.FrontSide },
    ),
  );
  walkerHalo.rotation.x = -Math.PI / 2;

  // 浮尘
  const dustCount = 40;
  const dustPos = new Float32Array(dustCount * 3);
  const dustGeo = new T.BufferGeometry();
  dustGeo.setAttribute("position", new T.BufferAttribute(dustPos, 3));
  const dust = new T.Points(
    dustGeo,
    new T.PointsMaterial({ color: 0x9dffe4, size: 0.14, map: dot, transparent: true, depthWrite: false, blending: T.AdditiveBlending }),
  );
  dust.frustumCulled = false;
  center.add(dust);

  // ---------------------------------------------------------------- 实例化提交
  const instanced: T.InstancedMesh[] = [];
  batchGeo.forEach((geo, i) => {
    const mats = batchMat[i];
    const count = matrices[i].length;
    const im = new T.InstancedMesh(geo, Array.isArray(mats) ? [...mats] : mats, count);
    matrices[i].forEach((m, j) => im.setMatrixAt(j, m));
    im.castShadow = batchCast[i];
    im.receiveShadow = i < 4;
    im.instanceMatrix.needsUpdate = true;
    scene.add(im);
    instanced.push(im);
  });
  if (leafColors.length) {
    const canopyMesh = instanced[B.canopy];
    leafColors.forEach((c, i) => canopyMesh.setColorAt(i, c));
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
  }

  // ---------------------------------------------------------------- 逐帧更新
  return (t: number, step: number,colors?:readonly string[]) => {
    const showReach = step >= 1;
    const showFlow = step >= 2;
    const showWalk = step >= 3;

    water.uniforms.time.value = t;
    glowFloor.uniforms.time.value = t;

    for (let i = 0; i < trafficCount; i++) {
      const p = (i * 0.618 + t * (0.03 + (i % 4) * 0.008)) % 1;
      roads[i % roads.length].getPoint(i % 2 ? p : 1 - p, temp);
      temp.toArray(trafficPos, i * 3);
    }
    trafficGeo.attributes.position.needsUpdate = true;

    beacons.forEach((b, i) => {
      if(colors?.[i]){
        for(const mat of [b.halo,b.reach,b.corridorMat,b.flowMat])mat.uniforms.ink.value.set(colors[i]);
        b.lit.color.set(colors[i]).multiplyScalar(1.45);
        b.glow.color.set(colors[i]).multiplyScalar(1.9);
        b.dashed.color.set(colors[i]);
      }
      // 第 1 幕「隐私锚点」就要看到四个信标；等时圈 / 导轨从第 2 幕起出现
      b.reachMesh.visible = showReach;
      b.compass.rotation.y = -t * 0.32;
      b.needle.rotation.y = t * 0.55 + i * 0.4;
      b.gyro1.rotation.set(1.22 + Math.sin(t * 0.6 + i) * 0.18, t * 0.85, 0.4);
      b.gyro2.rotation.set(0.36, -t * 0.62, 1.1 + Math.cos(t * 0.5 + i) * 0.18);
      b.core.rotation.set(t * 0.7, t * 1.1 + i, 0);
      b.halo.uniforms.time.value = t;
      b.reach.uniforms.time.value = t;
      b.corridorMat.uniforms.time.value = t;
      b.flowMat.uniforms.time.value = t;
      b.corridorTube.visible = showReach;
      b.flowTube.visible = showFlow;
    });

    center.visible = showReach;
    domeMat.uniforms.time.value = t;
    columnMat.uniforms.time.value = t;
    coreMesh.rotation.set(t * 0.6, t * 0.9, 0);
    orbitA.rotation.set(1.1 + Math.sin(t * 0.35) * 0.1, t * 0.55, 0.32);
    orbitB.rotation.set(0.42, -t * 0.4, 1.12 + Math.cos(t * 0.3) * 0.08);
    podiumRing.rotation.z = t * 0.3;

    ripple.visible = showFlow;
    if (showFlow) rippleMat.uniforms.time.value = t;

    walkLine.visible = showWalk;
    walker.visible = showWalk;
    walkerHalo.visible = showWalk;
    stopRings.forEach((r) => {
      r.visible = showWalk;
      r.rotation.z = t * 0.7;
    });
    if (showWalk) {
      walkCurve.getPointAt((t * 0.12) % 1, walker.position);
      walker.position.y += 0.16;
      walkerHalo.position.set(walker.position.x, G + 0.04, walker.position.z);
      walker.scale.setScalar(1 + Math.sin(t * 3.2) * 0.08);
    }

    for (let i = 0; i < dustCount; i++) {
      const ang = i * 2.4 + t * 0.22;
      const rad = 0.5 + (i % 5) * 0.06;
      dustPos[i * 3] = Math.cos(ang) * rad;
      dustPos[i * 3 + 1] = (i * 0.37 + t * 0.55) % 4.4;
      dustPos[i * 3 + 2] = Math.sin(ang) * rad;
    }
    dustGeo.attributes.position.needsUpdate = true;

    lights.forEach((l, i) => {
      l.visible = Math.sin(t * 3.1 + i * 1.7) > 0.32;
    });
    apexBeacons.forEach((b, i) => b.scale.setScalar(1 + Math.sin(t * 1.6 + i * Math.PI) * 0.14));
  };
}
