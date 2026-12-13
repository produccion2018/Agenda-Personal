import { useEffect, useState } from "react";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getMe } from "@/functions/auth";
import { qk, useMe } from "@/lib/api";
import { applyTheme } from "@/lib/theme";
import { MobileNav, Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/app/TopBar";
import { AlarmOverlay } from "@/components/AlarmOverlay";
import { NotificationsPrompt, notifyFeedback } from "@/components/InboxPanel";
import { useQueryClient } from "@tanstack/react-query";

/** Layout protegido: la sesión se valida en el servidor antes de mostrar cualquier pantalla. */
export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context }) => {
    const me = await getMe();
    if (!me) throw redirect({ to: "/" });
    context.queryClient.setQueryData(qk.me, me);
    return { me };
  },
  component: AppLayout,
});

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center" role="status" aria-label="Cargando">
      <img
        src="/logo-mark.png"
        alt=""
        className="animate-alarm h-20 w-20 rounded-3xl object-cover shadow-[0_20px_50px_-15px_var(--color-primary)]"
      />
    </div>
  );
}

function AppLayout() {
  const { data: me } = useMe();
  // Render solo en el cliente: evita diferencias de hidratación (hora, zona horaria, sesión).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const theme = me?.prefs.theme ?? "system";

  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  // Un push que llega con la app abierta: sonar, vibrar y refrescar datos
  const qc = useQueryClient();
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type !== "push") return;
      void qc.invalidateQueries();
      if (!(e.data as { reminderId?: string }).reminderId) notifyFeedback(me?.prefs);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [qc, me?.prefs]);

  if (!mounted) return <Splash />;

  return (
    <div className="flex min-h-dvh">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded-xl focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        Saltar al contenido
      </a>
      <Sidebar />
      <main
        id="contenido"
        className="pb-nav min-w-0 flex-1 px-4 pt-[max(1rem,env(safe-area-inset-top))] md:px-8 md:pb-8 md:pt-6"
      >
        <TopBar />
        <NotificationsPrompt />
        <Outlet />
      </main>
      <MobileNav />
      <AlarmOverlay />
    </div>
  );
}
