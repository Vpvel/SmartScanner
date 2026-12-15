/**
 * ESM default-export shim for clipper-lib.
 * Process: run the CJS Clipper UMD source with a fake module object, then
 * export ClipperLib as the ESM default expected by PaddleOCR.js.
 */
import clipper_source from "../../node_modules/clipper-lib/clipper.js?raw";

// Fake CommonJS module container for the UMD bootstrap
const module_ref = { exports: {} };

// Evaluate Clipper with module/exports so `module.exports = ClipperLib` works
// eslint-disable-next-line no-new-func
const run_clipper = new Function("module", "exports", clipper_source);
run_clipper(module_ref, module_ref.exports);

// Resolve the ClipperLib object from CJS or global UMD fallback
const clipper_lib =
  module_ref.exports ||
  (typeof globalThis !== "undefined" ? globalThis.ClipperLib : null);

if (!clipper_lib) {
  throw new Error("Failed to load clipper-lib for PaddleOCR");
}

// Default export for `import ClipperLib from "clipper-lib"`
export default clipper_lib;
