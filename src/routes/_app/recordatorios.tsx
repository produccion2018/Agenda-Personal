import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Bell, BellRing, Info, Plus } from "lucide-react";
import { z } from "zod";
import { listReminders, type Reminder } from "@/functions/reminders";
import { qk, SYNC_MS, useMe } from "@/lib/api";
import { formatInstant, localTz } from "@/lib/dates";
import { ReminderEditor, ReminderRow } from "@/components/LifeReminders";
import {
  Button,
  EmptyState,
  ErrorState,
  PageHeader,
  SegmentedTabs,
  Spinner,
  Fab,
} from "@/components/app/kit";

export const Route = createFileRoute("/_app/recordatorios")({
  validateSearch: z.object({ open: z.string().optional(), nuevo: z.boolean().optional() }),
  head: () => ({ meta: [{ title: "Recordatorios — Mi Agenda" }] }),
  component: RemindersPage,
});

const ACTION_LABEL: Record<string, string> = {
  fired: "Sonó",
  pushed: "Push enviado",
  snoozed: "Pospuesto",
  dismissed: "Descartado",
  done: "Atendido",
};

function RemindersPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: qk.reminders,
    queryFn: () => listReminders(),
    refetchInterval: SYNC_MS,
  });
  const [tab, setTab] = useState<"activos" | "cerrados" | "historial">("activos");
  const [editing, setEditing] = useState<Reminder | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!data) return;
    if (search.open) {
      const r = data.reminders.find((x) => x.id === search.open);
      if (r) {
        setEditing(r);
        setOpen(true);
      }
      void navigate({ to: "/recordatorios", search: {}, replace: true });
    } else if (search.nuevo) {
      setEditing(null);
      setOpen(true);
      void navigate({ to: "/recordatorios", search: {}, replace: true });
    }
  }, [search.open, search.nuevo, data, navigate]);

  const active = data?.reminders.filter((r) => r.status === "active") ?? [];
  const closed = data?.reminders.filter((r) => r.status !== "active") ?? [];
  const edit = (r: Reminder | null) => {
    setEditing(r);
    setOpen(true);
  };

  return (
    <>
      <PageHeader
        icon={BellRing}
        title="Recordatorios"
        subtitle={`${active.length} activo(s)`}
        actions={
          <Button className="hidden md:inline-flex" onClick={() => edit(null)}>
            <Plus className="h-4 w-4" /> Nuevo recordatorio
          </Button>
        }
      />
      <Fab onClick={() => edit(null)} label="Nuevo recordatorio" />

      {me && !me.notif.push && (
        <p className="mb-4 flex items-start gap-2 rounded-2xl border border-border bg-secondary/30 p-3 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          Las notificaciones push están desactivadas: solo vas a recibir avisos con la app abierta.
          <Link
            to="/configuracion"
            search={{ tab: "notificaciones" } as never}
            className="text-accent hover:underline"
          >
            Configurar
          </Link>
        </p>
      )}

      <div className="mb-4">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          options={[
            { value: "activos", label: "Activos", count: active.length },
            { value: "cerrados", label: "Atendidos", count: closed.length },
            { value: "historial", label: "Historial" },
          ]}
        />
      </div>

      {isLoading ? (
        <Spinner />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : tab === "historial" ? (
        data!.history.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="Sin historial todavía"
            text="Acá vas a ver cuándo sonó, se pospuso o se atendió cada aviso."
          />
        ) : (
          <ul className="glass-strong divide-y divide-border rounded-3xl p-2">
            {data!.history.map((h) => (
              <li key={h.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <span className="w-28 shrink-0 rounded-full bg-secondary px-2 py-0.5 text-center text-xs">
                  {ACTION_LABEL[h.action] ?? h.action}
                </span>
                <span className="min-w-0 flex-1 break-words">{h.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatInstant(
                    h.created_at,
                    me?.prefs.timezone ?? localTz(),
                    me?.prefs.date_format,
                  )}
                </span>
              </li>
            ))}
          </ul>
        )
      ) : (tab === "activos" ? active : closed).length === 0 ? (
        <EmptyState
          icon={BellRing}
          title={
            tab === "activos"
              ? "No tenés recordatorios activos"
              : "Nada atendido en los últimos 30 días"
          }
          text="También se crean automáticamente desde tareas, eventos y hábitos con aviso."
          action={
            tab === "activos" ? (
              <Button size="sm" onClick={() => edit(null)}>
                <Plus className="h-4 w-4" /> Crear recordatorio
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-2">
          {(tab === "activos" ? active : closed).map((r) => (
            <ReminderRow key={r.id} r={r} onEdit={edit} />
          ))}
        </ul>
      )}

      <ReminderEditor open={open} onOpenChange={setOpen} reminder={editing} />
    </>
  );
}
