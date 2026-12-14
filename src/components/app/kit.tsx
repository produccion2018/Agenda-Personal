import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as AlertPrimitive from "@radix-ui/react-alert-dialog";
import { Copy, Download, Loader2, Plus, Share2, X, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  INSTALLABLE_EVENT,
  getInstallPrompt,
  isAndroid,
  isIOS,
  isInAppBrowser,
  isStandalone,
  promptInstall,
} from "@/lib/push";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { qk, useMe } from "@/lib/api";
import { listCategories } from "@/functions/settings";
import { RECURRENCE_LABEL, type Recurrence } from "@/lib/recurrence";
import { WEEKDAYS_SHORT } from "@/lib/dates";

/** Piezas de interfaz reutilizables de LifeSync (estética violeta / glass). */

export function PageHeader({
  title,
  subtitle,
  icon: Icon,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
}) {
  return (
    <header className="hero-gradient animate-rise relative mb-4 overflow-hidden rounded-3xl p-4 sm:mb-6 sm:p-6">
      <div className="pointer-events-none absolute -right-10 -top-16 h-44 w-44 rounded-full bg-white/10 blur-2xl" />
      <div className="relative flex flex-wrap items-center gap-4">
        {Icon && (
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur sm:h-12 sm:w-12">
            <Icon className="h-6 w-6 text-white" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-xl font-bold text-white sm:text-3xl">{title}</h1>
          {subtitle && <p className="mt-0.5 text-xs text-white/75 sm:text-sm">{subtitle}</p>}
        </div>
        {actions && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto [&_button]:shadow-lg">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}

const TONES = {
  violet: "from-violet-500 to-fuchsia-500 text-violet-500",
  blue: "from-indigo-500 to-sky-500 text-indigo-500",
  pink: "from-pink-500 to-rose-500 text-pink-500",
  green: "from-emerald-500 to-teal-500 text-emerald-500",
  amber: "from-amber-500 to-orange-500 text-amber-500",
} as const;
export type Tone = keyof typeof TONES;

export function IconBadge({
  icon: Icon,
  tone = "violet",
  size = 40,
}: {
  icon: LucideIcon;
  tone?: Tone;
  size?: number;
}) {
  return (
    <span
      className={cn("icon-badge shrink-0 bg-gradient-to-br", TONES[tone])}
      style={{ width: size, height: size }}
    >
      <Icon className="text-white" style={{ width: size * 0.48, height: size * 0.48 }} />
    </span>
  );
}

export function Panel({
  title,
  subtitle,
  actions,
  children,
  className,
  icon,
  tone,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  icon?: LucideIcon;
  tone?: Tone;
}) {
  return (
    <section className={cn("card-premium animate-rise rounded-3xl p-5 sm:p-6", className)}>
      {(title || actions) && (
        <header className="mb-4 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {icon && <IconBadge icon={icon} tone={tone} />}
            <div className="min-w-0">
              {title && <h3 className="font-display text-lg font-semibold">{title}</h3>}
              {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
            </div>
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function Button({
  variant = "primary",
  size = "md",
  loading,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "outline" | "danger";
  size?: "sm" | "md" | "icon";
  loading?: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || loading}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-2xl font-medium transition-all disabled:cursor-not-allowed disabled:opacity-60",
        size === "sm" && "min-h-9 px-3 py-1.5 text-xs",
        size === "md" && "min-h-11 px-4 py-2.5 text-sm",
        size === "icon" && "h-10 w-10 shrink-0",
        variant === "primary" &&
          "gradient-primary font-semibold text-primary-foreground glow-ring hover:brightness-110",
        variant === "ghost" && "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
        variant === "outline" && "border border-border bg-secondary/40 hover:bg-secondary",
        variant === "danger" &&
          "bg-destructive font-semibold text-destructive-foreground hover:brightness-110",
        className,
      )}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-destructive">{error}</span>}
    </label>
  );
}

/**
 * Número con botones − / +. Se puede borrar y escribir libremente; al salir del campo
 * se ajusta al rango permitido (si quedó vacío, vuelve al valor anterior).
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  className,
  "aria-label": ariaLabel,
}: {
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  className?: string;
  "aria-label"?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)));
  const commit = () => {
    const n = Number(draft);
    const next = draft.trim() === "" || !Number.isFinite(n) ? value : clamp(n);
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  const step = (d: number) => {
    const base = Number(draft);
    const next = clamp((Number.isFinite(base) && draft.trim() !== "" ? base : value) + d);
    setDraft(String(next));
    onChange(next);
  };
  const btn =
    "grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-secondary text-lg font-bold hover:bg-secondary/70 disabled:opacity-40";
  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      {/* El input va primero en el HTML para que la etiqueta del campo lo enfoque a él */}
      <input
        className="field order-2 min-w-0 flex-1 text-center tabular-nums"
        inputMode="numeric"
        pattern="[0-9]*"
        value={draft}
        aria-label={ariaLabel}
        onChange={(e) => {
          const v = e.target.value.replace(/[^0-9]/g, "").slice(0, 4);
          setDraft(v);
          const n = Number(v);
          if (v !== "" && n >= min && n <= max) onChange(n);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      />
      <button
        type="button"
        className={cn(btn, "order-1")}
        aria-label="Restar uno"
        disabled={value <= min}
        onClick={(e) => {
          e.preventDefault();
          step(-1);
        }}
      >
        −
      </button>
      <button
        type="button"
        className={cn(btn, "order-3")}
        aria-label="Sumar uno"
        disabled={value >= max}
        onClick={(e) => {
          e.preventDefault();
          step(1);
        }}
      >
        +
      </button>
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-2xl px-1 py-2 text-left disabled:opacity-50"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {description && <span className="block text-xs text-muted-foreground">{description}</span>}
      </span>
      <span
        className={cn(
          "relative h-7 w-12 shrink-0 rounded-full border border-border transition-colors",
          checked ? "gradient-primary" : "bg-secondary",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-5.5 w-5.5 rounded-full bg-white shadow transition-[left]",
            checked ? "left-[1.4rem]" : "left-0.5",
          )}
          style={{ height: 22, width: 22 }}
        />
      </span>
    </button>
  );
}

export function Spinner({ label = "Cargando…" }: { label?: string }) {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"
    >
      <Loader2 className="h-5 w-5 animate-spin text-accent" /> {label}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: LucideIcon;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border px-6 py-10 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-secondary/60">
        <Icon className="h-6 w-6 text-accent" />
      </div>
      <p className="font-display font-semibold">{title}</p>
      {text && <p className="max-w-sm text-sm text-muted-foreground">{text}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-destructive/50 bg-destructive/10 p-4 text-sm"
    >
      <p className="font-medium text-destructive">No se pudieron cargar los datos.</p>
      <p className="mt-1 text-muted-foreground">
        {error instanceof Error ? error.message : String(error)}
      </p>
      {onRetry && (
        <Button size="sm" variant="outline" className="mt-3" onClick={onRetry}>
          Reintentar
        </Button>
      )}
    </div>
  );
}

/** Ventana modal (en el celular se abre como hoja inferior). */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className={cn(
            "glass-strong fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-3xl outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom-10 sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl",
            wide ? "sm:max-w-2xl" : "sm:max-w-lg",
          )}
          style={{ background: "var(--color-popover)", borderColor: "var(--color-border)" }}
        >
          <div className="flex items-start gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="font-display text-lg font-semibold">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="text-sm text-muted-foreground">
                  {description}
                </DialogPrimitive.Description>
              ) : (
                <DialogPrimitive.Description className="sr-only">
                  {title}
                </DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close
              className="grid h-9 w-9 place-items-center rounded-xl text-muted-foreground hover:bg-secondary"
              aria-label="Cerrar"
            >
              <X className="h-5 w-5" />
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && (
            <div className="safe-bottom flex flex-wrap justify-end gap-2 border-t border-border px-5 py-3">
              {footer}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Confirmación antes de acciones destructivas. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  text,
  confirmLabel = "Eliminar",
  onConfirm,
  loading,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  text?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  loading?: boolean;
}) {
  return (
    <AlertPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AlertPrimitive.Portal>
        <AlertPrimitive.Overlay className="fixed inset-0 z-[60] bg-background/70 backdrop-blur-sm" />
        <AlertPrimitive.Content
          className="glass-strong fixed left-1/2 top-1/2 z-[60] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-3xl p-6"
          style={{ background: "var(--color-popover)", borderColor: "var(--color-border)" }}
        >
          <AlertPrimitive.Title className="font-display text-lg font-semibold">
            {title}
          </AlertPrimitive.Title>
          <AlertPrimitive.Description className="mt-2 text-sm text-muted-foreground">
            {text ?? "Esta acción no se puede deshacer."}
          </AlertPrimitive.Description>
          <div className="mt-6 flex justify-end gap-2">
            <AlertPrimitive.Cancel asChild>
              <Button variant="outline">Cancelar</Button>
            </AlertPrimitive.Cancel>
            <Button variant="danger" loading={loading} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </AlertPrimitive.Content>
      </AlertPrimitive.Portal>
    </AlertPrimitive.Root>
  );
}

export function CategorySelect({
  value,
  onChange,
  disabled,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  disabled?: boolean;
}) {
  const { data } = useQuery({ queryKey: qk.categories, queryFn: () => listCategories() });
  return (
    <select
      className="field"
      value={value ?? ""}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value || null)}
    >
      <option value="">Sin categoría</option>
      {data?.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

export type RecurrenceValue = {
  recurrence: Recurrence;
  recurrence_interval: number;
  recurrence_days: number[];
};

export function RecurrenceFields({
  value,
  onChange,
}: {
  value: RecurrenceValue;
  onChange: (v: RecurrenceValue) => void;
}) {
  const unit: Partial<Record<Recurrence, string>> = {
    daily: "día(s)",
    weekly: "semana(s)",
    custom: "semana(s)",
    monthly: "mes(es)",
    yearly: "año(s)",
  };
  return (
    <div className="space-y-3">
      <select
        className="field"
        value={value.recurrence}
        onChange={(e) => onChange({ ...value, recurrence: e.target.value as Recurrence })}
        aria-label="Repetición"
      >
        {(Object.keys(RECURRENCE_LABEL) as Recurrence[]).map((r) => (
          <option key={r} value={r}>
            {RECURRENCE_LABEL[r]}
          </option>
        ))}
      </select>
      {unit[value.recurrence] && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Cada</span>
          <NumberInput
            className="w-40"
            min={1}
            max={365}
            value={value.recurrence_interval}
            onChange={(n) => onChange({ ...value, recurrence_interval: n })}
            aria-label="Intervalo"
          />
          <span className="text-muted-foreground">{unit[value.recurrence]}</span>
        </div>
      )}
      {value.recurrence === "custom" && (
        <WeekdayPicker
          value={value.recurrence_days}
          onChange={(d) => onChange({ ...value, recurrence_days: d })}
        />
      )}
    </div>
  );
}

export function WeekdayPicker({
  value,
  onChange,
}: {
  value: number[];
  onChange: (v: number[]) => void;
}) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Días de la semana">
      {order.map((d) => {
        const on = value.includes(d);
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d].sort())}
            className={cn(
              "h-10 min-w-11 rounded-xl border border-border px-2 text-xs font-semibold",
              on
                ? "gradient-primary text-primary-foreground"
                : "bg-secondary/40 text-muted-foreground",
            )}
          >
            {WEEKDAYS_SHORT[d]}
          </button>
        );
      })}
    </div>
  );
}

