// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Destino de despliegue: en Vercel se compila con el preset "vercel" (funciones Node.js,
// necesario para pg, scrypt y web-push). Localmente se puede elegir con NITRO_PRESET
// (por ejemplo NITRO_PRESET=node-server). Dentro de Lovable se mantiene su configuración.
const preset = process.env.VERCEL ? "vercel" : process.env.NITRO_PRESET;

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  // inlineDynamicImports: un único bundle de servidor. Evita un error de inicialización
  // ("__commonJSMin is not a function") causado por dependencias circulares entre chunks.
  ...(preset ? { nitro: { preset, inlineDynamicImports: true } as { preset: string } } : {}),
});
