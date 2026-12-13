import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlarmClock, BellOff, Check, Pill, Timer, Volume2, X } from "lucide-react";
import {
  getDueReminders,
  markReminderFired,
  reminderAction,
  type Reminder,
} from "@/functions/reminders";
import { errorMessage, qk, useMe } from "@/lib/api";
import { fileUrl } from "@/lib/files";
import { isAudioUnlocked, playSound, unlockAudio, vibrate } from "@/lib/sounds";
import { showSystemNotification } from "@/lib/push";
import { partsInTz } from "@/lib/dates";
import { toast } from "sonner";

/**
 * Motor de alarmas mientras la app está abierta (en cualquier pestaña o como PWA en primer plano).
 * - Consulta al servidor cada 20 s los recordatorios vencidos y los de los próximos 15 minutos.
 * - Programa un temporizador exacto para cada uno (el servidor sigue siendo la fuente de verdad).
 * - Al sonar: alerta a pantalla completa, sonido elegido, vibración y notificación del sistema.
 * Con la app cerrada, el aviso llega por Web Push (ver Configuración → Notificaciones).
 */

const ackKey = (r: Reminder) => `ls_ack_${r.id}_${new Date(r.effective_at).getTime()}`;

function wasAcked(r: Reminder) {
  try {
    return sessionStorage.getItem(ackKey(r)) === "1";
  } catch {
    return false;
  }
}

function setAcked(r: Reminder) {
  try {
    sessionStorage.setItem(ackKey(r), "1");
  } catch {
    /* sin almacenamiento de sesión */
  }
}

