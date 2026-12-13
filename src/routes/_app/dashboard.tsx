import { createFileRoute } from "@tanstack/react-router";
import { DashboardView } from "@/views/DashboardView";

export const Route = createFileRoute("/_app/dashboard")({
  head: () => ({
    meta: [
      { title: "Panel — Mi Agenda" },
      {
        name: "description",
        content: "Resumen del día: tareas, compromisos, hábitos y recordatorios.",
      },
    ],
  }),
  component: DashboardView,
});
