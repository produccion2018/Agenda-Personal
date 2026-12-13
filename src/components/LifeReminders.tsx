import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlarmClock,
  BellOff,
  Check,
  Clock3,
  MoreHorizontal,
  Pencil,
  Pill,
  Play,
  RotateCcw,
  Square,
  Timer,
  Trash2,
  Vibrate,
} from "lucide-react";
import {
  deleteReminder,
  reactivateReminder,
  reminderAction,
  saveReminder,
  type Reminder,
} from "@/functions/reminders";
import { qk, useAction, useMe } from "@/lib/api";
import { addDays, formatDate, partsInTz, relativeDay, todayInTz } from "@/lib/dates";
import { RECURRENCE_LABEL, type Recurrence } from "@/lib/recurrence";
import { fileUrl } from "@/lib/files";
import { playSound, SOUNDS, vibrate, vibrationSupported } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import {
  Button,
  ConfirmDialog,
  Field,
  Modal,
  RecurrenceFields,
  ShareBadge,
  ShareControl,
  Toggle,
  type RecurrenceValue,
  type ShareValue,
} from "@/components/app/kit";

/** Recordatorios: filas, editor con sonidos y panel del dashboard. */

const KEYS = [qk.reminders, qk.due, qk.notifications, qk.habits];

const SOURCE_LABEL: Record<string, { label: string; to: string }> = {
  task: { label: "Tarea", to: "/tareas" },
  event: { label: "Evento", to: "/calendario" },
  habit: { label: "Hábito", to: "/habitos" },
};

export function whenLabel(r: { effective_at: string; timezone: string }, tz: string) {
  const p = partsInTz(new Date(r.effective_at), tz);
  return `${relativeDay(p.date, todayInTz(tz))} ${p.time}`;
}

/** Botón para escuchar un sonido antes de elegirlo. */
export function SoundPreview({ sound, volume }: { sound: string; volume: number }) {
  const { data: me } = useMe();
  const [playing, setPlaying] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRef.current?.(), []);
  const toggle = async () => {
    if (playing) {
      stopRef.current?.();
      setPlaying(false);
      return;
    }
    const resolved = sound === "default" ? (me?.prefs.reminder_sound ?? "campanilla") : sound;
    setPlaying(true);
    stopRef.current = await playSound(resolved, {
      volume,
      repeat: 1,
      customUrl: fileUrl(me?.prefs.custom_sound_id),
    });
    setTimeout(() => setPlaying(false), 2500);
  };
  return (
    <Button
      variant="outline"
      size="icon"
      onClick={toggle}
      aria-label={playing ? "Detener" : "Escuchar sonido"}
      title="Probar sonido"
    >
      {playing ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
    </Button>
  );
}

