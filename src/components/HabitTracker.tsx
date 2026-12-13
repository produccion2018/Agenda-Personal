import { useEffect, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  Bell,
  Check,
  Flame,
  MoreHorizontal,
  Pencil,
  Pill,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  archiveHabit,
  deleteHabit,
  logHabit,
  saveHabit,
  type HabitWithStats,
} from "@/functions/habits";
import { qk, useAction, useMe } from "@/lib/api";
import { addDays, todayInTz, WEEKDAYS_SHORT } from "@/lib/dates";
import { isScheduled } from "@/lib/habits";
import { cn } from "@/lib/utils";
import { Button, ConfirmDialog, Field, Modal, Toggle, WeekdayPicker } from "@/components/app/kit";

/** Hábitos y salud: registro diario, rachas, estadísticas y editor. */

const HABIT_KEYS = [qk.habits, qk.reminders, qk.due];

export function SlotButtons({ habit, day }: { habit: HabitWithStats; day: string }) {
  const log = useAction(
    (v: { slot: string; status: "done" | "skipped" | null }) =>
      logHabit({ data: { habitId: habit.id, day, ...v } }),
    { invalidate: [qk.habits] },
  );
  const slots = habit.times.length ? habit.times : [""];
  const statusOf = (slot: string) =>
    habit.completions.find((c) => c.day === day && c.slot === slot)?.status ?? null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {slots.map((slot) => {
        const st = statusOf(slot);
        const label = slot || (habit.is_medication ? "Toma" : "Hecho");
        return (
          <div
            key={slot}
            className="flex items-center overflow-hidden rounded-full border border-border"
          >
            <button
              onClick={() => log.mutate({ slot, status: st === "done" ? null : "done" })}
              disabled={log.isPending}
              aria-pressed={st === "done"}
              aria-label={`${habit.name} ${slot}: marcar realizado`}
              className={cn(
                "flex min-h-9 items-center gap-1 px-3 text-xs font-semibold",
                st === "done"
                  ? "gradient-primary text-primary-foreground"
                  : "bg-secondary/50 hover:bg-secondary",
              )}
            >
              <Check className="h-3.5 w-3.5" /> {label}
            </button>
            {habit.is_medication && (
              <button
                onClick={() => log.mutate({ slot, status: st === "skipped" ? null : "skipped" })}
                disabled={log.isPending}
                aria-pressed={st === "skipped"}
                aria-label={`${habit.name} ${slot}: marcar omitida`}
                title="Omitida"
                className={cn(
                  "grid min-h-9 w-8 place-items-center border-l border-border",
                  st === "skipped"
                    ? "bg-destructive text-destructive-foreground"
                    : "bg-secondary/30 text-muted-foreground hover:bg-secondary",
                )}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function HabitCard({
  habit,
  onEdit,
}: {
  habit: HabitWithStats;
  onEdit: (h: HabitWithStats) => void;
}) {
  const { data: me } = useMe();
  const today = todayInTz(me?.prefs.timezone ?? "UTC");
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const archive = useAction(
    () => archiveHabit({ data: { id: habit.id, archived: !habit.archived } }),
    {
      invalidate: HABIT_KEYS,
      success: habit.archived ? "Hábito restaurado" : "Hábito archivado",
    },
  );
  const del = useAction(() => deleteHabit({ data: { id: habit.id } }), {
    invalidate: HABIT_KEYS,
    success: "Hábito eliminado",
    onSuccess: () => setConfirm(false),
  });
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const slots = habit.times.length || 1;

  return (
    <li className={cn("glass rounded-2xl p-4", habit.archived && "opacity-60")}>
      <div className="flex items-start gap-3">
        <span
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-xl"
          style={{ background: `${habit.color}33` }}
          aria-hidden
        >
          {habit.icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-medium">
            {habit.name}
            {habit.is_medication && (
              <Pill className="h-3.5 w-3.5 text-accent" aria-label="Medicamento" />
            )}
            {habit.reminder_enabled && (
              <Bell className="h-3.5 w-3.5 text-muted-foreground" aria-label="Con recordatorio" />
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {habit.frequency === "daily"
              ? "Todos los días"
              : habit.frequency === "weekly"
                ? `${habit.weekly_goal} vez/veces por semana`
                : habit.days_of_week.map((d) => WEEKDAYS_SHORT[d]).join(", ")}
            {habit.times.length ? ` · ${habit.times.join(", ")}` : ""}
            {habit.dose_label ? ` · ${habit.dose_label}` : ""}
          </p>
          {habit.goal_text && <p className="text-xs text-accent">Objetivo: {habit.goal_text}</p>}
        </div>
        <span
          className="flex items-center gap-1 text-xs font-semibold text-warning"
          title="Racha actual"
        >
          <Flame className="h-4 w-4" /> {habit.stats.streak}
        </span>
        <div className="relative">
          <button
            onClick={() => setMenu((m) => !m)}
            className="grid h-9 w-9 place-items-center rounded-xl text-muted-foreground hover:bg-secondary"
            aria-label="Más acciones"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
          {menu && (
            <>
              <button
                className="fixed inset-0 z-10 cursor-default"
                onClick={() => setMenu(false)}
                aria-label="Cerrar menú"
              />
              <div
                className="absolute right-0 top-10 z-20 w-44 rounded-2xl border border-border p-1.5 shadow-xl"
                style={{ background: "var(--color-popover)", borderColor: "var(--color-border)" }}
              >
                <button
                  onClick={() => (setMenu(false), onEdit(habit))}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-secondary/60"
                >
                  <Pencil className="h-4 w-4" /> Editar
                </button>
                <button
                  onClick={() => (setMenu(false), archive.mutate(undefined))}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-secondary/60"
                >
                  {habit.archived ? (
                    <ArchiveRestore className="h-4 w-4" />
                  ) : (
                    <Archive className="h-4 w-4" />
                  )}{" "}
                  {habit.archived ? "Restaurar" : "Archivar"}
                </button>
                <button
                  onClick={() => (setMenu(false), setConfirm(true))}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-destructive hover:bg-secondary/60"
                >
                  <Trash2 className="h-4 w-4" /> Eliminar
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {!habit.archived && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          {habit.stats.scheduledToday ? (
            <SlotButtons habit={habit} day={today} />
          ) : (
            <span className="text-xs text-muted-foreground">Hoy no corresponde</span>
          )}
          <div className="flex items-center gap-1" aria-label="Últimos 7 días">
            {last7.map((d) => {
              const done = habit.completions.filter(
                (c) => c.day === d && c.status === "done",
              ).length;
              const skipped = habit.completions.some((c) => c.day === d && c.status === "skipped");
              const scheduled = isScheduled(habit, d) && d >= habit.created_at.slice(0, 10);
              return (
                <span
                  key={d}
                  title={`${d}: ${done}/${slots}`}
                  className={cn(
                    "h-3 w-3 rounded-full border border-border",
                    done >= slots
                      ? "gradient-primary border-transparent"
                      : done > 0
                        ? "bg-accent/50"
                        : skipped
                          ? "bg-destructive/60"
                          : scheduled
                            ? "bg-secondary"
                            : "bg-transparent opacity-40",
                  )}
                />
              );
            })}
          </div>
        </div>
      )}
      <div className="mt-2 flex gap-4 text-[11px] text-muted-foreground">
        <span>
          Cumplimiento 30 días: <strong className="text-foreground">{habit.stats.rate30}%</strong>
        </span>
        <span>
          Esta semana: <strong className="text-foreground">{habit.stats.thisWeek}</strong> día(s)
        </span>
      </div>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Eliminar este hábito?"
        text="Se borrará también todo su historial. Si solo querés pausarlo, usá Archivar."
        onConfirm={() => del.mutate(undefined)}
        loading={del.isPending}
      />
    </li>
  );
}

const ICONS = [
  "💧",
  "📖",
  "🏃",
  "💊",
  "😴",
  "🧘",
  "🥗",
  "🦷",
  "☀️",
  "🌙",
  "✍️",
  "🎯",
  "🚶",
  "🙏",
  "🧴",
  "🌱",
];
const COLORS = [
  "#a78bfa",
  "#c084fc",
  "#f472b6",
  "#60a5fa",
  "#34d399",
  "#fbbf24",
  "#f87171",
  "#2dd4bf",
];

type HabitDraft = {
  id?: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  frequency: "daily" | "weekly" | "custom";
  days_of_week: number[];
  weekly_goal: number;
  times: string[];
  goal_text: string;
  is_medication: boolean;
  dose_label: string;
  reminder_enabled: boolean;
};

export function HabitEditor({
  open,
  onOpenChange,
  habit,
  medication,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  habit: HabitWithStats | null;
  medication?: boolean;
}) {
  const make = (): HabitDraft => ({
    id: habit?.id,
    name: habit?.name ?? "",
    description: habit?.description ?? "",
    icon: habit?.icon ?? (medication ? "💊" : "🌱"),
    color: habit?.color ?? "#a78bfa",
    frequency: habit?.frequency ?? "daily",
    days_of_week: habit?.days_of_week ?? [],
    weekly_goal: habit?.weekly_goal ?? 3,
    times: habit?.times ?? [],
    goal_text: habit?.goal_text ?? "",
    is_medication: habit?.is_medication ?? Boolean(medication),
    dose_label: habit?.dose_label ?? "",
    reminder_enabled: habit?.reminder_enabled ?? Boolean(medication),
  });
  const [d, setD] = useState<HabitDraft>(make);
  const [newTime, setNewTime] = useState("08:00");
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (open) {
      setD(make());
      setTouched(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, habit, medication]);

  const save = useAction(
    () =>
      saveHabit({
        data: {
          ...d,
          description: d.description || null,
          goal_text: d.goal_text || null,
          dose_label: d.is_medication ? d.dose_label || null : null,
        },
      }),
    {
      invalidate: HABIT_KEYS,
      success: d.id ? "Hábito actualizado" : "Hábito creado",
      onSuccess: () => onOpenChange(false),
    },
  );

  const submit = () => {
    setTouched(true);
    if (!d.name.trim()) return;
    save.mutate(undefined);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={habit ? "Editar hábito" : d.is_medication ? "Nuevo medicamento" : "Nuevo hábito"}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={save.isPending}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Nombre"
          className="sm:col-span-2"
          error={touched && !d.name.trim() ? "El nombre es obligatorio" : null}
        >
          <input
            className="field"
            value={d.name}
            onChange={(e) => setD({ ...d, name: e.target.value })}
            placeholder={d.is_medication ? "Nombre del medicamento" : "Ej.: Tomar agua"}
            autoFocus
          />
        </Field>
        <div className="sm:col-span-2">
          <Toggle
            checked={d.is_medication}
            onChange={(v) =>
              setD({ ...d, is_medication: v, icon: v && d.icon === "🌱" ? "💊" : d.icon })
            }
            label="Es un medicamento"
            description="Permite registrar cada toma como realizada u omitida."
          />
        </div>
        {d.is_medication && (
          <Field
            label="Indicación (tal como la dio el médico)"
            className="sm:col-span-2"
            hint="Mi Agenda solo registra esta indicación: no la modifica ni sugiere cambios de dosis. Ante cualquier duda, consultá a tu médico."
          >
            <input
              className="field"
              value={d.dose_label}
              onChange={(e) => setD({ ...d, dose_label: e.target.value })}
              placeholder="Ej.: 1 comprimido con el desayuno"
            />
          </Field>
        )}
        <Field label="Ícono" className="sm:col-span-2">
          <div className="flex flex-wrap gap-1.5">
            {ICONS.map((i) => (
              <button
                key={i}
                type="button"
                onClick={() => setD({ ...d, icon: i })}
                aria-pressed={d.icon === i}
                className={cn(
                  "grid h-10 w-10 place-items-center rounded-xl border text-lg",
                  d.icon === i ? "border-ring bg-secondary" : "border-border bg-secondary/30",
                )}
              >
                {i}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Color" className="sm:col-span-2">
          <div className="flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setD({ ...d, color: c })}
                aria-label={`Color ${c}`}
                aria-pressed={d.color === c}
                className={cn(
                  "h-8 w-8 rounded-full border-2",
                  d.color === c ? "border-foreground" : "border-transparent",
                )}
                style={{ background: c }}
              />
            ))}
          </div>
        </Field>
        <Field label="Frecuencia">
          <select
            className="field"
            value={d.frequency}
            onChange={(e) => setD({ ...d, frequency: e.target.value as HabitDraft["frequency"] })}
          >
            <option value="daily">Todos los días</option>
            <option value="weekly">Veces por semana</option>
            <option value="custom">Días específicos</option>
          </select>
        </Field>
        {d.frequency === "weekly" && (
          <Field label="Meta semanal">
            <input
              type="number"
              min={1}
              max={7}
              className="field"
              value={d.weekly_goal}
              onChange={(e) =>
                setD({ ...d, weekly_goal: Math.min(7, Math.max(1, Number(e.target.value) || 1)) })
              }
            />
          </Field>
        )}
        {d.frequency === "custom" && (
          <Field
            label="Días"
            className="sm:col-span-2"
            error={touched && !d.days_of_week.length ? "Elegí al menos un día" : null}
          >
            <WeekdayPicker
              value={d.days_of_week}
              onChange={(v) => setD({ ...d, days_of_week: v })}
            />
          </Field>
        )}
        <Field
          label="Horarios"
          className="sm:col-span-2"
          hint={
            d.is_medication
              ? "Una entrada por cada toma del día."
              : "Opcional. Con varios horarios, cada uno se registra por separado."
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            {d.times.map((t) => (
              <span
                key={t}
                className="flex items-center gap-1 rounded-full bg-secondary px-3 py-1.5 text-sm"
              >
                {t}
                <button
                  type="button"
                  onClick={() => setD({ ...d, times: d.times.filter((x) => x !== t) })}
                  aria-label={`Quitar ${t}`}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
            <input
              type="time"
              className="field w-32"
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              aria-label="Nuevo horario"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                newTime &&
                !d.times.includes(newTime) &&
                setD({ ...d, times: [...d.times, newTime].sort() })
              }
            >
              <Plus className="h-3.5 w-3.5" /> Agregar
            </Button>
          </div>
        </Field>
        <div className="sm:col-span-2">
          <Toggle
            checked={d.reminder_enabled}
            onChange={(v) => setD({ ...d, reminder_enabled: v })}
            label="Recordatorio en cada horario"
            description={
              d.times.length ? "Suena con la alarma configurada." : "Agregá al menos un horario."
            }
          />
        </div>
        <Field label="Objetivo">
          <input
            className="field"
            value={d.goal_text}
            onChange={(e) => setD({ ...d, goal_text: e.target.value })}
            placeholder="Ej.: 2 litros, 20 minutos"
          />
        </Field>
        <Field label="Descripción">
          <input
            className="field"
            value={d.description}
            onChange={(e) => setD({ ...d, description: e.target.value })}
          />
        </Field>
      </div>
    </Modal>
  );
}

/** Panel del dashboard: hábitos que corresponden hoy. */
export function HabitTracker({ habits, today }: { habits: HabitWithStats[]; today: string }) {
  const doneCount = habits.filter((h) => {
    const slots = h.times.length || 1;
    return h.completions.filter((c) => c.day === today && c.status === "done").length >= slots;
  }).length;
  return (
    <section className="glass-strong rounded-3xl p-6">
      <header className="mb-5">
        <h3 className="font-display text-lg font-semibold">Hábitos y salud</h3>
        <p className="text-sm text-muted-foreground">
          {habits.length
            ? `${doneCount} de ${habits.length} completados hoy`
            : "Todavía no creaste hábitos"}
        </p>
      </header>
      <ul className="space-y-2">
        {habits.map((h) => (
          <li key={h.id} className="glass flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3">
            <span className="text-xl" aria-hidden>
              {h.icon}
            </span>
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-medium">{h.name}</p>
              <p className="break-words text-xs text-muted-foreground">
                {h.dose_label || h.goal_text || (h.times.length ? h.times.join(", ") : "")}
              </p>
            </div>
            <span className="flex items-center gap-1 text-xs text-warning">
              <Flame className="h-3.5 w-3.5" /> {h.stats.streak}
            </span>
            <SlotButtons habit={h} day={today} />
          </li>
        ))}
      </ul>
    </section>
  );
}
