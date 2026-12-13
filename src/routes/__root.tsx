import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { Toaster } from "sonner";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { themeBootScript } from "@/lib/theme";
import { applyServiceWorkerUpdate, registerServiceWorker, SW_UPDATE_EVENT } from "@/lib/push";
import { toast } from "sonner";
import { unlockAudio } from "@/lib/sounds";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="glass-strong max-w-md rounded-3xl p-8 text-center">
        <h1 className="font-display text-7xl font-bold text-gradient">404</h1>
        <h2 className="mt-4 text-xl font-semibold">Página no encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          La página que buscás no existe o se movió.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="gradient-primary inline-flex items-center justify-center rounded-2xl px-5 py-2.5 text-sm font-semibold text-primary-foreground"
          >
            Ir al inicio
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error instanceof Error ? error : new Error(String(error)), {
      boundary: "tanstack_root_error_component",
    });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="glass-strong max-w-md rounded-3xl p-8 text-center">
        <h1 className="text-xl font-semibold tracking-tight">No se pudo cargar esta página</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {(error instanceof Error && error.message) || "Ocurrió un error inesperado."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="gradient-primary inline-flex items-center justify-center rounded-2xl px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            Reintentar
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-2xl border border-border px-4 py-2 text-sm font-medium"
          >
            Ir al inicio
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Mi Agenda — Organiza, planifica, cumple" },
      {
        name: "description",
        content:
          "Agenda privada de Mauro y Mireya: tareas, calendario, hábitos, notas y recordatorios.",
      },
      { name: "theme-color", content: "#1a0f2b" },
      { name: "application-name", content: "Mi Agenda" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "Mi Agenda" },
      { name: "robots", content: "noindex, nofollow" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png" },
      { rel: "icon", href: "/icons/icon-192.png", type: "image/png" },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700;800&family=Manrope:wght@400;500;600;700&display=swap",
      },
    ],
    scripts: [
      { children: themeBootScript },
      // Captura el aviso de instalación de la PWA apenas lo dispara el navegador (antes de que React cargue)
      {
        children:
          "window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__miagendaInstall=e;window.dispatchEvent(new Event('miagenda:installable'));});window.addEventListener('appinstalled',function(){window.__miagendaInstall=null;window.dispatchEvent(new Event('miagenda:installable'));});",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  useEffect(() => {
    // Service Worker (PWA + push) y desbloqueo de audio en el primer toque
    void registerServiceWorker();
    const onUpdate = (e: Event) => {
      const waiting = (e as CustomEvent<ServiceWorker>).detail;
      toast("Hay una nueva versión de Mi Agenda", {
        duration: Infinity,
        action: { label: "Actualizar", onClick: () => applyServiceWorkerUpdate(waiting) },
      });
    };
    window.addEventListener(SW_UPDATE_EVENT, onUpdate);
    // Aviso de conexión
    const offline = () =>
      toast.warning("Sin conexión", {
        id: "offline",
        duration: Infinity,
        description:
          "Lo que guardes mientras sigas con la app abierta se envía al volver la conexión.",
      });
    const online = () => {
      toast.dismiss("offline");
      toast.success("Conexión restablecida", { duration: 2000 });
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    if (!navigator.onLine) offline();
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener(SW_UPDATE_EVENT, onUpdate);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster position="top-center" richColors closeButton theme="system" />
    </QueryClientProvider>
  );
}