export function ReminderRow({ r, onEdit }: { r: Reminder; onEdit: (r: Reminder) => void }) {
  const { data: me } = useMe();
  const tz = me?.prefs.timezone ?? r.timezone;
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const canEdit = r.is_owner || r.my_permission === "edit";
  const act = useAction(
    (v: { action: "snooze" | "dismiss" | "done" | "skip"; minutes?: number }) =>
      reminderAction({ data: { id: r.id, ...v } }),
    {
      invalidate: KEYS,
      success: (res, v) =>
        v.action === "snooze"
          ? `Pospuesto ${v.minutes} min`
          : res.next
            ? "Listo. Se programó la próxima repetición."
            : "Recordatorio cerrado",
    },
  );
  const del = useAction(() => deleteReminder({ data: { id: r.id } }), {
    invalidate: KEYS,
    success: "Recordatorio eliminado",
    onSuccess: () => setConfirm(false),
  });
  const reactivate = useAction(
    () => {
      const tomorrow = addDays(todayInTz(tz), 1);
      return reactivateReminder({ data: { id: r.id, date: tomorrow, time: r.local_time } });
    },
    { invalidate: KEYS, success: "Reactivado para mañana" },
  );

  const overdue = r.status === "active" && new Date(r.effective_at).getTime() < Date.now();
  const source = r.source_type ? SOURCE_LABEL[r.source_type] : null;

  return (
    <li
      className={cn(
        "glass flex items-center gap-3 rounded-2xl px-4 py-3",
        r.status !== "active" && "opacity-60",
      )}
    >
      <span
        className={cn(
          "grid h-10 w-10 shrink-0 place-items-center rounded-xl",
          r.is_alarm ? "gradient-primary text-primary-foreground" : "bg-secondary",
        )}
      >
        {r.source_type === "habit" ? (
          <Pill className="h-4 w-4" />
        ) : r.is_alarm ? (
          <AlarmClock className="h-4 w-4" />
        ) : (
          <Clock3 className="h-4 w-4" />
        )}
      </span>
      <button className="min-w-0 flex-1 text-left" onClick={() => onEdit(r)}>
        <p className="truncate text-sm font-medium">{r.title}</p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span className={cn(overdue && "font-semibold text-destructive")}>
            {r.status === "active"
              ? whenLabel(r, tz)
              : r.status === "done"
                ? "Atendido"
                : "Descartado"}
            {r.snoozed_until && r.status === "active" ? " (pospuesto)" : ""}
          </span>
          {r.recurrence !== "none" && <span>· {RECURRENCE_LABEL[r.recurrence as Recurrence]}</span>}
          {source && <span className="rounded-full bg-secondary px-2">{source.label}</span>}
          {r.vibrate && <Vibrate className="h-3 w-3" aria-label="Vibra" />}
          <ShareBadge item={r} />
        </div>
      </button>
      {r.status === "active" && canEdit && (
        <button
          onClick={() => act.mutate({ action: "done" })}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border bg-secondary/50 hover:bg-secondary"
          aria-label={`Marcar ${r.title} como atendido`}
          title="Atendido"
        >
          <Check className="h-4 w-4" />
        </button>
      )}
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
              className="absolute right-0 top-10 z-20 w-52 rounded-2xl border border-border p-1.5 shadow-xl"
              style={{ background: "var(--color-popover)" }}
            >
              <MenuBtn
                icon={Pencil}
                label={r.source_type ? "Ajustar sonido" : "Editar"}
                onClick={() => (setMenu(false), onEdit(r))}
              />
              {source && (
                <Link
                  to={source.to}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-secondary/60"
                  onClick={() => setMenu(false)}
                >
                  <Clock3 className="h-4 w-4" /> Ir a {source.label.toLowerCase()}
                </Link>
              )}
              {r.status === "active" && canEdit && (
                <>
                  {[10, 30, 60].map((m) => (
                    <MenuBtn
                      key={m}
                      icon={Timer}
                      label={`Posponer ${m < 60 ? `${m} min` : "1 hora"}`}
                      onClick={() => (setMenu(false), act.mutate({ action: "snooze", minutes: m }))}
                    />
                  ))}
                  <MenuBtn
                    icon={BellOff}
                    label="Descartar"
                    onClick={() => (setMenu(false), act.mutate({ action: "dismiss" }))}
                  />
                </>
              )}
              {r.status !== "active" && canEdit && !r.source_type && (
                <MenuBtn
                  icon={RotateCcw}
                  label="Reactivar mañana"
                  onClick={() => (setMenu(false), reactivate.mutate(undefined))}
                />
              )}
              {r.is_owner && !r.source_type && (
                <MenuBtn
                  icon={Trash2}
                  label="Eliminar"
                  danger
                  onClick={() => (setMenu(false), setConfirm(true))}
                />
              )}
            </div>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Eliminar este recordatorio?"
        onConfirm={() => del.mutate(undefined)}
        loading={del.isPending}
      />
    </li>
  );
}

function MenuBtn({
  icon: Icon,
  label,
  onClick,
  danger,
}: {
  icon: typeof Pencil;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-secondary/60",
        danger && "text-destructive",
      )}
    >
      <Icon className="h-4 w-4" /> {label}
    </button>
  );
}

type Draft = {
  title: string;
  notes: string;
  date: string;
  time: string;
  sound: string;
  volume: number;
  vibrate: boolean;
  repeat_count: number;
  is_alarm: boolean;
  share: ShareValue;
} & RecurrenceValue;

