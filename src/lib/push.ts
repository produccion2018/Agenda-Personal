/** Registro del Service Worker y suscripción a Web Push en el navegador. */

export function swSupported() {
  return typeof navigator !== "undefined" && "serviceWorker" in navigator;
}

export function pushSupported() {
  return (
    swSupported() &&
    typeof window !== "undefined" &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** Evento global cuando hay una versión nueva de la app esperando para activarse. */
export const SW_UPDATE_EVENT = "miagenda:sw-update";

export async function registerServiceWorker() {
  if (!swSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    const announce = () => {
      if (reg.waiting && navigator.serviceWorker.controller) {
        window.dispatchEvent(new CustomEvent(SW_UPDATE_EVENT, { detail: reg.waiting }));
      }
    };
    announce();
    reg.addEventListener("updatefound", () => {
      reg.installing?.addEventListener("statechange", announce);
    });
    // Buscar actualizaciones al volver a la app
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void reg.update().catch(() => {});
    });
    return reg;
  } catch (err) {
    console.error("No se pudo registrar el Service Worker", err);
    return null;
  }
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

export async function subscribeToPush(publicKey: string) {
  if (!pushSupported()) throw new Error("Este navegador no soporta notificaciones push.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("No se otorgó permiso para notificaciones.");
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await registerServiceWorker());
  if (!reg) throw new Error("No se pudo activar el Service Worker.");
  await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing.toJSON();
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });
  return sub.toJSON();
}

/** Notificación del sistema desde la página (cuando la app está abierta en segundo plano). */
export async function showSystemNotification(
  title: string,
  options: NotificationOptions & { data?: unknown },
) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.showNotification(title, {
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-72.png",
        ...options,
      });
    } else {
      new Notification(title, options);
    }
    return true;
  } catch {
    return false;
  }
}

export function isStandalone() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isIOS() {
  if (typeof navigator === "undefined") return false;
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

/** Pide permiso, suscribe el dispositivo y devuelve los datos para guardar en el servidor. */
export async function enablePushNotifications(publicKey: string) {
  const sub = await subscribeToPush(publicKey);
  if (!sub.endpoint || !sub.keys?.["p256dh"] || !sub.keys?.["auth"]) {
    throw new Error("El navegador no devolvió una suscripción válida.");
  }
  return {
    endpoint: sub.endpoint,
    keys: { p256dh: sub.keys["p256dh"], auth: sub.keys["auth"] },
    userAgent: navigator.userAgent.slice(0, 300),
  };
}

/** Activa la versión nueva que está esperando y recarga la app una sola vez. */
export function applyServiceWorkerUpdate(waiting: ServiceWorker) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  });
  waiting.postMessage({ type: "SKIP_WAITING" });
}

// ───────────── Instalación de la PWA ─────────────

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

declare global {
  interface Window {
    __miagendaInstall?: InstallPromptEvent | null;
  }
}

export const INSTALLABLE_EVENT = "miagenda:installable";

/** Navegador interno de WhatsApp, Instagram, Facebook, etc.: no permiten instalar apps. */
export function isInAppBrowser() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|MicroMessenger|; wv\)|GSA\//i.test(ua);
}

export function isAndroid() {
  return typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);
}

export function getInstallPrompt() {
  return typeof window === "undefined" ? null : (window.__miagendaInstall ?? null);
}

/** Muestra el diálogo nativo de instalación si el navegador lo ofreció. Devuelve false si no hay. */
export async function promptInstall() {
  const ev = getInstallPrompt();
  if (!ev) return false;
  await ev.prompt();
  const choice = await ev.userChoice.catch(() => ({ outcome: "dismissed" as const }));
  window.__miagendaInstall = null;
  window.dispatchEvent(new Event(INSTALLABLE_EVENT));
  return choice.outcome === "accepted" ? true : "dismissed";
}
