import { useState } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Heart,
  HeartPulse,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  StickyNote,
  X,
} from "lucide-react";
import { logout } from "@/functions/auth";
import { useMe } from "@/lib/api";
import { fileUrl } from "@/lib/files";
import { cn } from "@/lib/utils";

/** Navegación principal: barra lateral retráctil (escritorio) y barra inferior + menú (celular). */

export const NAV_GROUPS = [
  {
    label: "Inicio",
    items: [
      { to: "/dashboard", label: "Panel", icon: LayoutDashboard },
      { to: "/mi-dia", label: "Mi día", icon: ListChecks },
    ],
  },
  {
    label: "Organización",
    items: [
      { to: "/tareas", label: "Tareas", icon: CheckCircle2 },
      { to: "/calendario", label: "Calendario", icon: CalendarDays },
      { to: "/recordatorios", label: "Recordatorios", icon: Bell },
      { to: "/listas", label: "Listas y Checklist", icon: ClipboardList },
    ],
  },
  {
    label: "Personal",
    items: [
      { to: "/habitos", label: "Hábitos y salud", icon: Heart },
      { to: "/salud", label: "Mediciones de salud", icon: HeartPulse },
      { to: "/notas", label: "Notas", icon: StickyNote },
    ],
  },
] as const;

const MOBILE_MAIN = [
  { to: "/dashboard", label: "Panel", icon: LayoutDashboard },
  { to: "/listas", label: "Listas", icon: ClipboardList },
  { to: "/tareas", label: "Tareas", icon: CheckCircle2 },
  { to: "/calendario", label: "Agenda", icon: CalendarDays },
] as const;

export function Avatar({
  name,
  avatarId,
  size = 36,
}: {
  name: string;
  avatarId: string | null;
  size?: number;
}) {
  const url = fileUrl(avatarId);
  return url ? (
    <img
      src={url}
      alt={name}
      width={size}
      height={size}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <div
      className="grid shrink-0 place-items-center rounded-full bg-accent font-semibold text-accent-foreground"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden
    >
      {name.charAt(0).toUpperCase()}
    </div>
  );
}

function useLogout() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  return async () => {
    await logout();
    qc.clear();
    await navigate({ to: "/" });
  };
}

function NavLink({
  to,
  label,
  icon: Icon,
  open,
  onClick,
}: {
  to: string;
  label: string;
  icon: typeof Bell;
  open: boolean;
  onClick?: () => void;
}) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const active = path === to || path.startsWith(to + "/");
  return (
    <Link
      to={to}
      onClick={onClick}
      title={open ? undefined : label}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors",
        active
          ? "gradient-primary text-primary-foreground glow-ring"
          : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
      )}
    >
      <Icon className="h-5 w-5 shrink-0" />
      {open && <span className="truncate">{label}</span>}
    </Link>
  );
}

function NavContent({ open, onNavigate }: { open: boolean; onNavigate?: () => void }) {
  const { data: me } = useMe();
  return (
    <nav className="space-y-5" aria-label="Principal">
      {NAV_GROUPS.map((g) => (
        <div key={g.label} className="space-y-1">
          {open && (
            <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground/80">
              {g.label}
            </p>
          )}
          {g.items.map((it) => (
            <NavLink key={it.to} {...it} open={open} onClick={onNavigate} />
          ))}
        </div>
      ))}
      <div className="space-y-1">
        {me?.user.is_superadmin && (
          <NavLink
            to="/admin"
            label="Plataforma"
            icon={ShieldCheck}
            open={open}
            onClick={onNavigate}
          />
        )}
        <NavLink
          to="/configuracion"
          label="Configuración"
          icon={Settings}
          open={open}
          onClick={onNavigate}
        />
      </div>
    </nav>
  );
}

