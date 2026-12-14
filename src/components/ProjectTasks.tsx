import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CalendarClock,
  Check,
  ChevronDown,
  Copy,
  Flag,
  MoreHorizontal,
  Pencil,
  Plus,
  Repeat,
  Bell,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import {
  deleteTask,
  duplicateTask,
  saveTask,
  setTaskStatus,
  toggleSubtask,
  type Task,
  type TaskStatus,
} from "@/functions/tasks";
import { qk, useAction, useMe } from "@/lib/api";
import { formatTime, relativeDay, todayInTz, localTz } from "@/lib/dates";
import { RECURRENCE_LABEL, type Recurrence } from "@/lib/recurrence";
import { cn } from "@/lib/utils";
import {
  AlertSelect,
  Button,
  CategorySelect,
  ConfirmDialog,
  Field,
  Modal,
  RecurrenceFields,
  ShareBadge,
  ShareControl,
  type RecurrenceValue,
  type ShareValue,
} from "@/components/app/kit";

/** Tareas: fila, editor y panel del dashboard. */

export const STATUS_LABEL: Record<TaskStatus, string> = {
  pendiente: "Pendiente",
  en_progreso: "En progreso",
  completada: "Completada",
  aplazada: "Aplazada",
  cancelada: "Cancelada",
};

const PRIORITY_STYLE: Record<string, string> = {
  alta: "text-destructive",
  media: "text-warning",
  baja: "text-success",
};

const TASK_KEYS = [qk.tasks, qk.tasksRange, qk.reminders, qk.due];

