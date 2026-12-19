/**
 * Image helpers for scan preview storage and OCR prep.
 * Process: downscale large WIA scan data-URLs so save/OCR stays responsive
 * in the browser without dropping the visible preview quality too far.
 */
import { logError, logInfo } from "./common";

/**
 * Load a data URL into an HTMLImageElement.
 * @param {string} image_url - data: or http(s) image URL
 * @returns {Promise<HTMLImageElement>}
 */
export const load_image_element = (image_url) =>
  new Promise((resolve_fn, reject_fn) => {
    const image_element = new Image();
    image_element.onload = () => resolve_fn(image_element);
    image_element.onerror = () => reject_fn(new Error("Failed to load scan image"));
    image_element.src = image_url;
  });

/**
 * Downscale a scan data-URL for storage / OCR.
 * @param {string} image_url - Original scan image
 * @param {number} max_width - Max width in pixels
 * @param {number} jpeg_quality - JPEG quality 0-1
 * @returns {Promise<string>} Compressed data URL
 */
export const downscale_image_url = async (
  image_url,
  max_width = 1400,
  jpeg_quality = 0.72,
  options = {}
) => {
  const { force_jpeg = false } = options;
  try {
    if (!image_url) {
      return image_url;
    }
    const is_jpeg = /^data:image\/jpe?g;/i.test(image_url);
    const is_svg = image_url.startsWith("data:image/svg+xml");

    // Skip non-raster SVGs unless JPEG conversion is explicitly requested
    if (is_svg && !force_jpeg) {
      return image_url;
    }

    const image_element = await load_image_element(image_url);
    const source_width = image_element.naturalWidth || image_element.width;
    const source_height = image_element.naturalHeight || image_element.height;

    // Already small enough AND already JPEG (when forced) — keep original
    if (source_width <= max_width && image_url.length < 1_500_000 && (!force_jpeg || is_jpeg)) {
      return image_url;
    }

    const scale_ratio = Math.min(1, max_width / source_width);
    const target_width = Math.max(1, Math.round(source_width * scale_ratio));
    const target_height = Math.max(1, Math.round(source_height * scale_ratio));

    const canvas_element = document.createElement("canvas");
    canvas_element.width = target_width;
    canvas_element.height = target_height;
    const canvas_context = canvas_element.getContext("2d");
    // Fill white background so transparent PNG/SVG inputs render cleanly in JPG
    canvas_context.fillStyle = "#ffffff";
    canvas_context.fillRect(0, 0, target_width, target_height);
    canvas_context.drawImage(image_element, 0, 0, target_width, target_height);

    const compressed_url = canvas_element.toDataURL("image/jpeg", jpeg_quality);
    logInfo("Scan image converted to JPEG for save/OCR", {
      source_width,
      source_height,
      target_width,
      target_height,
      original_length: image_url.length,
      compressed_length: compressed_url.length,
      converted_to_jpeg: !is_jpeg,
    });
    return compressed_url;
  } catch (error_data) {
    logError("Image downscale failed — using original", {
      error_message: error_data.message,
    });
    return image_url;
  }
};

/**
 * Prepare all scanned pages for persistence and OCR.
 * Always encode as JPG (image/jpeg) so local storage saves page_N.jpg files.
 */
export const prepare_pages_for_storage = async (page_list = []) => {
  const prepared_pages = [];
  for (const page_item of page_list) {
    const raw_url = String(page_item?.image_url || "");
    const is_raster_image = /^data:image\//i.test(raw_url);
    // Keep high quality (2400px / 0.92 JPEG) for images; preserve PDFs/docs as-is
    const processed_url = is_raster_image
      ? await downscale_image_url(raw_url, 2400, 0.92, {
          force_jpeg: true,
        })
      : raw_url;
    prepared_pages.push({
      ...page_item,
      image_url: processed_url,
    });
  }
  return prepared_pages;
};

