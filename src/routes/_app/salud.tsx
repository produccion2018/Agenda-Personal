import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Activity, Download, HeartPulse, Pencil, Plus, ShieldAlert, Trash2 } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  deleteMeasurement,
  listMeasurements,
  saveMeasurement,
  type HealthKind,
  type Measurement,
} from "@/functions/health";
import { qk, useAction, useMe } from "@/lib/api";
import { formatInstant, partsInTz, todayInTz, zonedToUtc, localTz } from "@/lib/dates";
import { average, classify, formatValue, KIND_INFO, toCsv, type Level } from "@/lib/health";
import { cn } from "@/lib/utils";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Fab,
  Field,
  Modal,
  PageHeader,
  Panel,
  SegmentedTabs,
  Spinner,
} from "@/components/app/kit";

export const Route = createFileRoute("/_app/salud")({
  head: () => ({ meta: [{ title: "Salud — Mi Agenda" }] }),
  component: HealthPage,
});

const KINDS: HealthKind[] = ["presion", "glucosa", "peso", "saturacion", "temperatura", "pulso"];

const LEVEL_CLASS: Record<Level, string> = {
  ok: "bg-success/15 text-success",
  info: "bg-secondary text-foreground",
  warn: "bg-warning/20 text-foreground",
  alert: "bg-destructive/15 text-destructive",
  urgent: "bg-destructive text-destructive-foreground",
};

