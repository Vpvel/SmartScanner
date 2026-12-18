/**
 * Vite configuration for SmartScanner.
 * Process: load React + Tailwind, shim CJS deps used by PaddleOCR.js
 * (clipper-lib, opencv-js), force CJS interop, allow ORT WASM.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Absolute project root for alias resolution
const project_root = path.dirname(fileURLToPath(import.meta.url));

/**
 * Route PaddleOCR CJS packages through ESM default-export shims.
 */
const paddle_cjs_shim_plugin = () => ({
  name: "paddle-cjs-default-export",
  enforce: "pre",
  resolveId(source_id) {
    if (source_id === "clipper-lib") {
      return path.resolve(project_root, "src/shims/clipper-lib.js");
    }
    if (source_id === "@techstark/opencv-js") {
      return path.resolve(project_root, "src/shims/opencv-js.js");
    }
    return null;
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), paddle_cjs_shim_plugin()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/bridge": {
        target: "http://127.0.0.1:3920",
        changeOrigin: true,
        rewrite: (route_path) => route_path.replace(/^\/bridge/, ""),
      },
    },
  },
  assetsInclude: ["**/*.wasm"],
  optimizeDeps: {
    // Prebundle OpenCV with default interop for the shim import path
    include: ["@techstark/opencv-js/dist/opencv.js"],
    needsInterop: ["@techstark/opencv-js", "@techstark/opencv-js/dist/opencv.js", "clipper-lib"],
    exclude: ["onnxruntime-web", "@paddleocr/paddleocr-js"],
  },
  worker: {
    format: "es",
  },
});
