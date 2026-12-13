import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  Loader2,
  Moon,
  Search,
  StickyNote,
  Sun,
  X,
} from "lucide-react";
import { searchAll, updatePreferences } from "@/functions/settings";
import { qk, useMe } from "@/lib/api";
import { applyTheme, resolveTheme } from "@/lib/theme";
import { NotificationBell } from "@/components/InboxPanel";
import { InstallAppButton } from "@/components/app/kit";
import { cn } from "@/lib/utils";

/** Barra superior común a todas las pantallas: búsqueda global y campanita. */

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const GROUPS = [
  { key: "tasks", label: "Tareas", icon: CheckCircle2, to: "/tareas" },
  { key: "events", label: "Eventos", icon: CalendarDays, to: "/calendario" },
  { key: "reminders", label: "Recordatorios", icon: Bell, to: "/recordatorios" },
  { key: "notes", label: "Notas", icon: StickyNote, to: "/notas" },
] as const;

export function GlobalSearch({
  className,
  autoFocus,
  onDone,
}: {
  className?: string;
  autoFocus?: boolean;
  onDone?: () => void;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const debounced = useDebounced(q.trim(), 250);
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const { data, isFetching } = useQuery({
    queryKey: ["search", debounced],
    queryFn: () => searchAll({ data: { q: debounced } }),
    enabled: debounced.length >= 2,
  });

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const total = data ? GROUPS.reduce((n, g) => n + data[g.key].length, 0) : 0;

  return (
    <div className={cn("relative", className)} ref={ref}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => e.key === "Escape" && (setOpen(false), onDone?.())}
        placeholder="Buscar tarea, evento, nota…"
        aria-label="Buscar"
        className="w-full rounded-2xl border border-input bg-secondary/30 py-2.5 pl-10 pr-9 outline-none focus:border-ring"
      />
      {isFetching && (
        <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
      )}
      {open && debounced.length >= 2 && data && (
        <div
          className="glass-strong absolute left-0 right-0 top-12 z-50 max-h-[60dvh] overflow-y-auto rounded-2xl p-2"
          style={{ background: "var(--color-popover)", borderColor: "var(--color-border)" }}
        >
          {total === 0 && (
            <p className="px-3 py-4 text-sm text-muted-foreground">
              Sin resultados para “{debounced}”.
            </p>
          )}
          {GROUPS.map((g) =>
            data[g.key].length ? (
              <div key={g.key} className="mb-1">
                <p className="px-3 pt-2 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                  {g.label}
                </p>
                {data[g.key].map((r) => (
                  <button
                    key={r.id}
                    onClick={() => {
                      setOpen(false);
                      setQ("");
                      onDone?.();
                      void navigate({ to: g.to, search: { open: r.id } as never });
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-secondary/60"
                  >
                    <g.icon className="h-4 w-4 shrink-0 text-accent" />
                    <span className="min-w-0 flex-1 truncate">{r.title}</span>
                    {r.sub && (
                      <span className="shrink-0 text-xs text-muted-foreground">{r.sub}</span>
                    )}
                  </button>
                ))}
              </div>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}

/** Botón de modo oscuro / claro siempre visible. Guarda la elección en la cuenta. */
export function ThemeToggle({ className }: { className?: string }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [current, setCurrent] = useState<"dark" | "light">(() =>
    resolveTheme(me?.prefs.theme ?? "system"),
  );
  useEffect(() => setCurrent(resolveTheme(me?.prefs.theme ?? "system")), [me?.prefs.theme]);
  const toggle = async () => {
    const next = current === "dark" ? "light" : "dark";
    setCurrent(next);
    applyTheme(next);
    try {
      await updatePreferences({ data: { theme: next } });
      await qc.invalidateQueries({ queryKey: qk.me });
    } catch {
      /* la preferencia local ya se aplicó */
    }
  };
  return (
    <button
      onClick={toggle}
      className={cn(
        "glass grid h-11 w-11 place-items-center rounded-2xl transition-transform hover:scale-105",
        className,
      )}
      aria-label={current === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
      title={current === "dark" ? "Modo claro" : "Modo oscuro"}
    >
      {current === "dark" ? (
        <Sun className="h-5 w-5 text-warning" />
      ) : (
        <Moon className="h-5 w-5 text-accent" />
      )}
    </button>
  );
}

export function TopBar() {
  const [mobileSearch, setMobileSearch] = useState(false);
  return (
    <div className="mb-4 flex items-center gap-3">
      <div className="flex items-center gap-2 md:hidden">
        <img
          src="/logo-mark.png"
          alt="Mi Agenda"
          className="h-10 w-10 rounded-xl object-cover shadow-[0_8px_24px_-8px_var(--color-primary)] ring-1 ring-white/15"
        />
      </div>
      {mobileSearch ? (
        <div className="flex flex-1 items-center gap-2 md:hidden">
          <GlobalSearch className="flex-1" autoFocus onDone={() => setMobileSearch(false)} />
          <button
            onClick={() => setMobileSearch(false)}
            className="grid h-11 w-11 place-items-center rounded-2xl"
            aria-label="Cerrar búsqueda"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <div className="flex-1 md:hidden" />
      )}
      <GlobalSearch className="hidden max-w-md flex-1 md:block" />
      <div className="hidden flex-1 md:block" />
      {!mobileSearch && (
        <button
          onClick={() => setMobileSearch(true)}
          className="glass grid h-11 w-11 place-items-center rounded-2xl md:hidden"
          aria-label="Buscar"
        >
          <Search className="h-5 w-5" />
        </button>
      )}
      {!mobileSearch && <InstallAppButton />}
      {!mobileSearch && <ThemeToggle />}
      <NotificationBell />
    </div>
  );
}
