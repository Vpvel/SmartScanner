/**
 * CameraCaptureModal — live camera viewfinder + Android runtime permission & native fallback.
 * Process: inspect runtime camera permission via Permissions API, request stream
 * with progressive Android constraints, guide Android users if runtime permission
 * is denied or HTTP-blocked, capture high-resolution frames as JPEG, and release
 * camera tracks on close.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SwitchCamera,
  X,
} from "lucide-react";
import {
  get_camera_error_guidance,
  get_camera_permission_state,
  is_android_device,
  request_camera_stream,
} from "../../utils/androidPermissions";

export default function CameraCaptureModal({
  is_open,
  on_close,
  on_capture,
  on_native_file_select,
}) {
  const video_ref = useRef(null);
  const stream_ref = useRef(null);
  const native_input_ref = useRef(null);

  const [facing_mode, set_facing_mode] = useState("environment");
  const [video_devices, set_video_devices] = useState([]);
  const [selected_device_id, set_selected_device_id] = useState("");
  const [is_starting, set_is_starting] = useState(false);
  const [permission_status, set_permission_status] = useState("unknown");
  const [error_guidance, set_error_guidance] = useState(null);
  const [captured_url, set_captured_url] = useState("");
  const [captured_count, set_captured_count] = useState(0);
  const is_android = is_android_device();

  const stop_stream = useCallback(() => {
    if (stream_ref.current) {
      stream_ref.current.getTracks().forEach((track) => track.stop());
      stream_ref.current = null;
    }
    if (video_ref.current) {
      video_ref.current.srcObject = null;
    }
  }, []);

  const start_camera = useCallback(
    async (target_facing = facing_mode, target_device_id = "") => {
      stop_stream();
      set_error_guidance(null);
      set_is_starting(true);

      const env_state = await get_camera_permission_state();
      set_permission_status(env_state.permission_state);

      try {
        if (!env_state.is_secure_context || !env_state.has_media_devices) {
          set_error_guidance(
            get_camera_error_guidance(
              { name: "MediaDevicesUnavailable" },
              {
                is_android: env_state.is_android,
                is_secure_context: env_state.is_secure_context,
              }
            )
          );
          return;
        }

        const media_stream = await request_camera_stream({
          facing_mode: target_facing,
          device_id: target_device_id,
        });

        set_permission_status("granted");
        stream_ref.current = media_stream;
        if (video_ref.current) {
          video_ref.current.srcObject = media_stream;
          await video_ref.current.play().catch(() => {});
        }

        if (typeof navigator.mediaDevices?.enumerateDevices === "function") {
          const all_devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
          const cams = all_devices.filter((dev) => dev.kind === "videoinput");
          set_video_devices(cams);
          const active_track = media_stream.getVideoTracks()[0];
          const active_id = active_track?.getSettings?.()?.deviceId || "";
          if (active_id) {
            set_selected_device_id(active_id);
          }
        }
      } catch (error_data) {
        const refreshed = await get_camera_permission_state();
        const next_status =
          error_data?.name === "NotAllowedError" || error_data?.name === "PermissionDeniedError"
            ? "denied"
            : refreshed.permission_state;
        set_permission_status(next_status);
        set_error_guidance(
          get_camera_error_guidance(error_data, {
            is_android: refreshed.is_android,
            is_secure_context: refreshed.is_secure_context,
          })
        );
      } finally {
        set_is_starting(false);
      }
    },
    [facing_mode, stop_stream]
  );

  useEffect(() => {
    if (!is_open) {
      stop_stream();
      set_captured_url("");
      set_captured_count(0);
      set_error_guidance(null);
      return undefined;
    }

    start_camera(facing_mode, "");
    return () => {
      stop_stream();
    };
    // Only restart when modal opens/closes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [is_open]);

  if (!is_open) {
    return null;
  }

  const handle_switch_camera = () => {
    if (video_devices.length > 1 && selected_device_id) {
      const current_idx = video_devices.findIndex((dev) => dev.deviceId === selected_device_id);
      const next_device = video_devices[(current_idx + 1) % video_devices.length];
      if (next_device?.deviceId) {
        set_selected_device_id(next_device.deviceId);
        start_camera(facing_mode, next_device.deviceId);
        return;
      }
    }
    const next_facing = facing_mode === "environment" ? "user" : "environment";
    set_facing_mode(next_facing);
    set_selected_device_id("");
    start_camera(next_facing, "");
  };

  const handle_snap_frame = () => {
    const video_el = video_ref.current;
    if (!video_el || !video_el.videoWidth || !video_el.videoHeight) {
      set_error_guidance({
        title: "Camera feed is still warming up",
        detail: "Wait a moment for the live preview to appear, then tap Capture Photo.",
        can_retry_permission: true,
      });
      return;
    }
    const canvas_el = document.createElement("canvas");
    canvas_el.width = video_el.videoWidth;
    canvas_el.height = video_el.videoHeight;
    const ctx = canvas_el.getContext("2d");
    ctx.drawImage(video_el, 0, 0, canvas_el.width, canvas_el.height);
    const data_url = canvas_el.toDataURL("image/jpeg", 0.92);
    set_captured_url(data_url);
  };

  const handle_confirm_capture = async (keep_open = false) => {
    if (!captured_url) return;
    await on_capture(captured_url);
    set_captured_url("");
    if (keep_open) {
      set_captured_count((prev) => prev + 1);
    } else {
      stop_stream();
      on_close();
    }
  };

  const handle_native_change = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length === 0) return;
    if (typeof on_native_file_select === "function") {
      await on_native_file_select(files);
    }
    stop_stream();
    on_close();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <button
        type="button"
        className="absolute inset-0 bg-slate-950/75 backdrop-blur-xs"
        aria-label="Close camera capture"
        onClick={on_close}
      />

      <div className="relative z-10 flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-slate-900 pb-[env(safe-area-inset-bottom)] text-white shadow-2xl sm:max-w-2xl sm:rounded-2xl sm:pb-0">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Camera size={17} className="shrink-0 text-blue-400" />
              <h3 className="truncate text-sm font-semibold sm:text-base">
                Capture Photo / Document
              </h3>
              {permission_status === "granted" ? (
                <span className="hidden items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300 sm:inline-flex">
                  <ShieldCheck size={11} />
                  Allowed
                </span>
              ) : null}
            </div>
            <p className="text-[11px] text-slate-400">
              {captured_count > 0
                ? `${captured_count} photo(s) added · capture next or close`
                : "Frame vehicle plate, DC/invoice, or slip clearly"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {!captured_url && !error_guidance ? (
              <button
                type="button"
                onClick={handle_switch_camera}
                disabled={is_starting}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-2.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
                title="Switch front / rear camera"
              >
                <SwitchCamera size={15} />
                <span className="hidden sm:inline">Switch</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={on_close}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-800 hover:text-white"
              aria-label="Close camera modal"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Viewfinder / Preview */}
        <div className="relative flex min-h-[260px] flex-1 items-center justify-center bg-black sm:min-h-[360px]">
          {captured_url ? (
            <img
              src={captured_url}
              alt="Captured preview"
              className="max-h-[60dvh] w-full object-contain"
            />
          ) : error_guidance ? (
            <div className="max-w-md px-5 py-7 text-center">
              <ShieldAlert size={36} className="mx-auto mb-3 text-amber-400" />
              <p className="text-sm font-semibold text-white">{error_guidance.title}</p>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">
                {error_guidance.detail}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {error_guidance.can_retry_permission ? (
                  <button
                    type="button"
                    onClick={() => start_camera(facing_mode, selected_device_id)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800 px-3.5 text-xs font-medium text-white hover:bg-slate-700"
                  >
                    <RefreshCw size={14} />
                    {permission_status === "denied" ? "Grant Camera Permission" : "Retry Camera"}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => native_input_ref.current?.click()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <ImagePlus size={14} />
                  {is_android ? "Open Android Camera" : "Device Camera / File"}
                </button>
              </div>
            </div>
          ) : (
            <>
              <video
                ref={video_ref}
                playsInline
                autoPlay
                muted
                className="max-h-[60dvh] w-full object-contain"
              />
              {is_starting ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/75 px-4 text-center">
                  <Loader2 size={28} className="animate-spin text-blue-400" />
                  <span className="text-xs text-slate-200">
                    {permission_status === "prompt"
                      ? "Waiting for camera runtime permission..."
                      : "Starting camera..."}
                  </span>
                </div>
              ) : null}
            </>
          )}
        </div>

        {/* Hidden native Android/mobile camera input fallback */}
        <input
          ref={native_input_ref}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={handle_native_change}
        />

        {/* Footer Controls */}
        <div className="border-t border-slate-800 bg-slate-900 px-4 py-3.5 sm:px-5">
          {captured_url ? (
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => set_captured_url("")}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 sm:h-10"
              >
                <RotateCcw size={14} />
                Retake
              </button>
              <button
                type="button"
                onClick={() => handle_confirm_capture(true)}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-blue-500/40 bg-blue-950/60 px-4 text-xs font-semibold text-blue-200 transition hover:bg-blue-900/60 sm:h-10"
              >
                <ImagePlus size={14} />
                Save & Next
              </button>
              <button
                type="button"
                onClick={() => handle_confirm_capture(false)}
                className="col-span-2 inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white transition hover:bg-emerald-700 sm:col-span-1 sm:h-10"
              >
                <Check size={15} />
                Use Photo (.JPG)
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => native_input_ref.current?.click()}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
              >
                <ImagePlus size={14} />
                {is_android ? "Android Camera" : "Device Camera"}
              </button>
              <button
                type="button"
                disabled={is_starting || Boolean(error_guidance)}
                onClick={handle_snap_frame}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 sm:h-10 sm:flex-initial"
              >
                <Camera size={16} />
                Capture Photo
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
