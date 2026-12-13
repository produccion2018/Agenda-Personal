import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  Download,
  Link2,
  Monitor,
  Moon,
  Pencil,
  Plus,
  Send,
  Settings,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  Vibrate,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import type { Me } from "@/functions/auth";
import {
  adminResetLink,
  createInvitation,
  listInvitations,
  updateMember,
  revokeInvitation,
} from "@/functions/auth";
import {
  deleteCategory,
  getPushConfig,
  listCategories,
  listShares,
  saveCategory,
  subscribePush,
  testPush,
  unshare,
  unsubscribePush,
  updateNotificationPrefs,
  updatePreferences,
  type Category,
} from "@/functions/settings";
import { deleteFile, uploadFile } from "@/functions/files";
import { errorMessage, qk, useAction, useMe } from "@/lib/api";
import { blobToBase64, fileUrl } from "@/lib/files";
import { applyTheme } from "@/lib/theme";
import { playSound, SOUNDS, unlockAudio, vibrate, vibrationSupported } from "@/lib/sounds";
import {
  currentSubscription,
  isIOS,
  isStandalone,
  pushSupported,
  enablePushNotifications,
} from "@/lib/push";
import { formatInstant, isValidTimeZone } from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Panel,
  SegmentedTabs,
  Spinner,
  Toggle,
} from "@/components/app/kit";
import { SoundPreview } from "@/components/LifeReminders";

const TABS = [
  "general",
  "apariencia",
  "sonidos",
  "notificaciones",
  "categorias",
  "privacidad",
  "usuarios",
  "instalar",
] as const;
type Tab = (typeof TABS)[number];

export const Route = createFileRoute("/_app/configuracion")({
  validateSearch: z.object({ tab: z.enum(TABS).optional() }),
  head: () => ({ meta: [{ title: "Configuración — Mi Agenda" }] }),
  component: SettingsPage,
});

function usePrefs() {
  return useAction(
    (patch: Parameters<typeof updatePreferences>[0]["data"]) => updatePreferences({ data: patch }),
    {
      onSuccess: () => toast.success("Preferencia guardada", { duration: 1200 }),
      invalidate: [qk.me],
    },
  );
}

function SettingsPage() {
  const search = Route.useSearch();
  const { data: me } = useMe();
  const [tab, setTab] = useState<Tab>(search.tab ?? "general");
  useEffect(() => {
    if (search.tab) setTab(search.tab);
  }, [search.tab]);
  if (!me) return <Spinner />;

  const options: { value: Tab; label: string }[] = [
    { value: "general", label: "General" },
    { value: "apariencia", label: "Apariencia" },
    { value: "sonidos", label: "Sonidos" },
    { value: "notificaciones", label: "Notificaciones" },
    { value: "categorias", label: "Categorías" },
    { value: "privacidad", label: "Privacidad" },
    ...(me.user.role === "admin" ? [{ value: "usuarios" as Tab, label: "Mi espacio" }] : []),
    { value: "instalar", label: "Instalar app" },
  ];

  return (
    <>
      <PageHeader
        icon={Settings}
        title="Configuración"
        subtitle="Tus preferencias se guardan en tu cuenta y se aplican en todos tus dispositivos."
      />
      <div className="mb-5">
        <SegmentedTabs value={tab} onChange={setTab} options={options} />
      </div>
      {tab === "general" && <GeneralTab me={me} />}
      {tab === "apariencia" && <AppearanceTab me={me} />}
      {tab === "sonidos" && <SoundsTab me={me} />}
      {tab === "notificaciones" && <NotificationsTab me={me} />}
      {tab === "categorias" && <CategoriesTab />}
      {tab === "privacidad" && <PrivacyTab me={me} />}
      {tab === "usuarios" && me.user.role === "admin" && <UsersTab />}
      {tab === "instalar" && <InstallTab />}
    </>
  );
}

