import { useEffect, useState } from "react";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getMe } from "@/functions/auth";
import { qk, useMe } from "@/lib/api";
import { applyTheme } from "@/lib/theme";
import { MobileNav, Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/app/TopBar";
import { AlarmOverlay } from "@/components/AlarmOverlay";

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
      <div className="gradient-primary animate-alarm grid h-14 w-14 place-items-center rounded-2xl font-display text-2xl font-bold text-primary-foreground">
        L
      </div>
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
        <Outlet />
      </main>
      <MobileNav />
      <AlarmOverlay />
    </div>
  );
}