export type ShareValue = {
  enabled: boolean;
  permission: "view" | "edit";
  userIds?: string[] | undefined;
};

/** Control para compartir un elemento con miembros del mismo espacio (solo lo ve el dueño). */
export function ShareControl({
  value,
  onChange,
}: {
  value: ShareValue;
  onChange: (v: ShareValue) => void;
}) {
  const { data: me } = useMe();
  const members = me?.members ?? [];
  if (!members.length) {
    return (
      <p className="text-xs text-muted-foreground">
        Cuando haya otras personas en tu espacio vas a poder compartir este elemento.
      </p>
    );
  }
  const single = members.length === 1;
  const selected = value.userIds?.length ? value.userIds : members.map((m) => m.id);
  const toggleMember = (id: string) => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    onChange({
      ...value,
      enabled: next.length > 0,
      userIds: next.length === members.length ? undefined : next,
    });
  };
  return (
    <div className="rounded-2xl border border-border bg-secondary/20 p-3">
      <Toggle
        checked={value.enabled}
        onChange={(enabled) => onChange({ ...value, enabled })}
        label={single ? `Compartir con ${members[0]!.name}` : "Compartir con mi espacio"}
        description="Privado por defecto. Solo se comparte si lo activás."
      />
      {value.enabled && !single && (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Con quiénes compartir">
          {members.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={selected.includes(m.id)}
              onClick={() => toggleMember(m.id)}
              className={cn(
                "rounded-full border border-border px-3 py-1.5 text-xs font-medium",
                selected.includes(m.id)
                  ? "gradient-primary text-primary-foreground"
                  : "bg-secondary/40",
              )}
            >
              {m.name}
            </button>
          ))}
        </div>
      )}
      {value.enabled && (
        <div className="mt-2 flex gap-2">
          {(["view", "edit"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onChange({ ...value, permission: p })}
              className={cn(
                "flex-1 rounded-xl border border-border px-3 py-2 text-xs font-medium",
                value.permission === p
                  ? "gradient-primary text-primary-foreground"
                  : "bg-secondary/40",
              )}
            >
              {p === "view" ? "Solo ver" : "Puede editar"}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Insignia que indica si un elemento es compartido. */
export function ShareBadge({
  item,
}: {
  item: {
    is_owner: boolean;
    owner_name: string;
    shared_out: string | null;
    my_permission: string | null;
  };
}) {
  if (!item.is_owner) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent">
        <Share2 className="h-3 w-3" /> De {item.owner_name}
        {item.my_permission === "view" ? " · ver" : ""}
      </span>
    );
  }
  if (item.shared_out) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent">
        <Share2 className="h-3 w-3" /> Compartido
      </span>
    );
  }
  return null;
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div
      className={cn("h-2 w-full overflow-hidden rounded-full bg-secondary", className)}
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="gradient-primary h-full rounded-full transition-[width] duration-500"
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export function SegmentedTabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; count?: number }[];
}) {
  return (
    <div className="flex flex-wrap gap-1 rounded-2xl bg-secondary/40 p-1" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex min-h-10 grow items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium transition-colors sm:grow-0",
            value === o.value
              ? "gradient-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
          {o.count !== undefined && (
            <span
              className={cn(
                "rounded-full px-1.5 text-[11px]",
                value === o.value ? "bg-white/20" : "bg-secondary",
              )}
            >
              {o.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export const ALERT_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: "Sin aviso" },
  { value: 0, label: "A la hora exacta" },
  { value: 5, label: "5 minutos antes" },
  { value: 10, label: "10 minutos antes" },
  { value: 15, label: "15 minutos antes" },
  { value: 30, label: "30 minutos antes" },
  { value: 60, label: "1 hora antes" },
  { value: 120, label: "2 horas antes" },
  { value: 1440, label: "1 día antes" },
];

export function AlertSelect({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  return (
    <select
      className="field"
      value={value === null ? "" : String(value)}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    >
      {ALERT_OPTIONS.map((o) => (
        <option key={String(o.value)} value={o.value === null ? "" : String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Botón flotante "+" para crear rápido en el celular (queda sobre la barra inferior). */
export function Fab({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className="gradient-primary fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] right-4 z-40 grid h-14 w-14 place-items-center rounded-full text-primary-foreground shadow-[0_15px_35px_-10px_var(--color-primary)] ring-4 ring-background/60 transition-transform active:scale-95 md:hidden"
    >
      <Plus className="h-6 w-6" />
    </button>
  );
}

// ───────────── Instalar la app (PWA) ─────────────

/** Estado de instalación: si ya está instalada y si el navegador ofrece el diálogo nativo. */
export function useInstallState() {
  const [state, setState] = useState({ ready: false, installed: false, canPrompt: false });
  useEffect(() => {
    const update = () =>
      setState({ ready: true, installed: isStandalone(), canPrompt: Boolean(getInstallPrompt()) });
    update();
    window.addEventListener(INSTALLABLE_EVENT, update);
    window.addEventListener("appinstalled", update);
    return () => {
      window.removeEventListener(INSTALLABLE_EVENT, update);
      window.removeEventListener("appinstalled", update);
    };
  }, []);
  return state;
}

function InstallHelp({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const inApp = isInAppBrowser();
  const ios = isIOS();
  const android = isAndroid();
  const url = typeof window !== "undefined" ? `${window.location.origin}/` : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Enlace copiado");
    } catch {
      toast.error("No se pudo copiar. Mantené apretado el enlace para copiarlo.");
    }
  };
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Instalar Mi Agenda">
      <div className="space-y-4 text-sm">
        {inApp && (
          <div className="rounded-2xl border border-warning/50 bg-warning/10 p-3">
            <p className="font-semibold">
              Abriste el enlace dentro de otra app (WhatsApp, Instagram…)
            </p>
            <p className="mt-1 text-muted-foreground">
              Desde ahí no se puede instalar. Tocá ⋮ o los tres puntos y elegí “Abrir en Chrome”
              {ios ? " (en iPhone: “Abrir en Safari”)" : ""}, o copiá el enlace y pegalo en el
              navegador.
            </p>
            <div className="mt-3 flex gap-2">
              <input
                readOnly
                value={url}
                className="field py-2 text-xs"
                aria-label="Enlace de la app"
              />
              <Button size="icon" variant="outline" onClick={copy} aria-label="Copiar enlace">
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
        {(ios || !android) && (
          <div>
            <p className="font-semibold">iPhone / iPad (Safari)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Abrí la agenda en Safari.</li>
              <li>Tocá Compartir (el cuadrado con la flecha hacia arriba).</li>
              <li>Elegí “Agregar a pantalla de inicio” y tocá “Agregar”.</li>
              <li>Abrí Mi Agenda desde el ícono nuevo para recibir avisos.</li>
            </ol>
          </div>
        )}
        {(android || !ios) && (
          <div>
            <p className="font-semibold">Android (Chrome)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Abrí la agenda en Chrome.</li>
              <li>Tocá el menú ⋮ arriba a la derecha.</li>
              <li>Elegí “Instalar app” o “Agregar a la pantalla principal”.</li>
            </ol>
          </div>
        )}
        {!ios && !android && (
          <div>
            <p className="font-semibold">Computadora (Chrome / Edge)</p>
            <p className="text-muted-foreground">
              Tocá el ícono de instalar a la derecha de la barra de direcciones.
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Botón "Instalar app": usa el diálogo nativo si existe; si no, muestra los pasos. Se oculta si ya está instalada. */
export function InstallAppButton({
  className,
  variant = "pill",
}: {
  className?: string;
  variant?: "pill" | "primary" | "outline";
}) {
  const { ready, installed } = useInstallState();
  const [help, setHelp] = useState(false);
  if (!ready || installed) return null;
  const onClick = async () => {
    const r = await promptInstall();
    if (r === false) setHelp(true);
  };
  return (
    <>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl font-semibold",
          variant === "pill" &&
            "gradient-primary h-11 px-3 text-sm text-primary-foreground glow-ring",
          variant === "primary" &&
            "gradient-primary min-h-12 w-full px-4 text-sm text-primary-foreground glow-ring",
          variant === "outline" &&
            "min-h-12 w-full border border-border bg-secondary/40 px-4 text-sm hover:bg-secondary",
          className,
        )}
      >
        <Download className="h-4 w-4" />
        {variant === "pill" ? (
          <>
            <span className="sm:hidden">Instalar</span>
            <span className="hidden sm:inline">Instalar app</span>
          </>
        ) : (
          "Instalar app"
        )}
      </button>
      <InstallHelp open={help} onOpenChange={setHelp} />
    </>
  );
}

/** Aviso destacado para instalar la app (se puede cerrar hasta la próxima vez que se abra). */
export function InstallBanner() {
  const { ready, installed } = useInstallState();
  const [hidden, setHidden] = useState(() => {
    try {
      return (
        typeof window !== "undefined" && sessionStorage.getItem("miagenda_install_hidden") === "1"
      );
    } catch {
      return false;
    }
  });
  if (!ready || installed || hidden) return null;
  return (
    <div
      role="region"
      aria-label="Instalar la app"
      className="card-premium mb-4 flex flex-wrap items-center gap-3 rounded-3xl p-4"
    >
      <img src="/logo-mark.png" alt="" className="h-12 w-12 rounded-2xl object-cover" />
      <div className="min-w-0 flex-1">
        <p className="font-display font-semibold">Instalá Mi Agenda en este dispositivo</p>
        <p className="text-xs text-muted-foreground">
          Se abre como una app, con su ícono, y recibís los avisos aunque esté cerrada.
        </p>
      </div>
      <InstallAppButton />
      <button
        type="button"
        onClick={() => {
          setHidden(true);
          try {
            sessionStorage.setItem("miagenda_install_hidden", "1");
          } catch {
            /* sin almacenamiento: se oculta solo en esta vista */
          }
        }}
        className="grid h-9 w-9 place-items-center rounded-xl text-muted-foreground hover:bg-secondary"
        aria-label="Ocultar aviso de instalación"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
