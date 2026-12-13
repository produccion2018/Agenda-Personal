import { useEffect, useState } from "react";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getMe } from "@/functions/auth";
import { qk, useMe } from "@/lib/api";
import { applyTheme } from "@/lib/theme";
import { MobileNav, Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/app/TopBar";
import { AlarmOverlay } from "@/components/AlarmOverlay";
import { NotificationsPrompt, notifyFeedback } from "@/components/InboxPanel";
import { InstallBanner } from "@/components/app/kit";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Lock, LogOut } from "lucide-react";
import { logout } from "@/functions/auth";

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
  const access = me?.workspace.access;
  if (access === "suspended" || access === "cancelled" || access === "expired") {
    return <BlockedScreen access={access} />;
  }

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
        {access === "pending" && (
          <div
            role="status"
            className="mb-4 flex items-start gap-3 rounded-2xl border border-warning/50 bg-warning/10 p-3 text-sm"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <p>
              Tu espacio tiene un pago pendiente
              {me?.workspace.paid_until
                ? ` (vencía el ${me.workspace.paid_until.split("-").reverse().join("/")})`
                : ""}
              . Podés seguir usando la app; contactá al administrador de la plataforma para
              regularizarlo.
            </p>
          </div>
        )}
        <InstallBanner />
        <NotificationsPrompt />
        <Outlet />
      </main>
      <MobileNav />
      <AlarmOverlay />
    </div>
  );
}

const BLOCKED_TEXT: Record<string, { title: string; text: string }> = {
  suspended: {
    title: "Espacio suspendido",
    text: "El acceso a este espacio está suspendido. Tus datos se conservan. Contactá al administrador de la plataforma para reactivarlo.",
  },
  cancelled: {
    title: "Espacio dado de baja",
    text: "Este espacio fue dado de baja. Contactá al administrador de la plataforma si necesitás recuperar el acceso.",
  },
  expired: {
    title: "Período vencido",
    text: "El período de prueba o de pago de tu espacio venció. Tus datos se conservan. Contactá al administrador de la plataforma para renovarlo.",
  },
};

function BlockedScreen({ access }: { access: string }) {
  const qc = useQueryClient();
  const t = BLOCKED_TEXT[access] ?? BLOCKED_TEXT["suspended"]!;
  return (
    <div className="grid min-h-dvh place-items-center p-6">
      <div className="card-premium max-w-md rounded-3xl p-6 text-center">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-destructive/15">
          <Lock className="h-7 w-7 text-destructive" />
        </div>
        <h1 className="font-display text-xl font-bold">{t.title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t.text}</p>
        <button
          onClick={async () => {
            await logout();
            qc.clear();
            window.location.href = "/";
          }}
          className="gradient-primary mt-5 inline-flex min-h-11 items-center gap-2 rounded-2xl px-5 text-sm font-semibold text-primary-foreground"
        >
          <LogOut className="h-4 w-4" /> Cerrar sesión
        </button>
      </div>
    </div>
  );
}
