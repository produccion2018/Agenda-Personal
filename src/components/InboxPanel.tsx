import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing, CheckCheck, Share2, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  clearNotifications,
  listNotifications,
  markNotificationsRead,
  type AppNotification,
} from "@/functions/settings";
import { qk, SYNC_MS, useAction, useMe } from "@/lib/api";
import { formatInstant } from "@/lib/dates";
import { cn } from "@/lib/utils";

/**
 * Campanita de notificaciones: bandeja dentro de la app (recordatorios disparados,
 * elementos compartidos, avisos del sistema). Se sincroniza con el servidor.
 */

const ICON = { reminder: BellRing, shared: Share2, system: Sparkles } as Record<
  string,
  typeof Bell
>;

export function useNotifications() {
  return useQuery({
    queryKey: qk.notifications,
    queryFn: () => listNotifications(),
    refetchInterval: SYNC_MS,
  });
}

export function NotificationList({
  items,
  onNavigate,
}: {
  items: AppNotification[];
  onNavigate?: () => void;
}) {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const read = useAction((ids: string[]) => markNotificationsRead({ data: { ids } }), {
    invalidate: [qk.notifications],
  });
  if (!items.length) {
    return (
      <p className="px-2 py-8 text-center text-sm text-muted-foreground">
        No tenés notificaciones.
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {items.map((n) => {
        const Icon = ICON[n.kind] ?? Bell;
        return (
          <li key={n.id}>
            <button
              onClick={() => {
                if (!n.read_at) read.mutate([n.id]);
                onNavigate?.();
                if (n.link) void navigate({ to: n.link });
              }}
              className={cn(
                "glass flex w-full items-start gap-3 rounded-2xl px-4 py-3 text-left transition-colors hover:bg-secondary/40",
                n.read_at && "opacity-60",
              )}
            >
              <Icon
                className={cn(
                  "mt-0.5 h-4 w-4 shrink-0",
                  n.read_at ? "text-muted-foreground" : "text-accent",
                )}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{n.title}</p>
                {n.body && <p className="line-clamp-2 text-xs text-muted-foreground">{n.body}</p>}
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {formatInstant(n.created_at, me?.prefs.timezone ?? "UTC", me?.prefs.date_format)}
                </p>
              </div>
              {!n.read_at && (
                <span
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent"
                  aria-label="No leída"
                />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function NotificationBell() {
  const { data = [] } = useNotifications();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string> | null>(null);
  const unread = data.filter((n) => !n.read_at).length;
  const readAll = useAction(() => markNotificationsRead({ data: {} }), {
    invalidate: [qk.notifications],
  });
  const clear = useAction(() => clearNotifications(), {
    invalidate: [qk.notifications],
    success: "Notificaciones leídas eliminadas",
  });
  const qc = useQueryClient();

  // Aviso emergente cuando llega algo nuevo mientras la app está abierta
  useEffect(() => {
    if (!data.length && seen.current === null) return;
    if (seen.current === null) {
      seen.current = new Set(data.map((n) => n.id));
      return;
    }
    for (const n of data) {
      if (!seen.current.has(n.id) && !n.read_at && n.kind !== "reminder") {
        toast(n.title, { description: n.body ?? undefined, icon: <Bell className="h-4 w-4" /> });
      }
      seen.current.add(n.id);
    }
    if (data.some((n) => n.kind === "shared"))
      void qc.invalidateQueries({ queryKey: qk.dashboard });
  }, [data, qc]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="glass relative grid h-11 w-11 place-items-center rounded-2xl"
        aria-label={`Notificaciones${unread ? `: ${unread} sin leer` : ""}`}
        aria-expanded={open}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          className="glass-strong fixed inset-x-3 top-20 z-50 max-h-[75dvh] overflow-hidden rounded-3xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-14 sm:w-96"
          style={{ background: "var(--color-popover)" }}
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="font-display font-semibold">Notificaciones</p>
            <div className="flex gap-1">
              <button
                onClick={() => readAll.mutate(undefined)}
                disabled={!unread}
                className="grid h-9 w-9 place-items-center rounded-xl text-muted-foreground hover:bg-secondary disabled:opacity-40"
                title="Marcar todas como leídas"
                aria-label="Marcar todas como leídas"
              >
                <CheckCheck className="h-4 w-4" />
              </button>
              <button
                onClick={() => clear.mutate(undefined)}
                className="grid h-9 w-9 place-items-center rounded-xl text-muted-foreground hover:bg-secondary"
                title="Borrar leídas"
                aria-label="Borrar leídas"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="max-h-[calc(75dvh-60px)] overflow-y-auto p-3">
            <NotificationList items={data} onNavigate={() => setOpen(false)} />
          </div>
          <div className="border-t border-border px-4 py-2 text-center">
            <Link
              to="/recordatorios"
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-accent hover:underline"
            >
              Ver recordatorios
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

/** Panel para el dashboard con las últimas notificaciones. */
export function InboxPanel() {
  const { data = [], isLoading } = useNotifications();
  const unread = data.filter((n) => !n.read_at).length;
  return (
    <section className="glass-strong rounded-3xl p-6">
      <header className="mb-5 flex items-center justify-between">
        <div>
          <h3 className="font-display text-lg font-semibold">Notificaciones</h3>
          <p className="text-sm text-muted-foreground">
            {unread > 0 ? `Tenés ${unread} sin leer` : "Todo al día"}
          </p>
        </div>
        <span className="gradient-primary grid h-10 w-10 place-items-center rounded-xl text-sm font-semibold text-primary-foreground glow-ring">
          {unread}
        </span>
      </header>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <NotificationList items={data.slice(0, 5)} />
      )}
    </section>
  );
}
