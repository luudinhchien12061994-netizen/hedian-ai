import {useEffect,useRef,useState} from "react";
import * as T from "three";
import {EffectComposer} from "three/examples/jsm/postprocessing/EffectComposer.js";
import {RenderPass} from "three/examples/jsm/postprocessing/RenderPass.js";
import {UnrealBloomPass} from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import {OutputPass} from "three/examples/jsm/postprocessing/OutputPass.js";
import {RoomEnvironment} from "three/examples/jsm/environments/RoomEnvironment.js";
import {ArrowRight,RotateCcw} from "lucide-react";
import {anchors,buildCity,hub} from "./introCity";

const acts=["真实痛点","真实可达圈","公平算路网","直达高德"];
const captions=["多人约见面，地图中点不一定公平","避开江河与换乘阻隔，看清真实可达圈","按各人交通方式实算，先照顾最远的人","群里投票定局，一键导入高德专属地图"];
const ACT_SECONDS = 1.45;
const TOTAL_SECONDS = 6.0;
export default function SpatialIntro3D({currentSummary,onFinish}:{currentSummary:string|null;onFinish:()=>void}){
  const mount=useRef<HTMLDivElement>(null),labels=useRef<(HTMLSpanElement|null)[]>([]);
  const [step,setStep]=useState(0),[failed,setFailed]=useState(false),[fading,setFading]=useState(false);
  const playback=useRef({time:0,step:0,playing:true}),exit=useRef(onFinish),timer=useRef<number|undefined>(undefined);
  exit.current=onFinish;
  function finish(){
    if(timer.current!==undefined)return;
    setFading(true);timer.current=window.setTimeout(()=>exit.current(),350);
  }
  useEffect(()=>{
    const host=mount.current!,reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(42,1,.1,320);
    let renderer:T.WebGLRenderer|undefined,composer:EffectComposer|undefined,env:T.WebGLRenderTarget|undefined;
    let shadow:T.DirectionalLight|undefined,frame=0,orbit=-.17,drag:number|null=null;
    const abort=new AbortController(),options={signal:abort.signal};
    try{
      renderer=new T.WebGLRenderer({antialias:true,powerPreference:"high-performance"});
      const gl=renderer;host.append(gl.domElement);gl.setPixelRatio(Math.min(devicePixelRatio,1.45));
      gl.shadowMap.enabled=true;gl.shadowMap.type=T.PCFSoftShadowMap;gl.shadowMap.autoUpdate=false;gl.shadowMap.needsUpdate=true;
      gl.toneMapping=T.ACESFilmicToneMapping;gl.toneMappingExposure=1.05;
      scene.background=new T.Color("#071118");scene.fog=new T.FogExp2("#081620",host.clientWidth<600?.008:.0145);
      const room=new RoomEnvironment(),pmrem=new T.PMREMGenerator(gl);
      try{env=pmrem.fromScene(room,.04);scene.environment=env.texture;scene.environmentIntensity=.42;}finally{room.dispose();pmrem.dispose();}
      scene.add(new T.HemisphereLight(0xc7edff,0x37404a,1.15));
      shadow=new T.DirectionalLight(0xd8e9ff,2.1);shadow.position.set(-17,25,8);shadow.castShadow=true;
      Object.assign(shadow.shadow.camera,{left:-36,right:36,top:30,bottom:-30,far:90});shadow.shadow.mapSize.setScalar(host.clientWidth<700?1024:2048);shadow.shadow.camera.updateProjectionMatrix();shadow.shadow.bias=-.0005;shadow.shadow.normalBias=.02;scene.add(shadow);
      const fill=new T.PointLight(0x4bf4c9,26,18,1.6);fill.position.copy(hub).y=3.2;scene.add(fill);
      const rim=new T.DirectionalLight(0x6fb8ff,.55);rim.position.set(20,9,-24);scene.add(rim);
      composer=new EffectComposer(gl);composer.addPass(new RenderPass(scene,camera));
      // 克制 Bloom：高阈值只让灯带/信标发光，不再把会合点糊成白雾
      const bloom=new UnrealBloomPass(new T.Vector2(1,1),.46,.38,.84);
      composer.addPass(bloom);composer.addPass(new OutputPass());
      const update=buildCity(scene),pipeline=composer,s=playback.current;
      if(reduced){s.step=3;s.playing=false;setStep(3);}
      let sized=false,sizeTag="";
      // 用 ResizeObserver 跟容器走；任一维为 0 时不更新投影也不绘制，避免 aspect=0 → Infinity
      function resize(){const w=host.clientWidth,h=host.clientHeight;sized=w>0&&h>0;if(!sized)return;sizeTag=`${w}x${h}`;
        camera.aspect=w/h;camera.updateProjectionMatrix();gl.setSize(w,h);pipeline.setSize(w,h);}
      resize();const ro=new ResizeObserver(resize);ro.observe(host);abort.signal.addEventListener("abort",()=>ro.disconnect());
      host.addEventListener("pointerdown",e=>{drag=e.clientX;host.setPointerCapture(e.pointerId);},options);
      host.addEventListener("pointermove",e=>{if(drag!==null){orbit=T.MathUtils.clamp(orbit+(drag-e.clientX)*.004,-.75,.75);drag=e.clientX;}},options);
      host.addEventListener("lostpointercapture",()=>{drag=null;},options);
      gl.domElement.addEventListener("webglcontextlost",()=>setFailed(true),options);
      window.addEventListener("keydown",e=>{if(e.key==="Escape")finish();},options);
      const points=[...anchors.map(a=>new T.Vector3(a.x,2.6,a.z)),hub.clone().add(new T.Vector3(0,3.4,0))],projected=new T.Vector3();
      // 四幕运镜：全景建立 → 俯冲等时圈 → 聚焦流光汇聚 → 低角仰望微行程（临界阻尼插值，不跳变）
      const shots=[
        {r:36,h:.72,yaw:-.08,look:new T.Vector3(0,1.2,0)},
        {r:31,h:.6,yaw:.06,look:new T.Vector3(0,.6,0)},
        {r:25,h:.56,yaw:.18,look:new T.Vector3(hub.x*.6,1,hub.z*.6)},
        {r:20,h:.5,yaw:.3,look:new T.Vector3(hub.x+1.2,.9,hub.z+1)},
      ];
      const cam={r:shots[0].r*1.18,h:shots[0].h,yaw:shots[0].yaw,look:shots[0].look.clone()};
      if(reduced)Object.assign(cam,{...shots[3],look:shots[3].look.clone()});
      let last=performance.now(),elapsed=0,drawnTag="";
      function render(now:number){
        frame=requestAnimationFrame(render);
        const dt=T.MathUtils.clamp((now-last)/1000,0,.12);last=now; // rAF 时间戳可能早于 performance.now()，防负值
        if(!sized)return;
        if(s.playing){s.time+=dt;const next=T.MathUtils.clamp(Math.floor(s.time/ACT_SECONDS),0,3);if(next!==s.step){s.step=next;setStep(next);}if(s.time>=TOTAL_SECONDS)finish();}
        // 减少动态效果：画面静止时不重复渲染，只有切幕 / 拖动 / 尺寸变化 / 重播时才重绘
        const tag=`${s.step}|${orbit}|${sizeTag}`;
        if(reduced&&!s.playing&&tag===drawnTag)return;
        drawnTag=tag;
        if(!reduced||s.playing)elapsed+=dt;
        const shot=shots[T.MathUtils.clamp(s.step,0,3)],k=reduced?1:1-Math.exp(-dt*1.6);
        cam.r+=(shot.r-cam.r)*k;cam.h+=(shot.h-cam.h)*k;cam.yaw+=(shot.yaw-cam.yaw)*k;cam.look.lerp(shot.look,k);
        const radius=cam.r*(camera.aspect<1?1.06/camera.aspect:1);
        const angle=orbit+cam.yaw+Math.sin(elapsed*.09)*.08;
        camera.position.set(cam.look.x+Math.sin(angle)*radius,radius*cam.h,cam.look.z+Math.cos(angle)*radius);camera.lookAt(cam.look);camera.updateMatrixWorld();
        update(elapsed,s.step);pipeline.render();
        points.forEach((p,i)=>{const el=labels.current[i];if(!el)return;projected.copy(p).project(camera);
          el.style.left=`${(projected.x+1)*50}%`;el.style.top=`${(1-projected.y)*50}%`;el.hidden=i===4&&s.step===0;});
      }
      frame=requestAnimationFrame(render);
      // three r174 的 UnrealBloomPass.dispose() 漏掉了高通材质
      abort.signal.addEventListener("abort",()=>bloom.materialHighPassFilter.dispose());
    }catch{setFailed(true);}
    return ()=>{
      abort.abort();cancelAnimationFrame(frame);clearTimeout(timer.current);timer.current=undefined;
      const assets=new Set<{dispose:()=>void}>();
      scene.traverse(o=>{if(o instanceof T.InstancedMesh)assets.add(o);
        if("geometry" in o){const item=o as T.Mesh;assets.add(item.geometry);
          for(const m of Array.isArray(item.material)?item.material:[item.material]){assets.add(m);for(const prop of Object.values(m))if(prop instanceof T.Texture)assets.add(prop);}}});
      assets.forEach(a=>a.dispose());shadow?.shadow.dispose();composer?.passes.forEach(p=>p.dispose());composer?.dispose();env?.dispose();
      if(renderer){renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();}
    };
  },[]);
  const choose=(i:number)=>{Object.assign(playback.current,{step:i,time:i*ACT_SECONDS,playing:false});setStep(i);};
  return <section aria-label="合点 AI 空间导览" className={`intro-screen ${fading?"leaving":""}`}>
    <div className="intro-stage" ref={mount}/>
    <header className="intro-head"><div><strong>合点 AI</strong><small>多人跨区公平约见面 · 高德真实路网</small></div><button onClick={finish}>立即进入沙盘 <ArrowRight size={15}/></button></header>
    {failed?<div className="intro-fallback">空间导览 · {captions[step]}</div>:<div className="intro-labels">{[...anchors.map(a=>a.label),currentSummary?`实算 · ${currentSummary}`:"公平会合点"].map((text,i)=><span key={i} ref={el=>{labels.current[i]=el;}}>{text}</span>)}</div>}
    <footer className="intro-foot"><div><small>{currentSummary?`真实沙盘已就绪（${currentSummary}）· 可随时跳过`:"正在为你加载真实路网沙盘 · 随时可跳过"}</small><h2>{captions[step]}</h2><button title="重播" aria-label="重播" onClick={()=>{Object.assign(playback.current,{time:0,step:0,playing:true});setStep(0);}}><RotateCcw size={17}/></button></div>
      <nav>{acts.map((s,i)=><button key={s} aria-pressed={i===step} onClick={()=>choose(i)}><b>0{i+1}</b>{s}</button>)}</nav>
    </footer>
  </section>;
}