/**
 * Fast single-image OCR prep for auto/scan flows.
 * Process: cap width, light grayscale contrast, JPEG encode — one variant only.
 * @param {string} image_url
 * @param {object} [options]
 * @returns {Promise<{variant_name:string, image_url:string, width:number, height:number}>}
 */
export const prepare_fast_ocr_image = async (image_url, options = {}) => {
  // Cap width so full-page WIA scans OCR in seconds, not minutes
  const max_width = options.max_width ?? 1600;
  const jpeg_quality = options.jpeg_quality ?? 0.85;

  const source_image = await load_image_element(image_url);
  const source_width = source_image.naturalWidth || source_image.width;
  const source_height = source_image.naturalHeight || source_image.height;

  // Downscale large pages; lightly upscale tiny crops only
  const scale_ratio =
    source_width > max_width
      ? max_width / source_width
      : source_width < 700
        ? Math.min(2, 1000 / source_width)
        : 1;
  const target_width = Math.max(1, Math.round(source_width * scale_ratio));
  const target_height = Math.max(1, Math.round(source_height * scale_ratio));

  const canvas_element = document.createElement("canvas");
  canvas_element.width = target_width;
  canvas_element.height = target_height;
  const canvas_context = canvas_element.getContext("2d", { willReadFrequently: true });
  canvas_context.fillStyle = "#ffffff";
  canvas_context.fillRect(0, 0, target_width, target_height);
  canvas_context.imageSmoothingEnabled = true;
  canvas_context.imageSmoothingQuality = "high";
  canvas_context.drawImage(source_image, 0, 0, target_width, target_height);

  // Quick contrast boost in grayscale without multi-variant work
  const image_data = canvas_context.getImageData(0, 0, target_width, target_height);
  const pixel_data = image_data.data;
  for (let index_number = 0; index_number < pixel_data.length; index_number += 4) {
    const gray_value = Math.round(
      pixel_data[index_number] * 0.299 +
        pixel_data[index_number + 1] * 0.587 +
        pixel_data[index_number + 2] * 0.114
    );
    // Mild stretch around midtones for clearer ink
    const boosted_value = Math.min(255, Math.max(0, Math.round((gray_value - 128) * 1.25 + 128)));
    pixel_data[index_number] = boosted_value;
    pixel_data[index_number + 1] = boosted_value;
    pixel_data[index_number + 2] = boosted_value;
  }
  canvas_context.putImageData(image_data, 0, 0);

  const prepared_url = canvas_element.toDataURL("image/jpeg", jpeg_quality);
  logInfo("Fast OCR image prepared", {
    source_width,
    source_height,
    target_width,
    target_height,
  });

  return {
    variant_name: "fast_contrast",
    image_url: prepared_url,
    width: target_width,
    height: target_height,
  };
};

/**
 * Build high-contrast OCR-ready variants from an image.
 * Process: upscale small regions, grayscale, contrast stretch, binarize,
 * sharpen, and pad — then return PNG data URLs for multi-pass OCR.
 * @param {string} image_url
 * @param {object} [options]
 * @returns {Promise<Array<{variant_name:string, image_url:string}>>}
 */
