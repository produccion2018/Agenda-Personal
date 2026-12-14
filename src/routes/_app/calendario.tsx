import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
  Repeat,
  Trash2,
} from "lucide-react";
import { z } from "zod";
import { deleteEvent, listEvents, saveEvent, type CalendarEvent } from "@/functions/events";
import { tasksForRange, type Task } from "@/functions/tasks";
import { qk, SYNC_MS, useAction, useMe } from "@/lib/api";
import {
  addDays,
  addMonths,
  endOfMonth,
  formatLong,
  formatShort,
  MONTHS,
  startOfMonth,
  startOfWeek,
  todayInTz,
  WEEKDAYS_SHORT,
  localTz,
} from "@/lib/dates";
import { expandDates, type Recurrence } from "@/lib/recurrence";
import { cn } from "@/lib/utils";
import { TaskEditor } from "@/components/ProjectTasks";
import {
  AlertSelect,
  Button,
  CategorySelect,
  ConfirmDialog,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  RecurrenceFields,
  SegmentedTabs,
  ShareBadge,
  ShareControl,
  Spinner,
  Toggle,
  type RecurrenceValue,
  type ShareValue,
  Fab,
} from "@/components/app/kit";

export const Route = createFileRoute("/_app/calendario")({
  validateSearch: z.object({ open: z.string().optional(), nuevo: z.boolean().optional() }),
  head: () => ({ meta: [{ title: "Calendario — Mi Agenda" }] }),
  component: CalendarPage,
});

type CalView = "dia" | "semana" | "mes" | "agenda";

type Occurrence =
  | {
      kind: "event";
      date: string;
      time: string | null;
      endTime: string | null;
      event: CalendarEvent;
    }
  | { kind: "task"; date: string; time: string | null; task: Task };

function rangeFor(view: CalView, cursor: string, weekStartsOn: number) {
  if (view === "dia") return { from: cursor, to: cursor };
  if (view === "semana") {
    const from = startOfWeek(cursor, weekStartsOn);
    return { from, to: addDays(from, 6) };
  }
  if (view === "mes") {
    const from = startOfWeek(startOfMonth(cursor), weekStartsOn);
    return { from, to: addDays(from, 41) };
  }
  return { from: cursor, to: addDays(cursor, 59) };
}

function CalendarPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const tz = me?.prefs.timezone ?? localTz();
  const weekStartsOn = me?.prefs.week_starts_on ?? 1;
  const today = todayInTz(tz);
  const [view, setView] = useState<CalView>("mes");
  const [cursor, setCursor] = useState(today);
  const [selected, setSelected] = useState(today);
  // Si la zona horaria de la cuenta llega después (o cambia), el calendario se ubica en el "hoy" correcto
  useEffect(() => {
    setCursor(today);
    setSelected(today);
  }, [today]);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [newDate, setNewDate] = useState<string | undefined>();
  const [taskEditing, setTaskEditing] = useState<Task | null>(null);
  const [taskOpen, setTaskOpen] = useState(false);

  const { from, to } = rangeFor(view, cursor, weekStartsOn);
  const events = useQuery({
    queryKey: qk.events(from, to),
    queryFn: () => listEvents({ data: { from, to } }),
    refetchInterval: SYNC_MS,
  });
  const tasks = useQuery({
    queryKey: [...qk.tasksRange, from, to],
    queryFn: () => tasksForRange({ data: { from, to } }),
    refetchInterval: SYNC_MS,
  });

  useEffect(() => {
    if (search.open && events.data) {
      const e = events.data.find((x) => x.id === search.open);
      if (e) {
        setEditing(e);
        setEditorOpen(true);
      }
      void navigate({ to: "/calendario", search: {}, replace: true });
    } else if (search.nuevo) {
      setEditing(null);
      setNewDate(today);
      setEditorOpen(true);
      void navigate({ to: "/calendario", search: {}, replace: true });
    }
  }, [search.open, search.nuevo, events.data, navigate, today]);

  const byDate = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    const push = (o: Occurrence) => {
      const list = map.get(o.date) ?? [];
      list.push(o);
      map.set(o.date, list);
    };
    for (const e of events.data ?? []) {
      const dates = expandDates(
        e.start_date,
        {
          recurrence: e.recurrence,
          interval: e.recurrence_interval,
          days: e.recurrence_days,
          until: e.recurrence_until,
        },
        from,
        to,
      );
      for (const date of dates) {
        // Eventos de varios días: se muestran en cada día del intervalo
        const span =
          e.end_date && e.end_date > e.start_date
            ? Math.round((Date.parse(e.end_date) - Date.parse(e.start_date)) / 86_400_000)
            : 0;
        for (let i = 0; i <= span; i++) {
          const d = addDays(date, i);
          if (d < from || d > to) continue;
          push({
            kind: "event",
            date: d,
            time: e.all_day || i > 0 ? null : e.start_time,
            endTime: e.all_day ? null : e.end_time,
            event: e,
          });
        }
      }
    }
    for (const t of tasks.data ?? [])
      if (t.due_date) push({ kind: "task", date: t.due_date, time: t.due_time, task: t });
    for (const list of map.values())
      list.sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
    return map;
  }, [events.data, tasks.data, from, to]);

  const move = (dir: number) => {
    const next =
      view === "dia"
        ? addDays(cursor, dir)
        : view === "semana"
          ? addDays(cursor, 7 * dir)
          : view === "mes"
            ? addMonths(startOfMonth(cursor), dir)
            : addDays(cursor, 30 * dir);
    setCursor(next);
    setSelected(view === "mes" ? next : next);
  };

  const title =
    view === "mes"
      ? `${MONTHS[Number(cursor.slice(5, 7)) - 1]} ${cursor.slice(0, 4)}`
      : view === "dia"
        ? formatLong(cursor, true)
        : `${formatShort(from)} – ${formatShort(to)}`;

  const openEvent = (e: CalendarEvent) => {
    setEditing(e);
    setEditorOpen(true);
  };
  const newEvent = (date: string) => {
    setEditing(null);
    setNewDate(date);
    setEditorOpen(true);
  };
  const openTask = (t: Task) => {
    setTaskEditing(t);
    setTaskOpen(true);
  };

  const OccurrenceChip = ({ o, compact }: { o: Occurrence; compact?: boolean }) => {
    if (o.kind === "event") {
      return (
        <button
          onClick={(ev) => {
            ev.stopPropagation();
            openEvent(o.event);
          }}
          className="flex w-full items-center gap-1.5 break-words rounded-lg px-1.5 py-0.5 text-left text-[11px] hover:bg-secondary/60"
          style={{ borderLeft: `3px solid ${o.event.category_color ?? "var(--color-accent)"}` }}
          title={o.event.title}
        >
          {!compact && o.time && <span className="shrink-0 text-muted-foreground">{o.time}</span>}
          <span className="line-clamp-2 break-words">{o.event.title}</span>
        </button>
      );
    }
    return (
      <button
        onClick={(ev) => {
          ev.stopPropagation();
          openTask(o.task);
        }}
        className={cn(
          "flex w-full items-center gap-1 break-words rounded-lg px-1.5 py-0.5 text-left text-[11px] hover:bg-secondary/60",
          o.task.status === "completada" && "line-through opacity-60",
        )}
        title={o.task.title}
      >
        <CheckCircle2 className="h-3 w-3 shrink-0 text-accent" />
        <span className="line-clamp-2 break-words">{o.task.title}</span>
      </button>
    );
  };

  const DayList = ({ date }: { date: string }) => {
    const items = byDate.get(date) ?? [];
    return (
      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="font-display font-semibold first-letter:uppercase">
            {formatLong(date)}
            {date === today ? " · hoy" : ""}
          </p>
          <div className="flex gap-1">
            <Button size="sm" variant="outline" onClick={() => newEvent(date)}>
              <Plus className="h-3.5 w-3.5" /> Evento
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setTaskEditing(null);
                setNewDate(date);
                setTaskOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Tarea
            </Button>
          </div>
        </div>
        {items.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
            Sin compromisos.
          </p>
        ) : (
          <ul className="space-y-2">
            {items.map((o, i) => (
              <li key={i}>
                {o.kind === "event" ? (
                  <button
                    onClick={() => openEvent(o.event)}
                    className="glass flex w-full items-start gap-3 rounded-2xl px-4 py-3 text-left"
                    style={{
                      borderLeft: `4px solid ${o.event.category_color ?? "var(--color-accent)"}`,
                    }}
                  >
                    <div className="w-14 shrink-0 text-xs font-semibold text-accent">
                      {o.time ?? "Todo el día"}
                      {o.endTime ? (
                        <span className="block font-normal text-muted-foreground">{o.endTime}</span>
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{o.event.title}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {o.event.location && (
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {o.event.location}
                          </span>
                        )}
                        {o.event.recurrence !== "none" && (
                          <Repeat className="h-3 w-3" aria-label="Se repite" />
                        )}
                        {o.event.category_name && <span>{o.event.category_name}</span>}
                        <ShareBadge item={o.event} />
                      </div>
                    </div>
                  </button>
                ) : (
                  <button
                    onClick={() => openTask(o.task)}
                    className="glass flex w-full items-start gap-3 rounded-2xl px-4 py-3 text-left"
                  >
                    <div className="w-14 shrink-0 text-xs font-semibold text-accent">
                      {o.time ?? "—"}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className={cn(
                          "flex items-center gap-1.5 font-medium",
                          o.task.status === "completada" && "line-through opacity-60",
                        )}
                      >
                        <CheckCircle2 className="h-4 w-4 text-accent" /> {o.task.title}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Tarea · prioridad {o.task.priority}
                      </p>
                    </div>
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  const weekdayOrder = Array.from({ length: 7 }, (_, i) => (weekStartsOn + i) % 7);
  const loading = events.isLoading || tasks.isLoading;

  return (
    <>
      <PageHeader
        icon={CalendarDays}
        title="Calendario"
        subtitle="Eventos y tareas de cada fecha"
        actions={
          <Button className="hidden md:inline-flex" onClick={() => newEvent(selected)}>
            <Plus className="h-4 w-4" /> Nuevo evento
          </Button>
        }
      />
      <Fab onClick={() => newEvent(selected)} label="Nuevo evento" />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SegmentedTabs<CalView>
          value={view}
          onChange={(v) => {
            setView(v);
            setCursor(selected);
          }}
          options={[
            { value: "dia", label: "Día" },
            { value: "semana", label: "Semana" },
            { value: "mes", label: "Mes" },
            { value: "agenda", label: "Agenda" },
          ]}
        />
        <div className="flex flex-1 items-center justify-end gap-2">
          <Button variant="outline" size="icon" onClick={() => move(-1)} aria-label="Anterior">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setCursor(today);
              setSelected(today);
            }}
          >
            Hoy
          </Button>
          <Button variant="outline" size="icon" onClick={() => move(1)} aria-label="Siguiente">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <h2 className="mb-3 font-display text-xl font-semibold first-letter:uppercase">{title}</h2>

      {events.error ? (
        <ErrorState error={events.error} onRetry={() => events.refetch()} />
      ) : loading ? (
        <Spinner />
      ) : view === "mes" ? (
        <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
          <div className="glass-strong overflow-hidden rounded-3xl p-2 sm:p-3">
            <div className="grid grid-cols-7 text-center text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {weekdayOrder.map((d) => (
                <div key={d} className="py-2">
                  {WEEKDAYS_SHORT[d]}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: 42 }, (_, i) => addDays(from, i)).map((date) => {
                const items = byDate.get(date) ?? [];
                const inMonth = date.slice(0, 7) === cursor.slice(0, 7);
                return (
                  <div
                    key={date}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelected(date)}
                    onDoubleClick={() => newEvent(date)}
                    onKeyDown={(e) => e.key === "Enter" && setSelected(date)}
                    aria-label={`${formatLong(date)}: ${items.length} elemento(s)`}
                    className={cn(
                      "min-h-16 cursor-pointer rounded-xl border p-1 text-left transition-colors sm:min-h-24",
                      selected === date
                        ? "border-ring bg-secondary/60"
                        : "border-transparent hover:bg-secondary/40",
                      !inMonth && "opacity-40",
                    )}
                  >
                    <span
                      className={cn(
                        "grid h-6 w-6 place-items-center rounded-full text-xs font-semibold",
                        date === today && "gradient-primary text-primary-foreground",
                      )}
                    >
                      {Number(date.slice(8))}
                    </span>
                    <div className="mt-1 hidden space-y-0.5 sm:block">
                      {items.slice(0, 3).map((o, i) => (
                        <OccurrenceChip key={i} o={o} compact />
                      ))}
                      {items.length > 3 && (
                        <p className="px-1.5 text-[10px] text-muted-foreground">
                          +{items.length - 3} más
                        </p>
                      )}
                    </div>
                    {items.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-0.5 sm:hidden">
                        {items.slice(0, 4).map((o, i) => (
                          <span
                            key={i}
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              background:
                                o.kind === "event"
                                  ? (o.event.category_color ?? "var(--color-accent)")
                                  : "var(--color-muted-foreground)",
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="glass-strong rounded-3xl p-4">
            <DayList date={selected} />
          </div>
        </div>
      ) : view === "semana" ? (
        <div className="grid gap-3 md:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((date) => (
            <div
              key={date}
              className={cn("glass-strong rounded-2xl p-3", date === today && "ring-2 ring-ring")}
            >
              <button
                onClick={() => {
                  setView("dia");
                  setCursor(date);
                  setSelected(date);
                }}
                className="mb-2 block w-full text-left"
              >
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  {WEEKDAYS_SHORT[new Date(date + "T00:00:00Z").getUTCDay()]}
                </p>
                <p className="font-display text-lg font-semibold">{Number(date.slice(8))}</p>
              </button>
              <div className="space-y-1">
                {(byDate.get(date) ?? []).map((o, i) => (
                  <OccurrenceChip key={i} o={o} />
                ))}
                <button
                  onClick={() => newEvent(date)}
                  className="mt-1 flex w-full items-center justify-center rounded-lg py-1 text-muted-foreground hover:bg-secondary/50"
                  aria-label={`Agregar evento el ${formatLong(date)}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : view === "dia" ? (
        <div className="glass-strong rounded-3xl p-4">
          <DayList date={cursor} />
          <div className="mt-6 divide-y divide-border/60">
            {Array.from({ length: 24 }, (_, h) => {
              const hh = String(h).padStart(2, "0");
              const items = (byDate.get(cursor) ?? []).filter((o) => o.time?.startsWith(hh));
              return (
                <div key={h} className="flex min-h-10 gap-3 py-1">
                  <span className="w-12 shrink-0 pt-1 text-xs text-muted-foreground">{hh}:00</span>
                  <div className="flex-1 space-y-1">
                    {items.map((o, i) => (
                      <OccurrenceChip key={i} o={o} />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {Array.from({ length: 60 }, (_, i) => addDays(from, i))
            .filter((d) => (byDate.get(d) ?? []).length > 0)
            .map((date) => (
              <div key={date} className="glass-strong rounded-3xl p-4">
                <DayList date={date} />
              </div>
            ))}
          {Array.from({ length: 60 }, (_, i) => addDays(from, i)).every(
            (d) => !(byDate.get(d) ?? []).length,
          ) && (
            <p className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
              No hay compromisos en los próximos 60 días.
            </p>
          )}
        </div>
      )}

      <EventEditor
        open={editorOpen}
        onOpenChange={setEditorOpen}
        event={editing}
        defaultDate={newDate}
      />
      <TaskEditor
        open={taskOpen}
        onOpenChange={setTaskOpen}
        task={taskEditing}
        defaultDate={newDate}
      />
    </>
  );
}

type EventDraft = {
  id?: string;
  title: string;
  description: string;
  location: string;
  category_id: string | null;
  start_date: string;
  start_time: string;
  end_date: string;
  end_time: string;
  all_day: boolean;
  recurrence_until: string;
  alert_minutes: number | null;
  share: ShareValue;
} & RecurrenceValue;

export function EventEditor({
  open,
  onOpenChange,
  event,
  defaultDate,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  event: CalendarEvent | null;
  defaultDate?: string;
}) {
  const { data: me } = useMe();
  const today = todayInTz(me?.prefs.timezone ?? localTz());
  const make = (): EventDraft => ({
    id: event?.id,
    title: event?.title ?? "",
    description: event?.description ?? "",
    location: event?.location ?? "",
    category_id: event?.category_id ?? null,
    start_date: event?.start_date ?? defaultDate ?? today,
    start_time: event?.start_time ?? "09:00",
    end_date: event?.end_date ?? "",
    end_time: event?.end_time ?? "10:00",
    all_day: event?.all_day ?? false,
    recurrence: (event?.recurrence as Recurrence) ?? "none",
    recurrence_interval: event?.recurrence_interval ?? 1,
    recurrence_days: event?.recurrence_days ?? [],
    recurrence_until: event?.recurrence_until ?? "",
    alert_minutes: event ? event.alert_minutes : 15,
    share: {
      enabled: event ? Boolean(event.shared_out) : (me?.prefs.share_by_default ?? false),
      permission: (event?.shared_out as "view" | "edit") ?? "edit",
      userIds: event?.shared_with ?? undefined,
    },
  });
  const [d, setD] = useState<EventDraft>(make);
  const [touched, setTouched] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (open) {
      setD(make());
      setTouched(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, event, defaultDate]);

  const readOnly = Boolean(event && !event.is_owner && event.my_permission !== "edit");
  const isOwner = !event || event.is_owner;
  const keys = [qk.eventsAll, qk.reminders, qk.due];

  const save = useAction(
    () =>
      saveEvent({
        data: {
          id: d.id,
          expected_updated_at: event?.updated_at ?? null,
          title: d.title,
          description: d.description || null,
          location: d.location || null,
          category_id: d.category_id,
          start_date: d.start_date,
          start_time: d.all_day ? null : d.start_time || null,
          end_date: d.end_date || null,
          end_time: d.all_day ? null : d.end_time || null,
          all_day: d.all_day,
          recurrence: d.recurrence,
          recurrence_interval: d.recurrence_interval,
          recurrence_days: d.recurrence_days,
          recurrence_until: d.recurrence_until || null,
          alert_minutes: d.alert_minutes,
          share: isOwner ? d.share : undefined,
        },
      }),
    {
      invalidate: keys,
      success: d.id ? "Evento actualizado" : "Evento creado",
      onSuccess: () => onOpenChange(false),
    },
  );
  const del = useAction(() => deleteEvent({ data: { id: d.id! } }), {
    invalidate: keys,
    success: "Evento eliminado",
    onSuccess: () => {
      setConfirm(false);
      onOpenChange(false);
    },
  });

  const submit = () => {
    setTouched(true);
    if (!d.title.trim() || !d.start_date) return;
    save.mutate(undefined);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={event ? (readOnly ? "Evento compartido" : "Editar evento") : "Nuevo evento"}
      description={
        event?.recurrence && event.recurrence !== "none"
          ? "Los cambios se aplican a toda la serie."
          : event && !event.is_owner
            ? `Compartido por ${event.owner_name}`
            : undefined
      }
      wide
      footer={
        readOnly ? (
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
        ) : (
          <>
            {event?.is_owner && (
              <Button
                variant="ghost"
                className="mr-auto text-destructive"
                onClick={() => setConfirm(true)}
              >
                <Trash2 className="h-4 w-4" /> Eliminar
              </Button>
            )}
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button onClick={submit} loading={save.isPending}>
              Guardar
            </Button>
          </>
        )
      }
    >
      <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Título"
          className="sm:col-span-2"
          error={touched && !d.title.trim() ? "El título es obligatorio" : null}
        >
          <input
            className="field"
            value={d.title}
            onChange={(e) => setD({ ...d, title: e.target.value })}
            placeholder="Ej.: Turno médico"
            autoFocus
          />
        </Field>
        <div className="sm:col-span-2">
          <Toggle
            checked={d.all_day}
            onChange={(v) => setD({ ...d, all_day: v })}
            label="Todo el día"
          />
        </div>
        <Field label="Fecha de inicio">
          <input
            type="date"
            className="field"
            value={d.start_date}
            onChange={(e) => setD({ ...d, start_date: e.target.value })}
            required
          />
        </Field>
        {!d.all_day ? (
          <Field label="Hora de inicio">
            <input
              type="time"
              className="field"
              value={d.start_time}
              onChange={(e) => setD({ ...d, start_time: e.target.value })}
            />
          </Field>
        ) : (
          <div className="hidden sm:block" />
        )}
        <Field label="Fecha de fin" hint="Opcional (eventos de varios días)">
          <input
            type="date"
            className="field"
            value={d.end_date}
            min={d.start_date}
            onChange={(e) => setD({ ...d, end_date: e.target.value })}
          />
        </Field>
        {!d.all_day && (
          <Field label="Hora de fin">
            <input
              type="time"
              className="field"
              value={d.end_time}
              onChange={(e) => setD({ ...d, end_time: e.target.value })}
            />
          </Field>
        )}
        <Field label="Lugar" className="sm:col-span-2">
          <div className="relative">
            <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className="field pl-9"
              value={d.location}
              onChange={(e) => setD({ ...d, location: e.target.value })}
              placeholder="Dirección o lugar"
            />
          </div>
        </Field>
        <Field label="Categoría">
          <CategorySelect
            value={d.category_id}
            onChange={(v) => setD({ ...d, category_id: v })}
            disabled={!isOwner}
          />
        </Field>
        <Field label="Alerta">
          <AlertSelect value={d.alert_minutes} onChange={(v) => setD({ ...d, alert_minutes: v })} />
        </Field>
        <Field label="Repetición" className="sm:col-span-2">
          <RecurrenceFields value={d} onChange={(v) => setD({ ...d, ...v })} />
        </Field>
        {d.recurrence !== "none" && (
          <Field label="Repetir hasta" hint="Vacío = sin fecha de fin">
            <input
              type="date"
              className="field"
              value={d.recurrence_until}
              min={d.start_date}
              onChange={(e) => setD({ ...d, recurrence_until: e.target.value })}
            />
          </Field>
        )}
        <Field label="Descripción" className="sm:col-span-2">
          <textarea
            className="field min-h-20"
            value={d.description}
            onChange={(e) => setD({ ...d, description: e.target.value })}
          />
        </Field>
        {isOwner && (
          <div className="sm:col-span-2">
            <ShareControl value={d.share} onChange={(share) => setD({ ...d, share })} />
          </div>
        )}
        {event && (
          <p className="flex items-center gap-1 text-xs text-muted-foreground sm:col-span-2">
            <Clock className="h-3 w-3" /> Zona horaria del evento: {event.timezone}
          </p>
        )}
      </fieldset>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Eliminar este evento?"
        text={
          d.recurrence !== "none" ? "Se eliminarán todas las repeticiones de la serie." : undefined
        }
        onConfirm={() => del.mutate(undefined)}
        loading={del.isPending}
      />
    </Modal>
  );
}