export function AlarmOverlay() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [needsUnlock, setNeedsUnlock] = useState(false);
  const [showSnooze, setShowSnooze] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const firedRef = useRef(new Set<string>());

  const { data: due = [] } = useQuery({
    queryKey: qk.due,
    queryFn: () => getDueReminders(),
    refetchInterval: 20_000,
    refetchIntervalInBackground: true,
    enabled: Boolean(me),
  });

  // Temporizadores exactos para los avisos de los próximos minutos
  useEffect(() => {
    const now = Date.now();
    const timers = due
      .map((r) => new Date(r.effective_at).getTime() - now)
      .filter((ms) => ms > 0 && ms < 16 * 60_000)
      .map((ms) => setTimeout(() => setTick((t) => t + 1), ms + 250));
    const interval = setInterval(() => setTick((t) => t + 1), 15_000);
    return () => {
      timers.forEach(clearTimeout);
      clearInterval(interval);
    };
  }, [due]);

  const active = useMemo(() => {
    void tick;
    const now = Date.now();
    return due.filter((r) => new Date(r.effective_at).getTime() <= now && !wasAcked(r));
  }, [due, tick]);

  const current = active[0] ?? null;

  const stopSound = useCallback(() => {
    stopRef.current?.();
    stopRef.current = null;
    vibrate(0);
  }, []);

  // Disparo: sonido, vibración, notificación del sistema y registro en el servidor
  useEffect(() => {
    if (!current || !me) return;
    const key = ackKey(current);
    if (firedRef.current.has(key)) return;
    firedRef.current.add(key);
    setShowSnooze(false);

    markReminderFired({ data: { id: current.id } })
      .then(() => qc.invalidateQueries({ queryKey: qk.notifications }))
      .catch(() => {});

    const prefs = me.prefs;
    {
      // El sonido es obligatorio en cada aviso
      const sound =
        current.sound === "default"
          ? current.is_alarm
            ? prefs.alarm_sound
            : prefs.reminder_sound
          : current.sound;
      if (!isAudioUnlocked()) setNeedsUnlock(true);
      void playSound(sound, {
        volume: current.volume ?? prefs.volume,
        repeat: current.repeat_count,
        loop: current.is_alarm,
        maxSeconds: 300,
        customUrl: fileUrl(prefs.custom_sound_id),
      }).then((stop) => {
        stopRef.current?.();
        stopRef.current = stop;
      });
    }
    {
      // La vibración también (si el dispositivo la soporta)
      vibrate(current.is_alarm ? [600, 300, 600, 300, 600, 300, 600] : [300, 150, 300]);
    }
    if (me.notif.browser && document.visibilityState !== "visible") {
      void showSystemNotification(current.title, {
        body: current.notes ?? "Recordatorio",
        tag: `rem-${current.id}`,
        requireInteraction: true,
        data: { url: "/recordatorios", reminderId: current.id },
      });
    }
  }, [current, me, qc, stopSound]);

  useEffect(() => () => stopSound(), [stopSound]);

  if (!current || !me) return null;

  const isHabit = current.source_type === "habit";
  const canAct = current.is_owner || current.my_permission === "edit";
  const timeLabel = partsInTz(new Date(current.effective_at), current.timezone).time;

  const finish = async (action: "snooze" | "dismiss" | "done" | "skip", minutes?: number) => {
    stopSound();
    setNeedsUnlock(false);
    if (!canAct) {
      setAcked(current);
      setTick((t) => t + 1);
      return;
    }
    setBusy(true);
    try {
      await reminderAction({ data: { id: current.id, action, minutes } });
      setAcked(current);
      if (action === "snooze") toast.success(`Pospuesto ${minutes} minutos`);
      await Promise.all(
        [qk.due, qk.reminders, qk.dashboard, qk.habits, qk.notifications].map((k) =>
          qc.invalidateQueries({ queryKey: k }),
        ),
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      setTick((t) => t + 1);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] grid place-items-center bg-background/85 p-4 backdrop-blur-xl"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="alarm-title"
    >
      <div className="glass-strong w-full max-w-lg rounded-3xl p-8 text-center">
        <div className="gradient-primary animate-alarm mx-auto grid h-20 w-20 place-items-center rounded-full glow-ring">
          {isHabit ? (
            <Pill className="h-10 w-10 text-primary-foreground" />
          ) : (
            <AlarmClock className="h-10 w-10 text-primary-foreground" />
          )}
        </div>
        <p className="mt-6 text-xs uppercase tracking-[0.3em] text-accent">
          {current.is_alarm ? "Alarma" : "Recordatorio"}
        </p>
        <h2 className="mt-3 font-display text-4xl font-bold text-gradient">{timeLabel}</h2>
        <h3 id="alarm-title" className="mt-4 font-display text-xl font-semibold">
          {current.title}
        </h3>
        {current.notes && <p className="mt-2 text-sm text-muted-foreground">{current.notes}</p>}
        {!current.is_owner && (
          <p className="mt-2 text-xs text-accent">Compartido por {current.owner_name}</p>
        )}
        {active.length > 1 && (
          <p className="mt-2 text-xs text-muted-foreground">
            +{active.length - 1} aviso(s) más en espera
          </p>
        )}

        {needsUnlock && (
          <button
            onClick={() => {
              unlockAudio();
              setNeedsUnlock(false);
              firedRef.current.delete(ackKey(current));
              setTick((t) => t + 1);
            }}
            className="mx-auto mt-4 flex items-center gap-2 rounded-xl border border-accent/50 px-3 py-2 text-xs text-accent"
          >
            <Volume2 className="h-4 w-4" /> El navegador bloqueó el sonido: tocá para activarlo
          </button>
        )}

        {showSnooze ? (
          <div className="mt-8 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[5, 10, 15, 30].map((m) => (
              <button
                key={m}
                disabled={busy}
                onClick={() => finish("snooze", m)}
                className="min-h-12 rounded-2xl border border-border bg-secondary/60 px-3 text-sm font-medium hover:bg-secondary"
              >
                {m} min
              </button>
            ))}
            <button
              onClick={() => setShowSnooze(false)}
              className="col-span-2 min-h-11 rounded-2xl text-xs text-muted-foreground sm:col-span-4"
            >
              Volver
            </button>
          </div>
        ) : (
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            {canAct && (
              <button
                disabled={busy}
                onClick={() => setShowSnooze(true)}
                className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl border border-border bg-secondary/60 px-5 py-3 text-sm font-medium transition-colors hover:bg-secondary"
              >
                <Timer className="h-4 w-4" /> Posponer
              </button>
            )}
            {isHabit ? (
              <>
                <button
                  disabled={busy}
                  onClick={() => finish("skip")}
                  className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl border border-border bg-secondary/60 px-5 py-3 text-sm font-medium hover:bg-secondary"
                >
                  <X className="h-4 w-4" /> Omitida
                </button>
                <button
                  disabled={busy}
                  onClick={() => finish("done")}
                  className="gradient-primary flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-semibold text-primary-foreground glow-ring"
                >
                  <Check className="h-4 w-4" /> Realizada
                </button>
              </>
            ) : (
              <>
                {canAct && (
                  <button
                    disabled={busy}
                    onClick={() => finish("dismiss")}
                    className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl border border-border bg-secondary/60 px-5 py-3 text-sm font-medium hover:bg-secondary"
                  >
                    <BellOff className="h-4 w-4" /> Descartar
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() => finish("done")}
                  className="gradient-primary flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-semibold text-primary-foreground glow-ring"
                >
                  <Check className="h-4 w-4" /> {canAct ? "Atendido" : "Ocultar"}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
