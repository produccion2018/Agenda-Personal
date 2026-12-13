import { useState } from "react";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Mail, User } from "lucide-react";
import { getSetupStatus, setupAdmin } from "@/functions/auth";
import {
  AuthShell,
  FormError,
  PasswordInput,
  SubmitButton,
  TextInput,
  emailRegex,
} from "@/views/AuthView";
import { errorMessage, qk } from "@/lib/api";

/** Instalación inicial: crea la cuenta del administrador (solo si no existe ningún usuario). */
export const Route = createFileRoute("/setup")({
  loader: async () => {
    const status = await getSetupStatus();
    if (!status.needsSetup) throw redirect({ to: "/" });
    return status;
  },
  head: () => ({ meta: [{ title: "Instalación — Mi Agenda" }] }),
  component: SetupPage,
});

function SetupPage() {
  const status = Route.useLoaderData();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form, setForm] = useState({ secret: "", name: "", email: "", password: "", confirm: "" });
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  const errors = {
    secret: form.secret ? null : "Ingresá la clave de instalación (SETUP_SECRET).",
    name: form.name.trim().length >= 2 ? null : "Escribí tu nombre.",
    email: emailRegex.test(form.email) ? null : "Correo inválido.",
    password: form.password.length >= 8 ? null : "Mínimo 8 caracteres.",
    confirm: form.confirm === form.password ? null : "Las contraseñas no coinciden.",
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (Object.values(errors).some(Boolean)) return;
    setLoading(true);
    try {
      await setupAdmin({
        data: { secret: form.secret, name: form.name, email: form.email, password: form.password },
      });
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
    <AuthShell aside={false}>
      <h2 className="font-display text-2xl font-semibold">Crear cuenta de administrador</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Primer paso: esta cuenta podrá invitar a la otra persona. Solo se puede hacer una vez.
      </p>
      {!status.setupEnabled && (
        <p className="mt-4 rounded-2xl border border-warning/40 bg-warning/10 p-3 text-sm">
          Falta configurar la variable de entorno <code>SETUP_SECRET</code> en el servidor.
        </p>
      )}
      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <TextInput
          icon={KeyRound}
          type="password"
          value={form.secret}
          onChange={set("secret")}
          placeholder="Clave de instalación"
          autoComplete="off"
          aria-label="Clave de instalación"
          error={touched ? errors.secret : null}
        />
        <TextInput
          icon={User}
          value={form.name}
          onChange={set("name")}
          placeholder="Tu nombre"
          autoComplete="name"
          aria-label="Nombre"
          error={touched ? errors.name : null}
        />
        <TextInput
          icon={Mail}
          type="email"
          value={form.email}
          onChange={set("email")}
          placeholder="tu@correo.com"
          autoComplete="email"
          aria-label="Correo"
          error={touched ? errors.email : null}
        />
        <PasswordInput
          value={form.password}
          onChange={(v) => setForm({ ...form, password: v })}
          placeholder="Contraseña (mín. 8)"
          autoComplete="new-password"
          showStrength
          error={touched ? errors.password : null}
        />
        <PasswordInput
          value={form.confirm}
          onChange={(v) => setForm({ ...form, confirm: v })}
          placeholder="Repetí la contraseña"
          autoComplete="new-password"
          error={touched ? errors.confirm : null}
        />
        <FormError message={error} />
        <SubmitButton loading={loading}>Crear cuenta</SubmitButton>
        <p className="text-center text-xs">
          <Link to="/" className="text-accent hover:underline">
            Volver
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
