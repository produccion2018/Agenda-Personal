/** Aplica el tema elegido (oscuro / claro / automático según el dispositivo). */
export type ThemePref = "dark" | "light" | "system";

const CACHE_KEY = "ls_theme"; // solo caché visual para evitar parpadeo; la preferencia vive en la base

export function resolveTheme(pref: ThemePref) {
  if (pref !== "system") return pref;
  if (typeof window === "undefined") return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function applyTheme(pref: ThemePref) {
  if (typeof document === "undefined") return;
  const theme = resolveTheme(pref);
  const root = document.documentElement;
  root.classList.remove("dark", "light");
  root.classList.add(theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute("content", theme === "light" ? "#f6f2fd" : "#1a0f2b");
  try {
    localStorage.setItem(CACHE_KEY, pref);
  } catch {
    /* almacenamiento no disponible */
  }
}

/** Script en línea para el <head>: aplica el tema antes de pintar. */
export const themeBootScript = `(function(){try{var p=localStorage.getItem('${CACHE_KEY}')||'system';var t=p==='system'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):p;document.documentElement.classList.add(t);}catch(e){document.documentElement.classList.add('dark');}})();`;
