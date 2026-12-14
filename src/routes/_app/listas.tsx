import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardList,
  Copy,
  Mic,
  MicOff,
  MoreHorizontal,
  Pencil,
  Plus,
  Square,
  Trash2,
  Volume2,
} from "lucide-react";
import { z } from "zod";
import {
  addListItems,
  archiveList,
  clearCompletedItems,
  createList,
  deleteList,
  deleteListItems,
  duplicateList,
  getList,
  listLists,
  setListItemsDone,
  updateList,
  updateListItem,
  type ListAudio,
  type ListItem,
  type ListSummary,
} from "@/functions/lists";
import { deleteFile, uploadFile } from "@/functions/files";
import { errorMessage, useAction, useMe } from "@/lib/api";
import { blobToBase64, fileUrl, formatDuration } from "@/lib/files";
import { formatDate, formatInstant, partsInTz, todayInTz, zonedToUtc, localTz } from "@/lib/dates";
import {
  BAG_TYPES,
  LIST_CATEGORIES,
  TEMPLATES,
  progress,
  splitDictation,
  type ListCategory,
  type TemplateKey,
  type TripOptions,
} from "@/lib/lists";
import { useDictation } from "@/lib/speech";
import { useVoiceRecorder } from "@/components/QuickNotes";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  NumberInput,
  PageHeader,
  Panel,
  ProgressBar,
  SegmentedTabs,
  Spinner,
  Toggle,
} from "@/components/app/kit";

export const Route = createFileRoute("/_app/listas")({
  validateSearch: z.object({
    id: z.string().optional(),
    open: z.string().optional(),
    nueva: z.coerce.boolean().optional(),
  }),
  head: () => ({ meta: [{ title: "Listas y Checklist — Mi Agenda" }] }),
  component: ListsPage,
});

const LISTS_KEY = ["lists"] as const;
const listKey = (id: string) => ["list", id] as const;

function ListsPage() {
  const { id, open } = Route.useSearch();
  // Desde un recordatorio o el panel llega ?open=<id del elemento o de la lista>
  return id ? <ListDetail id={id} focusItem={open} /> : <ListsHome />;
}

// ───────────────────────── Pantalla principal ─────────────────────────