function HealthPage() {
  const { data: me } = useMe();
  const tz = me?.prefs.timezone ?? localTz();
  const [kind, setKind] = useState<HealthKind>("presion");
  const [days, setDays] = useState<"30" | "90" | "365">("30");
  const [editing, setEditing] = useState<Measurement | null>(null);
  const [open, setOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Measurement | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["health", kind, days],
    queryFn: () => listMeasurements({ data: { kind, days: Number(days) } }),
  });
  const remove = useAction((id: string) => deleteMeasurement({ data: { id } }), {
    invalidate: [["health"]],
    success: "Medición eliminada",
    onSuccess: () => setToDelete(null),
  });

  const info = KIND_INFO[kind];
  const rows = useMemo(() => data ?? [], [data]);
  const last = rows[0];
  const lastClass = last ? classify(last) : null;
  const chart = useMemo(
    () =>
      [...rows].reverse().map((m) => ({
        when: formatInstant(m.measured_at, tz, "dd/MM"),
        v1: m.value1,
        v2: m.value2,
      })),
    [rows, tz],
  );
  const avg1 = average(rows.map((r) => r.value1));
  const avg2 = average(rows.flatMap((r) => (r.value2 != null ? [r.value2] : [])));

  const exportCsv = () => {
    const csv = toCsv(rows, (iso) => formatInstant(iso, tz, me?.prefs.date_format));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `mi-agenda-${kind}-${todayInTz(tz)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <PageHeader
        icon={HeartPulse}
        title="Salud"
        subtitle="Registrá presión, glucosa, peso y más. Tus mediciones son privadas: nadie más las ve."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
            className="hidden sm:inline-flex"
          >
            <Plus className="h-4 w-4" /> Nueva medición
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Tipo de medición">
        {KINDS.map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              "min-h-10 rounded-2xl border border-border px-4 text-sm font-medium transition-colors",
              kind === k
                ? "gradient-primary text-primary-foreground"
                : "bg-secondary/40 hover:bg-secondary",
            )}
          >
            {KIND_INFO[k].short}
          </button>
        ))}
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <Spinner />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title="Última medición" icon={Activity} className="lg:col-span-1">
            {last ? (
              <div className="space-y-3">
                <p className="font-display text-3xl font-bold">{formatValue(last)}</p>
                <p className="text-sm text-muted-foreground">
                  {formatInstant(last.measured_at, tz, me?.prefs.date_format)}
                  {last.context ? ` · ${last.context}` : ""}
                </p>
                {lastClass && (
                  <span
                    className={cn(
                      "inline-flex rounded-full px-3 py-1 text-xs font-semibold",
                      LEVEL_CLASS[lastClass.level],
                    )}
                  >
                    {lastClass.label}
                  </span>
                )}
                {lastClass?.advice && (
                  <p role="alert" className="flex gap-2 rounded-2xl bg-destructive/10 p-3 text-sm">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                    {lastClass.advice}
                  </p>
                )}
                {avg1 != null && rows.length > 1 && (
                  <p className="text-sm">
                    Promedio ({rows.length} mediciones):{" "}
                    <strong>
                      {avg1}
                      {kind === "presion" && avg2 != null ? `/${avg2}` : ""} {info.unit}
                    </strong>
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Todavía no registraste {info.label.toLowerCase()}.
              </p>
            )}
          </Panel>

          <Panel
            title="Evolución"
            className="lg:col-span-2"
            actions={
              <SegmentedTabs
                value={days}
                onChange={setDays}
                options={[
                  { value: "30", label: "30 días" },
                  { value: "90", label: "90 días" },
                  { value: "365", label: "1 año" },
                ]}
              />
            }
          >
            {chart.length < 2 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                Con dos o más mediciones vas a ver el gráfico.
              </p>
            ) : (
              <div className="h-64 w-full" aria-label={`Gráfico de ${info.label}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chart} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                    <XAxis
                      dataKey="when"
                      tick={{ fontSize: 11 }}
                      stroke="var(--color-muted-foreground)"
                    />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      stroke="var(--color-muted-foreground)"
                      domain={["auto", "auto"]}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "var(--color-popover)",
                        border: "1px solid var(--color-border)",
                        borderRadius: 12,
                      }}
                    />
                    {kind === "presion" && (
                      <ReferenceLine y={130} stroke="var(--color-warning)" strokeDasharray="4 4" />
                    )}
                    {kind === "presion" && (
                      <ReferenceLine y={80} stroke="var(--color-warning)" strokeDasharray="4 4" />
                    )}
                    <Line
                      type="monotone"
                      dataKey="v1"
                      name={kind === "presion" ? "Máxima" : info.short}
                      stroke="var(--color-primary)"
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                    />
                    {kind === "presion" && (
                      <Line
                        type="monotone"
                        dataKey="v2"
                        name="Mínima"
                        stroke="var(--color-accent)"
                        strokeWidth={2.5}
                        dot={{ r: 3 }}
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>

          <Panel
            title="Historial"
            className="lg:col-span-3"
            actions={
              rows.length > 0 && (
                <Button size="sm" variant="outline" onClick={exportCsv}>
                  <Download className="h-3.5 w-3.5" /> Exportar CSV
                </Button>
              )
            }
          >
            {rows.length === 0 ? (
              <EmptyState
                icon={HeartPulse}
                title="Sin mediciones en este período"
                text="Tocá “Nueva medición” para cargar la primera."
              />
            ) : (
              <ul className="divide-y divide-border">
                {rows.map((m) => {
                  const c = classify(m);
                  return (
                    <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{formatValue(m)}</p>
                        <p className="break-words text-xs text-muted-foreground">
                          {formatInstant(m.measured_at, tz, me?.prefs.date_format)}
                          {m.context ? ` · ${m.context}` : ""}
                          {m.notes ? ` · ${m.notes}` : ""}
                        </p>
                      </div>
                      {c && (
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-1 text-xs font-semibold",
                            LEVEL_CLASS[c.level],
                          )}
                        >
                          {c.label}
                        </span>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Editar medición"
                        onClick={() => {
                          setEditing(m);
                          setOpen(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Eliminar medición"
                        onClick={() => setToDelete(m)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <p className="text-xs text-muted-foreground lg:col-span-3">
            Las referencias son orientativas (presión: guía AHA/ACC 2025; glucosa: ADA) y no
            reemplazan el consejo de tu médico. La app no modifica indicaciones ni sugiere cambios
            de medicación. Para tomar medicamentos a horario usá Hábitos y salud.
          </p>
        </div>
      )}

      <Fab
        label="Nueva medición"
        onClick={() => {
          setEditing(null);
          setOpen(true);
        }}
      />
      {open && (
        <MeasurementForm
          key={editing?.id ?? kind}
          open={open}
          onOpenChange={setOpen}
          initialKind={kind}
          measurement={editing}
          tz={tz}
        />
      )}
      <ConfirmDialog
        open={Boolean(toDelete)}
        onOpenChange={(v) => !v && setToDelete(null)}
        title="¿Eliminar esta medición?"
        text="No se puede deshacer."
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
        loading={remove.isPending}
      />
    </>
  );
}

function MeasurementForm({
  open,
  onOpenChange,
  initialKind,
  measurement,
  tz,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initialKind: HealthKind;
  measurement: Measurement | null;
  tz: string;
}) {
  const now = partsInTz(measurement ? new Date(measurement.measured_at) : new Date(), tz);
  const [kind, setKind] = useState<HealthKind>(measurement?.kind ?? initialKind);
  const [v1, setV1] = useState(measurement ? String(measurement.value1) : "");
  const [v2, setV2] = useState(measurement?.value2 != null ? String(measurement.value2) : "");
  const [v3, setV3] = useState(measurement?.value3 != null ? String(measurement.value3) : "");
  const [context, setContext] = useState(measurement?.context ?? "");
  const [notes, setNotes] = useState(measurement?.notes ?? "");
  const [date, setDate] = useState(now.date);
  const [time, setTime] = useState(now.time.slice(0, 5));
  const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));
  const info = KIND_INFO[kind];

  const save = useAction(
    () =>
      saveMeasurement({
        data: {
          id: measurement?.id,
          kind,
          value1: num(v1) ?? NaN,
          value2: kind === "presion" ? num(v2) : null,
          value3: kind === "presion" ? num(v3) : null,
          context: context || null,
          notes: notes || null,
          measured_at: zonedToUtc(date, time, tz).toISOString(),
        },
      }),
    {
      invalidate: [["health"]],
      success: (m) => {
        const c = classify(m);
        return c ? `Guardado · ${c.label}` : "Medición guardada";
      },
      onSuccess: () => onOpenChange(false),
    },
  );
  const preview =
    num(v1) != null && (kind !== "presion" || num(v2) != null)
      ? classify({ kind, value1: num(v1)!, value2: num(v2), context: context || null })
      : null;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={measurement ? "Editar medición" : "Nueva medición"}
      footer={
        <Button
          type="submit"
          form="health-form"
          loading={save.isPending}
          disabled={num(v1) == null || (kind === "presion" && num(v2) == null)}
        >
          Guardar
        </Button>
      }
    >
      <form
        id="health-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Tipo">
          <select
            className="field"
            value={kind}
            onChange={(e) => setKind(e.target.value as HealthKind)}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_INFO[k].label}
              </option>
            ))}
          </select>
        </Field>
        {kind === "presion" ? (
          <div className="grid grid-cols-3 gap-3">
            <Field label="Máxima">
              <input
                className="field"
                inputMode="numeric"
                value={v1}
                onChange={(e) => setV1(e.target.value)}
                placeholder="120"
                required
              />
            </Field>
            <Field label="Mínima">
              <input
                className="field"
                inputMode="numeric"
                value={v2}
                onChange={(e) => setV2(e.target.value)}
                placeholder="80"
                required
              />
            </Field>
            <Field label="Pulso">
              <input
                className="field"
                inputMode="numeric"
                value={v3}
                onChange={(e) => setV3(e.target.value)}
                placeholder="Opcional"
              />
            </Field>
          </div>
        ) : (
          <Field label={`Valor (${info.unit})`}>
            <input
              className="field"
              inputMode="decimal"
              value={v1}
              onChange={(e) => setV1(e.target.value)}
              required
            />
          </Field>
        )}
        {preview && (
          <p
            className={cn("rounded-2xl px-3 py-2 text-sm font-medium", LEVEL_CLASS[preview.level])}
          >
            Referencia: {preview.label}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fecha">
            <input
              className="field"
              type="date"
              value={date}
              max={todayInTz(tz)}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </Field>
          <Field label="Hora">
            <input
              className="field"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              required
            />
          </Field>
        </div>
        <Field label="Momento (opcional)">
          <input
            className="field"
            list="health-contexts"
            value={context}
            onChange={(e) => setContext(e.target.value)}
            maxLength={80}
          />
          <datalist id="health-contexts">
            {info.contexts.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Notas (opcional)">
          <textarea
            className="field min-h-20"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={500}
          />
        </Field>
      </form>
    </Modal>
  );
}
