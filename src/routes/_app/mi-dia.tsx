import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  deleteRoutine,
  listRoutines,
  saveRoutine,
  toggleRoutineItem,
  type Routine,
} from "@/functions/routines";
import { qk, SYNC_MS, useAction, useMe } from "@/lib/api";
import { addDays, formatLong } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { ProgressRing } from "@/components/EnergyMeter";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  ProgressBar,
  ShareBadge,
  ShareControl,
  Spinner,
  type ShareValue,
} from "@/components/app/kit";

export const Route = createFileRoute("/_app/mi-dia")({
  head: () => ({ meta: [{ title: "Mi día — Mi Agenda" }] }),
  component: MyDayPage,
});

const TEMPLATE = [
  "Leer 20 minutos",
  "Tomar agua",
  "Revisar pendientes",
  "Realizar una llamada",
  "Tomar el medicamento programado",
  "Preparar algo para el día siguiente",
  "Revisar compromisos",
];

function MyDayPage() {
  const [day, setDay] = useState<string | undefined>();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [...qk.routines, day ?? "today"],
    queryFn: () => listRoutines({ data: day ? { day } : {} }),
    refetchInterval: SYNC_MS,
  });
  const [editing, setEditing] = useState<Routine | null>(null);
  const [open, setOpen] = useState(false);
  const [template, setTemplate] = useState(false);

  const routines = data?.routines ?? [];
  const items = routines.flatMap((r) => r.items);
  const done = items.filter((i) => i.checked).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;
  const current = data?.day ?? "";
  const isToday = current === data?.today;

  const edit = (r: Routine | null, useTemplate = false) => {
    setEditing(r);
    setTemplate(useTemplate);
    setOpen(true);
  };

  return (
    <>
      <PageHeader
        icon={ListChecks}
        title="Mi día"
        subtitle="Tu lista de control personal. Se reinicia cada día y queda el historial."
        actions={
          <Button onClick={() => edit(null)}>
            <Plus className="h-4 w-4" /> Nueva lista
          </Button>
        }
      />
      {isLoading ? (
        <Spinner />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                onClick={() => setDay(addDays(current, -1))}
                aria-label="Día anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <p className="flex-1 text-center font-display font-semibold first-letter:uppercase">
                {current && formatLong(current)}
                {isToday ? " · hoy" : ""}
              </p>
              <Button
                variant="outline"
                size="icon"
                disabled={isToday}
                onClick={() =>
                  setDay(addDays(current, 1) === data?.today ? undefined : addDays(current, 1))
                }
                aria-label="Día siguiente"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            {routines.length === 0 ? (
              <EmptyState
                icon={ListChecks}
                title="Armá tu lista de Mi día"
                text="Creá una lista con lo que querés cumplir cada día. Podés empezar con una sugerida y editarla."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button size="sm" onClick={() => edit(null, true)}>
                      Usar lista sugerida
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => edit(null)}>
                      Lista vacía
                    </Button>
                  </div>
                }
              />
            ) : (
              routines.map((r) => (
                <RoutineCard key={r.id} routine={r} day={current} onEdit={() => edit(r)} />
              ))
            )}
          </div>
          <div className="glass-strong h-fit rounded-3xl p-6 text-center">
            <h3 className="mb-4 font-display text-sm font-semibold uppercase tracking-widest text-muted-foreground">
              Progreso del día
            </h3>
            <div className="flex justify-center">
              <ProgressRing value={pct} />
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="glass rounded-2xl p-3">
                <p className="font-display text-2xl font-bold">{items.length - done}</p>
                <p className="text-xs text-muted-foreground">Pendientes</p>
              </div>
              <div className="glass rounded-2xl p-3">
                <p className="font-display text-2xl font-bold">{done}</p>
                <p className="text-xs text-muted-foreground">Completados</p>
              </div>
            </div>
          </div>
        </div>
      )}
      <RoutineEditor open={open} onOpenChange={setOpen} routine={editing} useTemplate={template} />
    </>
  );
}

