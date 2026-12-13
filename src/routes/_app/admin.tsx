import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Building2,
  Copy,
  CreditCard,
  History,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import {
  createWorkspace,
  deletePayment,
  platformActivity,
  platformInvite,
  platformOverview,
  platformSetUserActive,
  recordPayment,
  savePlan,
  updateWorkspace,
  workspaceDetail,
  type WorkspaceRow,
} from "@/functions/platform";
import { useAction, useMe } from "@/lib/api";
import { formatDate, formatInstant, todayInTz, addMonths } from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  Panel,
  SegmentedTabs,
  Spinner,
  Toggle,
} from "@/components/app/kit";

export const Route = createFileRoute("/_app/admin")({
  head: () => ({ meta: [{ title: "Plataforma — Mi Agenda" }] }),
  component: AdminPage,
});

const STATUS_LABEL: Record<string, string> = {
  free: "Gratuito",
  trial: "Prueba",
  pending: "Pago pendiente",
  active: "Activo",
  expired: "Vencido",
  suspended: "Suspendido",
  cancelled: "Dado de baja",
};
const STATUS_CLASS: Record<string, string> = {
  free: "bg-accent/15 text-accent",
  trial: "bg-primary/15 text-primary",
  pending: "bg-warning/20 text-foreground",
  active: "bg-success/15 text-success",
  expired: "bg-destructive/15 text-destructive",
  suspended: "bg-destructive/15 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
};
const KIND_LABEL: Record<string, string> = {
  personal: "Personal",
  pareja: "Pareja",
  familia: "Familia",
  equipo: "Equipo / empresa",
};

const money = (cents: number | null | undefined, currency = "ARS") =>
  cents == null
    ? "—"
    : new Intl.NumberFormat("es-AR", {
        style: "currency",
        currency,
        maximumFractionDigits: 0,
      }).format(cents / 100);

const ADMIN_KEY = ["platform"] as const;

function AdminPage() {
  const { data: me } = useMe();
  const [tab, setTab] = useState<"clientes" | "planes" | "actividad">("clientes");
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [...ADMIN_KEY, "overview"],
    queryFn: () => platformOverview(),
    enabled: Boolean(me?.user.is_superadmin),
  });

  if (me && !me.user.is_superadmin) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title="Sin acceso"
        text="Esta sección es solo para el propietario de la plataforma."
      />
    );
  }

  return (
    <>
      <PageHeader
        icon={ShieldCheck}
        title="Plataforma"
        subtitle="Clientes, usuarios, planes y cobros. Acá ves datos administrativos, nunca el contenido privado de cada espacio."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" /> Nuevo cliente
          </Button>
        }
      />
      {data && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Espacios" value={String(data.workspaces.length)} />
          <Stat label="Usuarios activos" value={String(data.stats.users)} />
          <Stat label="Usaron la app (7 días)" value={String(data.stats.active_7d)} />
          <Stat label="Cobrado este mes" value={money(data.stats.income_month)} />
        </div>
      )}
      <div className="mb-4">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          options={[
            { value: "clientes", label: "Clientes" },
            { value: "planes", label: "Planes y precios" },
            { value: "actividad", label: "Actividad" },
          ]}
        />
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <Spinner />
      ) : tab === "clientes" ? (
        <WorkspaceList
          rows={data.workspaces}
          onOpen={setSelected}
          tz={me?.prefs.timezone ?? "UTC"}
        />
      ) : tab === "planes" ? (
        <PlansTab plans={data.plans} />
      ) : (
        <ActivityTab tz={me?.prefs.timezone ?? "UTC"} />
      )}
      {selected && data && (
        <WorkspaceModal
          id={selected}
          plans={data.plans}
          onClose={() => setSelected(null)}
          tz={me?.prefs.timezone ?? "UTC"}
        />
      )}
      {creating && data && (
        <CreateWorkspaceModal plans={data.plans} onClose={() => setCreating(false)} />
      )}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card-premium rounded-3xl p-4">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 font-display text-2xl font-bold">{value}</p>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", STATUS_CLASS[status])}>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