export const preprocess_image_for_ocr = async (image_url, options = {}) => {
  const {
    target_min_width = 1600,
    target_min_height = 200,
    pad_pixels = 24,
  } = options;

  const source_image = await load_image_element(image_url);
  const source_width = source_image.naturalWidth || source_image.width;
  const source_height = source_image.naturalHeight || source_image.height;

  // Upscale small crops — tiny selections are the main cause of ~35% confidence
  const width_scale = source_width < target_min_width ? target_min_width / source_width : 1;
  const height_scale = source_height < target_min_height ? target_min_height / source_height : 1;
  const scale_ratio = Math.max(width_scale, height_scale, 1);
  // Cap upscale so huge pages stay workable in-browser
  const safe_scale = Math.min(scale_ratio, 4);

  const scaled_width = Math.max(1, Math.round(source_width * safe_scale));
  const scaled_height = Math.max(1, Math.round(source_height * safe_scale));
  const canvas_width = scaled_width + pad_pixels * 2;
  const canvas_height = scaled_height + pad_pixels * 2;

  const base_canvas = document.createElement("canvas");
  base_canvas.width = canvas_width;
  base_canvas.height = canvas_height;
  const base_context = base_canvas.getContext("2d", { willReadFrequently: true });
  base_context.fillStyle = "#ffffff";
  base_context.fillRect(0, 0, canvas_width, canvas_height);
  base_context.imageSmoothingEnabled = true;
  base_context.imageSmoothingQuality = "high";
  base_context.drawImage(source_image, pad_pixels, pad_pixels, scaled_width, scaled_height);

  /**
   * Read pixels, convert to grayscale array, return helpers.
   */
  const get_gray_pixels = (canvas_element) => {
    const context = canvas_element.getContext("2d", { willReadFrequently: true });
    const image_data = context.getImageData(0, 0, canvas_element.width, canvas_element.height);
    const pixel_data = image_data.data;
    const gray_values = new Uint8ClampedArray(canvas_element.width * canvas_element.height);
    for (let index_number = 0, gray_index = 0; index_number < pixel_data.length; index_number += 4, gray_index += 1) {
      // Luma-weighted grayscale
      gray_values[gray_index] = Math.round(
        pixel_data[index_number] * 0.299 +
          pixel_data[index_number + 1] * 0.587 +
          pixel_data[index_number + 2] * 0.114
      );
    }
    return { image_data, pixel_data, gray_values };
  };

  /**
   * Write grayscale/binary values back into RGBA canvas.
   */
  const write_gray_to_canvas = (canvas_element, gray_values) => {
    const context = canvas_element.getContext("2d");
    const image_data = context.createImageData(canvas_element.width, canvas_element.height);
    for (let gray_index = 0; gray_index < gray_values.length; gray_index += 1) {
      const pixel_index = gray_index * 4;
      const tone_value = gray_values[gray_index];
      image_data.data[pixel_index] = tone_value;
      image_data.data[pixel_index + 1] = tone_value;
      image_data.data[pixel_index + 2] = tone_value;
      image_data.data[pixel_index + 3] = 255;
    }
    context.putImageData(image_data, 0, 0);
  };

  /**
   * Contrast stretch using percentile clip.
   */
  const stretch_contrast = (gray_values) => {
    const sample_values = Array.from(gray_values).sort((left_value, right_value) => left_value - right_value);
    const low_value = sample_values[Math.floor(sample_values.length * 0.02)] ?? 0;
    const high_value = sample_values[Math.floor(sample_values.length * 0.98)] ?? 255;
    const range_value = Math.max(1, high_value - low_value);
    const output_values = new Uint8ClampedArray(gray_values.length);
    for (let index_number = 0; index_number < gray_values.length; index_number += 1) {
      output_values[index_number] = Math.round(
        Math.min(255, Math.max(0, ((gray_values[index_number] - low_value) / range_value) * 255))
      );
    }
    return output_values;
  };

  /**
   * Simple global threshold around Otsu-like mean of stretched image.
   */
  const binarize_pixels = (gray_values) => {
    let sum_value = 0;
    for (let index_number = 0; index_number < gray_values.length; index_number += 1) {
      sum_value += gray_values[index_number];
    }
    const mean_value = sum_value / gray_values.length;
    const threshold_value = Math.min(200, Math.max(90, mean_value * 0.92));
    const output_values = new Uint8ClampedArray(gray_values.length);
    for (let index_number = 0; index_number < gray_values.length; index_number += 1) {
      output_values[index_number] = gray_values[index_number] > threshold_value ? 255 : 0;
    }
    return output_values;
  };

  /**
   * Light sharpen via unsharp-style kernel on grayscale.
   */
  const sharpen_pixels = (gray_values, width_value, height_value) => {
    const output_values = new Uint8ClampedArray(gray_values.length);
    for (let row_index = 0; row_index < height_value; row_index += 1) {
      for (let column_index = 0; column_index < width_value; column_index += 1) {
        const center_index = row_index * width_value + column_index;
        if (row_index === 0 || column_index === 0 || row_index === height_value - 1 || column_index === width_value - 1) {
          output_values[center_index] = gray_values[center_index];
          continue;
        }
        const center_value = gray_values[center_index] * 5;
        const neighbor_sum =
          gray_values[center_index - 1] +
          gray_values[center_index + 1] +
          gray_values[center_index - width_value] +
          gray_values[center_index + width_value];
        output_values[center_index] = Math.min(255, Math.max(0, center_value - neighbor_sum));
      }
    }
    return output_values;
  };

  const { gray_values } = get_gray_pixels(base_canvas);
  const contrast_values = stretch_contrast(gray_values);
  const sharp_values = sharpen_pixels(contrast_values, canvas_width, canvas_height);
  const binary_values = binarize_pixels(sharp_values);

  const gray_canvas = document.createElement("canvas");
  gray_canvas.width = canvas_width;
  gray_canvas.height = canvas_height;
  write_gray_to_canvas(gray_canvas, contrast_values);

  const sharp_canvas = document.createElement("canvas");
  sharp_canvas.width = canvas_width;
  sharp_canvas.height = canvas_height;
  write_gray_to_canvas(sharp_canvas, sharp_values);

  const binary_canvas = document.createElement("canvas");
  binary_canvas.width = canvas_width;
  binary_canvas.height = canvas_height;
  write_gray_to_canvas(binary_canvas, binary_values);

  const variant_list = [
    { variant_name: "padded_color", image_url: base_canvas.toDataURL("image/png") },
    { variant_name: "contrast_gray", image_url: gray_canvas.toDataURL("image/png") },
    { variant_name: "sharpened_gray", image_url: sharp_canvas.toDataURL("image/png") },
    { variant_name: "binary", image_url: binary_canvas.toDataURL("image/png") },
  ];

  logInfo("OCR preprocessing variants ready", {
    source_width,
    source_height,
    canvas_width,
    canvas_height,
    safe_scale,
    variant_count: variant_list.length,
  });

  return variant_list;
};

