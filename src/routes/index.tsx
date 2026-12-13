import { createFileRoute, redirect } from "@tanstack/react-router";
import { AuthView } from "@/views/AuthView";
import { getMe, getSetupStatus } from "@/functions/auth";

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    const me = await getMe();
    if (me) throw redirect({ to: "/dashboard" });
  },
  loader: () => getSetupStatus(),
  head: () => ({
    meta: [{ title: "Iniciar sesión — Mi Agenda" }],
  }),
  component: LoginPage,
});

function LoginPage() {
  const status = Route.useLoaderData();
  return <AuthView needsSetup={status.needsSetup} />;
}