function WorkspaceList({
  rows,
  onOpen,
  tz,
}: {
  rows: WorkspaceRow[];
  onOpen: (id: string) => void;
  tz: string;
}) {
  const [filter, setFilter] = useState("todos");
  const list = rows.filter((w) => filter === "todos" || w.status === filter);
  return (
    <Panel title="Clientes" icon={Building2} subtitle={`${rows.length} espacios`}>
      <div className="mb-3 flex flex-wrap gap-2">
        {["todos", "free", "trial", "pending", "active", "expired", "suspended", "cancelled"].map(
          (s) => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={cn(
                "rounded-full border border-border px-3 py-1 text-xs font-medium",
                filter === s ? "gradient-primary text-primary-foreground" : "bg-secondary/40",
              )}
            >
              {s === "todos" ? "Todos" : STATUS_LABEL[s]} (
              {s === "todos" ? rows.length : rows.filter((w) => w.status === s).length})
            </button>
          ),
        )}
      </div>
      {list.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No hay espacios con ese estado.
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((w) => (
            <li key={w.id}>
              <button
                onClick={() => onOpen(w.id)}
                className="glass flex w-full flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm hover:bg-secondary/60"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{w.name}</p>
                  <p className="break-words text-xs text-muted-foreground">
                    {KIND_LABEL[w.kind]} · {w.plan_name ?? "Sin plan"} · {w.users}/{w.max_users}{" "}
                    usuarios · {w.devices} disp. ·{" "}
                    {w.billable
                      ? money(w.price_cents ?? w.plan_price_cents, w.currency)
                      : "Sin cargo"}
                    {w.paid_until ? ` · vence ${formatDate(w.paid_until)}` : ""}
                    {w.status === "trial" && w.trial_ends_at
                      ? ` · prueba hasta ${formatDate(w.trial_ends_at)}`
                      : ""}
                    {w.last_activity ? ` · último uso ${formatInstant(w.last_activity, tz)}` : ""}
                  </p>
                </div>
                <StatusBadge status={w.status} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

type Plan = Awaited<ReturnType<typeof platformOverview>>["plans"][number];

type WsForm = {
  name: string;
  kind: "personal" | "pareja" | "familia" | "equipo";
  plan_id: string | null;
  status: "free" | "trial" | "pending" | "active" | "expired" | "suspended" | "cancelled";
  billable: boolean;
  price: string;
  currency: string;
  max_users: number;
  max_devices: number;
  trial_ends_at: string;
  paid_until: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  notes: string;
};

function toPayload(f: WsForm) {
  const price = f.price.trim() === "" ? null : Math.round(Number(f.price.replace(",", ".")) * 100);
  return {
    name: f.name,
    kind: f.kind,
    plan_id: f.plan_id,
    status: f.status,
    billable: f.billable,
    price_cents: price != null && Number.isFinite(price) ? price : null,
    currency: f.currency || "ARS",
    max_users: f.max_users,
    max_devices: f.max_devices,
    trial_ends_at: f.trial_ends_at || null,
    paid_until: f.paid_until || null,
    contact_name: f.contact_name || null,
    contact_email: f.contact_email || null,
    contact_phone: f.contact_phone || null,
    notes: f.notes || null,
  };
}

function WorkspaceFields({
  form,
  setForm,
  plans,
}: {
  form: WsForm;
  setForm: (f: WsForm) => void;
  plans: Plan[];
}) {
  const set = <K extends keyof WsForm>(k: K, v: WsForm[K]) => setForm({ ...form, [k]: v });
  return (
    <div className="space-y-4">
      <Field label="Nombre del cliente o espacio">
        <input
          className="field"
          value={form.name}
          onChange={(e) => set("name", e.target.value)}
          required
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tipo">
          <select
            className="field"
            value={form.kind}
            onChange={(e) => set("kind", e.target.value as WsForm["kind"])}
          >
            {Object.entries(KIND_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Plan">
          <select
            className="field"
            value={form.plan_id ?? ""}
            onChange={(e) => {
              const p = plans.find((x) => x.id === e.target.value);
              setForm({
                ...form,
                plan_id: p?.id ?? null,
                ...(p ? { max_users: p.max_users, max_devices: p.max_devices } : {}),
              });
            }}
          >
            <option value="">Sin plan</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.max_users} usuarios · {money(p.price_cents, p.currency)})
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Estado">
          <select
            className="field"
            value={form.status}
            onChange={(e) => set("status", e.target.value as WsForm["status"])}
          >
            {Object.entries(STATUS_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Precio propio (vacío = el del plan)">
          <input
            className="field"
            inputMode="decimal"
            value={form.price}
            onChange={(e) => set("price", e.target.value)}
          />
        </Field>
      </div>
      <Toggle
        checked={form.billable}
        onChange={(v) => set("billable", v)}
        label="Paga"
        description="Desactivalo para que este cliente use la app sin cargo."
      />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Máx. usuarios">
          <input
            className="field"
            type="number"
            min={1}
            max={500}
            value={form.max_users}
            onChange={(e) => set("max_users", Number(e.target.value))}
          />
        </Field>
        <Field label="Máx. dispositivos por persona">
          <input
            className="field"
            type="number"
            min={1}
            max={50}
            value={form.max_devices}
            onChange={(e) => set("max_devices", Number(e.target.value))}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Fin de la prueba">
          <input
            className="field"
            type="date"
            value={form.trial_ends_at}
            onChange={(e) => set("trial_ends_at", e.target.value)}
          />
        </Field>
        <Field label="Pagado hasta">
          <input
            className="field"
            type="date"
            value={form.paid_until}
            onChange={(e) => set("paid_until", e.target.value)}
          />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Contacto">
          <input
            className="field"
            value={form.contact_name}
            onChange={(e) => set("contact_name", e.target.value)}
          />
        </Field>
        <Field label="Correo">
          <input
            className="field"
            type="email"
            value={form.contact_email}
            onChange={(e) => set("contact_email", e.target.value)}
          />
        </Field>
        <Field label="Teléfono">
          <input
            className="field"
            value={form.contact_phone}
            onChange={(e) => set("contact_phone", e.target.value)}
          />
        </Field>
      </div>
      <Field label="Notas internas">
        <textarea
          className="field min-h-16"
          value={form.notes}
          onChange={(e) => set("notes", e.target.value)}
        />
      </Field>
    </div>
  );
}

function InviteLink({ link }: { link: string }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Copiado");
    } catch {
      toast.error("No se pudo copiar");
    }
  };
  return (
    <div className="rounded-2xl border border-accent/40 bg-accent/10 p-3">
      <p className="text-xs font-semibold">Enlace de invitación (vence en 7 días, un solo uso)</p>
      <div className="mt-2 flex gap-2">
        <input
          readOnly
          value={link}
          className="field py-2 text-xs"
          onFocus={(e) => e.target.select()}
          aria-label="Enlace"
        />
        <Button size="icon" variant="outline" onClick={copy} aria-label="Copiar enlace">
          <Copy className="h-4 w-4" />
        </Button>
      </div>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(`Te invito a Mi Agenda. Entrá acá, elegí tu contraseña y listo: ${link}`)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="gradient-primary mt-3 inline-flex min-h-11 items-center gap-2 rounded-2xl px-4 text-sm font-semibold text-primary-foreground"
      >
        <Send className="h-4 w-4" /> Enviar por WhatsApp
      </a>
    </div>
  );
}

function CreateWorkspaceModal({ plans, onClose }: { plans: Plan[]; onClose: () => void }) {
  const trialPlan = plans.find((p) => p.name === "Pareja") ?? plans[0];
  const [form, setForm] = useState<WsForm>({
    name: "",
    kind: "pareja",
    plan_id: trialPlan?.id ?? null,
    status: "trial",
    billable: true,
    price: "",
    currency: "ARS",
    max_users: trialPlan?.max_users ?? 2,
    max_devices: trialPlan?.max_devices ?? 3,
    trial_ends_at: "",
    paid_until: "",
    contact_name: "",
    contact_email: "",
    contact_phone: "",
    notes: "",
  });
  const [admin, setAdmin] = useState({ email: "", name: "" });
  const [link, setLink] = useState<string | null>(null);
  const create = useAction(
    () =>
      createWorkspace({
        data: { ...toPayload(form), admin_email: admin.email, admin_name: admin.name || undefined },
      }),
    {
      invalidate: [[...ADMIN_KEY]],
      success: "Cliente creado",
      onSuccess: (r) => setLink(r.link),
    },
  );
  return (
    <Modal
      open
      onOpenChange={(v) => !v && onClose()}
      title="Nuevo cliente"
      wide
      footer={
        link ? (
          <Button onClick={onClose}>Listo</Button>
        ) : (
          <Button type="submit" form="create-ws" loading={create.isPending}>
            Crear e invitar
          </Button>
        )
      }
    >
      {link ? (
        <div className="space-y-3">
          <p className="text-sm">
            Mandale este enlace al administrador del cliente. Al abrirlo crea su usuario y
            contraseña, y desde Configuración → Mi espacio puede invitar a su gente.
          </p>
          <InviteLink link={link} />
        </div>
      ) : (
        <form
          id="create-ws"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate(undefined);
          }}
        >
          <WorkspaceFields form={form} setForm={setForm} plans={plans} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Correo del administrador del cliente">
              <input
                className="field"
                type="email"
                value={admin.email}
                onChange={(e) => setAdmin({ ...admin, email: e.target.value })}
                required
              />
            </Field>
            <Field label="Nombre (opcional)">
              <input
                className="field"
                value={admin.name}
                onChange={(e) => setAdmin({ ...admin, name: e.target.value })}
              />
            </Field>
          </div>
        </form>
      )}
    </Modal>
  );
}

function WorkspaceModal({
  id,
  plans,
  onClose,
  tz,
}: {
  id: string;
  plans: Plan[];
  onClose: () => void;
  tz: string;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: [...ADMIN_KEY, "ws", id],
    queryFn: () => workspaceDetail({ data: { id } }),
  });
  const [tab, setTab] = useState<"datos" | "usuarios" | "pagos" | "actividad">("datos");
  return (
    <Modal
      open
      onOpenChange={(v) => !v && onClose()}
      title={data?.workspace.name ?? "Cliente"}
      wide
    >
      {error ? (
        <ErrorState error={error} />
      ) : isLoading || !data ? (
        <Spinner />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={data.workspace.status} />
            {data.workspace.status !== data.workspace.stored_status && (
              <span className="text-xs text-muted-foreground">
                (guardado como {STATUS_LABEL[data.workspace.stored_status]}, venció por fecha)
              </span>
            )}
          </div>
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            options={[
              { value: "datos", label: "Datos y plan" },
              { value: "usuarios", label: "Usuarios", count: data.members.length },
              { value: "pagos", label: "Pagos", count: data.payments.length },
              { value: "actividad", label: "Actividad" },
            ]}
          />
          {tab === "datos" && <WorkspaceEdit ws={data.workspace} plans={plans} />}
          {tab === "usuarios" && <WorkspaceMembers id={id} data={data} tz={tz} />}
          {tab === "pagos" && <WorkspacePayments ws={data.workspace} payments={data.payments} />}
          {tab === "actividad" && (
            <ul className="space-y-1 text-sm">
              {data.activity.length === 0 && (
                <li className="text-muted-foreground">Sin actividad registrada.</li>
              )}
              {data.activity.map((a) => (
                <li key={a.id} className="flex flex-wrap gap-2 border-b border-border py-1.5">
                  <span className="text-xs text-muted-foreground">
                    {formatInstant(a.created_at, tz)}
                  </span>
                  <span className="font-medium">{a.action.replace(/_/g, " ")}</span>
                  {a.user_name && <span className="text-muted-foreground">· {a.user_name}</span>}
                  {a.details && (
                    <span className="break-all text-muted-foreground">· {a.details}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}

function WorkspaceEdit({ ws, plans }: { ws: WorkspaceRow; plans: Plan[] }) {
  const [form, setForm] = useState<WsForm>({
    name: ws.name,
    kind: ws.kind as WsForm["kind"],
    plan_id: ws.plan_id,
    status: ws.stored_status as WsForm["status"],
    billable: ws.billable,
    price: ws.price_cents != null ? String(ws.price_cents / 100) : "",
    currency: ws.currency,
    max_users: ws.max_users,
    max_devices: ws.max_devices,
    trial_ends_at: ws.trial_ends_at ?? "",
    paid_until: ws.paid_until ?? "",
    contact_name: ws.contact_name ?? "",
    contact_email: ws.contact_email ?? "",
    contact_phone: ws.contact_phone ?? "",
    notes: ws.notes ?? "",
  });
  const save = useAction((f: WsForm) => updateWorkspace({ data: { id: ws.id, ...toPayload(f) } }), {
    invalidate: [[...ADMIN_KEY]],
    success: "Cambios guardados",
  });
  const quick = (status: WsForm["status"]) => {
    const next = { ...form, status };
    setForm(next);
    save.mutate(next);
  };
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(form);
      }}
    >
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => quick("active")}>
          Activar
        </Button>
        <Button size="sm" variant="outline" onClick={() => quick("suspended")}>
          Suspender
        </Button>
        <Button size="sm" variant="outline" onClick={() => quick("cancelled")}>
          Dar de baja
        </Button>
      </div>
      <WorkspaceFields form={form} setForm={setForm} plans={plans} />
      <Button type="submit" loading={save.isPending}>
        Guardar cambios
      </Button>
      <p className="text-xs text-muted-foreground">
        Suspender o dar de baja cierra las sesiones del espacio y bloquea el ingreso. No se borra
        ningún dato.
      </p>
    </form>
  );
}

function WorkspaceMembers({
  id,
  data,
  tz,
}: {
  id: string;
  data: Awaited<ReturnType<typeof workspaceDetail>>;
  tz: string;
}) {
  const [form, setForm] = useState({ email: "", name: "", role: "member" as "admin" | "member" });
  const [link, setLink] = useState<string | null>(null);
  const invite = useAction(
    () =>
      platformInvite({
        data: { workspaceId: id, email: form.email, name: form.name || undefined, role: form.role },
      }),
    {
      invalidate: [[...ADMIN_KEY]],
      success: "Invitación creada",
      onSuccess: (r) => {
        setLink(r.link);
        setForm({ email: "", name: "", role: "member" });
      },
    },
  );
  const toggle = useAction(
    (v: { userId: string; active: boolean }) => platformSetUserActive({ data: v }),
    { invalidate: [[...ADMIN_KEY]], success: "Cuenta actualizada" },
  );
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {data.workspace.users} de {data.workspace.max_users} usuarios · hasta{" "}
        {data.workspace.max_devices} dispositivos por persona
      </p>
      <ul className="space-y-2">
        {data.members.map((u) => (
          <li
            key={u.id}
            className="glass flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm"
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {u.name}{" "}
                {u.is_superadmin && <span className="text-xs text-accent">(propietario)</span>}
                {!u.is_active && <span className="text-xs text-destructive"> (desactivada)</span>}
              </p>
              <p className="break-words text-xs text-muted-foreground">
                {u.email} · {u.role === "admin" ? "Administrador" : "Miembro"}
                {u.invited_by_name ? ` · invitado por ${u.invited_by_name}` : ""} · {u.sessions}{" "}
                sesiones · {u.devices} disp. con avisos
                {u.last_login_at ? ` · último ingreso ${formatInstant(u.last_login_at, tz)}` : ""}
              </p>
            </div>
            {!u.is_superadmin && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => toggle.mutate({ userId: u.id, active: !u.is_active })}
              >
                {u.is_active ? "Desactivar" : "Reactivar"}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {data.invitations.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Invitaciones
          </p>
          <ul className="space-y-1 text-sm">
            {data.invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap gap-2">
                <span className="break-all">{i.email}</span>
                <span className="text-muted-foreground">
                  · {i.role === "admin" ? "admin" : "miembro"} · de {i.inviter ?? "—"} ·{" "}
                  {i.accepted_at
                    ? "aceptada"
                    : i.revoked_at
                      ? "revocada"
                      : new Date(i.expires_at) < new Date()
                        ? "vencida"
                        : "pendiente"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <form
        className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          invite.mutate(undefined);
        }}
      >
        <Field label="Correo">
          <input
            className="field"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            required
          />
        </Field>
        <Field label="Nombre">
          <input
            className="field"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <Field label="Rol">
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
          <Users className="h-4 w-4" /> Invitar
        </Button>
      </form>
      {link && <InviteLink link={link} />}
    </div>
  );
}

function WorkspacePayments({
  ws,
  payments,
}: {
  ws: WorkspaceRow;
  payments: Awaited<ReturnType<typeof workspaceDetail>>["payments"];
}) {
  const today = todayInTz("America/Argentina/Buenos_Aires");
  const base = ws.paid_until && ws.paid_until > today ? ws.paid_until : today;
  const [form, setForm] = useState({
    amount:
      ws.price_cents != null
        ? String(ws.price_cents / 100)
        : ws.plan_price_cents
          ? String(ws.plan_price_cents / 100)
          : "",
    paid_at: today,
    period_to: addMonths(base, 1),
    method: "Transferencia",
    reference: "",
    notes: "",
  });
  const add = useAction(
    () =>
      recordPayment({
        data: {
          workspaceId: ws.id,
          amount_cents: Math.round(Number(form.amount.replace(",", ".") || "0") * 100),
          currency: ws.currency,
          paid_at: form.paid_at,
          period_to: form.period_to,
          method: form.method || null,
          reference: form.reference || null,
          notes: form.notes || null,
          activate: true,
        },
      }),
    { invalidate: [[...ADMIN_KEY]], success: "Pago registrado" },
  );
  const del = useAction((pid: string) => deletePayment({ data: { id: pid } }), {
    invalidate: [[...ADMIN_KEY]],
    success: "Pago eliminado",
  });
  return (
    <div className="space-y-4">
      <p className="text-sm">
        {ws.billable ? (
          <>
            Precio: <strong>{money(ws.price_cents ?? ws.plan_price_cents, ws.currency)}</strong> ·
            Pagado hasta: <strong>{ws.paid_until ? formatDate(ws.paid_until) : "—"}</strong>
          </>
        ) : (
          "Este cliente usa la app sin cargo."
        )}
      </p>
      <form
        className="space-y-3 rounded-2xl border border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate(undefined);
        }}
      >
        <p className="flex items-center gap-2 text-sm font-semibold">
          <CreditCard className="h-4 w-4" /> Registrar pago recibido
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label={`Monto (${ws.currency})`}>
            <input
              className="field"
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              required
            />
          </Field>
          <Field label="Fecha de pago">
            <input
              className="field"
              type="date"
              value={form.paid_at}
              onChange={(e) => setForm({ ...form, paid_at: e.target.value })}
              required
            />
          </Field>
          <Field label="Cubre hasta">
            <input
              className="field"
              type="date"
              value={form.period_to}
              onChange={(e) => setForm({ ...form, period_to: e.target.value })}
              required
            />
          </Field>
          <Field label="Medio">
            <input
              className="field"
              value={form.method}
              onChange={(e) => setForm({ ...form, method: e.target.value })}
            />
          </Field>
          <Field label="Comprobante">
            <input
              className="field"
              value={form.reference}
              onChange={(e) => setForm({ ...form, reference: e.target.value })}
            />
          </Field>
          <Field label="Nota">
            <input
              className="field"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </Field>
        </div>
        <Button type="submit" loading={add.isPending}>
          Registrar pago
        </Button>
        <p className="text-xs text-muted-foreground">
          Los cobros son manuales: registrás lo que te pagaron y el espacio queda activo hasta la
          fecha indicada.
        </p>
      </form>
      {payments.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin pagos registrados.</p>
      ) : (
        <ul className="space-y-2">
          {payments.map((p) => (
            <li
              key={p.id}
              className="glass flex flex-wrap items-center gap-3 rounded-2xl px-4 py-2 text-sm"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {money(p.amount_cents, p.currency)} · {formatDate(p.paid_at)}
                </p>
                <p className="break-words text-xs text-muted-foreground">
                  Cubre {p.period_from ? formatDate(p.period_from) : "—"} a{" "}
                  {p.period_to ? formatDate(p.period_to) : "—"}
                  {p.method ? ` · ${p.method}` : ""}
                  {p.reference ? ` · ${p.reference}` : ""}
                  {p.recorded_by_name ? ` · cargado por ${p.recorded_by_name}` : ""}
                </p>
              </div>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Eliminar pago"
                onClick={() => del.mutate(p.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PlansTab({ plans }: { plans: Plan[] }) {
  const empty = {
    id: undefined as string | undefined,
    name: "",
    description: "",
    price: "0",
    currency: "ARS",
    billing_period: "monthly" as "monthly" | "yearly",
    max_users: 2,
    max_devices: 3,
    trial_days: 14,
    is_active: true,
  };
  const [form, setForm] = useState(empty);
  const save = useAction(
    () =>
      savePlan({
        data: {
          ...form,
          description: form.description || null,
          price_cents: Math.round(Number(form.price.replace(",", ".") || "0") * 100),
        },
      }),
    { invalidate: [[...ADMIN_KEY]], success: "Plan guardado", onSuccess: () => setForm(empty) },
  );
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Panel title="Planes" subtitle="Usuarios y dispositivos simultáneos por plan">
        <ul className="space-y-2">
          {plans.map((p) => (
            <li key={p.id}>
              <button
                onClick={() =>
                  setForm({
                    id: p.id,
                    name: p.name,
                    description: p.description ?? "",
                    price: String(p.price_cents / 100),
                    currency: p.currency,
                    billing_period: p.billing_period as "monthly" | "yearly",
                    max_users: p.max_users,
                    max_devices: p.max_devices,
                    trial_days: p.trial_days,
                    is_active: p.is_active,
                  })
                }
                className="glass w-full rounded-2xl px-4 py-3 text-left text-sm hover:bg-secondary/60"
              >
                <p className="font-semibold">
                  {p.name}{" "}
                  {!p.is_active && (
                    <span className="text-xs text-muted-foreground">(inactivo)</span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {money(p.price_cents, p.currency)} /{" "}
                  {p.billing_period === "monthly" ? "mes" : "año"} · {p.max_users} usuarios ·{" "}
                  {p.max_devices} dispositivos por persona · prueba {p.trial_days} días ·{" "}
                  {p.workspaces} clientes
                </p>
              </button>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title={form.id ? `Editar ${form.name}` : "Nuevo plan"}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(undefined);
          }}
        >
          <Field label="Nombre">
            <input
              className="field"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </Field>
          <Field label="Descripción">
            <input
              className="field"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Precio">
              <input
                className="field"
                inputMode="decimal"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
              />
            </Field>
            <Field label="Período">
              <select
                className="field"
                value={form.billing_period}
                onChange={(e) =>
                  setForm({ ...form, billing_period: e.target.value as "monthly" | "yearly" })
                }
              >
                <option value="monthly">Mensual</option>
                <option value="yearly">Anual</option>
              </select>
            </Field>
            <Field label="Usuarios">
              <input
                className="field"
                type="number"
                min={1}
                max={500}
                value={form.max_users}
                onChange={(e) => setForm({ ...form, max_users: Number(e.target.value) })}
              />
            </Field>
            <Field label="Dispositivos por persona">
              <input
                className="field"
                type="number"
                min={1}
                max={50}
                value={form.max_devices}
                onChange={(e) => setForm({ ...form, max_devices: Number(e.target.value) })}
              />
            </Field>
            <Field label="Días de prueba">
              <input
                className="field"
                type="number"
                min={0}
                max={365}
                value={form.trial_days}
                onChange={(e) => setForm({ ...form, trial_days: Number(e.target.value) })}
              />
            </Field>
          </div>
          <Toggle
            checked={form.is_active}
            onChange={(v) => setForm({ ...form, is_active: v })}
            label="Disponible para nuevos clientes"
          />
          <div className="flex gap-2">
            <Button type="submit" loading={save.isPending}>
              Guardar plan
            </Button>
            {form.id && (
              <Button variant="ghost" onClick={() => setForm(empty)}>
                Cancelar
              </Button>
            )}
          </div>
        </form>
      </Panel>
    </div>
  );
}

function ActivityTab({ tz }: { tz: string }) {
  const { data, isLoading } = useQuery({
    queryKey: [...ADMIN_KEY, "activity"],
    queryFn: () => platformActivity(),
  });
  if (isLoading || !data) return <Spinner />;
  return (
    <Panel title="Actividad reciente" icon={History}>
      {data.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin actividad.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {data.map((a) => (
            <li key={a.id} className="flex flex-wrap gap-2 border-b border-border py-1.5">
              <span className="text-xs text-muted-foreground">
                {formatInstant(a.created_at, tz)}
              </span>
              <span className="font-medium">{a.action.replace(/_/g, " ")}</span>
              {a.workspace_name && <span>· {a.workspace_name}</span>}
              {a.user_name && <span className="text-muted-foreground">· {a.user_name}</span>}
              {a.details && <span className="break-all text-muted-foreground">· {a.details}</span>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