/**
 * Crop a region from an image using normalized 0-1 box coordinates.
 * @param {string} image_url - Source image data URL
 * @param {{x:number,y:number,width:number,height:number}} crop_box - Normalized box
 * @returns {Promise<{cropped_image_url:string, pixel_box:object}>}
 */
export const crop_image_region = async (image_url, crop_box) => {
  if (!image_url) {
    throw new Error("No image available to crop");
  }
  if (!crop_box || crop_box.width < 0.01 || crop_box.height < 0.01) {
    throw new Error("Select a larger crop area");
  }

  const image_element = await load_image_element(image_url);
  const source_width = image_element.naturalWidth || image_element.width;
  const source_height = image_element.naturalHeight || image_element.height;

  // Expand crop slightly so edge characters are not clipped (helps accuracy)
  const pad_ratio = 0.012;
  const expanded_x = Math.max(0, crop_box.x - pad_ratio);
  const expanded_y = Math.max(0, crop_box.y - pad_ratio);
  const expanded_right = Math.min(1, crop_box.x + crop_box.width + pad_ratio);
  const expanded_bottom = Math.min(1, crop_box.y + crop_box.height + pad_ratio);

  // Convert normalized box to pixel coordinates on the source image
  const pixel_x = Math.max(0, Math.floor(expanded_x * source_width));
  const pixel_y = Math.max(0, Math.floor(expanded_y * source_height));
  const pixel_width = Math.max(1, Math.floor((expanded_right - expanded_x) * source_width));
  const pixel_height = Math.max(1, Math.floor((expanded_bottom - expanded_y) * source_height));
  const safe_width = Math.min(pixel_width, source_width - pixel_x);
  const safe_height = Math.min(pixel_height, source_height - pixel_y);

  const canvas_element = document.createElement("canvas");
  canvas_element.width = safe_width;
  canvas_element.height = safe_height;
  const canvas_context = canvas_element.getContext("2d");
  canvas_context.drawImage(
    image_element,
    pixel_x,
    pixel_y,
    safe_width,
    safe_height,
    0,
    0,
    safe_width,
    safe_height
  );

  const cropped_image_url = canvas_element.toDataURL("image/png");
  logInfo("Image region cropped for OCR", {
    pixel_x,
    pixel_y,
    safe_width,
    safe_height,
  });

  return {
    cropped_image_url,
    pixel_box: {
      x: pixel_x,
      y: pixel_y,
      width: safe_width,
      height: safe_height,
    },
  };
};

