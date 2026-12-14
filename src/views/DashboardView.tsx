import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bell,
  BellPlus,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  ListChecks,
  MapPin,
  NotebookPen,
  Plus,
} from "lucide-react";
import { getDashboard } from "@/functions/dashboard";
import { qk, SYNC_MS, useMe } from "@/lib/api";
import { addDays, formatLong, greeting, partsInTz, relativeDay, localTz } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { EnergyMeter } from "@/components/EnergyMeter";
import { ProjectTasks } from "@/components/ProjectTasks";
import { HabitTracker } from "@/components/HabitTracker";
import { LifeReminders } from "@/components/LifeReminders";
import { InboxPanel } from "@/components/InboxPanel";
import { QuickNotes } from "@/components/QuickNotes";
import { ErrorState, IconBadge, ProgressBar, Spinner } from "@/components/app/kit";

/** Panel principal: todo calculado a partir de los datos reales del usuario. */

function useClock(tz: string) {
  const [now, setNow] = useState(() => partsInTz(new Date(), tz));
  useEffect(() => {
    setNow(partsInTz(new Date(), tz));
    const id = setInterval(() => setNow(partsInTz(new Date(), tz)), 15_000);
    return () => clearInterval(id);
  }, [tz]);
  return now;
}

const QUICK = [
  { to: "/tareas", search: { nueva: true }, label: "Tarea", icon: Plus, tone: "violet" },
  { to: "/calendario", search: { nuevo: true }, label: "Evento", icon: CalendarPlus, tone: "blue" },
  {
    to: "/recordatorios",
    search: { nuevo: true },
    label: "Recordatorio",
    icon: BellPlus,
    tone: "pink",
  },
  { to: "/notas", search: { nueva: true }, label: "Nota", icon: NotebookPen, tone: "amber" },
  { to: "/listas", search: { nueva: true }, label: "Lista", icon: ClipboardList, tone: "green" },
] as const;

