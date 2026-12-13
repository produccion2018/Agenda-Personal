import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { User } from "lucide-react";
import { z } from "zod";
import { acceptInvitation, getInvitation } from "@/functions/auth";
import { AuthShell, FormError, PasswordInput, SubmitButton, TextInput } from "@/views/AuthView";
import { errorMessage, qk } from "@/lib/api";

/** Aceptar una invitación y crear la cuenta propia. */
export const Route = createFileRoute("/invitacion")({
  validateSearch: z.object({ token: z.string().optional() }),
  loaderDeps: ({ search }) => ({ token: search.token }),
  loader: async ({ deps }) => {
    if (!deps.token || deps.token.length < 10) return { valid: false as const, token: "" };
    return { ...(await getInvitation({ data: { token: deps.token } })), token: deps.token };
  },
  head: () => ({ meta: [{ title: "Invitación — Mi Agenda" }] }),
  component: InvitationPage,
});

function InvitationPage() {
  const inv = Route.useLoaderData();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState(inv.valid ? (inv.name ?? "") : "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!inv.valid) {
    return (
      <AuthShell aside={false}>
        <h2 className="font-display text-2xl font-semibold">Invitación no válida</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          El enlace venció, ya se usó o fue revocado. Pedile a quien te invitó que genere uno nuevo.
        </p>
        <Link
          to="/"
          className="mt-6 inline-block text-sm font-semibold text-accent hover:underline"
        >
          Ir al inicio de sesión
        </Link>
      </AuthShell>
    );
  }

  const errors = {
    name: name.trim().length >= 2 ? null : "Escribí tu nombre.",
    password: password.length >= 8 ? null : "Mínimo 8 caracteres.",
    confirm: confirm === password ? null : "Las contraseñas no coinciden.",
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (Object.values(errors).some(Boolean)) return;
    setLoading(true);
    try {
      await acceptInvitation({ data: { token: inv.token, name: name.trim(), password } });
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
      <p className="text-xs uppercase tracking-[0.3em] text-accent">Invitación</p>
      <h2 className="mt-2 font-display text-2xl font-semibold">
        {inv.inviter} te invitó a Mi Agenda
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Creá tu cuenta para <strong>{inv.email}</strong>. Tus datos son privados: solo se comparte
        lo que vos elijas.
      </p>
      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <TextInput
          icon={User}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Tu nombre"
          autoComplete="name"
          aria-label="Nombre"
          error={touched ? errors.name : null}
        />
        <PasswordInput
          value={password}
          onChange={setPassword}
          placeholder="Elegí una contraseña (mín. 8)"
          autoComplete="new-password"
          showStrength
          error={touched ? errors.password : null}
        />
        <PasswordInput
          value={confirm}
          onChange={setConfirm}
          placeholder="Repetí la contraseña"
          autoComplete="new-password"
          error={touched ? errors.confirm : null}
        />
        <FormError message={error} />
        <SubmitButton loading={loading}>Crear mi cuenta</SubmitButton>
      </form>
    </AuthShell>
  );
}
