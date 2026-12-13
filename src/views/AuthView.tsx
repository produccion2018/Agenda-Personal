import { useEffect, useState, type ReactNode } from "react";
import { applyTheme } from "@/lib/theme";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  User,
  KeyRound,
} from "lucide-react";
import { login } from "@/functions/auth";
import { errorMessage, qk } from "@/lib/api";
import { InstallAppButton } from "@/components/app/kit";

/**
 * Pantallas de acceso (login, instalación, invitación y recuperación).
 * Mantiene la estética glassmorphism violeta original. No hay registro público:
 * las cuentas se crean por invitación del administrador.
 */

export function AuthShell({ children, aside = true }: { children: ReactNode; aside?: boolean }) {
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-4 py-12">
      <AuthThemeToggle />
      <div className="animate-float pointer-events-none absolute -left-24 top-10 h-72 w-72 rounded-full bg-primary/25 blur-3xl" />
      <div className="animate-float pointer-events-none absolute -right-20 bottom-0 h-80 w-80 rounded-full bg-accent/20 blur-3xl" />

      <div
        className={`relative grid w-full items-center gap-10 ${aside ? "max-w-5xl lg:grid-cols-[1.1fr_1fr]" : "max-w-md"}`}
      >
        {aside && (
          <div className="hidden lg:block">
            <img
              src="/logo.jpg"
              alt="Mi Agenda — Organiza, planifica, cumple"
              className="h-40 w-40 rounded-[2rem] object-cover shadow-[0_30px_80px_-25px_var(--color-primary)] ring-1 ring-white/15"
            />
            <h1 className="mt-4 font-display text-5xl font-bold leading-tight">
              Tu vida entera, <span className="text-gradient">sincronizada</span>.
            </h1>
            <p className="mt-5 max-w-md text-muted-foreground">
              La agenda privada de Mauro y Mireya: tareas, calendario, hábitos, notas y
              recordatorios con alarma. Cada uno con su espacio, y compartiendo solo lo que decidan.
            </p>
            <ul className="mt-8 space-y-3 text-sm text-muted-foreground">
              <li className="flex items-center gap-3">
                <ShieldCheck className="h-4 w-4 text-accent" /> Cuentas separadas e información
                privada
              </li>
              <li className="flex items-center gap-3">
                <ShieldCheck className="h-4 w-4 text-accent" /> Sincronizada entre celular y
                computadora
              </li>
              <li className="flex items-center gap-3">
                <ShieldCheck className="h-4 w-4 text-accent" /> Instalable como app en Android y
                iPhone
              </li>
            </ul>
          </div>
        )}
        <div className="card-premium rounded-3xl p-6 sm:p-8">
          <img
            src="/logo.jpg"
            alt="Mi Agenda"
            className={`mx-auto mb-5 h-24 w-24 rounded-3xl object-cover shadow-[0_20px_50px_-20px_var(--color-primary)] ring-1 ring-white/15 ${aside ? "lg:hidden" : ""}`}
          />
          {children}
        </div>
      </div>
    </main>
  );
}

