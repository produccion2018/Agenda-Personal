import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  BellPlus,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ListChecks,
  MapPin,
  NotebookPen,
  Plus,
} from "lucide-react";
import { getDashboard } from "@/functions/dashboard";
import { qk, SYNC_MS, useMe } from "@/lib/api";
import { formatLong, greeting, partsInTz, relativeDay } from "@/lib/dates";
import { EnergyMeter } from "@/components/EnergyMeter";
import { ProjectTasks } from "@/components/ProjectTasks";
import { HabitTracker } from "@/components/HabitTracker";
import { LifeReminders } from "@/components/LifeReminders";
import { InboxPanel } from "@/components/InboxPanel";
import { QuickNotes } from "@/components/QuickNotes";
import { ErrorState, ProgressBar, Spinner } from "@/components/app/kit";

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
  { to: "/tareas", search: { nueva: true }, label: "Tarea", icon: Plus },
  { to: "/calendario", search: { nuevo: true }, label: "Evento", icon: CalendarPlus },
  { to: "/recordatorios", search: { nuevo: true }, label: "Recordatorio", icon: BellPlus },
  { to: "/notas", search: { nueva: true }, label: "Nota", icon: NotebookPen },
] as const;

export function DashboardView() {
  const { data: me } = useMe();
  const tz = me?.prefs.timezone ?? "UTC";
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

  const nextEvent = data.events[0];
  const summary = [
    tasks.today.length ? `${tasks.today.length} tarea(s) para hoy` : null,
    tasks.overdue.length ? `${tasks.overdue.length} vencida(s)` : null,
    nextEvent
      ? `próximo: ${nextEvent.title} ${relativeDay(nextEvent.date, data.today).toLowerCase()}${nextEvent.start_time && !nextEvent.all_day ? ` a las ${nextEvent.start_time}` : ""}`
      : null,
  ].filter(Boolean);

  return (
    <>
      <header className="glass-strong mb-6 flex flex-wrap items-center gap-4 rounded-3xl p-5">
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-[0.3em] text-accent">
            {formatLong(clock.date, true)}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold">
            {greeting(clock.time)}, {firstName}
          </h1>
          <p className="text-sm text-muted-foreground">
            {summary.length
              ? summary.join(" · ")
              : "No tenés pendientes urgentes. ¡Buen momento para planificar!"}
          </p>
        </div>
        <div className="text-right">
          <p
            className="font-display text-4xl font-bold text-gradient tabular-nums"
            aria-label={`Hora actual ${clock.time}`}
          >
            {clock.time}
          </p>
          <p className="text-xs capitalize text-muted-foreground">
            {formatLong(clock.date).split(" ")[0]}
          </p>
        </div>
      </header>

      <div className="mb-6 grid grid-cols-4 gap-2 sm:gap-3">
        {QUICK.map(({ to, search, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            search={search as never}
            className="glass flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl p-2 text-xs font-medium transition-colors hover:bg-secondary/50 sm:flex-row sm:gap-2 sm:text-sm"
          >
            <Icon className="h-5 w-5 text-accent" /> {label}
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
              <Link to="/calendario" className="text-xs font-medium text-accent hover:underline">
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
                        <p className="truncate text-sm font-medium">{e.title}</p>
                        <p className="flex items-center gap-2 text-xs text-muted-foreground">
                          {relativeDay(e.date, data.today)}{" "}
                          {e.all_day || !e.start_time ? "· todo el día" : `· ${e.start_time}`}
                          {e.location && (
                            <span className="flex items-center gap-0.5 truncate">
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
              <Link to="/mi-dia" className="text-xs font-medium text-accent hover:underline">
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
