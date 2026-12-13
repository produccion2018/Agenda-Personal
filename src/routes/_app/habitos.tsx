import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Heart, Pill, Plus } from "lucide-react";
import { listHabits, type HabitWithStats } from "@/functions/habits";
import { qk, SYNC_MS } from "@/lib/api";
import { addDays } from "@/lib/dates";
import { isScheduled, slotsOf } from "@/lib/habits";
import { HabitCard, HabitEditor } from "@/components/HabitTracker";
import {
  Button,
  EmptyState,
  ErrorState,
  PageHeader,
  Panel,
  ProgressBar,
  SegmentedTabs,
  Spinner,
} from "@/components/app/kit";

export const Route = createFileRoute("/_app/habitos")({
  head: () => ({ meta: [{ title: "Hábitos y salud — Mi Agenda" }] }),
  component: HabitsPage,
});

function HabitsPage() {
  const [tab, setTab] = useState<"activos" | "medicamentos" | "archivados">("activos");
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [...qk.habits, "all"],
    queryFn: () => listHabits({ data: { includeArchived: true } }),
    refetchInterval: SYNC_MS,
  });
  const [editing, setEditing] = useState<HabitWithStats | null>(null);
  const [open, setOpen] = useState(false);
  const [medication, setMedication] = useState(false);

  const habits = data?.habits ?? [];
  const active = habits.filter((h) => !h.archived);
  const list =
    tab === "archivados"
      ? habits.filter((h) => h.archived)
      : tab === "medicamentos"
        ? active.filter((h) => h.is_medication)
        : active;

  // Estadísticas de los últimos 14 días (todas las metas diarias)
  const today = data?.today ?? "";
  const days = today ? Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)) : [];
  const daily = days.map((d) => {
    let expected = 0;
    let done = 0;
    for (const h of active) {
      if (h.frequency === "weekly" || d < h.created_at.slice(0, 10) || !isScheduled(h, d)) continue;
      const slots = slotsOf(h).length;
      expected += slots;
      done += Math.min(
        slots,
        h.completions.filter((c) => c.day === d && c.status === "done").length,
      );
    }
    return { d, pct: expected ? Math.round((done / expected) * 100) : null };
  });
  const avg = active.length
    ? Math.round(active.reduce((n, h) => n + h.stats.rate30, 0) / active.length)
    : 0;
  const best = [...active].sort((a, b) => b.stats.streak - a.stats.streak)[0];

  const edit = (h: HabitWithStats | null, med = false) => {
    setEditing(h);
    setMedication(med);
    setOpen(true);
  };

  return (
    <>
      <PageHeader
        icon={Heart}
        title="Hábitos y salud"
        subtitle="Rutinas, rachas y registro de medicamentos"
        actions={
          <>
            <Button variant="outline" onClick={() => edit(null, true)}>
              <Pill className="h-4 w-4" /> Medicamento
            </Button>
            <Button onClick={() => edit(null)}>
              <Plus className="h-4 w-4" /> Hábito
            </Button>
          </>
        }
      />

      {isLoading ? (
        <Spinner />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
          <div className="space-y-4">
            <SegmentedTabs
              value={tab}
              onChange={setTab}
              options={[
                { value: "activos", label: "Activos", count: active.length },
                {
                  value: "medicamentos",
                  label: "Medicamentos",
                  count: active.filter((h) => h.is_medication).length,
                },
                { value: "archivados", label: "Archivados", count: habits.length - active.length },
              ]}
            />
            {list.length === 0 ? (
              <EmptyState
                icon={tab === "medicamentos" ? Pill : Heart}
                title={
                  tab === "archivados" ? "No hay hábitos archivados" : "Todavía no hay nada acá"
                }
                text="Creá hábitos como tomar agua, leer o hacer ejercicio. Para medicamentos podés registrar cada toma."
                action={
                  tab !== "archivados" ? (
                    <Button size="sm" onClick={() => edit(null, tab === "medicamentos")}>
                      <Plus className="h-4 w-4" /> Crear
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <ul className="space-y-3">
                {list.map((h) => (
                  <HabitCard key={h.id} habit={h} onEdit={(x) => edit(x)} />
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-6">
            <Panel title="Estadísticas" subtitle="Calculadas con tu registro real">
              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="glass rounded-2xl p-3">
                  <p className="font-display text-2xl font-bold text-gradient">{avg}%</p>
                  <p className="text-xs text-muted-foreground">Cumplimiento promedio (30 días)</p>
                </div>
                <div className="glass rounded-2xl p-3">
                  <p className="font-display text-2xl font-bold text-gradient">
                    {best?.stats.streak ?? 0}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Mejor racha actual{best ? ` (${best.name})` : ""}
                  </p>
                </div>
              </div>
              <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Últimos 14 días
              </p>
              <div className="mt-2 flex h-28 items-end gap-1" aria-label="Cumplimiento diario">
                {daily.map(({ d, pct }) => (
                  <div
                    key={d}
                    className="flex flex-1 flex-col items-center gap-1"
                    title={`${d}: ${pct ?? "-"}%`}
                  >
                    <div className="flex h-24 w-full items-end rounded-md bg-secondary/40">
                      <div
                        className="gradient-primary w-full rounded-md"
                        style={{ height: `${pct ?? 0}%` }}
                      />
                    </div>
                    <span className="text-[9px] text-muted-foreground">{Number(d.slice(8))}</span>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel title="Progreso por hábito">
              {active.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin datos todavía.</p>
              ) : (
                <ul className="space-y-3">
                  {active.map((h) => (
                    <li key={h.id}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span>
                          {h.icon} {h.name}
                        </span>
                        <span className="text-muted-foreground">{h.stats.rate30}%</span>
                      </div>
                      <ProgressBar value={h.stats.rate30} />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}

      <HabitEditor open={open} onOpenChange={setOpen} habit={editing} medication={medication} />
    </>
  );
}