const extract_base64_parts = (data_url = "") => {
  const match = String(data_url || "").match(/^data:([^;]+);base64,(.+)$/i);
  if (!match) return null;
  return {
    mime_type: match[1] || "application/octet-stream",
    base64_data: match[2] || "",
    data_url: String(data_url),
  };
};

/**
 * Prepare compact Base64 image payloads for direct storage inside Cloud Firestore & FCM.
 * Enforces a safe total byte budget (< 1 MiB Firestore doc cap) by compressing raster images.
 */
export const prepare_firestore_base64_images = async (
  raw_pages = [],
  max_total_bytes = 680000
) => {
  if (!Array.isArray(raw_pages) || raw_pages.length === 0) {
    return [];
  }

  const results = [];
  let running_bytes = 0;
  const per_image_budget = Math.max(
    90000,
    Math.floor(max_total_bytes / Math.max(1, raw_pages.length))
  );

  for (let idx = 0; idx < raw_pages.length; idx += 1) {
    const page_item = raw_pages[idx] || {};
    const raw_url = String(page_item.image_url || page_item.image_base64_url || "");
    if (!raw_url.startsWith("data:")) {
      continue;
    }

    let final_url = raw_url;
    const is_raster = /^data:image\//i.test(raw_url);
    if (is_raster) {
      if (final_url.length > per_image_budget) {
        final_url = await downscale_image_url(raw_url, 1000, 0.62, { force_jpeg: true });
      }
      if (final_url.length > per_image_budget) {
        final_url = await downscale_image_url(raw_url, 720, 0.48, { force_jpeg: true });
      }
      if (final_url.length > per_image_budget) {
        final_url = await downscale_image_url(raw_url, 520, 0.38, { force_jpeg: true });
      }
    }

    const parts = extract_base64_parts(final_url);
    if (!parts) continue;

    const entry_bytes = parts.data_url.length;
    if (running_bytes + entry_bytes > max_total_bytes) {
      // One final tight attempt for raster images if budget is nearly full
      if (is_raster) {
        const tight_url = await downscale_image_url(raw_url, 400, 0.35, { force_jpeg: true });
        const tight_parts = extract_base64_parts(tight_url);
        if (tight_parts && running_bytes + tight_parts.data_url.length <= max_total_bytes) {
          final_url = tight_url;
        } else {
          continue;
        }
      } else {
        continue;
      }
    }

    const final_parts = extract_base64_parts(final_url);
    if (!final_parts) continue;
    running_bytes += final_parts.data_url.length;

    const raw_name =
      page_item.file_name ||
      page_item.original_name ||
      `page_${idx + 1}.${final_parts.mime_type.includes("pdf") ? "pdf" : "jpg"}`;

    results.push({
      page_id: page_item.page_id || `PAGE_${idx + 1}`,
      file_name: String(raw_name),
      original_name: page_item.original_name || String(raw_name),
      mime_type: final_parts.mime_type,
      source: page_item.source || "upload",
      base64_data: final_parts.base64_data,
      image_base64_url: final_parts.data_url,
      size_bytes: final_parts.data_url.length,
    });
  }

  return results;
};