function RoutineCard({
  routine,
  day,
  onEdit,
}: {
  routine: Routine;
  day: string;
  onEdit: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const canEdit = routine.is_owner || routine.my_permission === "edit";
  const toggle = useAction(
    (v: { itemId: string; checked: boolean }) =>
      toggleRoutineItem({ data: { routineId: routine.id, day, ...v } }),
    { invalidate: [qk.routines] },
  );
  const del = useAction(() => deleteRoutine({ data: { id: routine.id } }), {
    invalidate: [qk.routines],
    success: "Lista eliminada",
    onSuccess: () => setConfirm(false),
  });
  const done = routine.items.filter((i) => i.checked).length;
  const pct = routine.items.length ? Math.round((done / routine.items.length) * 100) : 0;

  return (
    <section className="glass-strong rounded-3xl p-5">
      <header className="mb-3 flex items-center gap-3">
        <span className="text-2xl" aria-hidden>
          {routine.icon}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="flex flex-wrap items-center gap-2 font-display text-lg font-semibold">
            {routine.name} <ShareBadge item={routine} />
          </h3>
          <p className="text-xs text-muted-foreground">
            {done} de {routine.items.length} · {pct}%
          </p>
        </div>
        {(routine.is_owner || canEdit) && (
          <div className="relative">
            <button
              onClick={() => setMenu((m) => !m)}
              className="grid h-9 w-9 place-items-center rounded-xl text-muted-foreground hover:bg-secondary"
              aria-label="Opciones de la lista"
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
                  className="absolute right-0 top-10 z-20 w-40 rounded-2xl border border-border p-1.5 shadow-xl"
                  style={{ background: "var(--color-popover)", borderColor: "var(--color-border)" }}
                >
                  <button
                    onClick={() => (setMenu(false), onEdit())}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-secondary/60"
                  >
                    <Pencil className="h-4 w-4" /> Editar
                  </button>
                  {routine.is_owner && (
                    <button
                      onClick={() => (setMenu(false), setConfirm(true))}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-destructive hover:bg-secondary/60"
                    >
                      <Trash2 className="h-4 w-4" /> Eliminar
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </header>
      <ProgressBar value={pct} className="mb-4" />
      {routine.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          La lista está vacía. Editala para agregar elementos.
        </p>
      ) : (
        <ul className="space-y-2">
          {routine.items.map((i) => (
            <li key={i.id}>
              <button
                disabled={!canEdit || toggle.isPending}
                onClick={() => toggle.mutate({ itemId: i.id, checked: !i.checked })}
                className="glass flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-left"
                aria-pressed={i.checked}
              >
                <span
                  className={cn(
                    "grid h-7 w-7 shrink-0 place-items-center rounded-full border border-border",
                    i.checked ? "gradient-primary" : "bg-secondary/50",
                  )}
                >
                  {i.checked && <Check className="h-4 w-4 text-primary-foreground" />}
                </span>
                <span
                  className={cn(
                    "flex-1 text-sm",
                    i.checked && "text-muted-foreground line-through",
                  )}
                >
                  {i.title}
                </span>
                {i.checked && i.checked_by_name && !routine.is_owner && (
                  <span className="text-[11px] text-muted-foreground">{i.checked_by_name}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Eliminar esta lista?"
        text="Se borrarán sus elementos y el historial."
        onConfirm={() => del.mutate(undefined)}
        loading={del.isPending}
      />
    </section>
  );
}

const ICONS = ["☀️", "🌙", "✅", "🏠", "💼", "🛒", "❤️", "🧘"];

function RoutineEditor({
  open,
  onOpenChange,
  routine,
  useTemplate,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  routine: Routine | null;
  useTemplate: boolean;
}) {
  const { data: me } = useMe();
  const make = () => ({
    name: routine?.name ?? (useTemplate ? "Mi día" : ""),
    icon: routine?.icon ?? "☀️",
    kind: routine?.kind ?? ("checklist" as Routine["kind"]),
    items:
      routine?.items.map((i) => ({ id: i.id as string | undefined, title: i.title })) ??
      (useTemplate ? TEMPLATE.map((title) => ({ id: undefined, title })) : []),
    share: {
      enabled: routine ? Boolean(routine.shared_out) : (me?.prefs.share_by_default ?? false),
      permission: (routine?.shared_out as "view" | "edit") ?? "edit",
      userIds: routine?.shared_with ?? undefined,
    } as ShareValue,
  });
  const [d, setD] = useState(make);
  const [newItem, setNewItem] = useState("");
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (open) {
      setD(make());
      setTouched(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, routine, useTemplate]);

  const save = useAction(
    () =>
      saveRoutine({
        data: {
          id: routine?.id,
          name: d.name,
          icon: d.icon,
          kind: d.kind,
          items: d.items,
          share: !routine || routine.is_owner ? d.share : undefined,
        },
      }),
    { invalidate: [qk.routines], success: "Lista guardada", onSuccess: () => onOpenChange(false) },
  );
  const add = () => {
    if (!newItem.trim()) return;
    setD({ ...d, items: [...d.items, { id: undefined, title: newItem.trim() }] });
    setNewItem("");
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={routine ? "Editar lista" : "Nueva lista"}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setTouched(true);
              if (d.name.trim()) save.mutate(undefined);
            }}
          >
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Nombre" error={touched && !d.name.trim() ? "Poné un nombre" : null}>
          <input
            className="field"
            value={d.name}
            onChange={(e) => setD({ ...d, name: e.target.value })}
            placeholder="Ej.: Rutina de mañana"
          />
        </Field>
        <Field label="Tipo">
          <select
            className="field"
            value={d.kind}
            onChange={(e) => setD({ ...d, kind: e.target.value as Routine["kind"] })}
          >
            <option value="checklist">Checklist diario</option>
            <option value="manana">Rutina de mañana</option>
            <option value="noche">Rutina de noche</option>
            <option value="personalizada">Personalizada</option>
          </select>
        </Field>
        <Field label="Ícono">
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
        <div>
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Elementos
          </span>
          <ul className="space-y-1.5">
            {d.items.map((it, idx) => (
              <li key={it.id ?? `n${idx}`} className="flex gap-2">
                <input
                  className="field py-2"
                  value={it.title}
                  onChange={(e) =>
                    setD({
                      ...d,
                      items: d.items.map((x, j) =>
                        j === idx ? { ...x, title: e.target.value } : x,
                      ),
                    })
                  }
                  aria-label="Elemento"
                />
                <button
                  type="button"
                  onClick={() => setD({ ...d, items: d.items.filter((_, j) => j !== idx) })}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-muted-foreground hover:text-destructive"
                  aria-label="Quitar"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <input
              className="field py-2"
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
              placeholder="Agregar elemento"
              aria-label="Nuevo elemento"
            />
            <Button variant="outline" size="icon" onClick={add} aria-label="Agregar">
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        </div>
        {(!routine || routine.is_owner) && (
          <ShareControl value={d.share} onChange={(share) => setD({ ...d, share })} />
        )}
      </div>
    </Modal>
  );
}
