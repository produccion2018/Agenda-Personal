import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";
import { getMe } from "@/functions/auth";

/** Claves de caché de React Query (una por recurso). */
export const qk = {
  me: ["me"] as const,
  dashboard: ["dashboard"] as const,
  tasks: ["tasks"] as const,
  events: (from: string, to: string) => ["events", from, to] as const,
  eventsAll: ["events"] as const,
  tasksRange: ["tasks-range"] as const,
  habits: ["habits"] as const,
  routines: ["routines"] as const,
  reminders: ["reminders"] as const,
  due: ["due"] as const,
  notes: ["notes"] as const,
  categories: ["categories"] as const,
  notifications: ["notifications"] as const,
  profile: ["profile"] as const,
  push: ["push"] as const,
  invitations: ["invitations"] as const,
  shares: ["shares"] as const,
};

/** Sincronización entre dispositivos: se refresca al volver a la pestaña y cada 30 s. */
export const SYNC_MS = 30_000;

export function useMe() {
  return useQuery({ queryKey: qk.me, queryFn: () => getMe(), staleTime: 60_000 });
}

export function errorMessage(err: unknown) {
  if (err instanceof Error) return err.message.replace(/^Error:\s*/, "");
  return "Ocurrió un error inesperado.";
}

/**
 * Ejecuta una función del servidor con manejo de errores, mensaje de confirmación
 * e invalidación de las cachés afectadas.
 */
export function useAction<TVars, TResult>(
  fn: (vars: TVars) => Promise<TResult>,
  opts: {
    invalidate?: QueryKey[];
    success?: string | ((r: TResult, v: TVars) => string | null);
    onSuccess?: (r: TResult, v: TVars) => void;
  } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (result, vars) => {
      const msg = typeof opts.success === "function" ? opts.success(result, vars) : opts.success;
      if (msg) toast.success(msg);
      opts.onSuccess?.(result, vars);
      await Promise.all(
        [...(opts.invalidate ?? []), qk.dashboard].map((key) =>
          qc.invalidateQueries({ queryKey: key }),
        ),
      );
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
}