export function TaskRow({
  task,
  onEdit,
  compact,
}: {
  task: Task;
  onEdit: (t: Task) => void;
  compact?: boolean;
}) {
  const { data: me } = useMe();
  const today = todayInTz(me?.prefs.timezone ?? localTz());
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const canEdit = task.is_owner || task.my_permission === "edit";
  const done = task.status === "completada";
  const overdue = !done && task.status !== "cancelada" && task.due_date && task.due_date < today;

  const status = useAction((s: TaskStatus) => setTaskStatus({ data: { id: task.id, status: s } }), {
    invalidate: TASK_KEYS,
    success: (r, s) =>
      s === "completada"
        ? r.nextId
          ? "¡Completada! Se programó la próxima repetición."
          : "¡Tarea completada!"
        : null,
  });
  const sub = useAction(
    (v: { subtaskId: string; done: boolean }) => toggleSubtask({ data: { taskId: task.id, ...v } }),
    {
      invalidate: TASK_KEYS,
    },
  );
  const dup = useAction(() => duplicateTask({ data: { id: task.id } }), {
    invalidate: TASK_KEYS,
    success: "Tarea duplicada",
  });
  const del = useAction(() => deleteTask({ data: { id: task.id } }), {
    invalidate: TASK_KEYS,
    success: "Tarea eliminada",
    onSuccess: () => setConfirm(false),
  });

  const subDone = task.subtasks.filter((s) => s.done).length;

  return (
    <li
      className={cn(
        "glass rounded-2xl p-4 transition-opacity",
        (done || task.status === "cancelada") && "opacity-60",
      )}
    >
      <div className="flex items-start gap-3">
        <button
          onClick={() => canEdit && status.mutate(done ? "pendiente" : "completada")}
          disabled={!canEdit || status.isPending}
          aria-label={done ? `Marcar ${task.title} como pendiente` : `Completar ${task.title}`}
          className={cn(
            "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-border transition-colors",
            done ? "gradient-primary" : "bg-secondary/50 hover:bg-secondary",
          )}
        >
          {done && <Check className="h-4 w-4 text-primary-foreground" />}
        </button>

        <button className="min-w-0 flex-1 text-left" onClick={() => onEdit(task)}>
          <p className={cn("font-medium", done && "line-through")}>{task.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {task.due_date && (
              <span
                className={cn(
                  "flex items-center gap-1",
                  overdue && "font-semibold text-destructive",
                )}
              >
                <CalendarClock className="h-3.5 w-3.5" />
                {overdue ? "Vencida · " : ""}
                {relativeDay(task.due_date, today)}
                {task.due_time ? ` ${formatTime(task.due_time)}` : ""}
              </span>
            )}
            <span className={cn("flex items-center gap-1", PRIORITY_STYLE[task.priority])}>
              <Flag className="h-3.5 w-3.5" /> {task.priority}
            </span>
            {task.status !== "pendiente" && task.status !== "completada" && (
              <span className="rounded-full bg-secondary px-2 py-0.5">
                {STATUS_LABEL[task.status]}
              </span>
            )}
            {task.category_name && (
              <span className="flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: task.category_color ?? undefined }}
                />
                {task.category_name}
              </span>
            )}
            {task.recurrence !== "none" && (
              <span
                className="flex items-center gap-1"
                title={RECURRENCE_LABEL[task.recurrence as Recurrence]}
              >
                <Repeat className="h-3.5 w-3.5" />
              </span>
            )}
            {task.reminder_minutes !== null && (
              <Bell className="h-3.5 w-3.5" aria-label="Con recordatorio" />
            )}
            {task.subtasks.length > 0 && (
              <span>
                {subDone}/{task.subtasks.length} subtareas
              </span>
            )}
            {!compact &&
              task.tags.map((t) => (
                <span key={t} className="flex items-center gap-0.5 text-accent">
                  <Tag className="h-3 w-3" />
                  {t}
                </span>
              ))}
            <ShareBadge item={task} />
          </div>
        </button>

        {!compact && task.subtasks.length > 0 && (
          <button
            onClick={() => setExpanded((e) => !e)}
            className="grid h-9 w-9 place-items-center rounded-xl text-muted-foreground hover:bg-secondary"
            aria-label="Ver subtareas"
            aria-expanded={expanded}
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", expanded && "rotate-180")} />
          </button>
        )}

        <div className="relative">
          <button
            onClick={() => setMenu((m) => !m)}
            className="grid h-9 w-9 place-items-center rounded-xl text-muted-foreground hover:bg-secondary"
            aria-label="Más acciones"
            aria-expanded={menu}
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
                style={{ background: "var(--color-popover)", borderColor: "var(--color-border)" }}
              >
                <MenuItem
                  icon={Pencil}
                  label="Editar"
                  onClick={() => (setMenu(false), onEdit(task))}
                />
                {canEdit &&
                  (["pendiente", "en_progreso", "aplazada", "cancelada"] as TaskStatus[])
                    .filter((s) => s !== task.status)
                    .map((s) => (
                      <MenuItem
                        key={s}
                        icon={Flag}
                        label={`Marcar ${STATUS_LABEL[s].toLowerCase()}`}
                        onClick={() => (setMenu(false), status.mutate(s))}
                      />
                    ))}
                <MenuItem
                  icon={Copy}
                  label="Duplicar"
                  onClick={() => (setMenu(false), dup.mutate(undefined))}
                />
                {task.is_owner && (
                  <MenuItem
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
      </div>

      {expanded && (
        <ul className="ml-10 mt-3 space-y-1.5">
          {task.subtasks.map((s) => (
            <li key={s.id} className="flex items-center gap-2 text-sm">
              <button
                disabled={!canEdit}
                onClick={() => sub.mutate({ subtaskId: s.id, done: !s.done })}
                className={cn(
                  "grid h-5 w-5 place-items-center rounded-md border border-border",
                  s.done ? "gradient-primary" : "bg-secondary/50",
                )}
                aria-label={s.done ? `Desmarcar ${s.title}` : `Marcar ${s.title}`}
              >
                {s.done && <Check className="h-3 w-3 text-primary-foreground" />}
              </button>
              <span className={cn(s.done && "text-muted-foreground line-through")}>{s.title}</span>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Eliminar esta tarea?"
        text={`Se eliminará “${task.title}” con sus subtareas y recordatorios.`}
        onConfirm={() => del.mutate(undefined)}
        loading={del.isPending}
      />
    </li>
  );
}

function MenuItem({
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
  id?: string;
  title: string;
  description: string;
  notes: string;
  category_id: string | null;
  priority: "alta" | "media" | "baja";
  status: TaskStatus;
  due_date: string;
  due_time: string;
  reminder_minutes: number | null;
  tags: string;
  subtasks: { id?: string; title: string; done: boolean }[];
  share: ShareValue;
} & RecurrenceValue;

function draftFrom(task: Task | null, defaults: { date?: string; share: boolean }): Draft {
  return {
    id: task?.id,
    title: task?.title ?? "",
    description: task?.description ?? "",
    notes: task?.notes ?? "",
    category_id: task?.category_id ?? null,
    priority: task?.priority ?? "media",
    status: task?.status ?? "pendiente",
    due_date: task?.due_date ?? defaults.date ?? "",
    due_time: task?.due_time ?? "",
    reminder_minutes: task?.reminder_minutes ?? null,
    tags: task?.tags.join(", ") ?? "",
    subtasks: task?.subtasks.map((s) => ({ id: s.id, title: s.title, done: s.done })) ?? [],
    recurrence: (task?.recurrence as Recurrence) ?? "none",
    recurrence_interval: task?.recurrence_interval ?? 1,
    recurrence_days: task?.recurrence_days ?? [],
    share: {
      enabled: task ? Boolean(task.shared_out) : defaults.share,
      permission: (task?.shared_out as "view" | "edit") ?? "edit",
      userIds: task?.shared_with ?? undefined,
    },
  };
}

/** Editor de tareas (crear / editar). */
export function TaskEditor({
  open,
  onOpenChange,
  task,
  defaultDate,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  task: Task | null;
  defaultDate?: string;
}) {
  const { data: me } = useMe();
  const [d, setD] = useState<Draft>(() => draftFrom(task, { date: defaultDate, share: false }));
  const [newSub, setNewSub] = useState("");
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (open) {
      setD(draftFrom(task, { date: defaultDate, share: me?.prefs.share_by_default ?? false }));
      setTouched(false);
      setNewSub("");
    }
  }, [open, task, defaultDate, me?.prefs.share_by_default]);

  const readOnly = Boolean(task && !task.is_owner && task.my_permission !== "edit");
  const isOwner = !task || task.is_owner;

  const save = useAction(
    () =>
      saveTask({
        data: {
          id: d.id,
          expected_updated_at: task?.updated_at ?? null,
          title: d.title,
          description: d.description || null,
          notes: d.notes || null,
          category_id: d.category_id,
          priority: d.priority,
          status: d.status,
          due_date: d.due_date || null,
          due_time: d.due_time || null,
          recurrence: d.due_date ? d.recurrence : "none",
          recurrence_interval: d.recurrence_interval,
          recurrence_days: d.recurrence_days,
          reminder_minutes: d.due_date ? d.reminder_minutes : null,
          tags: d.tags
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
          subtasks: d.subtasks,
          share: isOwner ? d.share : undefined,
        },
      }),
    {
      invalidate: TASK_KEYS,
      success: d.id ? "Tarea actualizada" : "Tarea creada",
      onSuccess: () => onOpenChange(false),
    },
  );

  const submit = () => {
    setTouched(true);
    if (!d.title.trim()) return;
    save.mutate(undefined);
  };

  const addSub = () => {
    if (!newSub.trim()) return;
    setD({ ...d, subtasks: [...d.subtasks, { title: newSub.trim(), done: false }] });
    setNewSub("");
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={task ? (readOnly ? "Tarea compartida" : "Editar tarea") : "Nueva tarea"}
      description={
        task && !task.is_owner
          ? `Compartida por ${task.owner_name}${readOnly ? " (solo lectura)" : ""}`
          : undefined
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
            <Button onClick={submit} loading={save.isPending}>
              Guardar
            </Button>
          </>
        )
      }
    >
      <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Título"
          className="sm:col-span-2"
          error={touched && !d.title.trim() ? "El título es obligatorio" : null}
        >
          <input
            className="field"
            value={d.title}
            onChange={(e) => setD({ ...d, title: e.target.value })}
            placeholder="¿Qué hay que hacer?"
            autoFocus
          />
        </Field>
        <Field label="Descripción" className="sm:col-span-2">
          <textarea
            className="field min-h-20"
            value={d.description}
            onChange={(e) => setD({ ...d, description: e.target.value })}
            placeholder="Detalles (opcional)"
          />
        </Field>
        <Field label="Fecha de vencimiento">
          <input
            type="date"
            className="field"
            value={d.due_date}
            onChange={(e) => setD({ ...d, due_date: e.target.value })}
          />
        </Field>
        <Field label="Hora">
          <input
            type="time"
            className="field"
            value={d.due_time}
            onChange={(e) => setD({ ...d, due_time: e.target.value })}
            disabled={!d.due_date}
          />
        </Field>
        <Field label="Prioridad">
          <select
            className="field"
            value={d.priority}
            onChange={(e) => setD({ ...d, priority: e.target.value as Draft["priority"] })}
          >
            <option value="alta">Alta</option>
            <option value="media">Media</option>
            <option value="baja">Baja</option>
          </select>
        </Field>
        <Field label="Estado">
          <select
            className="field"
            value={d.status}
            onChange={(e) => setD({ ...d, status: e.target.value as TaskStatus })}
          >
            {(Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Categoría"
          hint={
            isOwner ? (
              <Link
                to="/configuracion"
                search={{ tab: "categorias" } as never}
                className="text-accent"
              >
                Administrar categorías
              </Link>
            ) : undefined
          }
        >
          <CategorySelect
            value={d.category_id}
            onChange={(v) => setD({ ...d, category_id: v })}
            disabled={!isOwner}
          />
        </Field>
        <Field
          label="Recordatorio"
          hint={
            !d.due_date
              ? "Requiere fecha de vencimiento"
              : d.due_time
                ? undefined
                : "Sin hora se toma las 09:00"
          }
        >
          <AlertSelect
            value={d.due_date ? d.reminder_minutes : null}
            onChange={(v) => setD({ ...d, reminder_minutes: v })}
          />
        </Field>
        <Field
          label="Repetición"
          className="sm:col-span-2"
          hint={
            !d.due_date
              ? "Requiere fecha de vencimiento"
              : "Al completarla se crea la próxima automáticamente"
          }
        >
          {d.due_date ? (
            <RecurrenceFields value={d} onChange={(v) => setD({ ...d, ...v })} />
          ) : (
            <select className="field" disabled>
              <option>No se repite</option>
            </select>
          )}
        </Field>
        <Field label="Etiquetas" className="sm:col-span-2" hint="Separadas por coma">
          <input
            className="field"
            value={d.tags}
            onChange={(e) => setD({ ...d, tags: e.target.value })}
            placeholder="casa, trámites"
          />
        </Field>

        <div className="sm:col-span-2">
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Subtareas
          </span>
          <ul className="space-y-1.5">
            {d.subtasks.map((s, i) => (
              <li key={s.id ?? `n${i}`} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={s.done}
                  onChange={(e) =>
                    setD({
                      ...d,
                      subtasks: d.subtasks.map((x, j) =>
                        j === i ? { ...x, done: e.target.checked } : x,
                      ),
                    })
                  }
                  className="h-5 w-5 accent-[var(--color-primary)]"
                  aria-label={`Completar ${s.title}`}
                />
                <input
                  className="field py-2"
                  value={s.title}
                  onChange={(e) =>
                    setD({
                      ...d,
                      subtasks: d.subtasks.map((x, j) =>
                        j === i ? { ...x, title: e.target.value } : x,
                      ),
                    })
                  }
                  aria-label="Subtarea"
                />
                <button
                  type="button"
                  onClick={() => setD({ ...d, subtasks: d.subtasks.filter((_, j) => j !== i) })}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-muted-foreground hover:text-destructive"
                  aria-label="Quitar subtarea"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <input
              className="field py-2"
              value={newSub}
              onChange={(e) => setNewSub(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addSub())}
              placeholder="Agregar subtarea"
              aria-label="Nueva subtarea"
            />
            <Button variant="outline" size="icon" onClick={addSub} aria-label="Agregar subtarea">
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <Field label="Notas" className="sm:col-span-2">
          <textarea
            className="field min-h-20"
            value={d.notes}
            onChange={(e) => setD({ ...d, notes: e.target.value })}
            placeholder="Notas internas de la tarea"
          />
        </Field>

        {isOwner && (
          <div className="sm:col-span-2">
            <ShareControl value={d.share} onChange={(share) => setD({ ...d, share })} />
          </div>
        )}
      </fieldset>
    </Modal>
  );
}

/** Panel del dashboard: tareas vencidas y de hoy. */
export function ProjectTasks({
  overdue,
  today,
  completedToday,
}: {
  overdue: Task[];
  today: Task[];
  completedToday: Task[];
}) {
  const [editing, setEditing] = useState<Task | null>(null);
  const [open, setOpen] = useState(false);
  const list = [...overdue, ...today];
  const edit = (t: Task | null) => {
    setEditing(t);
    setOpen(true);
  };
  return (
    <section className="glass-strong rounded-3xl p-6">
      <header className="mb-5 flex items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-semibold">Tareas de hoy</h3>
          <p className="text-sm text-muted-foreground">
            {today.length} para hoy{overdue.length ? ` · ${overdue.length} vencida(s)` : ""} ·{" "}
            {completedToday.length} completada(s)
          </p>
        </div>
        <Button size="sm" onClick={() => edit(null)}>
          <Plus className="h-4 w-4" /> Tarea
        </Button>
      </header>
      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          {completedToday.length ? "¡Terminaste todo lo de hoy!" : "No tenés tareas para hoy."}{" "}
          <Link to="/tareas" className="text-accent hover:underline">
            Ver todas
          </Link>
        </p>
      ) : (
        <ul className="space-y-3">
          {list.slice(0, 8).map((t) => (
            <TaskRow key={t.id} task={t} onEdit={edit} compact />
          ))}
        </ul>
      )}
      {list.length > 8 && (
        <Link to="/tareas" className="mt-3 block text-center text-sm text-accent hover:underline">
          Ver las {list.length} tareas
        </Link>
      )}
      <TaskEditor open={open} onOpenChange={setOpen} task={editing} />
    </section>
  );
}
