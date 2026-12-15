/**
 * ImageCropSelector — drag-to-select crop box over a scanned image.
 * Process: track pointer drag in image coordinates, expose normalized
 * crop box (0-1) to parent for region OCR.
 */
import { useRef, useState } from "react";

export default function ImageCropSelector({
  image_url,
  zoom_percent = 100,
  crop_box,
  on_crop_change,
  is_crop_enabled = true,
}) {
  const image_ref = useRef(null);
  const [is_dragging, set_is_dragging] = useState(false);
  const [drag_start, set_drag_start] = useState(null);

  /**
   * Map pointer event to normalized x/y inside the displayed image.
   */
  const get_normalized_point = (event_data) => {
    const image_element = image_ref.current;
    if (!image_element) {
      return null;
    }
    const bound_rect = image_element.getBoundingClientRect();
    if (bound_rect.width <= 0 || bound_rect.height <= 0) {
      return null;
    }
    const point_x = (event_data.clientX - bound_rect.left) / bound_rect.width;
    const point_y = (event_data.clientY - bound_rect.top) / bound_rect.height;
    return {
      x: Math.min(1, Math.max(0, point_x)),
      y: Math.min(1, Math.max(0, point_y)),
    };
  };

  const handle_pointer_down = (event_data) => {
    if (!is_crop_enabled) {
      return;
    }
    const start_point = get_normalized_point(event_data);
    if (!start_point) {
      return;
    }
    event_data.currentTarget.setPointerCapture?.(event_data.pointerId);
    set_is_dragging(true);
    set_drag_start(start_point);
    on_crop_change({
      x: start_point.x,
      y: start_point.y,
      width: 0,
      height: 0,
    });
  };

  const handle_pointer_move = (event_data) => {
    if (!is_dragging || !drag_start) {
      return;
    }
    const current_point = get_normalized_point(event_data);
    if (!current_point) {
      return;
    }
    const next_x = Math.min(drag_start.x, current_point.x);
    const next_y = Math.min(drag_start.y, current_point.y);
    const next_width = Math.abs(current_point.x - drag_start.x);
    const next_height = Math.abs(current_point.y - drag_start.y);
    on_crop_change({
      x: next_x,
      y: next_y,
      width: next_width,
      height: next_height,
    });
  };

  const handle_pointer_up = () => {
    set_is_dragging(false);
    set_drag_start(null);
  };

  return (
    <div
      className={`relative mx-auto w-fit select-none ${is_crop_enabled ? "cursor-crosshair" : ""}`}
      style={{
        transform: `scale(${zoom_percent / 100})`,
        transformOrigin: "top center",
      }}
      onPointerDown={handle_pointer_down}
      onPointerMove={handle_pointer_move}
      onPointerUp={handle_pointer_up}
      onPointerLeave={handle_pointer_up}
    >
      <img
        ref={image_ref}
        src={image_url}
        alt="Scanned document crop target"
        className="max-h-[620px] rounded bg-white shadow"
        draggable={false}
      />
      {crop_box && crop_box.width > 0.005 && crop_box.height > 0.005 ? (
        <div
          className="pointer-events-none absolute border-2 border-blue-600 bg-blue-500/15"
          style={{
            left: `${crop_box.x * 100}%`,
            top: `${crop_box.y * 100}%`,
            width: `${crop_box.width * 100}%`,
            height: `${crop_box.height * 100}%`,
          }}
        />
      ) : null}
    </div>
  );
}
