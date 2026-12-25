import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
      "/_AMapService": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/packages/contracts/") || id.includes("\\packages\\contracts\\")) {
            return "contracts";
          }
          if (!id.includes("node_modules")) return undefined;
          const norm = id.replace(/\\/g, "/");
          if (norm.includes("/three/")) return "three";
          if (norm.includes("/echarts/") || norm.includes("/zrender/")) return "echarts";
          if (
            norm.includes("/react/") ||
            norm.includes("/react-dom/") ||
            norm.includes("/scheduler/")
          ) {
            return "react-vendor";
          }
          if (norm.includes("/zod/")) return "zod";
          if (norm.includes("/lucide-react/")) return "lucide";
          if (
            norm.includes("/qrcode/") ||
            norm.includes("/dijkstrajs/") ||
            norm.includes("/encode-utf8/")
          ) {
            return "qrcode";
          }
          return undefined;
        },
      },
    },
  },
});
