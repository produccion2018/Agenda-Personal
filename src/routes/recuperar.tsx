import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Mail } from "lucide-react";
import { requestPasswordReset } from "@/functions/auth";
import { AuthShell, FormError, SubmitButton, TextInput, emailRegex } from "@/views/AuthView";
import { errorMessage } from "@/lib/api";

export const Route = createFileRoute("/recuperar")({
  head: () => ({ meta: [{ title: "Recuperar contraseña — Mi Agenda" }] }),
  component: ForgotPage,
});

function ForgotPage() {
  const [email, setEmail] = useState("");
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ emailConfigured: boolean } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (!emailRegex.test(email)) return;
    setLoading(true);
    try {
      setResult(await requestPasswordReset({ data: { email } }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell aside={false}>
      <h2 className="font-display text-2xl font-semibold">Recuperar contraseña</h2>
      {result ? (
        result.emailConfigured ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Si el correo pertenece a una cuenta, te enviamos un enlace para elegir una contraseña
            nueva. Vence en 1 hora. Revisá también la carpeta de spam.
          </p>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            El envío de correos no está configurado en este servidor. Pedile al administrador que
            genere un enlace de restablecimiento desde <strong>Configuración → Usuarios</strong>.
          </p>
        )
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
          <p className="text-sm text-muted-foreground">
            Escribí el correo de tu cuenta y te mandamos un enlace.
          </p>
          <TextInput
            icon={Mail}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@correo.com"
            autoComplete="email"
            aria-label="Correo"
            error={touched && !emailRegex.test(email) ? "Correo inválido." : null}
          />
          <FormError message={error} />
          <SubmitButton loading={loading}>Enviar enlace</SubmitButton>
        </form>
      )}
      <p className="mt-6 text-center text-xs">
        <Link to="/" className="text-accent hover:underline">
          Volver a iniciar sesión
        </Link>
      </p>
    </AuthShell>
  );
}