function GeneralTab({ me }: { me: Me }) {
  const save = usePrefs();
  const [tz, setTz] = useState(me.prefs.timezone);
  const zones =
    typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : [me.prefs.timezone];
  return (
    <Panel title="General">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Zona horaria"
          hint={`Detectada en este dispositivo: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`}
        >
          <div className="flex gap-2">
            <input
              className="field"
              list="tz-list"
              value={tz}
              onChange={(e) => setTz(e.target.value)}
            />
            <datalist id="tz-list">
              {zones.map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
            <Button
              variant="outline"
              disabled={tz === me.prefs.timezone || !isValidTimeZone(tz)}
              onClick={() => save.mutate({ timezone: tz })}
            >
              Guardar
            </Button>
          </div>
        </Field>
        <Field label="Formato de fecha">
          <select
            className="field"
            value={me.prefs.date_format}
            onChange={(e) => save.mutate({ date_format: e.target.value as "dd/MM/yyyy" })}
          >
            <option value="dd/MM/yyyy">31/12/2026</option>
            <option value="MM/dd/yyyy">12/31/2026</option>
            <option value="yyyy-MM-dd">2026-12-31</option>
          </select>
        </Field>
        <Field label="La semana empieza el">
          <select
            className="field"
            value={me.prefs.week_starts_on}
            onChange={(e) => save.mutate({ week_starts_on: Number(e.target.value) as 0 | 1 })}
          >
            <option value={1}>Lunes</option>
            <option value={0}>Domingo</option>
          </select>
        </Field>
      </div>
    </Panel>
  );
}

function AppearanceTab({ me }: { me: Me }) {
  const save = usePrefs();
  const opts = [
    { value: "dark", label: "Oscuro", icon: Moon },
    { value: "light", label: "Claro", icon: Sun },
    { value: "system", label: "Automático", icon: Monitor },
  ] as const;
  return (
    <Panel title="Apariencia" subtitle="Automático sigue la configuración de tu dispositivo.">
      <div className="grid gap-3 sm:grid-cols-3">
        {opts.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            onClick={() => {
              applyTheme(value);
              save.mutate({ theme: value });
            }}
            aria-pressed={me.prefs.theme === value}
            className={cn(
              "glass flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl border-2",
              me.prefs.theme === value ? "border-ring" : "border-transparent",
            )}
          >
            <Icon className="h-6 w-6 text-accent" />
            <span className="text-sm font-medium">{label}</span>
          </button>
        ))}
      </div>
    </Panel>
  );
}

