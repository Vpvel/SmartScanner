/**
 * Firebase Cloud Messaging (FCM) background service worker for SmartScanner.
 * Process: load Firebase compat SDK, read project config from registration URL
 * query string, display background push notifications, and focus/open the
 * target route when clicked on Desktop or Android.
 */
/* global firebase, importScripts, clients */

importScripts("https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js");

const read_config_from_url = () => {
  try {
    const raw_param = new URL(self.location.href).searchParams.get("config");
    return raw_param ? JSON.parse(raw_param) : null;
  } catch {
    return null;
  }
};

const sw_config = read_config_from_url();
if (sw_config && sw_config.apiKey && sw_config.projectId) {
  if (!firebase.apps.length) {
    firebase.initializeApp(sw_config);
  }
  const messaging = firebase.messaging();

  messaging.onBackgroundMessage((payload) => {
    const title = payload?.notification?.title || payload?.data?.title || "SmartScanner Update";
    const body = payload?.notification?.body || payload?.data?.body || "New entry or scan activity";
    const target_url = payload?.data?.url || "/manual-entry";

    self.registration.showNotification(title, {
      body,
      icon: "/favicon.svg",
      badge: "/favicon.svg",
      data: { url: target_url },
    });
  });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target_url = event.notification?.data?.url || "/manual-entry";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((window_clients) => {
      for (const client of window_clients) {
        if ("focus" in client) {
          client.navigate?.(target_url);
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(target_url);
      }
      return undefined;
    })
  );
});