export function DashboardView() {
  const { data: me } = useMe();
  const tz = me?.prefs.timezone ?? localTz();
  const clock = useClock(tz);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: qk.dashboard,
    queryFn: () => getDashboard(),
    refetchInterval: SYNC_MS,
  });

  if (isLoading) return <Spinner label="Preparando tu día…" />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;

  const firstName = (me?.user.name ?? "").split(" ")[0];
  const { tasks, week } = data;

  // Progreso del día: tareas de hoy + tomas/hábitos + checklist de Mi día
  const habitSlots = data.habits.reduce((n, h) => n + (h.times.length || 1), 0);
  const habitDone = data.habits.reduce(
    (n, h) =>
      n +
      Math.min(
        h.times.length || 1,
        h.completions.filter((c) => c.day === data.today && c.status === "done").length,
      ),
    0,
  );
  const checklistItems = data.routines.flatMap((r) => r.items);
  const checklistDone = checklistItems.filter((i) => i.checked).length;
  const completedToday = tasks.completedToday.length;
  const dayTotal = tasks.today.length + completedToday + habitSlots + checklistItems.length;
  const dayDone = completedToday + habitDone + checklistDone;
  const dayPct = dayTotal ? Math.round((dayDone / dayTotal) * 100) : 0;
  const weekTotal = week.tasksTotal + week.habitExpected;
  const weekPct = weekTotal ? Math.round(((week.tasksDone + week.habitDone) / weekTotal) * 100) : 0;

  const countText = (items: AgendaItems) => {
    const n = (k: string) => items.filter((i) => i.kind === k).length;
    const parts = [
      n("task") ? `${n("task")} ${n("task") === 1 ? "tarea" : "tareas"}` : null,
      n("event") ? `${n("event")} ${n("event") === 1 ? "evento" : "eventos"}` : null,
      n("reminder")
        ? `${n("reminder")} ${n("reminder") === 1 ? "recordatorio" : "recordatorios"}`
        : null,
    ].filter(Boolean) as string[];
    return parts.length > 1
      ? `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}`
      : (parts[0] ?? "");
  };
  const nextEvent = data.events[0];
  const summary = [
    tasks.today.length ? `${tasks.today.length} tarea(s) para hoy` : null,
    tasks.overdue.length ? `${tasks.overdue.length} vencida(s)` : null,
    data.agenda.tomorrow.length ? `mañana: ${countText(data.agenda.tomorrow)}` : null,
    nextEvent
      ? `próximo: ${nextEvent.title} ${relativeDay(nextEvent.date, data.today).toLowerCase()}${nextEvent.start_time && !nextEvent.all_day ? ` a las ${nextEvent.start_time}` : ""}`
      : null,
  ].filter(Boolean);

  return (
    <>
      <header className="hero-gradient animate-rise relative mb-4 overflow-hidden rounded-3xl p-5 sm:mb-6 sm:p-7">
        <div className="animate-orb pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-fuchsia-400/25 blur-3xl" />
        <div className="animate-orb pointer-events-none absolute -bottom-24 left-10 h-56 w-56 rounded-full bg-indigo-400/25 blur-3xl" />
        <div className="relative flex items-start gap-4">
          <img
            src="/logo-mark.png"
            alt=""
            className="hidden h-20 w-20 shrink-0 rounded-2xl object-cover ring-1 ring-white/25 shadow-xl sm:block"
          />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.3em] text-white/70 first-letter:uppercase">
              {formatLong(clock.date, true)}
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold text-white sm:text-3xl">
              {greeting(clock.time)}, {firstName}
            </h1>
            <p className="mt-1 text-sm text-white/80">
              {summary.length
                ? summary.join(" · ")
                : "No tenés pendientes urgentes. ¡Buen momento para planificar!"}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p
              className="font-display text-3xl font-bold tabular-nums text-white drop-shadow sm:text-5xl"
              aria-label={`Hora actual ${clock.time}`}
            >
              {clock.time}
            </p>
            <p className="text-xs capitalize text-white/70">
              {formatLong(clock.date).split(" ")[0]}
            </p>
          </div>
        </div>
        <div className="relative mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          {[
            { label: "Para hoy", value: tasks.today.length },
            { label: "Vencidas", value: tasks.overdue.length },
            { label: "Compromisos", value: data.events.length },
            { label: "Progreso del día", value: `${dayPct}%` },
          ].map((s) => (
            <div
              key={s.label}
              className="rounded-2xl bg-white/12 px-3 py-2.5 ring-1 ring-white/20 backdrop-blur"
            >
              <p className="font-display text-xl font-bold text-white sm:text-2xl">{s.value}</p>
              <p className="text-[11px] font-medium uppercase tracking-wider text-white/70">
                {s.label}
              </p>
            </div>
          ))}
        </div>
      </header>

      <DayAgenda today={data.today} agenda={data.agenda} countText={countText} />

      <div className="mb-4 grid grid-cols-5 gap-1.5 sm:mb-6 sm:gap-3">
        {QUICK.map(({ to, search, label, icon, tone }) => (
          <Link
            key={to}
            to={to}
            search={search as never}
            className="card-premium lift flex min-h-20 flex-col items-center justify-center gap-2 rounded-2xl p-1.5 text-[11px] font-semibold sm:flex-row sm:gap-3 sm:p-2 sm:text-sm"
          >
            <IconBadge icon={icon} tone={tone} size={36} /> {label}
          </Link>
        ))}
      </div>

      {tasks.overdue.length > 0 && (
        <Link
          to="/tareas"
          className="mb-6 flex items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
          <span className="flex-1">
            Tenés <strong>{tasks.overdue.length}</strong> actividad(es) vencida(s) sin completar.
          </span>
          <span className="text-xs text-destructive">Revisar</span>
        </Link>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <ProjectTasks
            overdue={tasks.overdue}
            today={tasks.today}
            completedToday={tasks.completedToday}
          />

          <section className="glass-strong rounded-3xl p-6">
            <header className="mb-5 flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold">Próximos compromisos</h3>
                <p className="text-sm text-muted-foreground">Eventos de los próximos 7 días</p>
              </div>
              <Link
                to="/calendario"
                className="shrink-0 whitespace-nowrap text-xs font-medium text-accent hover:underline"
              >
                Calendario
              </Link>
            </header>
            {data.events.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                Sin eventos esta semana.
              </p>
            ) : (
              <ul className="space-y-2">
                {data.events.map((e) => (
                  <li key={`${e.id}-${e.date}`}>
                    <Link
                      to="/calendario"
                      search={{ open: e.id } as never}
                      className="glass flex items-center gap-3 rounded-2xl px-4 py-3 hover:bg-secondary/40"
                      style={{
                        borderLeft: `4px solid ${e.category_color ?? "var(--color-accent)"}`,
                      }}
                    >
                      <CalendarDays className="h-4 w-4 shrink-0 text-accent" />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-medium">{e.title}</p>
                        <p className="flex items-center gap-2 text-xs text-muted-foreground">
                          {relativeDay(e.date, data.today)}{" "}
                          {e.all_day || !e.start_time ? "· todo el día" : `· ${e.start_time}`}
                          {e.location && (
                            <span className="flex items-center gap-0.5 break-words">
                              <MapPin className="h-3 w-3" />
                              {e.location}
                            </span>
                          )}
                          {!e.is_owner && <span className="text-accent">de {e.owner_name}</span>}
                        </p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <LifeReminders reminders={data.reminders} />
          <QuickNotes recent={data.notes} />
        </div>

        <div className="space-y-6">
          <EnergyMeter
            value={dayPct}
            detail={
              dayTotal
                ? `${dayDone} de ${dayTotal} actividades del día (tareas, hábitos y Mi día).`
                : "Agregá tareas, hábitos o tu lista de Mi día para medir tu progreso."
            }
            weekValue={weekPct}
            weekDetail={`${week.tasksDone}/${week.tasksTotal} tareas de la semana · ${week.habitDone}/${week.habitExpected} hábitos`}
          />

          <section className="glass-strong rounded-3xl p-6">
            <header className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">Mi día</h3>
              <Link
                to="/mi-dia"
                className="shrink-0 whitespace-nowrap text-xs font-medium text-accent hover:underline"
              >
                Abrir
              </Link>
            </header>
            {checklistItems.length === 0 ? (
              <Link
                to="/mi-dia"
                className="flex items-center gap-2 rounded-2xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground hover:text-foreground"
              >
                <ListChecks className="h-4 w-4 text-accent" /> Armá tu checklist diario
              </Link>
            ) : (
              <>
                <p className="mb-2 text-sm text-muted-foreground">
                  {checklistDone} de {checklistItems.length} completados
                </p>
                <ProgressBar value={Math.round((checklistDone / checklistItems.length) * 100)} />
                <ul className="mt-3 space-y-1 text-sm">
                  {checklistItems
                    .filter((i) => !i.checked)
                    .slice(0, 4)
                    .map((i) => (
                      <li key={i.id} className="flex items-center gap-2 text-muted-foreground">
                        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                        {i.title}
                      </li>
                    ))}
                </ul>
              </>
            )}
          </section>

          {data.habits.length > 0 ? (
            <HabitTracker habits={data.habits} today={data.today} />
          ) : (
            <Link
              to="/habitos"
              className="glass-strong flex items-center gap-3 rounded-3xl p-6 text-sm text-muted-foreground hover:text-foreground"
            >
              <CheckCircle2 className="h-5 w-5 text-accent" /> Creá tus hábitos diarios (agua,
              lectura, medicamentos…)
            </Link>
          )}

          <InboxPanel />

          {tasks.completedToday.length > 0 && (
            <section className="glass-strong rounded-3xl p-6">
              <h3 className="mb-3 font-display text-lg font-semibold">Completadas hoy</h3>
              <ul className="space-y-1.5 text-sm">
                {tasks.completedToday.map((t) => (
                  <li
                    key={t.id}
                    className="flex items-center gap-2 text-muted-foreground line-through"
                  >
                    <CheckCircle2 className="h-4 w-4 text-success" />
                    {t.title}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

type AgendaItems = Awaited<ReturnType<typeof getDashboard>>["agenda"]["today"];

const KIND = {
  task: { icon: CheckCircle2, label: "Tarea", to: "/tareas", color: "text-primary" },
  event: { icon: CalendarDays, label: "Evento", to: "/calendario", color: "text-accent" },
  reminder: { icon: Bell, label: "Recordatorio", to: "/recordatorios", color: "text-pink-400" },
  list_item: { icon: ClipboardList, label: "Lista", to: "/listas", color: "text-warning" },
} as const;

/** "Hoy tenés… / Mañana tenés…": todo lo agendado de un vistazo, en orden horario. */
function DayAgenda({
  today,
  agenda,
  countText,
}: {
  today: string;
  agenda: { today: AgendaItems; tomorrow: AgendaItems };
  countText: (items: AgendaItems) => string;
}) {
  const [day, setDay] = useState<"today" | "tomorrow">("today");
  const items = agenda[day];
  const label = day === "today" ? "Hoy" : "Mañana";
  const date = day === "today" ? today : addDays(today, 1);
  return (
    <section
      className="card-premium animate-rise mb-4 rounded-3xl p-4 sm:mb-6 sm:p-6"
      aria-label="Tu agenda"
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 font-display text-lg font-semibold">
          {label} tenés{" "}
          <span className="text-gradient">{items.length ? countText(items) : "el día libre"}</span>
          <span className="block text-xs font-normal text-muted-foreground first-letter:uppercase">
            {formatLong(date)}
          </span>
        </h2>
        <div className="flex gap-1 rounded-2xl bg-secondary/40 p-1" role="tablist">
          {(["today", "tomorrow"] as const).map((d) => (
            <button
              key={d}
              role="tab"
              aria-selected={day === d}
              onClick={() => setDay(d)}
              className={cn(
                "min-h-9 rounded-xl px-3 text-sm font-medium",
                day === d ? "gradient-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              {d === "today"
                ? `Hoy (${agenda.today.length})`
                : `Mañana (${agenda.tomorrow.length})`}
            </button>
          ))}
        </div>
      </div>
      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
          No hay tareas, eventos ni recordatorios para {label.toLowerCase()}.
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((i) => {
            const k = KIND[i.kind];
            return (
              <li key={`${i.kind}-${i.id}`}>
                <Link
                  to={k.to}
                  search={
                    (i.kind === "list_item"
                      ? { id: i.list_id, open: i.id }
                      : { open: i.id }) as never
                  }
                  className="glass flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-secondary/40"
                >
                  <span className="w-12 shrink-0 text-center font-display text-sm font-bold tabular-nums">
                    {i.time ?? (
                      <span className="text-[10px] font-medium text-muted-foreground">
                        Todo el día
                      </span>
                    )}
                  </span>
                  <k.icon className={cn("h-4 w-4 shrink-0", k.color)} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium">{i.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {k.label}
                      {i.kind === "task" && i.priority === "alta" ? " · prioridad alta" : ""}
                      {i.detail ? ` · ${i.detail}` : ""}
                      {i.owner ? ` · de ${i.owner}` : ""}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