function SoundsTab({ me }: { me: Me }) {
  const save = usePrefs();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [volume, setVolume] = useState(me.prefs.volume);
  const [uploading, setUploading] = useState(false);
  const removeCustom = useAction(() => deleteFile({ data: { id: me.prefs.custom_sound_id! } }), {
    invalidate: [qk.me],
    success: "Sonido personalizado eliminado",
  });

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1_000_000) {
      toast.error("El archivo debe pesar menos de 1 MB.");
      return;
    }
    setUploading(true);
    try {
      await uploadFile({
        data: { kind: "sound", mime: file.type || "audio/mpeg", base64: await blobToBase64(file) },
      });
      await qc.invalidateQueries({ queryKey: qk.me });
      toast.success("Sonido personalizado guardado");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Panel
        title="Sonidos"
        subtitle="La app nunca reproduce sonido al abrirse: solo cuando suena un aviso o cuando lo probás."
      >
        <p className="rounded-2xl border border-accent/30 bg-accent/10 p-3 text-xs">
          Los avisos <strong>siempre suenan y vibran</strong>. Acá elegís qué sonido y con qué
          volumen.
        </p>
        <Field label={`Volumen general: ${volume}%`} className="mt-4">
          <input
            type="range"
            min={30}
            max={100}
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            onPointerUp={() => save.mutate({ volume })}
            onKeyUp={() => save.mutate({ volume })}
            className="w-full accent-[var(--color-primary)]"
            aria-label="Volumen"
          />
        </Field>
        <Field label="Sonido de recordatorios" className="mt-4">
          <div className="flex gap-2">
            <select
              className="field"
              value={me.prefs.reminder_sound}
              onChange={(e) => save.mutate({ reminder_sound: e.target.value })}
            >
              {SOUNDS.map((s) => (
                <option
                  key={s.id}
                  value={s.id}
                  disabled={s.id === "personalizado" && !me.prefs.custom_sound_id}
                >
                  {s.label}
                </option>
              ))}
            </select>
            <SoundPreview sound={me.prefs.reminder_sound} volume={volume} />
          </div>
        </Field>
        <Field label="Sonido de alarma" className="mt-4">
          <div className="flex gap-2">
            <select
              className="field"
              value={me.prefs.alarm_sound}
              onChange={(e) => save.mutate({ alarm_sound: e.target.value })}
            >
              {SOUNDS.map((s) => (
                <option
                  key={s.id}
                  value={s.id}
                  disabled={s.id === "personalizado" && !me.prefs.custom_sound_id}
                >
                  {s.label}
                </option>
              ))}
            </select>
            <SoundPreview sound={me.prefs.alarm_sound} volume={volume} />
          </div>
        </Field>
      </Panel>

      <div className="space-y-6">
        <Panel title="Probar todos los sonidos">
          <ul className="space-y-2">
            {SOUNDS.map((s) => (
              <li
                key={s.id}
                className="glass flex items-center justify-between rounded-2xl px-4 py-2"
              >
                <span className="text-sm">{s.label}</span>
                {s.id === "personalizado" && !me.prefs.custom_sound_id ? (
                  <span className="text-xs text-muted-foreground">Sin cargar</span>
                ) : (
                  <SoundPreview sound={s.id} volume={volume} />
                )}
              </li>
            ))}
          </ul>
        </Panel>
        <Panel
          title="Sonido personalizado"
          subtitle="Subí un audio corto (MP3, M4A, OGG, WAV o WEBM, máx. 1 MB)."
        >
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => upload(e.target.files?.[0])}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" loading={uploading} onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" />{" "}
              {me.prefs.custom_sound_id ? "Reemplazar" : "Subir sonido"}
            </Button>
            {me.prefs.custom_sound_id && (
              <>
                <audio
                  controls
                  preload="none"
                  src={fileUrl(me.prefs.custom_sound_id)!}
                  className="h-10"
                />
                <Button variant="ghost" onClick={() => removeCustom.mutate(undefined)}>
                  <Trash2 className="h-4 w-4" /> Quitar
                </Button>
              </>
            )}
          </div>
        </Panel>
        <Panel title="Vibración">
          <p className="text-sm">
            {vibrationSupported()
              ? "La vibración está siempre activa en este dispositivo."
              : "Este navegador no permite vibrar (por ejemplo, iPhone). El sonido sí funciona."}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            disabled={!vibrationSupported()}
            onClick={() => {
              unlockAudio();
              if (!vibrate([300, 150, 300])) toast.error("El dispositivo no vibró.");
            }}
          >
            <Vibrate className="h-4 w-4" /> Probar vibración
          </Button>
        </Panel>
      </div>
    </div>
  );
}