/** Selector de modo oscuro/claro en las pantallas de acceso (se guarda en este dispositivo). */
function AuthThemeToggle() {
  const [theme, setTheme] = useState<"dark" | "light" | null>(null);
  useEffect(() => {
    setTheme(document.documentElement.classList.contains("light") ? "light" : "dark");
  }, []);
  if (!theme) return null;
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      onClick={() => {
        applyTheme(next);
        setTheme(next);
      }}
      className="glass absolute right-4 top-4 z-10 grid h-11 w-11 place-items-center rounded-2xl"
      aria-label={theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
    >
      {theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
    </button>
  );
}

export function TextInput({
  icon: Icon,
  error,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { icon: typeof Mail; error?: string | null }) {
  return (
    <div>
      <div className="relative">
        <Icon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          {...props}
          aria-invalid={Boolean(error)}
          className={`w-full rounded-2xl border bg-secondary/30 py-3 pl-11 pr-4 outline-none transition-colors placeholder:text-muted-foreground focus:border-ring ${error ? "border-destructive" : "border-input"}`}
        />
      </div>
      {error && <p className="mt-1.5 text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function PasswordInput({
  value,
  onChange,
  error,
  showStrength,
  placeholder = "Contraseña",
  autoComplete = "current-password",
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
  showStrength?: boolean;
  placeholder?: string;
  autoComplete?: string;
}) {
  const [show, setShow] = useState(false);
  const strength = Math.min(
    100,
    (value.length >= 8 ? 40 : value.length * 4) +
      (/[A-Z]/.test(value) ? 20 : 0) +
      (/\d/.test(value) ? 20 : 0) +
      (/[^A-Za-z0-9]/.test(value) ? 20 : 0),
  );
  return (
    <div>
      <div className="relative">
        <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-invalid={Boolean(error)}
          className={`w-full rounded-2xl border bg-secondary/30 py-3 pl-11 pr-11 outline-none transition-colors placeholder:text-muted-foreground focus:border-ring ${error ? "border-destructive" : "border-input"}`}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? "Ocultar contraseña" : "Mostrar contraseña"}
          className="absolute right-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center text-muted-foreground hover:text-foreground"
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {showStrength && value.length > 0 && (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
          <div
            className="gradient-primary h-full transition-[width] duration-300"
            style={{ width: `${strength}%` }}
          />
        </div>
      )}
      {error && <p className="mt-1.5 text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function SubmitButton({ loading, children }: { loading: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="gradient-primary flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold text-primary-foreground glow-ring transition-transform hover:scale-[1.01] disabled:opacity-70"
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="animate-in fade-in rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
    >
      {message}
    </p>
  );
}

export const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export { User, Mail, KeyRound };

/** Pantalla de inicio de sesión. */
export function AuthView({ needsSetup }: { needsSetup: boolean }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const emailValid = emailRegex.test(email);
  const passValid = password.length > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (!emailValid || !passValid || loading) return;
    setLoading(true);
    try {
      await login({ data: { email, password } });
      // Nueva sesión: descartar cualquier dato en caché de otra cuenta
      qc.clear();
      await navigate({ to: "/dashboard" });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <h2 className="font-display text-2xl font-semibold">Hola de nuevo</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Entrá para ver tus tareas, hábitos y compromisos de hoy.
      </p>

      {needsSetup && (
        <div className="mt-5 rounded-2xl border border-accent/40 bg-accent/10 p-4 text-sm">
          Todavía no hay ninguna cuenta.{" "}
          <Link to="/setup" className="font-semibold text-accent underline">
            Crear la cuenta del administrador
          </Link>
        </div>
      )}

      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <TextInput
          icon={Mail}
          type="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="tu@correo.com"
          autoComplete="email"
          aria-label="Correo electrónico"
          error={touched && !emailValid ? "Introducí un correo válido." : null}
        />
        <PasswordInput
          value={password}
          onChange={setPassword}
          error={touched && !passValid ? "Escribí tu contraseña." : null}
        />
        <div className="text-right">
          <Link
            to="/recuperar"
            className="shrink-0 whitespace-nowrap text-xs font-medium text-accent hover:underline"
          >
            ¿Olvidaste tu contraseña?
          </Link>
        </div>
        <FormError message={error} />
        <SubmitButton loading={loading}>Entrar a mi agenda</SubmitButton>
        <p className="text-center text-xs text-muted-foreground">
          Acceso privado. Las cuentas nuevas se crean solo por invitación.
        </p>
      </form>
      <div className="mt-4 border-t border-border pt-4">
        <InstallAppButton
          variant="primary"
          className="bg-none border border-border bg-secondary/40 text-foreground shadow-none"
        />
      </div>
    </AuthShell>
  );
}
