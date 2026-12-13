import { Sparkles } from "lucide-react";

/** Anillo de progreso (progreso del día / semana), calculado con datos reales. */
export function ProgressRing({ value, size = 128 }: { value: number; size?: number }) {
  const circumference = 2 * Math.PI * 52;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="60" cy="60" r="52" fill="none" strokeWidth="10" className="stroke-secondary" />
        <circle
          cx="60"
          cy="60"
          r="52"
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          className="stroke-accent transition-[stroke-dashoffset] duration-700"
          strokeDasharray={circumference}
          strokeDashoffset={
            circumference - (circumference * Math.max(0, Math.min(100, value))) / 100
          }
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span className="font-display text-3xl font-bold text-gradient">{value}%</span>
      </div>
    </div>
  );
}

export function EnergyMeter({
  value,
  detail,
  weekValue,
  weekDetail,
}: {
  value: number;
  detail: string;
  weekValue: number;
  weekDetail: string;
}) {
  const label =
    value >= 75
      ? "Enfoque máximo"
      : value >= 45
        ? "Buen ritmo"
        : value > 0
          ? "Necesitás impulso"
          : "El día recién empieza";
  return (
    <section className="glass-strong rounded-3xl p-6">
      <header className="mb-4 flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-accent" />
        <h3 className="font-display text-sm font-semibold uppercase tracking-widest text-muted-foreground">
          Progreso del día
        </h3>
      </header>
      <div className="flex flex-col items-center gap-5 text-center 2xl:flex-row 2xl:text-left">
        <ProgressRing value={value} />
        <div>
          <p className="font-display text-lg font-semibold">{label}</p>
          <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
        </div>
      </div>
      <div className="mt-5 border-t border-border pt-4">
        <div className="mb-1 flex justify-between text-sm">
          <span className="font-medium">Semana</span>
          <span className="text-muted-foreground">{weekValue}%</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
          <div
            className="gradient-primary h-full rounded-full transition-[width] duration-500"
            style={{ width: `${weekValue}%` }}
          />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{weekDetail}</p>
      </div>
    </section>
  );
}