export function ReminderEditor({
  open,
  onOpenChange,
  reminder,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  reminder: Reminder | null;
}) {
  const { data: me } = useMe();
  const tz = me?.prefs.timezone ?? "UTC";
  const make = (): Draft => {
    const now = partsInTz(new Date(Date.now() + 60 * 60_000), tz);
    return {
      title: reminder?.title ?? "",
      notes: reminder?.notes ?? "",
      date: reminder?.local_date ?? now.date,
      time: reminder?.local_time ?? `${now.time.slice(0, 2)}:00`,
      recurrence: (reminder?.recurrence as Recurrence) ?? "none",
      recurrence_interval: reminder?.recurrence_interval ?? 1,
      recurrence_days: reminder?.recurrence_days ?? [],
      sound: reminder?.sound ?? "default",
      volume: reminder?.volume ?? me?.prefs.volume ?? 70,
      vibrate: reminder?.vibrate ?? true,
      repeat_count: reminder?.repeat_count ?? 3,
      is_alarm: reminder?.is_alarm ?? false,
      share: {
        enabled: reminder ? Boolean(reminder.shared_out) : (me?.prefs.share_by_default ?? false),
        permission: (reminder?.shared_out as "view" | "edit") ?? "edit",
      },
    };
  };
  const [d, setD] = useState<Draft>(make);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (open) {
      setD(make());
      setTouched(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reminder]);

  const sourced = Boolean(reminder?.source_type);
  const readOnly = Boolean(reminder && !reminder.is_owner && reminder.my_permission !== "edit");
  const isOwner = !reminder || reminder.is_owner;

  const save = useAction(
    () =>
      saveReminder({
        data: {
          id: reminder?.id,
          title: d.title,
          notes: d.notes || null,
          date: d.date,
          time: d.time,
          recurrence: d.recurrence,
          recurrence_interval: d.recurrence_interval,
          recurrence_days: d.recurrence_days,
          sound: d.sound,
          volume: d.volume,
          vibrate: d.vibrate,
          repeat_count: d.repeat_count,
          is_alarm: d.is_alarm,
          share: isOwner && !sourced ? d.share : undefined,
        },
      }),
    {
      invalidate: KEYS,
      success: reminder ? "Recordatorio actualizado" : "Recordatorio creado",
      onSuccess: () => onOpenChange(false),
    },
  );

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={
        reminder ? (sourced ? "Sonido del aviso" : "Editar recordatorio") : "Nuevo recordatorio"
      }
      description={
        sourced ? "La fecha y la hora se cambian desde la tarea, el evento o el hábito." : undefined
      }
      wide
      footer={
        readOnly ? (
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button
              loading={save.isPending}
              onClick={() => {
                setTouched(true);
                if (d.title.trim() && d.date && d.time) save.mutate(undefined);
              }}
            >
              Guardar
            </Button>
          </>
        )
      }
    >
      <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
        {!sourced && (
          <>
            <Field
              label="¿Qué hay que recordar?"
              className="sm:col-span-2"
              error={touched && !d.title.trim() ? "Escribí un título" : null}
            >
              <input
                className="field"
                value={d.title}
                onChange={(e) => setD({ ...d, title: e.target.value })}
                placeholder="Ej.: Pagar la luz"
                autoFocus
              />
            </Field>
            <Field label="Fecha">
              <input
                type="date"
                className="field"
                value={d.date}
                onChange={(e) => setD({ ...d, date: e.target.value })}
              />
            </Field>
            <Field label="Hora">
              <input
                type="time"
                className="field"
                value={d.time}
                onChange={(e) => setD({ ...d, time: e.target.value })}
              />
            </Field>
            <Field label="Repetición" className="sm:col-span-2">
              <RecurrenceFields value={d} onChange={(v) => setD({ ...d, ...v })} />
            </Field>
            <Field label="Notas" className="sm:col-span-2">
              <textarea
                className="field min-h-16"
                value={d.notes}
                onChange={(e) => setD({ ...d, notes: e.target.value })}
              />
            </Field>
          </>
        )}
        <div className="sm:col-span-2">
          <Toggle
            checked={d.is_alarm}
            onChange={(v) => setD({ ...d, is_alarm: v })}
            label="Modo alarma"
            description="Suena en bucle (hasta 5 minutos) hasta que lo atiendas."
          />
        </div>
        <Field label="Sonido">
          <div className="flex gap-2">
            <select
              className="field"
              value={d.sound}
              onChange={(e) => setD({ ...d, sound: e.target.value })}
            >
              <option value="default">
                Predeterminado ({d.is_alarm ? "alarma" : "recordatorio"})
              </option>
              {SOUNDS.map((s) => (
                <option
                  key={s.id}
                  value={s.id}
                  disabled={s.id === "personalizado" && !me?.prefs.custom_sound_id}
                >
                  {s.label}
                  {s.id === "personalizado" && !me?.prefs.custom_sound_id
                    ? " (subilo en Configuración)"
                    : ""}
                </option>
              ))}
            </select>
            <SoundPreview
              sound={
                d.sound === "default"
                  ? d.is_alarm
                    ? (me?.prefs.alarm_sound ?? "despertador")
                    : (me?.prefs.reminder_sound ?? "campanilla")
                  : d.sound
              }
              volume={d.volume}
            />
          </div>
        </Field>
        <Field label={`Volumen: ${d.volume}%`}>
          <input
            type="range"
            min={0}
            max={100}
            value={d.volume}
            onChange={(e) => setD({ ...d, volume: Number(e.target.value) })}
            className="w-full accent-[var(--color-primary)]"
            aria-label="Volumen"
          />
        </Field>
        {!d.is_alarm && (
          <Field label="Repetir el sonido">
            <select
              className="field"
              value={d.repeat_count}
              onChange={(e) => setD({ ...d, repeat_count: Number(e.target.value) })}
            >
              {[1, 2, 3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? "vez" : "veces"}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="flex items-end">
          <Toggle
            checked={d.vibrate}
            onChange={(v) => {
              setD({ ...d, vibrate: v });
              if (v) vibrate(200);
            }}
            label="Vibrar"
            description={
              vibrationSupported()
                ? "Si el dispositivo lo permite"
                : "Este dispositivo no soporta vibración"
            }
          />
        </div>
        {isOwner && !sourced && (
          <div className="sm:col-span-2">
            <ShareControl value={d.share} onChange={(share) => setD({ ...d, share })} />
          </div>
        )}
        {reminder && (
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Próximo aviso: {formatDate(reminder.local_date, me?.prefs.date_format)}{" "}
            {reminder.local_time}
          </p>
        )}
      </fieldset>
    </Modal>
  );
}

/** Panel del dashboard: próximos recordatorios. */
export function LifeReminders({
  reminders,
}: {
  reminders: {
    id: string;
    title: string;
    effective_at: string;
    is_alarm: boolean;
    source_type: string | null;
  }[];
}) {
  const { data: me } = useMe();
  const tz = me?.prefs.timezone ?? "UTC";
  return (
    <section className="glass-strong rounded-3xl p-6">
      <header className="mb-5 flex items-center justify-between">
        <div>
          <h3 className="font-display text-lg font-semibold">Próximos recordatorios</h3>
          <p className="text-sm text-muted-foreground">Lo que no se te puede pasar</p>
        </div>
        <Link to="/recordatorios" className="text-xs font-medium text-accent hover:underline">
          Ver todos
        </Link>
      </header>
      {reminders.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          No hay recordatorios en los próximos días.{" "}
          <Link to="/recordatorios" className="text-accent hover:underline">
            Crear uno
          </Link>
        </p>
      ) : (
        <ul className="space-y-2">
          {reminders.map((r) => {
            const overdue = new Date(r.effective_at).getTime() < Date.now();
            return (
              <li key={r.id} className="glass flex items-center gap-3 rounded-2xl px-4 py-3">
                {r.source_type === "habit" ? (
                  <Pill className="h-4 w-4 text-accent" />
                ) : r.is_alarm ? (
                  <AlarmClock className="h-4 w-4 text-accent" />
                ) : (
                  <Clock3 className="h-4 w-4 text-accent" />
                )}
                <p className="min-w-0 flex-1 truncate text-sm font-medium">{r.title}</p>
                <span
                  className={cn(
                    "shrink-0 text-xs",
                    overdue ? "font-semibold text-destructive" : "text-muted-foreground",
                  )}
                >
                  {whenLabel({ effective_at: r.effective_at, timezone: tz }, tz)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
