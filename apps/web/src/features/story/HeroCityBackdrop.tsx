import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { anchors, buildCity, hub } from "../../components/introCity";
import { RotateCcw, SkipForward } from "lucide-react";
import {formatSignedDelta,formatSpan,type EvaluatedCandidate} from './beijingCaseMath';

/**
 * Ambient 3D city backdrop for the StoryHome hero.
 * Lazily loaded; pauses rendering when offscreen and degrades gracefully on WebGL failure.
 */
export default function HeroCityBackdrop({candidate,city}:{candidate:EvaluatedCandidate;city:string}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const seek = useRef<(play: boolean) => void>(() => {});
  const repaint=useRef<()=>void>(()=>{});
  const colors=candidate.memberRows.map(row=>!row.withinCap?'#ff637d':row.deltaSeconds>0?'#ffd18b':'#55ffe1');
  const palette=useRef(colors);
  useEffect(()=>{
    palette.current=colors;
    repaint.current();
  },[candidate]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setFailed(true);
      return;
    }

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(42, 1, 0.1, 320);
    let renderer: T.WebGLRenderer | undefined;
    let composer: EffectComposer | undefined;
    let env: T.WebGLRenderTarget | undefined;
    let shadow: T.DirectionalLight | undefined;
    let frame = 0;
    let inView = true;
    const abort = new AbortController();

    try {
      renderer = new T.WebGLRenderer({ antialias: true });
      const gl = renderer;
      host.append(gl.domElement);
      gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.2));
      gl.shadowMap.enabled = true;
      gl.shadowMap.type = T.PCFSoftShadowMap;
      gl.shadowMap.autoUpdate = false;
      gl.shadowMap.needsUpdate = true;
      gl.toneMapping = T.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1.12;

      scene.background = new T.Color("#071118");
      scene.fog = new T.FogExp2("#07141d", host.clientWidth < 600 ? 0.009 : 0.0155);

      const room = new RoomEnvironment();
      const pmrem = new T.PMREMGenerator(gl);
      try {
        env = pmrem.fromScene(room, 0.04);
        scene.environment = env.texture;
        scene.environmentIntensity = 0.4;
      } finally {
        room.dispose();
        pmrem.dispose();
      }

      scene.add(new T.HemisphereLight(0xc7edff, 0x37404a, 1.1));
      shadow = new T.DirectionalLight(0xd8e9ff, 2.0);
      shadow.position.set(-17, 25, 8);
      shadow.castShadow = true;
      Object.assign(shadow.shadow.camera, { left: -36, right: 36, top: 30, bottom: -30, far: 90 });
      shadow.shadow.mapSize.setScalar(1024);
      shadow.shadow.camera.updateProjectionMatrix();
      shadow.shadow.bias = -0.0005;
      shadow.shadow.normalBias = 0.02;
      scene.add(shadow);

      const fill = new T.PointLight(0x4bf4c9, 24, 18, 1.6);
      fill.position.copy(hub).y = 3.2;
      scene.add(fill);

      const rim = new T.DirectionalLight(0x6fb8ff, 0.55);
      rim.position.set(20, 9, -24);
      scene.add(rim);

      composer = new EffectComposer(gl);
      composer.addPass(new RenderPass(scene, camera));
      const bloom = new UnrealBloomPass(new T.Vector2(1, 1), 0.42, 0.36, 0.86);
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
      abort.signal.addEventListener("abort", () => bloom.materialHighPassFilter.dispose());

      const update = buildCity(scene);
      const pipeline = composer;
      const look = new T.Vector3(0, 1.25, 0);
      const pins = Array.from(host.querySelectorAll<HTMLElement>("[data-pin]"));
      const point = new T.Vector3();
      let started: number | null = null;
      let animate = true;
      try { animate = sessionStorage.getItem('hedian_city_intro') !== 'seen'; } catch { /* optional */ }
      setPlaying(animate);
      function requestFrame() {
        if (!frame && inView && !document.hidden && !abort.signal.aborted) frame = requestAnimationFrame(render);
      }
      repaint.current=requestFrame;
      seek.current = (play) => {
        started = null;
        animate = play;
        setPlaying(play);
        requestFrame();
      };
      let sized = false;

      const resize = () => {
        const w = host.clientWidth;
        const h = host.clientHeight;
        sized = w > 0 && h > 0;
        if (!sized) return;
        // Project the city and the labels through the same off-centre view.
        camera.setViewOffset(w,h,-Math.min(w*0.224,365),24,w,h);
        gl.setSize(w, h);
        pipeline.setSize(w, h);
        requestFrame();
      };
      resize();

      const ro = new ResizeObserver(resize);
      ro.observe(host);
      abort.signal.addEventListener("abort", () => ro.disconnect());

      if (typeof IntersectionObserver !== "undefined") {
        const io = new IntersectionObserver(
          ([entry]) => {
            inView = entry?.isIntersecting ?? true;
            if (inView) requestFrame();
          },
          { threshold: 0.02 },
        );
        io.observe(host);
        abort.signal.addEventListener("abort", () => io.disconnect());
      }

      document.addEventListener('visibilitychange', requestFrame, {signal: abort.signal});
      gl.domElement.addEventListener("webglcontextlost", () => { abort.abort(); setFailed(true); }, { signal: abort.signal });
      function render(now: number) {
        frame = 0;
        if (!sized || !inView || document.hidden || abort.signal.aborted) return;
        started ??= now;
        const elapsed = animate ? Math.min(5, (now - started) / 1000) : 5;
        const sweep = T.MathUtils.smootherstep(elapsed, 0, 4.9);
        const radius = (36 - 7 * sweep) * Math.max(1, 2.38 / camera.aspect);
        const angle = -0.24 + sweep * 0.32;
        camera.position.set(
          look.x + Math.sin(angle) * radius,
          radius * (0.94 - 0.25 * sweep),
          look.z + Math.cos(angle) * radius,
        );
        camera.lookAt(look);
        camera.updateMatrixWorld();
        update(elapsed, elapsed < 0.9 ? 0 : elapsed < 1.6 ? 1 : elapsed < 3.5 ? 2 : 3,palette.current);
        pins.forEach((el, i) => {
          const anchor = anchors[i];
          if (anchor) point.set(anchor.x, 1.85, anchor.z);
          else point.copy(hub).y = 3.4;
          point.project(camera);
          el.style.left = `${(point.x + 1) * 50}%`;
          el.style.top = `${(1 - point.y) * 50}%`;
          el.style.opacity = elapsed >= (anchor ? 0.2 + i * 0.29 : 3.1) ? '1' : '0';
        });
        try { pipeline.render(); }
        catch { abort.abort(); setFailed(true); return; }
        setReady(true);
        if (elapsed < 5) requestFrame();
        else {
          animate = false;
          setPlaying(false);
          try { sessionStorage.setItem('hedian_city_intro', 'seen'); } catch { /* optional */ }
        }
      }
    } catch {
      setFailed(true);
    }

    return () => {
      abort.abort();
      cancelAnimationFrame(frame);
      const assets = new Set<{ dispose: () => void }>();
      scene.traverse((o) => {
        if (o instanceof T.InstancedMesh) assets.add(o);
        if ("geometry" in o) {
          const item = o as T.Mesh;
          assets.add(item.geometry);
          for (const m of Array.isArray(item.material) ? item.material : [item.material]) {
            assets.add(m);
            for (const prop of Object.values(m)) {
              if (prop instanceof T.Texture) assets.add(prop);
            }
          }
        }
      });
      assets.forEach((a) => a.dispose());
      shadow?.shadow.dispose();
      composer?.passes.forEach((p) => p.dispose());
      composer?.dispose();
      env?.dispose();
      if (renderer) {
        renderer.dispose();
        renderer.forceContextLoss();
        renderer.domElement.remove();
      }
    };
  }, []);

  if (failed) return null;

  return (
    <>
      <div ref={hostRef} aria-hidden="true" className={`hd-city ${ready ? 'is-ready' : ''}`}>
        {candidate.memberRows.map((row,i)=><span key={i} data-pin="" data-over={!row.withinCap} style={{borderColor:colors[i]}}>
          <span>{row.station.replace(/站$/,'')} · {row.modeShort}<br/><b style={{color:colors[i]}}>{row.withinCap?formatSignedDelta(row.deltaSeconds):`超 ${formatSpan(row.overCapSeconds)}`}</b></span>
        </span>)}
        <span data-pin="hub" data-over={!candidate.withinCap}>{candidate.withinCap?'首选可协商':`首选 · ${candidate.overCapCount} 人超限`}</span>
      </div>
      {ready && <div className="hd-city-controls"><span>{city} · 路线示意</span><button type="button" className="hd-city-skip" onClick={() => seek.current(!playing)}>
        {playing ? <SkipForward size={15}/> : <RotateCcw size={15}/>}
        {playing ? '跳过开场' : '重播开场'}
      </button></div>}
    </>
  );
}
