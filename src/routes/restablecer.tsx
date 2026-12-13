import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { checkResetToken, resetPassword } from "@/functions/auth";
import { AuthShell, FormError, PasswordInput, SubmitButton } from "@/views/AuthView";
import { errorMessage, qk } from "@/lib/api";

export const Route = createFileRoute("/restablecer")({
  validateSearch: z.object({ token: z.string().optional() }),
  loaderDeps: ({ search }) => ({ token: search.token }),
  loader: async ({ deps }) => {
    if (!deps.token || deps.token.length < 10) return { valid: false, token: "" };
    return { ...(await checkResetToken({ data: { token: deps.token } })), token: deps.token };
  },
  head: () => ({ meta: [{ title: "Nueva contraseña — Mi Agenda" }] }),
  component: ResetPage,
});

function ResetPage() {
  const { valid, token } = Route.useLoaderData();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!valid) {
    return (
      <AuthShell aside={false}>
        <h2 className="font-display text-2xl font-semibold">Enlace vencido</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          El enlace no es válido o ya se usó. Pedí uno nuevo.
        </p>
        <Link
          to="/recuperar"
          className="mt-6 inline-block text-sm font-semibold text-accent hover:underline"
        >
          Pedir otro enlace
        </Link>
      </AuthShell>
    );
  }

  const errors = {
    password: password.length >= 8 ? null : "Mínimo 8 caracteres.",
    confirm: confirm === password ? null : "Las contraseñas no coinciden.",
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (errors.password || errors.confirm) return;
    setLoading(true);
    try {
      await resetPassword({ data: { token, password } });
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
      <h2 className="font-display text-2xl font-semibold">Elegí una contraseña nueva</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Por seguridad se cerrarán las sesiones abiertas en otros dispositivos.
      </p>
      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <PasswordInput
          value={password}
          onChange={setPassword}
          placeholder="Contraseña nueva"
          autoComplete="new-password"
          showStrength
          error={touched ? errors.password : null}
        />
        <PasswordInput
          value={confirm}
          onChange={setConfirm}
          placeholder="Repetila"
          autoComplete="new-password"
          error={touched ? errors.confirm : null}
        />
        <FormError message={error} />
        <SubmitButton loading={loading}>Guardar contraseña</SubmitButton>
      </form>
    </AuthShell>
  );
}