function ListsHome() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<"todas" | "pendientes" | "completadas" | "archivadas">("todas");
  const [create, setCreate] = useState<TemplateKey | "blank" | null>(null);
  // Acceso directo "Nueva lista" (desde el ícono de la app o el panel)
  const { nueva } = Route.useSearch();
  useEffect(() => {
    if (!nueva) return;
    setCreate("blank");
    void navigate({ to: "/listas", search: {}, replace: true });
  }, [nueva, navigate]);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: LISTS_KEY,
    queryFn: () => listLists(),
  });

  if (isLoading) return <Spinner label="Cargando tus listas…" />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;

  const active = data.filter((l) => !l.archived_at);
  const archived = data.filter((l) => l.archived_at);
  const isComplete = (l: ListSummary) => l.total > 0 && l.done === l.total;
  const pendingItems = active.reduce((n, l) => n + (l.total - l.done), 0);
  const totalItems = active.reduce((n, l) => n + l.total, 0);
  const doneItems = active.reduce((n, l) => n + l.done, 0);
  const shown =
    tab === "archivadas"
      ? archived
      : tab === "pendientes"
        ? active.filter((l) => !isComplete(l))
        : tab === "completadas"
          ? active.filter(isComplete)
          : active;
  const open = (id: string) => navigate({ to: "/listas", search: { id } });

  return (
    <>
      <PageHeader
        icon={ClipboardList}
        title="Listas y Checklist"
        subtitle="Viajes, compras, mudanzas o lo que necesites. Tus listas son privadas."
        actions={
          <Button onClick={() => setCreate("blank")}>
            <Plus className="h-4 w-4" /> Nueva lista
          </Button>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Mis listas" value={String(active.length)} />
        <Stat label="Elementos pendientes" value={String(pendingItems)} />
        <Stat label="Listas completadas" value={String(active.filter(isComplete).length)} />
        <Stat
          label="Progreso general"
          value={`${progress(totalItems, doneItems)}%`}
          bar={progress(totalItems, doneItems)}
        />
      </div>

      <Panel
        title="Plantillas"
        subtitle="Empezá con elementos sugeridos que podés editar, borrar o ampliar"
        className="mb-4"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {(Object.keys(TEMPLATES) as TemplateKey[]).map((k) => (
            <button
              key={k}
              onClick={() => setCreate(k)}
              className="card-premium lift rounded-2xl p-4 text-left"
            >
              <span className="text-2xl" aria-hidden>
                {LIST_CATEGORIES[TEMPLATES[k].category].icon}
              </span>
              <p className="mt-2 font-semibold">{TEMPLATES[k].title}</p>
              <p className="mt-1 text-xs text-muted-foreground">{TEMPLATES[k].description}</p>
            </button>
          ))}
          <button
            onClick={() => setCreate("blank")}
            className="lift grid place-items-center rounded-2xl border-2 border-dashed border-border p-4 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <span className="flex flex-col items-center gap-2">
              <Plus className="h-6 w-6" /> Lista en blanco
            </span>
          </button>
        </div>
      </Panel>

      {active.length > 0 && (
        <section className="mb-4" aria-label="Listas recientes">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Recientes
          </h2>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {active.slice(0, 4).map((l) => (
              <button
                key={l.id}
                onClick={() => open(l.id)}
                className="glass min-w-48 shrink-0 rounded-2xl px-4 py-3 text-left hover:bg-secondary/50"
              >
                <p className="truncate text-sm font-semibold">
                  {LIST_CATEGORIES[l.category as ListCategory]?.icon} {l.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {l.done}/{l.total} · {progress(l.total, l.done)}%
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      <Panel
        title="Mis listas"
        actions={
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            options={[
              { value: "todas", label: "Todas", count: active.length },
              {
                value: "pendientes",
                label: "Pendientes",
                count: active.filter((l) => !isComplete(l)).length,
              },
              {
                value: "completadas",
                label: "Completadas",
                count: active.filter(isComplete).length,
              },
              { value: "archivadas", label: "Archivadas", count: archived.length },
            ]}
          />
        }
      >
        {shown.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={tab === "archivadas" ? "No hay listas archivadas" : "No hay listas acá"}
            text={
              tab === "todas" ? "Creá una lista nueva o empezá desde una plantilla." : undefined
            }
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((l) => (
              <li key={l.id}>
                <button
                  onClick={() => open(l.id)}
                  className="card-premium lift flex h-full w-full flex-col gap-2 rounded-2xl p-4 text-left"
                >
                  <div className="flex items-start gap-2">
                    <span className="text-xl" aria-hidden>
                      {LIST_CATEGORIES[l.category as ListCategory]?.icon ?? "📝"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-semibold">{l.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {LIST_CATEGORIES[l.category as ListCategory]?.label}
                        {l.due_date ? ` · hasta ${formatDate(l.due_date)}` : ""}
                        {l.audios ? ` · ${l.audios} audio${l.audios > 1 ? "s" : ""}` : ""}
                      </p>
                    </div>
                    {isComplete(l) && (
                      <Check className="h-5 w-5 text-success" aria-label="Completa" />
                    )}
                  </div>
                  {l.description && (
                    <p className="line-clamp-2 text-xs text-muted-foreground">{l.description}</p>
                  )}
                  <div className="mt-auto">
                    <ProgressBar value={progress(l.total, l.done)} />
                    <p className="mt-1 text-xs text-muted-foreground">
                      {l.done} de {l.total} completados · {progress(l.total, l.done)}%
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {create && (
        <ListForm
          open
          onOpenChange={(v) => !v && setCreate(null)}
          template={create === "blank" ? null : create}
          onSaved={(id) => {
            setCreate(null);
            open(id);
          }}
        />
      )}
    </>
  );
}

function Stat({ label, value, bar }: { label: string; value: string; bar?: number }) {
  return (
    <div className="card-premium rounded-3xl p-4">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 font-display text-2xl font-bold">{value}</p>
      {bar != null && <ProgressBar value={bar} className="mt-2" />}
    </div>
  );
}

// ───────────────────────── Crear / editar lista ─────────────────────────

function ListForm({
  open,
  onOpenChange,
  template,
  list,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  template?: TemplateKey | null;
  list?: ListSummary;
  onSaved?: (id: string) => void;
}) {
  const tpl = template ? TEMPLATES[template] : null;
  const [title, setTitle] = useState(list?.title ?? tpl?.title ?? "");
  const [description, setDescription] = useState(list?.description ?? "");
  const [category, setCategory] = useState<ListCategory>(
    (list?.category as ListCategory) ?? tpl?.category ?? "general",
  );
  const [due, setDue] = useState(list?.due_date ?? "");
  const t0 = list?.trip ?? {};
  const [trip, setTrip] = useState<TripOptions>({
    days: 5,
    bags: 1,
    bagType: "valija_mediana",
    carryOn: true,
    clothes: 5,
    shoes: 2,
    climate: "templado",
    ...t0,
  });
  const [special, setSpecial] = useState((t0.special ?? []).join("\n"));
  // La ropa acompaña a los días hasta que la persona la cambie a mano
  const [clothesTouched, setClothesTouched] = useState(Boolean(list?.trip?.clothes));
  const setDays = (n: number) =>
    setTrip((t) => ({ ...t, days: n, ...(clothesTouched ? {} : { clothes: Math.min(60, n) }) }));
  const isTrip = category === "viaje";

  const payload = () => ({
    title,
    description: description || null,
    category,
    due_date: due || null,
    trip: isTrip
      ? {
          ...trip,
          special: special
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
        }
      : null,
  });
  const save = useAction(
    () =>
      list
        ? updateList({ data: { id: list.id, ...payload() } })
        : createList({ data: { ...payload(), template: template ?? null } }),
    {
      invalidate: [[...LISTS_KEY], ...(list ? [[...listKey(list.id)]] : [])],
      success: list ? "Lista actualizada" : "Lista creada",
      onSuccess: (r) => {
        onOpenChange(false);
        onSaved?.(r.id);
      },
    },
  );

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={list ? "Editar lista" : tpl ? `Nueva lista: ${tpl.title}` : "Nueva lista"}
      wide={isTrip}
      footer={
        <Button type="submit" form="list-form" loading={save.isPending}>
          {list ? "Guardar" : "Crear lista"}
        </Button>
      }
    >
      <form
        id="list-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Nombre">
          <input
            className="field"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            required
          />
        </Field>
        <Field label="Descripción (opcional)">
          <textarea
            className="field min-h-16"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={2000}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Categoría">
            <select
              className="field"
              value={category}
              onChange={(e) => setCategory(e.target.value as ListCategory)}
            >
              {Object.entries(LIST_CATEGORIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.icon} {v.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Fecha límite (opcional)">
            <input
              className="field"
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
            />
          </Field>
        </div>

        {isTrip && (
          <fieldset className="space-y-3 rounded-2xl border border-border p-3">
            <legend className="px-1 text-sm font-semibold">Datos del viaje</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Destino">
                <input
                  className="field"
                  value={trip.destination ?? ""}
                  onChange={(e) => setTrip({ ...trip, destination: e.target.value })}
                  maxLength={120}
                />
              </Field>
              <Field label="Días" hint="Tocá un número rápido o usá − / +">
                <NumberInput
                  min={1}
                  max={60}
                  value={trip.days ?? 5}
                  onChange={setDays}
                  aria-label="Días"
                />
                <QuickPicks
                  values={[3, 5, 7, 10, 15]}
                  current={trip.days}
                  onPick={setDays}
                  suffix="días"
                />
              </Field>
              <Field label="Clima">
                <select
                  className="field"
                  value={trip.climate}
                  onChange={(e) =>
                    setTrip({ ...trip, climate: e.target.value as TripOptions["climate"] })
                  }
                >
                  <option value="templado">Templado</option>
                  <option value="calido">Cálido / playa</option>
                  <option value="frio">Frío</option>
                  <option value="variable">Variable</option>
                </select>
              </Field>
              <Field label="Cantidad de maletas" hint="0 si no llevás">
                <NumberInput
                  min={0}
                  max={10}
                  value={trip.bags ?? 1}
                  aria-label="Cantidad de maletas"
                  onChange={(n) => setTrip({ ...trip, bags: n })}
                />
                <QuickPicks
                  values={[0, 1, 2, 3]}
                  current={trip.bags}
                  onPick={(n) => setTrip({ ...trip, bags: n })}
                />
              </Field>
              <Field label="Tipo de maleta">
                <select
                  className="field"
                  value={trip.bagType}
                  onChange={(e) =>
                    setTrip({ ...trip, bagType: e.target.value as TripOptions["bagType"] })
                  }
                >
                  {Object.entries(BAG_TYPES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Mudas de ropa" hint="Cambios completos. Se ajusta solo a los días">
                <NumberInput
                  min={1}
                  max={60}
                  value={trip.clothes ?? 5}
                  aria-label="Mudas de ropa"
                  onChange={(n) => {
                    setClothesTouched(true);
                    setTrip({ ...trip, clothes: n });
                  }}
                />
              </Field>
              <Field label="Pares de zapatos" hint="Contando los puestos">
                <NumberInput
                  min={1}
                  max={10}
                  value={trip.shoes ?? 2}
                  aria-label="Pares de zapatos"
                  onChange={(n) => setTrip({ ...trip, shoes: n })}
                />
                <QuickPicks
                  values={[1, 2, 3, 4]}
                  current={trip.shoes}
                  onPick={(n) => setTrip({ ...trip, shoes: n })}
                />
              </Field>
            </div>
            <Toggle
              checked={Boolean(trip.carryOn)}
              onChange={(v) => setTrip({ ...trip, carryOn: v })}
              label="Llevo equipaje de mano"
            />
            <Field label="Objetos específicos para llevar (uno por renglón)">
              <textarea
                className="field min-h-20"
                value={special}
                onChange={(e) => setSpecial(e.target.value)}
                placeholder={"Cámara\nCaña de pescar\nRegalos para la familia"}
              />
            </Field>
            {list ? (
              <p className="text-xs text-muted-foreground">
                Los datos del viaje se guardan en la lista. Los elementos existentes no se
                modifican.
              </p>
            ) : template === "viaje" ? (
              <p className="text-xs text-muted-foreground">
                Con estos datos se arma la lista sugerida por categorías (equipaje, ropa,
                documentos, salud…).
              </p>
            ) : null}
          </fieldset>
        )}
      </form>
    </Modal>
  );
}

/** Botones de elección rápida para números frecuentes. */
function QuickPicks({
  values,
  current,
  onPick,
  suffix,
}: {
  values: number[];
  current: number | undefined;
  onPick: (n: number) => void;
  suffix?: string;
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {values.map((v) => (
        <button
          key={v}
          type="button"
          onClick={(e) => {
            e.preventDefault();
            onPick(v);
          }}
          aria-pressed={current === v}
          aria-label={`${v}${suffix ? ` ${suffix}` : ""}`}
          className={cn(
            "min-h-9 min-w-9 rounded-xl border border-border px-2.5 text-sm font-medium",
            current === v
              ? "gradient-primary text-primary-foreground"
              : "bg-secondary/40 hover:bg-secondary",
          )}
        >
          {v}
        </button>
      ))}
    </div>
  );
}

// ───────────────────────── Detalle de una lista ─────────────────────────

type Filter = "todos" | "pendientes" | "completados";

function ListDetail({ id, focusItem }: { id: string; focusItem?: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const tz = me?.prefs.timezone ?? localTz();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: listKey(id),
    queryFn: () => getList({ data: { id } }),
    retry: false,
  });
  const [filter, setFilter] = useState<Filter>("todos");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<ListItem | null>(null);
  const [editList, setEditList] = useState(false);
  const [confirm, setConfirm] = useState<null | "list" | "selected" | "completed">(null);
  // Categorías abiertas/cerradas (null = todavía no se eligió: se decide al cargar)
  const [openSections, setOpenSections] = useState<Set<string> | null>(null);

  const inv = [[...LISTS_KEY], [...listKey(id)], ["reminders"]];
  const toggle = useAction((v: { ids: string[]; done: boolean }) => setListItemsDone({ data: v }), {
    invalidate: inv,
  });
  const removeItems = useAction((ids: string[]) => deleteListItems({ data: { ids } }), {
    invalidate: inv,
    success: (r) => (r.deleted === 1 ? "Elemento eliminado" : `${r.deleted} elementos eliminados`),
    onSuccess: () => {
      setSelected(new Set());
      setSelecting(false);
      setConfirm(null);
    },
  });
  const clear = useAction(() => clearCompletedItems({ data: { listId: id } }), {
    invalidate: inv,
    success: (r) => `${r.deleted} completados eliminados`,
    onSuccess: () => setConfirm(null),
  });
  const dup = useAction(() => duplicateList({ data: { id } }), {
    invalidate: [[...LISTS_KEY]],
    success: "Lista duplicada",
    onSuccess: (r) => navigate({ to: "/listas", search: { id: r.id } }),
  });
  const archive = useAction((archived: boolean) => archiveList({ data: { id, archived } }), {
    invalidate: inv,
    success: (_r, archived) => (archived ? "Lista archivada" : "Lista restaurada"),
  });
  const remove = useAction(() => deleteList({ data: { id } }), {
    invalidate: [[...LISTS_KEY], ["reminders"]],
    success: "Lista eliminada",
    onSuccess: () => {
      qc.removeQueries({ queryKey: listKey(id) });
      navigate({ to: "/listas", search: {} });
    },
  });

  // Abrir el elemento que viene desde un recordatorio
  useEffect(() => {
    if (!focusItem || !data) return;
    const it = data.items.find((i) => i.id === focusItem);
    if (it) setEditing(it);
  }, [focusItem, data]);

  // Listas cortas: todo abierto. Listas largas: solo la primera categoría con pendientes.
  useEffect(() => {
    if (!data || openSections) return;
    const secs = [...new Set(data.items.map((i) => i.section))];
    if (data.items.length <= 20) setOpenSections(new Set(secs));
    else {
      const first = data.items.find((i) => !i.done)?.section ?? secs[0];
      setOpenSections(new Set(first !== undefined ? [first] : []));
    }
  }, [data, openSections]);

  if (isLoading) return <Spinner label="Abriendo la lista…" />;
  if (error || !data)
    return (
      <>
        <BackLink />
        <ErrorState error={error} onRetry={() => refetch()} />
      </>
    );

  const { list, items, audios } = data;
  const pct = progress(items.length, items.filter((i) => i.done).length);
  const doneCount = items.filter((i) => i.done).length;
  const visible = items.filter((i) =>
    filter === "todos" ? true : filter === "pendientes" ? !i.done : i.done,
  );
  const sections = groupBySection(visible);
  const allSections = [...new Set(items.map((i) => i.section))].filter(Boolean);
  const cat = LIST_CATEGORIES[list.category as ListCategory] ?? LIST_CATEGORIES.general;

  const onToggle = (it: ListItem) => {
    // Respuesta inmediata en pantalla; el servidor confirma
    qc.setQueryData(listKey(id), (old: typeof data | undefined) =>
      old
        ? { ...old, items: old.items.map((x) => (x.id === it.id ? { ...x, done: !it.done } : x)) }
        : old,
    );
    toggle.mutate({ ids: [it.id], done: !it.done });
  };

  return (
    <div>
      <BackLink />
      <section className="card-premium mb-4 rounded-3xl p-4 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="text-3xl" aria-hidden>
            {cat.icon}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-2xl font-bold">{list.title}</h1>
            <p className="text-xs text-muted-foreground">
              {cat.label} · creada el {formatDate(list.created_at.slice(0, 10))}
              {list.due_date ? ` · fecha límite ${formatDate(list.due_date)}` : ""}
              {list.archived_at ? " · archivada" : ""}
            </p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" aria-label="Opciones de la lista">
                <MoreHorizontal className="h-4 w-4" /> Opciones
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44 rounded-2xl">
              <DropdownMenuItem onSelect={() => setEditList(true)}>
                <Pencil className="h-4 w-4" /> Editar lista
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => dup.mutate(undefined)}>
                <Copy className="h-4 w-4" /> Duplicar
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => archive.mutate(!list.archived_at)}>
                {list.archived_at ? (
                  <ArchiveRestore className="h-4 w-4" />
                ) : (
                  <Archive className="h-4 w-4" />
                )}
                {list.archived_at ? "Restaurar" : "Archivar"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setConfirm("list")} className="text-destructive">
                <Trash2 className="h-4 w-4" /> Eliminar lista
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {list.description && <p className="mt-2 whitespace-pre-wrap text-sm">{list.description}</p>}

        <div className="mt-4 flex items-center gap-4 rounded-2xl bg-secondary/30 p-3">
          <p className="font-display text-3xl font-bold tabular-nums" aria-hidden>
            {pct}%
          </p>
          <div className="min-w-0 flex-1">
            <ProgressBar value={pct} className="h-3" />
            <p className="mt-1.5 text-sm" aria-live="polite">
              <strong>{doneCount}</strong> de <strong>{items.length}</strong> completados ·{" "}
              <span className="text-muted-foreground">{items.length - doneCount} por hacer</span>
            </p>
          </div>
        </div>
        {list.trip && list.category === "viaje" && <TripChips trip={list.trip} />}
      </section>

      <QuickAdd
        listId={id}
        sections={allSections}
        onAdded={(section) => setOpenSections((prev) => new Set([...(prev ?? []), section]))}
      />

      <div className="my-4 space-y-2">
        <SegmentedTabs
          value={filter}
          onChange={setFilter}
          options={[
            { value: "todos", label: "Todos", count: items.length },
            { value: "pendientes", label: "Pendientes", count: items.length - doneCount },
            { value: "completados", label: "Completados", count: doneCount },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          {sections.length > 1 && filter === "todos" && !selecting && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                setOpenSections(
                  openSections && openSections.size >= sections.length
                    ? new Set()
                    : new Set(sections.map(([sec]) => sec)),
                )
              }
            >
              {openSections && openSections.size >= sections.length ? (
                <>
                  <ChevronsDownUp className="h-3.5 w-3.5" /> Contraer todo
                </>
              ) : (
                <>
                  <ChevronsUpDown className="h-3.5 w-3.5" /> Ver todo
                </>
              )}
            </Button>
          )}
          <div className="flex-1" />
          <Button
            size="sm"
            variant={selecting ? "primary" : "ghost"}
            onClick={() => {
              setSelecting(!selecting);
              setSelected(new Set());
            }}
          >
            <CheckSquare className="h-3.5 w-3.5" />{" "}
            {selecting ? "Cancelar selección" : "Seleccionar"}
          </Button>
          {selecting && (
            <Button
              size="sm"
              variant="danger"
              disabled={!selected.size}
              onClick={() => setConfirm("selected")}
            >
              <Trash2 className="h-3.5 w-3.5" /> Eliminar seleccionados ({selected.size})
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={!doneCount}
            onClick={() => setConfirm("completed")}
          >
            Limpiar completados
          </Button>
        </div>
        <p className="px-1 text-xs text-muted-foreground">
          Tocá el cuadrado para marcar lo que ya está listo. Tocá el texto para editarlo y agregar
          observaciones, fecha, recordatorio o audio.
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="La lista está vacía"
          text="Escribí o dictá el primer elemento en el cuadro de arriba."
        />
      ) : visible.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          {filter === "pendientes"
            ? "¡No quedan pendientes!"
            : "Todavía no completaste ningún elemento."}
        </p>
      ) : (
        <div className="space-y-4">
          {sections.map(([section, its]) => {
            const all = items.filter((i) => i.section === section);
            const secDone = all.filter((i) => i.done).length;
            // Al filtrar o seleccionar se ve todo; si no, cada categoría se abre y se cierra
            const isOpen = filter !== "todos" || selecting || Boolean(openSections?.has(section));
            const name = section || "Sin categoría";
            return (
              <section
                key={section || "_"}
                className="glass-strong overflow-hidden rounded-3xl"
                aria-label={name}
              >
                <button
                  type="button"
                  onClick={() => {
                    const next = new Set(openSections ?? []);
                    if (next.has(section)) next.delete(section);
                    else next.add(section);
                    setOpenSections(next);
                  }}
                  aria-expanded={isOpen}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-secondary/30"
                >
                  <ChevronDown
                    className={cn("h-4 w-4 shrink-0 transition-transform", !isOpen && "-rotate-90")}
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-base font-semibold">{name}</h2>
                    <ProgressBar value={progress(all.length, secDone)} className="mt-1.5 h-1.5" />
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
                      secDone === all.length ? "bg-success/20 text-success" : "bg-secondary/60",
                    )}
                  >
                    {secDone === all.length ? "✓ " : ""}
                    {secDone} de {all.length}
                  </span>
                </button>
                {isOpen && (
                  <ul className="divide-y divide-border/60 border-t border-border/60 px-3 sm:px-4">
                    {its.map((it) => (
                      <ItemRow
                        key={it.id}
                        item={it}
                        tz={tz}
                        audios={audios.filter((a) => a.list_item_id === it.id).length}
                        selecting={selecting}
                        selected={selected.has(it.id)}
                        onSelect={() => {
                          const next = new Set(selected);
                          if (next.has(it.id)) next.delete(it.id);
                          else next.add(it.id);
                          setSelected(next);
                        }}
                        onToggle={() => onToggle(it)}
                        onEdit={() => setEditing(it)}
                        onDelete={() => removeItems.mutate([it.id])}
                      />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}

      <div className="mt-4">
        <AudioNotes
          listId={id}
          audios={audios.filter((a) => !a.list_item_id)}
          title="Notas de audio de la lista"
        />
      </div>

      {editing && (
        <ItemForm
          key={editing.id}
          item={editing}
          tz={tz}
          sections={allSections}
          audios={audios.filter((a) => a.list_item_id === editing.id)}
          listId={id}
          onClose={() => setEditing(null)}
        />
      )}
      {editList && <ListForm open onOpenChange={setEditList} list={list} />}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(v) => !v && setConfirm(null)}
        title={
          confirm === "list"
            ? "¿Eliminar la lista completa?"
            : confirm === "selected"
              ? `¿Eliminar ${selected.size} elemento(s) seleccionado(s)?`
              : `¿Eliminar los ${doneCount} elementos completados?`
        }
        text={
          confirm === "list"
            ? "Se borran todos sus elementos, audios y recordatorios. Si solo querés guardarla, usá Archivar."
            : "No se puede deshacer."
        }
        loading={remove.isPending || removeItems.isPending || clear.isPending}
        onConfirm={() => {
          if (confirm === "list") remove.mutate(undefined);
          else if (confirm === "selected") removeItems.mutate([...selected]);
          else clear.mutate(undefined);
        }}
      />
    </div>
  );
}

function BackLink() {
  return (
    <Link
      to="/listas"
      search={{}}
      className="mb-3 inline-flex min-h-10 items-center gap-1 text-sm font-medium text-accent hover:underline"
    >
      <ArrowLeft className="h-4 w-4" /> Mis listas
    </Link>
  );
}

function TripChips({ trip }: { trip: TripOptions }) {
  const chips = [
    trip.destination && `📍 ${trip.destination}`,
    trip.days && `${trip.days} días`,
    trip.bags != null &&
      `${trip.bags} ${trip.bags === 1 ? "maleta" : "maletas"}${trip.bagType ? ` (${BAG_TYPES[trip.bagType]})` : ""}`,
    trip.carryOn && "Equipaje de mano",
    trip.clothes && `${trip.clothes} mudas`,
    trip.shoes && `${trip.shoes} pares de zapatos`,
  ].filter(Boolean) as string[];
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {chips.map((c) => (
        <span key={c} className="rounded-full bg-secondary/60 px-3 py-1 text-xs">
          {c}
        </span>
      ))}
    </div>
  );
}

function groupBySection(items: ListItem[]): [string, ListItem[]][] {
  const map = new Map<string, ListItem[]>();
  for (const it of items) {
    const arr = map.get(it.section) ?? [];
    arr.push(it);
    map.set(it.section, arr);
  }
  return [...map.entries()];
}

function ItemRow({
  item,
  tz,
  audios,
  selecting,
  selected,
  onSelect,
  onToggle,
  onEdit,
  onDelete,
}: {
  item: ListItem;
  tz: string;
  audios: number;
  selecting: boolean;
  selected: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const today = todayInTz(tz);
  const overdue = !item.done && item.due_date && item.due_date < today;
  return (
    <li className={cn("flex items-start gap-2 py-2.5", item.done && "opacity-70")}>
      {selecting && (
        <input
          type="checkbox"
          className="mt-3 h-5 w-5 accent-[var(--color-primary)]"
          checked={selected}
          onChange={onSelect}
          aria-label={`Seleccionar ${item.title}`}
        />
      )}
      <button
        type="button"
        role="checkbox"
        aria-checked={item.done}
        aria-label={`${item.done ? "Desmarcar" : "Marcar"} ${item.title}`}
        onClick={onToggle}
        className={cn(
          "mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl border-2 transition-colors",
          item.done
            ? "border-success bg-success text-white"
            : "border-primary/70 bg-background/40 hover:border-primary hover:bg-primary/10",
        )}
      >
        {item.done && <Check className="h-5 w-5" strokeWidth={3} />}
      </button>
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 py-1.5 text-left">
        <p
          className={cn(
            "break-words text-[15px] font-medium",
            item.done && "text-muted-foreground line-through",
          )}
        >
          {item.title}
        </p>
        {item.notes && (
          <p className="line-clamp-2 break-words text-xs text-muted-foreground">{item.notes}</p>
        )}
        {(item.due_date || item.remind_at || audios > 0) && (
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {item.due_date && (
              <span className={cn("inline-flex items-center gap-1", overdue && "text-destructive")}>
                <CalendarClock className="h-3 w-3" /> {formatDate(item.due_date)}
              </span>
            )}
            {item.remind_at && !item.done && (
              <span className="inline-flex items-center gap-1 text-accent">
                <Bell className="h-3 w-3" /> {formatInstant(item.remind_at, tz, "dd/MM HH:mm")}
              </span>
            )}
            {audios > 0 && (
              <span className="inline-flex items-center gap-1">
                <Volume2 className="h-3 w-3" /> {audios}
              </span>
            )}
          </p>
        )}
      </button>
      <Button
        size="icon"
        variant="ghost"
        className="text-muted-foreground"
        aria-label={`Editar ${item.title}`}
        onClick={onEdit}
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className="text-muted-foreground hover:text-destructive"
        aria-label={`Eliminar ${item.title}`}
        onClick={onDelete}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </li>
  );
}

// ───────────────────────── Agregar rápido (escribir o dictar) ─────────────────────────

const NEW_SECTION = "__nueva__";

function QuickAdd({
  listId,
  sections,
  onAdded,
}: {
  listId: string;
  sections: string[];
  onAdded?: (section: string) => void;
}) {
  const [text, setText] = useState("");
  const [section, setSection] = useState(sections[0] ?? "");
  const [newSection, setNewSection] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const dictation = useDictation((t, final) => {
    setText(t);
    if (final) inputRef.current?.focus();
  });
  useEffect(() => {
    if (dictation.error) toast.error(dictation.error);
  }, [dictation.error]);

  const add = useAction(
    (titles: string[]) =>
      addListItems({
        data: {
          listId,
          items: titles.map((title) => ({
            title,
            section: section === NEW_SECTION ? newSection : section,
          })),
        },
      }),
    {
      invalidate: [[...LISTS_KEY], [...listKey(listId)]],
      success: (r) => (r.length === 1 ? "Elemento agregado" : `${r.length} elementos agregados`),
      onSuccess: (r) => {
        setText("");
        if (r[0]) onAdded?.(r[0].section);
        if (section === NEW_SECTION && newSection.trim()) {
          setSection(newSection.trim());
          setNewSection("");
        }
        inputRef.current?.focus();
      },
    },
  );
  const submit = () => {
    const parts = splitDictation(text);
    if (parts.length) add.mutate(parts);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="card-premium mb-4 scroll-mt-24 rounded-3xl p-3 sm:p-4"
      aria-label="Agregar elementos"
      id="agregar-elemento"
    >
      <p className="mb-2 px-1 text-sm font-semibold">Agregar a la lista</p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => (dictation.listening ? dictation.stop() : dictation.start())}
          className={cn(
            "grid h-12 w-12 shrink-0 place-items-center rounded-2xl",
            dictation.listening
              ? "animate-pulse bg-destructive text-white"
              : "bg-secondary hover:bg-secondary/70",
          )}
          aria-label={dictation.listening ? "Detener dictado" : "Dictar por voz"}
          aria-pressed={dictation.listening}
        >
          {dictation.listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>
        <input
          ref={inputRef}
          className="field min-w-0 flex-1"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            dictation.listening ? "Escuchando… hablá ahora" : "Escribí o tocá el micrófono"
          }
          aria-label="Nuevo elemento"
          maxLength={2000}
        />
        <Button
          type="submit"
          size="icon"
          loading={add.isPending}
          disabled={!text.trim()}
          aria-label="Agregar"
        >
          <Plus className="h-5 w-5" />
        </Button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <label className="text-muted-foreground" htmlFor="qa-section">
          Categoría:
        </label>
        <select
          id="qa-section"
          className="field w-auto py-1.5 text-xs"
          value={section}
          onChange={(e) => setSection(e.target.value)}
        >
          <option value="">Sin categoría</option>
          {sections.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
          <option value={NEW_SECTION}>+ Nueva categoría…</option>
        </select>
        {section === NEW_SECTION && (
          <input
            className="field w-40 py-1.5 text-xs"
            value={newSection}
            onChange={(e) => setNewSection(e.target.value)}
            placeholder="Nombre de la categoría"
            aria-label="Nombre de la nueva categoría"
            maxLength={80}
          />
        )}
        {dictation.listening && <span className="text-destructive">● Escuchando</span>}
      </div>
      <p className="mt-2 px-1 text-xs text-muted-foreground">
        Para agregar varios de una vez, separalos con comas (o decí “coma” al dictar).
      </p>
    </form>
  );
}

// ───────────────────────── Editar elemento ─────────────────────────

function ItemForm({
  item,
  tz,
  sections,
  audios,
  listId,
  onClose,
}: {
  item: ListItem;
  tz: string;
  sections: string[];
  audios: ListAudio[];
  listId: string;
  onClose: () => void;
}) {
  const remind = item.remind_at ? partsInTz(new Date(item.remind_at), tz) : null;
  const [title, setTitle] = useState(item.title);
  const [section, setSection] = useState(item.section);
  const [notes, setNotes] = useState(item.notes ?? "");
  const [due, setDue] = useState(item.due_date ?? "");
  const [hasReminder, setHasReminder] = useState(Boolean(item.remind_at));
  const [rDate, setRDate] = useState(remind?.date ?? item.due_date ?? todayInTz(tz));
  const [rTime, setRTime] = useState(remind?.time.slice(0, 5) ?? "09:00");
  const dictation = useDictation((t) =>
    setNotes((prev) => (prev && !prev.endsWith(t) ? `${prev} ${t}` : t)),
  );
  useEffect(() => {
    if (dictation.error) toast.error(dictation.error);
  }, [dictation.error]);

  const save = useAction(
    async () => {
      const remindAt = hasReminder ? zonedToUtc(rDate, rTime, tz) : null;
      if (remindAt && remindAt.getTime() < Date.now() - 60_000 && !item.done) {
        throw new Error("La fecha del recordatorio ya pasó. Elegí una fecha y hora futura.");
      }
      return updateListItem({
        data: {
          id: item.id,
          title,
          section,
          notes: notes || null,
          due_date: due || null,
          remind_at: remindAt ? remindAt.toISOString() : null,
        },
      });
    },
    {
      invalidate: [[...LISTS_KEY], [...listKey(listId)], ["reminders"]],
      success: hasReminder ? "Guardado · te vamos a avisar" : "Elemento guardado",
      onSuccess: onClose,
    },
  );

  return (
    <Modal
      open
      onOpenChange={(v) => !v && onClose()}
      title="Editar elemento"
      footer={
        <Button type="submit" form="item-form" loading={save.isPending}>
          Guardar
        </Button>
      }
    >
      <form
        id="item-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Elemento">
          <input
            className="field"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={300}
            required
          />
        </Field>
        <Field label="Categoría">
          <input
            className="field"
            list="item-sections"
            value={section}
            onChange={(e) => setSection(e.target.value)}
            maxLength={80}
          />
          <datalist id="item-sections">
            {sections.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <Field label="Observaciones">
          <div className="flex gap-2">
            <textarea
              className="field min-h-20 flex-1"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={2000}
            />
            <button
              type="button"
              onClick={() => (dictation.listening ? dictation.stop() : dictation.start())}
              className={cn(
                "grid h-11 w-11 shrink-0 place-items-center rounded-2xl",
                dictation.listening ? "animate-pulse bg-destructive text-white" : "bg-secondary",
              )}
              aria-label={dictation.listening ? "Detener dictado" : "Dictar observaciones"}
            >
              <Mic className="h-4 w-4" />
            </button>
          </div>
        </Field>
        <Field label="Fecha límite (opcional)">
          <input
            className="field"
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </Field>
        <Toggle
          checked={hasReminder}
          onChange={setHasReminder}
          label="Recordatorio"
          description="Aviso con sonido y notificación. Al completar el elemento el aviso se quita; nunca se marca solo."
        />
        {hasReminder && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Día">
              <input
                className="field"
                type="date"
                value={rDate}
                onChange={(e) => setRDate(e.target.value)}
                required
              />
            </Field>
            <Field label="Hora">
              <input
                className="field"
                type="time"
                value={rTime}
                onChange={(e) => setRTime(e.target.value)}
                required
              />
            </Field>
          </div>
        )}
      </form>
      <div className="mt-4">
        <AudioNotes
          listId={listId}
          itemId={item.id}
          audios={audios}
          title="Notas de audio del elemento"
          compact
        />
      </div>
    </Modal>
  );
}

// ───────────────────────── Notas de audio ─────────────────────────

function AudioNotes({
  listId,
  itemId,
  audios,
  title,
  compact,
}: {
  listId: string;
  itemId?: string;
  audios: ListAudio[];
  title: string;
  compact?: boolean;
}) {
  const qc = useQueryClient();
  const [pending, setPending] = useState<{ blob: Blob; ms: number; url: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<string | null>(null);
  const supported = useMemo(
    () =>
      typeof window === "undefined" ||
      (typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia)),
    [],
  );
  const recorder = useVoiceRecorder((blob, ms) =>
    setPending({ blob, ms, url: URL.createObjectURL(blob) }),
  );
  useEffect(
    () => () => {
      if (pending) URL.revokeObjectURL(pending.url);
    },
    [pending],
  );

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: listKey(listId) }),
      qc.invalidateQueries({ queryKey: LISTS_KEY }),
    ]);
  const saveAudio = async () => {
    if (!pending) return;
    setSaving(true);
    try {
      await uploadFile({
        data: {
          kind: "audio",
          listId,
          listItemId: itemId,
          mime: pending.blob.type || "audio/webm",
          base64: await blobToBase64(pending.blob),
          durationMs: pending.ms,
        },
      });
      toast.success("Nota de audio guardada");
      setPending(null);
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const del = useAction((fid: string) => deleteFile({ data: { id: fid } }), {
    invalidate: [[...listKey(listId)], [...LISTS_KEY]],
    success: "Audio eliminado",
    onSuccess: () => setToDelete(null),
  });

  return (
    <section className={cn(!compact && "glass-strong rounded-3xl p-4")} aria-label={title}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold">{title}</h2>
        {!supported ? (
          <span className="text-xs text-muted-foreground">
            Este navegador no permite grabar audio.
          </span>
        ) : recorder.recording ? (
          <Button size="sm" variant="danger" onClick={recorder.stop}>
            <Square className="h-3.5 w-3.5" /> Detener · {formatDuration(recorder.elapsed)}
          </Button>
        ) : (
          !pending && (
            <Button size="sm" variant="outline" onClick={recorder.start}>
              <Mic className="h-3.5 w-3.5" /> Grabar audio
            </Button>
          )
        )}
      </div>
      {recorder.recording && (
        <p className="mb-2 flex items-center gap-2 text-sm text-destructive" role="status">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-destructive" /> Grabando…{" "}
          {formatDuration(recorder.elapsed)}
        </p>
      )}
      {pending && (
        <div className="mb-3 rounded-2xl border border-accent/40 bg-accent/10 p-3">
          <p className="mb-2 text-xs font-semibold">Escuchá la grabación antes de guardarla</p>
          <audio
            controls
            src={pending.url}
            className="h-10 w-full"
            aria-label="Grabación sin guardar"
          />
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={saveAudio} loading={saving}>
              Guardar audio
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPending(null)} disabled={saving}>
              Descartar
            </Button>
          </div>
        </div>
      )}
      {audios.length === 0 && !pending && !recorder.recording ? (
        <p className="text-xs text-muted-foreground">Sin notas de audio.</p>
      ) : (
        <ul className="space-y-2">
          {audios.map((a) => (
            <li key={a.id} className="flex items-center gap-2">
              <audio
                controls
                preload="none"
                src={fileUrl(a.id)!}
                className="h-10 min-w-0 flex-1"
                aria-label="Nota de audio"
              />
              <span className="text-xs text-muted-foreground">{formatDuration(a.duration_ms)}</span>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Eliminar audio"
                onClick={() => setToDelete(a.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={Boolean(toDelete)}
        onOpenChange={(v) => !v && setToDelete(null)}
        title="¿Eliminar esta nota de audio?"
        text="No se puede deshacer."
        loading={del.isPending}
        onConfirm={() => toDelete && del.mutate(toDelete)}
      />
    </section>
  );
}