function UserCard({ open, onNavigate }: { open: boolean; onNavigate?: () => void }) {
  const { data: me } = useMe();
  const doLogout = useLogout();
  if (!me) return null;
  return (
    <div className="glass-strong flex items-center gap-3 rounded-xl p-3">
      <Link
        to="/perfil"
        onClick={onNavigate}
        className="flex min-w-0 flex-1 items-center gap-3"
        aria-label="Mi perfil"
      >
        <Avatar name={me.user.name} avatarId={me.user.avatar_id} />
        {open && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{me.user.name}</p>
            <p className="truncate text-xs text-muted-foreground">{me.user.email}</p>
          </div>
        )}
      </Link>
      {open && (
        <button
          onClick={doLogout}
          aria-label="Cerrar sesión"
          title="Cerrar sesión"
          className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground transition-colors hover:text-destructive"
        >
          <LogOut className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function Sidebar() {
  const [open, setOpen] = useState(true);
  return (
    <aside
      className={cn(
        "glass sticky top-0 z-30 hidden h-dvh shrink-0 flex-col justify-between overflow-y-auto rounded-r-3xl p-4 transition-[width] duration-300 md:flex",
        open ? "w-64" : "w-20",
      )}
    >
      <div>
        <Link to="/dashboard" className="mb-8 flex items-center gap-3">
          <img
            src="/logo-mark.png"
            alt="Mi Agenda"
            className="h-11 w-11 shrink-0 rounded-xl object-cover shadow-[0_8px_24px_-8px_var(--color-primary)] ring-1 ring-white/15"
          />
          {open && (
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-semibold">Mi Agenda</p>
              <p className="truncate text-xs text-muted-foreground">
                Organiza · Planifica · Cumple
              </p>
            </div>
          )}
        </Link>
        <NavContent open={open} />
      </div>

      <div className="mt-6 space-y-2">
        <button
          onClick={() => setOpen((s) => !s)}
          className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground"
          aria-label={open ? "Contraer menú" : "Expandir menú"}
        >
          {open ? <PanelLeftClose className="h-5 w-5" /> : <PanelLeftOpen className="h-5 w-5" />}
          {open && <span>Contraer</span>}
        </button>
        <UserCard open={open} />
      </div>
    </aside>
  );
}

/** Barra inferior para celulares + menú completo desplegable. */
export function MobileNav() {
  const [drawer, setDrawer] = useState(false);
  return (
    <>
      <nav
        className="glass-strong safe-bottom fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 rounded-t-3xl px-2 pt-2 md:hidden"
        aria-label="Navegación móvil"
      >
        {MOBILE_MAIN.map(({ to, label, icon: Icon }) => (
          <MobileItem key={to} to={to} label={label} icon={Icon} />
        ))}
        <button
          onClick={() => setDrawer(true)}
          className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] text-muted-foreground"
          aria-label="Abrir menú"
        >
          <Menu className="h-5 w-5" />
          Más
        </button>
      </nav>

      {drawer && (
        <div
          className="fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menú"
        >
          <button
            className="absolute inset-0 bg-background/70 backdrop-blur-sm"
            onClick={() => setDrawer(false)}
            aria-label="Cerrar menú"
          />
          <div
            className="glass-strong safe-bottom absolute inset-y-0 left-0 flex w-[85%] max-w-xs flex-col justify-between overflow-y-auto rounded-r-3xl p-4"
            style={{ background: "var(--color-popover)", borderColor: "var(--color-border)" }}
          >
            <div>
              <div className="mb-6 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <img
                    src="/logo-mark.png"
                    alt="Mi Agenda"
                    className="h-10 w-10 rounded-xl object-cover ring-1 ring-white/15"
                  />
                  <p className="font-display font-semibold">Mi Agenda</p>
                </div>
                <button
                  onClick={() => setDrawer(false)}
                  className="grid h-10 w-10 place-items-center rounded-xl hover:bg-secondary"
                  aria-label="Cerrar"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <NavContent open onNavigate={() => setDrawer(false)} />
            </div>
            <div className="mt-6">
              <UserCard open onNavigate={() => setDrawer(false)} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function MobileItem({ to, label, icon: Icon }: { to: string; label: string; icon: typeof Bell }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const active = path === to;
  return (
    <Link
      to={to}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px]",
        active ? "text-accent" : "text-muted-foreground",
      )}
    >
      <Icon className={cn("h-5 w-5", active && "drop-shadow-[0_0_8px_var(--color-accent)]")} />
      {label}
    </Link>
  );
}
