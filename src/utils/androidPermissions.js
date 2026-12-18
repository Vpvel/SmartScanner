/**
 * Android & mobile runtime permission helpers for camera and media capture.
 * Process: detect Android devices, inspect Permissions API state without
 * throwing on unsupported WebViews, request camera streams with progressive
 * constraint fallbacks for diverse Android hardware, and return clear guidance
 * when runtime permissions are denied or require HTTPS/Android App Settings.
 */

/**
 * Detect whether the current browser/WebView is running on Android.
 */
export const is_android_device = () => {
  if (typeof navigator === "undefined") {
    return false;
  }
  return /android/i.test(navigator.userAgent || "");
};

/**
 * Query camera runtime permission state ("granted" | "prompt" | "denied" | "unknown")
 * along with secure context availability.
 */
export const get_camera_permission_state = async () => {
  const is_secure_context = typeof window === "undefined" ? true : window.isSecureContext !== false;
  const has_media_devices =
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function");

  let permission_state = "unknown";
  try {
    if (typeof navigator !== "undefined" && navigator.permissions?.query) {
      const status_obj = await navigator.permissions.query({ name: "camera" });
      permission_state = status_obj?.state || "unknown";
    }
  } catch {
    // Some Android WebViews and Firefox/Safari versions reject Permissions.query({ name: "camera" })
    permission_state = "unknown";
  }

  return {
    permission_state,
    is_secure_context,
    has_media_devices,
    is_android: is_android_device(),
  };
};

/**
 * Request a live camera MediaStream using progressive constraint fallbacks so
 * Android devices do not fail with OverconstrainedError on secondary cameras.
 */
export const request_camera_stream = async ({
  facing_mode = "environment",
  device_id = "",
} = {}) => {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    const unavailable_error = new Error(
      window?.isSecureContext === false
        ? "Live camera preview needs HTTPS or localhost. Use 'Open Android Camera' below."
        : "Live camera API is unavailable in this browser."
    );
    unavailable_error.name = "MediaDevicesUnavailable";
    throw unavailable_error;
  }

  const constraint_attempts = device_id
    ? [
        { video: { deviceId: { exact: device_id }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
        { video: { deviceId: { exact: device_id } }, audio: false },
        { video: true, audio: false },
      ]
    : [
        {
          video: {
            facingMode: { ideal: facing_mode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        },
        {
          video: { facingMode: { ideal: facing_mode } },
          audio: false,
        },
        { video: true, audio: false },
      ];

  let last_error = null;
  for (const constraints of constraint_attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error_data) {
      last_error = error_data;
      const err_name = error_data?.name || "";
      // Permission/security/hardware-absent errors won't be fixed by relaxing resolution
      if (
        err_name === "NotAllowedError" ||
        err_name === "PermissionDeniedError" ||
        err_name === "SecurityError" ||
        err_name === "NotFoundError" ||
        err_name === "DevicesNotFoundError"
      ) {
        throw error_data;
      }
    }
  }
  throw last_error || new Error("Unable to access device camera.");
};

/**
 * Convert camera permission/hardware errors into clear Android & browser instructions.
 */
export const get_camera_error_guidance = (error_data, { is_android = is_android_device(), is_secure_context = true } = {}) => {
  const error_name = error_data?.name || "";
  if (!is_secure_context || error_name === "SecurityError" || error_name === "MediaDevicesUnavailable") {
    return {
      title: is_android
        ? "Android Chrome blocks live preview on HTTP Wi-Fi URLs"
        : "Secure connection (HTTPS or localhost) required for live preview",
      detail:
        "Tap 'Open Android Camera' below to launch your phone's native Camera app directly — it works on both HTTP and HTTPS without extra setup.",
      can_retry_permission: false,
    };
  }
  if (error_name === "NotAllowedError" || error_name === "PermissionDeniedError") {
    return {
      title: "Camera runtime permission is blocked",
      detail: is_android
        ? "Enable Camera permission: tap the lock/settings icon in Chrome's address bar → Permissions → Camera → Allow (also check Android Settings → Apps → Chrome → Permissions → Camera), then tap 'Grant Camera Permission'. Or tap 'Open Android Camera' below."
        : "Allow Camera permission in your browser's site settings, then tap Retry, or use 'Open Android Camera / File' below.",
      can_retry_permission: true,
    };
  }
  if (error_name === "NotFoundError" || error_name === "DevicesNotFoundError") {
    return {
      title: "No camera hardware detected",
      detail: "Use 'Open Android Camera / File' below to attach an existing photo or launch the system camera.",
      can_retry_permission: false,
    };
  }
  if (error_name === "NotReadableError" || error_name === "TrackStartError") {
    return {
      title: "Camera is in use by another app",
      detail: "Close any other app using the camera and tap Retry, or use 'Open Android Camera / File' below.",
      can_retry_permission: true,
    };
  }
  return {
    title: "Unable to start live camera",
    detail: error_data?.message || "Tap Retry or use 'Open Android Camera / File' below.",
    can_retry_permission: true,
  };
};