function NotificationsTab({ me }: { me: Me }) {
  const qc = useQueryClient();
  const { data: push, refetch } = useQuery({ queryKey: qk.push, queryFn: () => getPushConfig() });
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const permission = typeof Notification !== "undefined" ? Notification.permission : "unsupported";
  const save = useAction(
    (patch: Parameters<typeof updateNotificationPrefs>[0]["data"]) =>
      updateNotificationPrefs({ data: patch }),
    { invalidate: [qk.me], success: "Guardado" },
  );
  const test = useAction(() => testPush(), {
    success: (r) => `Enviada a ${r.sent} dispositivo(s)`,
  });
  const removeDevice = useAction((id: string) => unsubscribePush({ data: { id } }), {
    invalidate: [qk.push],
    success: "Dispositivo quitado",
  });

  useEffect(() => {
    void currentSubscription().then((s) => setSubscribed(Boolean(s)));
  }, []);

  const enable = async () => {
    if (!push?.publicKey) return;
    setBusy(true);
    try {
      unlockAudio();
      await subscribePush({ data: await enablePushNotifications(push.publicKey) });
      setSubscribed(true);
      await refetch();
      toast.success("Notificaciones activadas en este dispositivo");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const disable = async () => {
    setBusy(true);
    try {
      const sub = await currentSubscription();
      if (sub) {
        await unsubscribePush({ data: { endpoint: sub.endpoint } });
        await sub.unsubscribe();
      }
      setSubscribed(false);
      await qc.invalidateQueries({ queryKey: qk.push });
      toast.success("Notificaciones desactivadas en este dispositivo");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Panel title="Este dispositivo">
        {!pushSupported() ? (
          <p className="text-sm text-muted-foreground">
            Este navegador no soporta notificaciones push.
            {isIOS() && !isStandalone()
              ? " En iPhone primero instalá la app en la pantalla de inicio (pestaña Instalar app) y abrila desde ahí."
              : ""}
          </p>
        ) : !push?.enabled ? (
          <p className="text-sm text-muted-foreground">
            El servidor no tiene configuradas las claves VAPID (variables VAPID_PUBLIC_KEY y
            VAPID_PRIVATE_KEY). Las alertas funcionan con la app abierta.
          </p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm">
              Permiso del navegador:{" "}
              <strong>
                {permission === "granted"
                  ? "otorgado"
                  : permission === "denied"
                    ? "bloqueado"
                    : "sin pedir"}
              </strong>
            </p>
            {permission === "denied" && (
              <p className="text-xs text-destructive">
                Desbloqueá las notificaciones desde la configuración del navegador para este sitio.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {subscribed ? (
                <Button variant="outline" loading={busy} onClick={disable}>
                  Desactivar en este dispositivo
                </Button>
              ) : (
                <Button loading={busy} onClick={enable} disabled={permission === "denied"}>
                  Activar notificaciones
                </Button>
              )}
              <Button
                variant="outline"
                loading={test.isPending}
                onClick={() => test.mutate(undefined)}
                disabled={!push.devices.length}
              >
                <Send className="h-4 w-4" /> Enviar prueba
              </Button>
            </div>
          </div>
        )}
        <div className="mt-5 rounded-2xl border border-border bg-secondary/20 p-3 text-xs text-muted-foreground">
          <p className="font-semibold text-foreground">Cómo llegan los avisos</p>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            <li>
              Con la app abierta: alarma a pantalla completa con sonido y vibración, exacta al
              minuto.
            </li>
            <li>
              Con la app cerrada: notificación push del sistema. El servidor la envía cuando alguno
              de los dos dispositivos tiene la app abierta (consulta cada 20 s). Si ningún
              dispositivo está abierto y no hay un servicio externo llamando a /api/push-dispatch,
              el push puede llegar tarde.
            </li>
            <li>
              El sonido personalizado y la vibración larga solo funcionan con la app abierta; la
              notificación push usa el sonido del sistema.
            </li>
          </ul>
        </div>
      </Panel>

      <div className="space-y-6">
        <Panel title="Preferencias">
          <Toggle
            checked={me.notif.browser}
            onChange={(v) => save.mutate({ browser: v })}
            label="Notificación del sistema si la app está en segundo plano"
          />
          <Toggle
            checked={me.notif.push}
            onChange={(v) => save.mutate({ push: v })}
            label="Recibir push con la app cerrada"
          />
          <Toggle
            checked={me.notif.notify_shared}
            onChange={(v) => save.mutate({ notify_shared: v })}
            label="Avisarme cuando me compartan algo"
          />
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field label="Silencio desde" hint="No aplica a tus recordatorios">
              <input
                type="time"
                className="field"
                value={me.notif.quiet_start ?? ""}
                onChange={(e) => save.mutate({ quiet_start: e.target.value || null })}
              />
            </Field>
            <Field label="Hasta">
              <input
                type="time"
                className="field"
                value={me.notif.quiet_end ?? ""}
                onChange={(e) => save.mutate({ quiet_end: e.target.value || null })}
              />
            </Field>
          </div>
        </Panel>
        <Panel title="Dispositivos suscriptos">
          {!push?.devices.length ? (
            <p className="text-sm text-muted-foreground">Ningún dispositivo recibe push todavía.</p>
          ) : (
            <ul className="space-y-2">
              {push.devices.map((d) => (
                <li
                  key={d.id}
                  className="glass flex items-center gap-2 rounded-2xl px-3 py-2 text-sm"
                >
                  <Smartphone className="h-4 w-4 shrink-0 text-accent" />
                  <span className="min-w-0 flex-1 break-words">
                    {d.user_agent ?? "Dispositivo"}
                  </span>
                  <button
                    onClick={() => removeDevice.mutate(d.id)}
                    className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:text-destructive"
                    aria-label="Quitar dispositivo"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

const PALETTE = [
  "#a78bfa",
  "#c084fc",
  "#f472b6",
  "#60a5fa",
  "#34d399",
  "#fbbf24",
  "#f87171",
  "#2dd4bf",
  "#94a3b8",
];

function CategoriesTab() {
  const { data, isLoading } = useQuery({
    queryKey: qk.categories,
    queryFn: () => listCategories(),
  });
  const [editing, setEditing] = useState<Category | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", color: PALETTE[0]! });
  const [del, setDel] = useState<Category | null>(null);
  const save = useAction(() => saveCategory({ data: { id: editing?.id, ...form } }), {
    invalidate: [qk.categories, qk.tasks, qk.notes, qk.eventsAll],
    success: "Categoría guardada",
    onSuccess: () => setOpen(false),
  });
  const remove = useAction((id: string) => deleteCategory({ data: { id } }), {
    invalidate: [qk.categories, qk.tasks, qk.notes, qk.eventsAll],
    success: "Categoría eliminada",
    onSuccess: () => setDel(null),
  });
  const edit = (c: Category | null) => {
    setEditing(c);
    setForm({ name: c?.name ?? "", color: c?.color ?? PALETTE[0]! });
    setOpen(true);
  };
  return (
    <Panel
      title="Categorías"
      subtitle="Para tareas, eventos y notas"
      actions={
        <Button size="sm" onClick={() => edit(null)}>
          <Plus className="h-4 w-4" /> Nueva
        </Button>
      }
    >
      {isLoading ? (
        <Spinner />
      ) : !data?.length ? (
        <EmptyState
          icon={Settings}
          title="Sin categorías"
          text="Ejemplos: Trabajo, Casa, Salud, Familia."
        />
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.map((c) => (
            <li key={c.id} className="glass flex items-center gap-3 rounded-2xl px-4 py-2.5">
              <span className="h-4 w-4 rounded-full" style={{ background: c.color }} />
              <span className="flex-1 text-sm">{c.name}</span>
              <button
                onClick={() => edit(c)}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-secondary"
                aria-label={`Editar ${c.name}`}
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                onClick={() => setDel(c)}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:text-destructive"
                aria-label={`Eliminar ${c.name}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={editing ? "Editar categoría" : "Nueva categoría"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              loading={save.isPending}
              disabled={!form.name.trim()}
              onClick={() => save.mutate(undefined)}
            >
              Guardar
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Nombre">
            <input
              className="field"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              autoFocus
            />
          </Field>
          <Field label="Color">
            <div className="flex flex-wrap gap-2">
              {PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setForm({ ...form, color: c })}
                  aria-label={`Color ${c}`}
                  aria-pressed={form.color === c}
                  className={cn(
                    "h-9 w-9 rounded-full border-2",
                    form.color === c ? "border-foreground" : "border-transparent",
                  )}
                  style={{ background: c }}
                />
              ))}
            </div>
          </Field>
        </div>
      </Modal>
      <ConfirmDialog
        open={Boolean(del)}
        onOpenChange={(v) => !v && setDel(null)}
        title={`¿Eliminar “${del?.name}”?`}
        text="Los elementos que la usan quedarán sin categoría."
        onConfirm={() => del && remove.mutate(del.id)}
        loading={remove.isPending}
      />
    </Panel>
  );
}

const TYPE_LABEL: Record<string, string> = {
  task: "Tarea",
  event: "Evento",
  reminder: "Recordatorio",
  note: "Nota",
  routine: "Lista",
};

function PrivacyTab({ me }: { me: Me }) {
  const save = usePrefs();
  const { data, isLoading } = useQuery({ queryKey: qk.shares, queryFn: () => listShares() });
  const remove = useAction((id: string) => unshare({ data: { id } }), {
    invalidate: [qk.shares, qk.tasks, qk.eventsAll, qk.notes, qk.reminders, qk.routines],
    success: "Listo",
  });
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Panel
        title="Privacidad"
        subtitle="Toda tu información es privada. La otra persona solo ve lo que compartís explícitamente."
      >
        <Toggle
          checked={me.prefs.share_by_default}
          onChange={(v) => save.mutate({ share_by_default: v })}
          label="Proponer compartir al crear"
          description="Activa el interruptor de compartir por defecto en los formularios (igual podés desactivarlo)."
        />
        <p className="mt-4 text-xs text-muted-foreground">
          Los hábitos, medicamentos, tu perfil y tus preferencias nunca se comparten.
        </p>
      </Panel>
      <Panel title="Elementos compartidos">
        {isLoading ? (
          <Spinner />
        ) : (
          <div className="space-y-5">
            <ShareList
              title="Lo que yo comparto"
              items={data?.mine ?? []}
              action="Dejar de compartir"
              onRemove={(id) => remove.mutate(id)}
            />
            <ShareList
              title="Lo que me compartieron"
              items={data?.withMe ?? []}
              action="Quitar de mi vista"
              onRemove={(id) => remove.mutate(id)}
            />
          </div>
        )}
      </Panel>
    </div>
  );
}

function ShareList({
  title,
  items,
  action,
  onRemove,
}: {
  title: string;
  items: {
    id: string;
    item_type: string;
    title: string | null;
    permission: string;
    other: string;
  }[];
  action: string;
  onRemove: (id: string) => void;
}) {
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </p>
      {!items.length ? (
        <p className="text-sm text-muted-foreground">Nada por ahora.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((s) => (
            <li key={s.id} className="glass flex items-center gap-2 rounded-2xl px-3 py-2 text-sm">
              <span className="rounded-full bg-secondary px-2 text-[11px]">
                {TYPE_LABEL[s.item_type]}
              </span>
              <span className="min-w-0 flex-1 break-words">{s.title ?? "(eliminado)"}</span>
              <span className="text-xs text-muted-foreground">
                {s.other} · {s.permission === "edit" ? "edita" : "ve"}
              </span>
              <button
                onClick={() => onRemove(s.id)}
                className="rounded-lg px-2 py-1 text-xs text-destructive hover:bg-secondary"
              >
                {action}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function UsersTab() {
  const { data: me } = useMe();
  const { data, isLoading } = useQuery({
    queryKey: qk.invitations,
    queryFn: () => listInvitations(),
  });
  const [form, setForm] = useState({ email: "", name: "", role: "member" as "admin" | "member" });
  const [link, setLink] = useState<{ url: string; label: string } | null>(null);
  const invite = useAction(
    () =>
      createInvitation({
        data: { email: form.email, name: form.name || undefined, role: form.role },
      }),
    {
      invalidate: [qk.invitations],
      success: (r) => (r.emailed ? "Invitación enviada por correo" : "Invitación creada"),
      onSuccess: (r) => {
        setLink({ url: r.link, label: "Enlace de invitación (vence en 7 días)" });
        setForm({ email: "", name: "", role: "member" });
      },
    },
  );
  const revoke = useAction((id: string) => revokeInvitation({ data: { id } }), {
    invalidate: [qk.invitations],
    success: "Invitación revocada",
  });
  const member = useAction(
    (v: { userId: string; role?: "admin" | "member"; active?: boolean }) =>
      updateMember({ data: v }),
    { invalidate: [qk.invitations, qk.me], success: "Cambios guardados" },
  );
  const reset = useAction((userId: string) => adminResetLink({ data: { userId } }), {
    onSuccess: (r) =>
      setLink({ url: r.link, label: "Enlace para restablecer la contraseña (vence en 1 hora)" }),
  });

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copiado");
    } catch {
      toast.error("No se pudo copiar. Seleccioná el texto manualmente.");
    }
  };

  if (isLoading || !data) return <Spinner />;
  const activeUsers = data.users.filter((u) => u.is_active).length;
  const full = activeUsers + data.pendingInvites >= data.maxUsers;

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Panel
        title={me?.workspace.name ?? "Mi espacio"}
        subtitle={`${activeUsers} de ${data.maxUsers} usuarios · hasta ${data.maxDevices} dispositivos por persona${me?.workspace.plan_name ? ` · plan ${me.workspace.plan_name}` : ""}`}
      >
        <ul className="space-y-2">
          {data.users.map((u) => (
            <li
              key={u.id}
              className="glass flex flex-wrap items-center gap-2 rounded-2xl px-4 py-3 text-sm"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {u.name}{" "}
                  {u.id === me?.user.id && (
                    <span className="text-xs text-muted-foreground">(vos)</span>
                  )}
                </p>
                <p className="break-words text-xs text-muted-foreground">
                  {u.email} · {u.role === "admin" ? "Administrador" : "Miembro"}
                  {u.invited_by_name ? ` · invitado por ${u.invited_by_name}` : ""}
                  {!u.is_active ? " · sin acceso" : ""}
                </p>
              </div>
              {u.id !== me?.user.id && (
                <>
                  <select
                    className="field w-auto py-1.5 text-xs"
                    value={u.role}
                    aria-label={`Rol de ${u.name}`}
                    onChange={(e) =>
                      member.mutate({ userId: u.id, role: e.target.value as "admin" | "member" })
                    }
                  >
                    <option value="member">Miembro</option>
                    <option value="admin">Administrador</option>
                  </select>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => member.mutate({ userId: u.id, active: !u.is_active })}
                  >
                    {u.is_active ? "Quitar acceso" : "Devolver acceso"}
                  </Button>
                </>
              )}
              {u.id !== me?.user.id && u.is_active && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => reset.mutate(u.id)}
                  loading={reset.isPending}
                >
                  <Link2 className="h-3.5 w-3.5" /> Enlace de contraseña
                </Button>
              )}
            </li>
          ))}
        </ul>
        {link && (
          <div className="mt-4 rounded-2xl border border-accent/40 bg-accent/10 p-3">
            <p className="text-xs font-semibold">{link.label}</p>
            <div className="mt-2 flex gap-2">
              <input
                readOnly
                value={link.url}
                className="field py-2 text-xs"
                onFocus={(e) => e.target.select()}
                aria-label="Enlace"
              />
              <Button
                size="icon"
                variant="outline"
                onClick={() => copy(link.url)}
                aria-label="Copiar enlace"
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`${link.label.startsWith("Enlace de invitación") ? "Te invito a nuestra agenda (Mi Agenda). Entrá acá, elegí tu contraseña y listo:" : "Entrá acá para elegir una contraseña nueva en Mi Agenda:"} ${link.url}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="gradient-primary inline-flex min-h-11 items-center gap-2 rounded-2xl px-4 text-sm font-semibold text-primary-foreground"
              >
                <Send className="h-4 w-4" /> Enviar por WhatsApp
              </a>
              {typeof navigator !== "undefined" && "share" in navigator && (
                <Button
                  variant="outline"
                  onClick={() =>
                    navigator
                      .share({
                        title: "Mi Agenda",
                        text: "Acceso a Mi Agenda",
                        url: link.url,
                      })
                      .catch(() => {})
                  }
                >
                  Compartir…
                </Button>
              )}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              La otra persona abre el enlace, escribe su nombre y elige su propia contraseña. Es de
              un solo uso.
            </p>
          </div>
        )}
      </Panel>
      <Panel
        title="Invitar"
        subtitle="No hay registro público: solo se crean cuentas por invitación. Cada persona tiene sus datos privados y solo ve lo que le compartan."
      >
        {full ? (
          <p className="text-sm text-muted-foreground">
            El espacio llegó al límite de {data.maxUsers} usuarios de su plan (contando invitaciones
            pendientes). Para sumar más personas, pedile al administrador de la plataforma que
            amplíe el plan.
          </p>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              invite.mutate(undefined);
            }}
          >
            <Field label="Correo de la persona">
              <input
                className="field"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
              />
            </Field>
            <Field label="Nombre (opcional)">
              <input
                className="field"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <Field
              label="Rol"
              hint="Los administradores pueden invitar y gestionar a las personas del espacio."
            >
              <select
                className="field"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as "admin" | "member" })}
              >
                <option value="member">Miembro</option>
                <option value="admin">Administrador</option>
              </select>
            </Field>
            <Button type="submit" loading={invite.isPending}>
              <Send className="h-4 w-4" /> Crear invitación
            </Button>
          </form>
        )}
        {data.invitations.length > 0 && (
          <ul className="mt-5 space-y-2">
            {data.invitations.map((i) => {
              const state = i.accepted_at
                ? "Aceptada"
                : i.revoked_at
                  ? "Revocada"
                  : new Date(i.expires_at) < new Date()
                    ? "Vencida"
                    : "Pendiente";
              return (
                <li
                  key={i.id}
                  className="glass flex items-center gap-2 rounded-2xl px-3 py-2 text-sm"
                >
                  <span className="min-w-0 flex-1 break-words">{i.email}</span>
                  <span className="text-xs text-muted-foreground">
                    {state} ·{" "}
                    {formatInstant(
                      i.created_at,
                      me?.prefs.timezone ?? "UTC",
                      me?.prefs.date_format,
                    )}
                  </span>
                  {state === "Pendiente" && (
                    <button
                      onClick={() => revoke.mutate(i.id)}
                      className="rounded-lg px-2 py-1 text-xs text-destructive hover:bg-secondary"
                    >
                      Revocar
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

function InstallTab() {
  const [deferred, setDeferred] = useState<BIPEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    setInstalled(isStandalone());
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BIPEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Panel
        title="Instalar Mi Agenda"
        subtitle="Se abre a pantalla completa, con su propio ícono, como una app nativa."
      >
        {installed ? (
          <p className="text-sm text-success">La app ya está instalada en este dispositivo.</p>
        ) : deferred ? (
          <Button
            onClick={async () => {
              await deferred.prompt();
              setDeferred(null);
            }}
          >
            <Download className="h-4 w-4" /> Instalar ahora
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">
            Si tu navegador no muestra el botón, seguí los pasos de la derecha.
          </p>
        )}
      </Panel>
      <Panel title="Paso a paso">
        <div className="space-y-4 text-sm">
          <div>
            <p className="font-semibold">Android (Chrome)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Abrí la agenda en Chrome.</li>
              <li>Tocá el menú ⋮ → “Instalar app” o “Agregar a la pantalla principal”.</li>
              <li>Confirmá. El ícono aparece junto a tus apps.</li>
            </ol>
          </div>
          <div>
            <p className="font-semibold">iPhone (Safari)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Abrí la agenda en Safari (no funciona desde otros navegadores en iOS).</li>
              <li>Tocá el botón Compartir (cuadrado con flecha).</li>
              <li>Elegí “Agregar a pantalla de inicio” y confirmá.</li>
              <li>
                Abrí la app desde el ícono y activá las notificaciones en Configuración →
                Notificaciones (requiere iOS 16.4 o superior).
              </li>
            </ol>
          </div>
          <div>
            <p className="font-semibold">Computadora (Chrome / Edge)</p>
            <p className="text-muted-foreground">
              Usá el ícono de instalación en la barra de direcciones.
            </p>
          </div>
        </div>
      </Panel>
    </div>
  );
}
