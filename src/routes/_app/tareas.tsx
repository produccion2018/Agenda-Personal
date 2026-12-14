import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Plus, Search, SlidersHorizontal } from "lucide-react";
import { z } from "zod";
import { listTasks, type Task } from "@/functions/tasks";
import { qk, SYNC_MS, useMe } from "@/lib/api";
import { addDays, startOfWeek, todayInTz, localTz } from "@/lib/dates";
import { TaskEditor, TaskRow, STATUS_LABEL } from "@/components/ProjectTasks";
import {
  Button,
  CategorySelect,
  EmptyState,
  Fab,
  ErrorState,
  PageHeader,
  SegmentedTabs,
  Spinner,
} from "@/components/app/kit";

export const Route = createFileRoute("/_app/tareas")({
  validateSearch: z.object({ open: z.string().optional(), nueva: z.boolean().optional() }),
  head: () => ({ meta: [{ title: "Tareas — Mi Agenda" }] }),
  component: TasksPage,
});

type View =
  "hoy" | "manana" | "semana" | "proximas" | "vencidas" | "sinfecha" | "completadas" | "todas";

const OPEN_STATUSES = ["pendiente", "en_progreso", "aplazada"];

function TasksPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const {
    data: tasks,
    isLoading,
    error,
    refetch,
  } = useQuery({ queryKey: qk.tasks, queryFn: () => listTasks(), refetchInterval: SYNC_MS });
  const [view, setView] = useState<View>("hoy");
  const [q, setQ] = useState("");
  const [priority, setPriority] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [editing, setEditing] = useState<Task | null>(null);
  const [open, setOpen] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const tz = me?.prefs.timezone ?? localTz();
  const today = todayInTz(tz);
  const tomorrow = addDays(today, 1);
  const weekEnd = addDays(startOfWeek(today, me?.prefs.week_starts_on ?? 1), 6);

  // Abrir una tarea desde la búsqueda o una notificación (?open=id) o crear (?nueva)
  useEffect(() => {
    if (!tasks) return;
    if (search.open) {
      const t = tasks.find((x) => x.id === search.open);
      if (t) {
        setEditing(t);
        setOpen(true);
      }
      void navigate({ to: "/tareas", search: {}, replace: true });
    } else if (search.nueva) {
      setEditing(null);
      setOpen(true);
      void navigate({ to: "/tareas", search: {}, replace: true });
    }
  }, [search.open, search.nueva, tasks, navigate]);

  const buckets = useMemo(() => {
    const all = tasks ?? [];
    const openTasks = all.filter((t) => OPEN_STATUSES.includes(t.status));
    return {
      hoy: openTasks.filter((t) => t.due_date === today),
      manana: openTasks.filter((t) => t.due_date === tomorrow),
      semana: openTasks.filter((t) => t.due_date && t.due_date >= today && t.due_date <= weekEnd),
      proximas: openTasks.filter((t) => t.due_date && t.due_date > weekEnd),
      vencidas: openTasks.filter((t) => t.due_date && t.due_date < today),
      sinfecha: openTasks.filter((t) => !t.due_date),
      completadas: all
        .filter((t) => t.status === "completada")
        .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? "")),
      todas: all,
    } satisfies Record<View, Task[]>;
  }, [tasks, today, tomorrow, weekEnd]);

  const filtered = buckets[view].filter((t) => {
    if (priority && t.priority !== priority) return false;
    if (status && t.status !== status) return false;
    if (category && t.category_id !== category) return false;
    if (q) {
      const s = q.toLowerCase();
      return (
        t.title.toLowerCase().includes(s) ||
        (t.description ?? "").toLowerCase().includes(s) ||
        t.tags.some((g) => g.toLowerCase().includes(s))
      );
    }
    return true;
  });

  const activeFilters = [priority, status, category].filter(Boolean).length;

  const edit = (t: Task | null) => {
    setEditing(t);
    setOpen(true);
  };

  return (
    <>
      <PageHeader
        icon={CheckCircle2}
        title="Tareas"
        subtitle={`${buckets.hoy.length} para hoy · ${buckets.vencidas.length} vencida(s) · ${buckets.semana.length} esta semana`}
        actions={
          <Button className="hidden md:inline-flex" onClick={() => edit(null)}>
            <Plus className="h-4 w-4" /> Nueva tarea
          </Button>
        }
      />
      <Fab onClick={() => edit(null)} label="Nueva tarea" />

      <div className="mb-4 space-y-3">
        <SegmentedTabs<View>
          value={view}
          onChange={setView}
          options={[
            { value: "hoy", label: "Hoy", count: buckets.hoy.length },
            { value: "manana", label: "Mañana", count: buckets.manana.length },
            { value: "semana", label: "Esta semana", count: buckets.semana.length },
            { value: "proximas", label: "Próximas", count: buckets.proximas.length },
            { value: "vencidas", label: "Vencidas", count: buckets.vencidas.length },
            { value: "sinfecha", label: "Sin fecha", count: buckets.sinfecha.length },
            { value: "completadas", label: "Completadas", count: buckets.completadas.length },
            { value: "todas", label: "Todas" },
          ]}
        />
        <div className="grid gap-2 sm:grid-cols-4">
          <div className="flex gap-2 sm:col-span-1">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                className="field pl-9"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Filtrar…"
                aria-label="Filtrar tareas"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              aria-label="Más filtros"
              className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-border sm:hidden ${showFilters ? "gradient-primary text-primary-foreground" : "bg-secondary/40"}`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              {activeFilters > 0 && (
                <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-accent text-[10px] font-bold text-accent-foreground">
                  {activeFilters}
                </span>
              )}
            </button>
          </div>
          <select
            className={`field ${showFilters ? "" : "hidden sm:block"}`}
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            aria-label="Prioridad"
          >
            <option value="">Todas las prioridades</option>
            <option value="alta">Alta</option>
            <option value="media">Media</option>
            <option value="baja">Baja</option>
          </select>
          <select
            className={`field ${showFilters ? "" : "hidden sm:block"}`}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Estado"
          >
            <option value="">Todos los estados</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <div className={showFilters ? "" : "hidden sm:block"}>
            <CategorySelect value={category} onChange={setCategory} />
          </div>
        </div>
      </div>

      {isLoading ? (
        <Spinner />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title={view === "vencidas" ? "No hay tareas vencidas" : "No hay tareas acá"}
          text={
            view === "hoy"
              ? "Agregá lo que tenés que hacer hoy y te avisamos a tiempo."
              : "Probá con otra vista o quitá los filtros."
          }
          action={
            <Button size="sm" onClick={() => edit(null)}>
              <Plus className="h-4 w-4" /> Crear tarea
            </Button>
          }
        />
      ) : (
        <ul className="space-y-3">
          {filtered.map((t) => (
            <TaskRow key={t.id} task={t} onEdit={edit} />
          ))}
        </ul>
      )}

      <TaskEditor
        open={open}
        onOpenChange={setOpen}
        task={editing}
        defaultDate={view === "manana" ? tomorrow : view === "hoy" ? today : undefined}
      />
    </>
  );
}
