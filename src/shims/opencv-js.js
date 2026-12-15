/**
 * ESM default-export shim for @techstark/opencv-js.
 * Process: load the UMD build as a classic <script> so `this` binds to
 * window (ESM import leaves `this` undefined), then export globalThis.cv.
 */
import opencv_url from "../../node_modules/@techstark/opencv-js/dist/opencv.js?url";

/**
 * Inject OpenCV as a classic script and resolve the global cv Module.
 */
const load_opencv_global = () =>
  new Promise((resolve_fn, reject_fn) => {
    // Reuse if another import already loaded OpenCV
    if (globalThis.cv) {
      resolve_fn(globalThis.cv);
      return;
    }

    const script_element = document.createElement("script");
    script_element.src = opencv_url;
    script_element.async = true;
    script_element.onload = () => {
      if (globalThis.cv) {
        resolve_fn(globalThis.cv);
        return;
      }
      reject_fn(new Error("OpenCV script loaded but globalThis.cv is missing"));
    };
    script_element.onerror = () => {
      reject_fn(new Error("Failed to load @techstark/opencv-js script"));
    };
    document.head.appendChild(script_element);
  });

// Top-level await is OK — PaddleOCR only loads this via dynamic import()
const opencv_export = await load_opencv_global();

export default opencv_export;
