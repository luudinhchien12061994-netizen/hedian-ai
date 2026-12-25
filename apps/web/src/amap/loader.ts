declare global {
  interface Window {
    _AMapSecurityConfig?: {
      serviceHost: string;
    };
    AMap?: any;
  }
}

let loadPromise: Promise<any> | null = null;

export function loadAmapSdk(jsKey: string, securityProxyPath = "/_AMapService"): Promise<any> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser environment required"));
  }
  if (window.AMap) {
    return Promise.resolve(window.AMap);
  }
  if (!jsKey) {
    return Promise.reject(new Error("AMAP_JS_KEY 未配置"));
  }
  if (loadPromise) {
    return loadPromise;
  }

  window._AMapSecurityConfig = {
    serviceHost: `${window.location.origin}${securityProxyPath}`,
  };

  loadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.type = "text/javascript";
    script.async = true;
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(
      jsKey,
    )}&plugin=AMap.Scale,AMap.ToolBar,AMap.ControlBar`;
    script.onload = () => {
      if (window.AMap) {
        resolve(window.AMap);
      } else {
        loadPromise = null;
        reject(new Error("高德 JS API 2.0 加载未返回 AMap 实例"));
      }
    };
    script.onerror = () => {
      loadPromise = null;
      reject(new Error("高德 JS API 2.0 网络脚本加载失败"));
    };
    document.head.appendChild(script);
  });

  return loadPromise;
}
