import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

/**
 * Flujos principales de Mi Agenda en un navegador real, contra la app compilada y una base de prueba.
 * Corren en orden (cada paso usa lo creado en el anterior).
 */
test.describe.configure({ mode: "serial" });

const MAURO = { email: "mauro@e2e.local", pass: "MauroPass123!" };
const MIREYA = { email: "mireya@e2e.local", pass: "MireyaPass123!" };
const tz = "America/Argentina/Buenos_Aires";

let mauroCtx: BrowserContext;
let page: Page;
let mireyaCtx: BrowserContext;
let p2: Page;
let inviteLink = "";
const jsErrors: string[] = [];

function todayIso(p: Page) {
  return p.evaluate(
    (zone) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date()),
    tz,
  );
}

async function login(p: Page, who: { email: string; pass: string }) {
  await p.goto("/");
  await p.getByLabel("Correo electrónico").fill(who.email);
  await p.getByPlaceholder("Contraseña").fill(who.pass);
  await p.getByRole("button", { name: "Entrar a mi agenda" }).click();
  await p.waitForURL("**/dashboard");
}

async function newContext(browser: Browser, mobile = false) {
  return browser.newContext({
    ...(mobile
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1366, height: 900 } }),
    permissions: ["microphone"],
    timezoneId: tz,
  });
}

test.beforeAll(async ({ browser }) => {
  mauroCtx = await newContext(browser);
  page = await mauroCtx.newPage();
  page.on("pageerror", (e) => jsErrors.push(String(e)));
});

test.afterAll(async () => {
  await mauroCtx?.close();
  await mireyaCtx?.close();
});

/** Mañana en la zona horaria de la cuenta (Argentina). */
function tomorrow() {
  const d = new Date(Date.now() + 24 * 3600_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(d);
}

test("instalación: crea la cuenta del administrador (rechaza clave incorrecta)", async () => {
  await page.goto("/");
  await page.getByText("Crear la cuenta del administrador").click();
  await page.waitForURL("**/setup");
  await page.getByLabel("Clave de instalación").fill("clave-equivocada");
  await page.getByLabel("Nombre").fill("Mauro");
  await page.getByLabel("Correo").fill(MAURO.email);
  await page.getByPlaceholder("Contraseña (mín. 8)").fill(MAURO.pass);
  await page.getByPlaceholder("Repetí la contraseña").fill(MAURO.pass);
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page.getByText("Clave de instalación incorrecta.")).toBeVisible();
  await page.getByLabel("Clave de instalación").fill("clave-instalacion-e2e");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.waitForURL("**/dashboard");
  await expect(page.getByText(/(Buen día|Buenas tardes|Buenas noches), Mauro/)).toBeVisible();
  // Sin datos de ejemplo
  await expect(page.getByText("Sin eventos esta semana.")).toBeVisible();
});

test("cookie de sesión HttpOnly, SameSite=Lax y Secure en producción", async () => {
  const c = (await mauroCtx.cookies()).find((x) => x.name === "ls_session")!;
  expect(c.httpOnly).toBe(true);
  expect(c.sameSite).toBe("Lax");
  expect(c.secure).toBe(true);
});

test("tareas: crear, completar, repetir, editar y eliminar", async () => {
  const today = await todayIso(page);
  await page.goto("/tareas");
  await page.getByRole("button", { name: "Nueva tarea" }).click();
  await page.getByPlaceholder("¿Qué hay que hacer?").fill("Pagar la luz");
  await page.locator("input[type=date]").first().fill(today);
  await page.locator("input[type=time]").first().fill("23:30");
  await page.getByPlaceholder("Agregar subtarea").fill("Buscar factura");
  await page.getByRole("button", { name: "Agregar subtarea" }).click();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Tarea creada").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pagar la luz/ })).toBeVisible();

  // Editar
  await page.getByRole("button", { name: /^Pagar la luz/ }).click();
  await page.getByPlaceholder("¿Qué hay que hacer?").fill("Pagar la luz y el gas");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Tarea actualizada").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pagar la luz y el gas/ })).toBeVisible();

  // Completar
  await page.getByRole("button", { name: "Completar Pagar la luz y el gas" }).click();
  await expect(page.getByText("¡Tarea completada!").first()).toBeVisible();

  // Recurrente: al completarla aparece la de mañana
  await page.getByRole("button", { name: "Nueva tarea" }).click();
  await page.getByPlaceholder("¿Qué hay que hacer?").fill("Regar plantas");
  await page.locator("input[type=date]").first().fill(today);
  await page.getByLabel("Repetición").selectOption("daily");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Tarea creada").first()).toBeVisible();
  await page.getByRole("tab", { name: /Hoy/ }).click();
  await page.getByRole("button", { name: "Completar Regar plantas" }).click();
  await page.getByRole("tab", { name: /Mañana/ }).click();
  await expect(page.getByRole("button", { name: /^Regar plantas/ })).toBeVisible();

  // Eliminar (con confirmación)
  await page.getByRole("button", { name: "Nueva tarea" }).click();
  await page.getByPlaceholder("¿Qué hay que hacer?").fill("Tarea para borrar");
  await page.getByRole("button", { name: "Guardar" }).click();
  await page.getByRole("tab", { name: /Todas/ }).click();
  const row = page.locator("li", { has: page.getByRole("button", { name: /^Tarea para borrar/ }) });
  await row.getByRole("button", { name: "Más acciones" }).click();
  await page.getByRole("button", { name: "Eliminar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
  await expect(page.getByText("Tarea eliminada").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Tarea para borrar/ })).toHaveCount(0);
});

test("cerrar sesión protege las rutas y los datos persisten al volver", async () => {
  await page.goto("/perfil");
  await page.getByRole("button", { name: "Cerrar sesión" }).first().click();
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto("/tareas");
  await page.waitForURL((u) => u.pathname === "/");
  await login(page, MAURO);
  await page.goto("/tareas");
  await page.getByRole("tab", { name: /Todas/ }).click();
  await expect(page.getByRole("button", { name: /^Pagar la luz y el gas/ })).toBeVisible();
});

test("invitación: Mireya crea su cuenta con su propia contraseña (enlace de un solo uso)", async ({
  browser,
}) => {
  await page.goto("/configuracion?tab=usuarios");
  await page.getByLabel("Correo de la persona").fill(MIREYA.email);
  await page.getByLabel("Nombre (opcional)").fill("Mireya");
  await page.getByRole("button", { name: "Crear invitación" }).click();
  inviteLink = await page.getByRole("textbox", { name: "Enlace", exact: true }).inputValue();
  expect(inviteLink).toContain("/invitacion?token=");
  await expect(page.getByRole("link", { name: /Enviar por WhatsApp/ })).toHaveAttribute(
    "href",
    /wa\.me/,
  );

  mireyaCtx = await newContext(browser, true);
  p2 = await mireyaCtx.newPage();
  p2.on("pageerror", (e) => jsErrors.push(String(e)));
  await p2.goto(inviteLink);
  await expect(p2.getByText("Mauro te invitó a Mi Agenda")).toBeVisible();
  await p2.getByPlaceholder("Elegí una contraseña (mín. 8)").fill(MIREYA.pass);
  await p2.getByPlaceholder("Repetí la contraseña").fill(MIREYA.pass);
  await p2.getByRole("button", { name: "Crear mi cuenta" }).click();
  await p2.waitForURL("**/dashboard");

  const other = await browser.newPage();
  await other.goto(inviteLink);
  await expect(other.getByText("Invitación no válida")).toBeVisible();
  await other.close();
});

test("privacidad: Mireya no ve ni puede modificar lo de Mauro", async () => {
  await p2.goto("/tareas");
  await p2.getByRole("tab", { name: /Todas/ }).click();
  await expect(p2.getByText("No hay tareas acá")).toBeVisible();

  // Capturar una llamada real de Mauro y reenviarla con la sesión de Mireya
  let captured: { url: string; body: string; headers: Record<string, string> } | null = null;
  page.on("request", (r) => {
    if (
      !captured &&
      r.url().includes("_serverFn") &&
      r.method() === "POST" &&
      (r.postData() ?? "").includes("subtaskId")
    ) {
      captured = { url: r.url(), body: r.postData() ?? "", headers: r.headers() };
    }
  });
  await page.goto("/tareas");
  await page.getByRole("tab", { name: /Todas/ }).click();
  const row = page.locator("li", {
    has: page.getByRole("button", { name: /^Pagar la luz y el gas/ }),
  });
  await row.getByRole("button", { name: "Ver subtareas" }).click();
  await row.getByRole("button", { name: "Marcar Buscar factura" }).click();
  await expect.poll(() => captured !== null).toBe(true);
  const c = captured!;
  const headers = Object.fromEntries(
    Object.entries(c.headers).filter(([k]) =>
      ["content-type", "x-tsr-serverfn", "accept"].includes(k.toLowerCase()),
    ),
  );
  const res = await p2.request.post(c.url, {
    data: c.body,
    headers: { ...headers, origin: new URL(c.url).origin },
  });
  expect(await res.text()).toMatch(/No se encontró el elemento/);

  // Sin sesión tampoco
  const anon = await p2.context().browser()!.newContext();
  const res2 = await anon.request.post(c.url, {
    data: c.body,
    headers: { ...headers, origin: new URL(c.url).origin },
  });
  expect(await res2.text()).toMatch(/sesión expiró/);
  await anon.close();
});

test("calendario: evento compartido en las 4 vistas y aviso en la campanita de Mireya", async () => {
  await page.goto("/calendario");
  await page.getByRole("button", { name: "Nuevo evento" }).first().click();
  await page.getByPlaceholder("Ej.: Turno médico").fill("Cena con amigos");
  await page.getByRole("switch", { name: /Compartir con Mireya/ }).click();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Evento creado").first()).toBeVisible();
  for (const v of ["Día", "Semana", "Agenda", "Mes"]) {
    await page.getByRole("tab", { name: v }).click();
    await expect(page.getByText("Cena con amigos").first()).toBeVisible();
  }
  await p2.goto("/calendario");
  await p2.getByRole("tab", { name: "Agenda" }).click();
  await expect(p2.getByText("Cena con amigos").first()).toBeVisible();
  await p2.goto("/dashboard");
  await p2
    .getByRole("button", { name: /Notificaciones/ })
    .first()
    .click();
  await expect(p2.getByText("Mauro compartió un evento con vos").first()).toBeVisible();
  await p2.keyboard.press("Escape");
});

test("hábitos, medicamentos (tomada/omitida) y Mi día", async () => {
  await page.goto("/habitos");
  await page.getByRole("button", { name: "Medicamento" }).click();
  await page.getByPlaceholder("Nombre del medicamento").fill("Vitamina D");
  await page
    .getByPlaceholder("Ej.: 1 comprimido con el desayuno")
    .fill("1 cápsula con el almuerzo");
  await page.getByLabel("Nuevo horario").fill("08:00");
  await page.getByRole("button", { name: "Agregar" }).click();
  await page.getByLabel("Nuevo horario").fill("20:00");
  await page.getByRole("button", { name: "Agregar" }).click();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Hábito creado").first()).toBeVisible();
  await page.getByRole("button", { name: "Vitamina D 08:00: marcar realizado" }).click();
  await page.getByRole("button", { name: "Vitamina D 20:00: marcar omitida" }).click();
  await expect(
    page.getByRole("button", { name: "Vitamina D 08:00: marcar realizado" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Vitamina D 20:00: marcar omitida" }),
  ).toHaveAttribute("aria-pressed", "true");

  await page.goto("/mi-dia");
  await page.getByRole("button", { name: "Usar lista sugerida" }).click();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Lista guardada").first()).toBeVisible();
  await page.getByRole("button", { name: "Tomar agua" }).click();
  await expect(page.getByText("1 de 7 · 14%")).toBeVisible();
});

test("notas: crear, buscar, grabar audio real, reproducir (privado) y eliminar", async ({
  browser,
}) => {
  await page.goto("/notas");
  await page.getByRole("button", { name: "Nueva nota" }).first().click();
  await page.getByPlaceholder("Título (opcional)").fill("Ideas");
  await page.getByPlaceholder("Escribí tu nota…").fill("Comprar regalo");
  await page.getByRole("button", { name: "Grabar audio" }).click();
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: /Detener/ }).click();
  await expect(page.getByText("Nota de voz guardada").first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Nota guardada").first()).toBeVisible();

  const src = (await page.locator("audio").first().getAttribute("src"))!;
  const owner = await page.request.get(src);
  expect(owner.status()).toBe(200);
  expect(owner.headers()["content-type"]).toMatch(/^audio\//);
  expect((await owner.body()).length).toBeGreaterThan(1000);
  expect((await p2.request.get(src)).status()).toBe(404);
  const anon = await browser.newContext();
  expect((await anon.request.get(src)).status()).toBe(401);
  await anon.close();

  await page.getByPlaceholder("Buscar en notas…").fill("regalo");
  await expect(page.getByText("Comprar regalo")).toBeVisible();
  await page.getByPlaceholder("Buscar en notas…").fill("");

  // Eliminar el audio
  await page.getByRole("button", { name: /^Ideas/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Eliminar audio" }).first().click();
  await expect(page.getByText("Audio eliminado").first()).toBeVisible();
  expect((await page.request.get(src)).status()).toBe(404);
  await page.keyboard.press("Escape");
});

test("recordatorio: suena a la hora, también para Mireya, posponer e historial", async () => {
  await page.goto("/recordatorios");
  await page.getByRole("button", { name: "Nuevo recordatorio" }).first().click();
  await page.getByPlaceholder("Ej.: Pagar la luz").fill("Llamar al médico");
  const at = await page.evaluate((zone) => {
    const d = new Date(Date.now() + 60_000);
    const f = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const g = (t: string) => f.find((x) => x.type === t)!.value;
    return { date: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour")}:${g("minute")}` };
  }, tz);
  await page.locator("input[type=date]").first().fill(at.date);
  await page.locator("input[type=time]").first().fill(at.time);
  await page.getByRole("switch", { name: /Compartir con Mireya/ }).click();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Recordatorio creado").first()).toBeVisible();

  const dlg = page.getByRole("alertdialog");
  await expect(dlg).toBeVisible({ timeout: 130_000 });
  await expect(dlg.getByText("Llamar al médico")).toBeVisible();
  await p2.reload();
  await expect(p2.getByRole("alertdialog")).toBeVisible({ timeout: 40_000 });

  await dlg.getByRole("button", { name: "Posponer" }).click();
  await dlg.getByRole("button", { name: "5 min", exact: true }).click();
  await expect(page.getByText("Pospuesto 5 minutos").first()).toBeVisible();
  await expect(dlg).toBeHidden();

  await page.goto("/recordatorios");
  await page.getByRole("tab", { name: "Historial" }).click();
  await expect(page.getByText("Sonó").first()).toBeVisible();
  await expect(page.getByText("Pospuesto").first()).toBeVisible();
});

test("preferencias: modo claro/oscuro persistente y vista previa de sonidos", async () => {
  await page.goto("/configuracion?tab=apariencia");
  await page.getByRole("button", { name: "Claro", exact: true }).click();
  await expect(page.getByText("Preferencia guardada").first()).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/light/);
  await page.getByRole("button", { name: "Cambiar a modo oscuro" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);

  await page.goto("/configuracion?tab=sonidos");
  await page.getByRole("button", { name: "Escuchar sonido" }).first().click();
  await page.waitForTimeout(500);
});

test("PWA: manifest, íconos, Service Worker y encabezados de seguridad", async () => {
  const res = await page.request.get("/manifest.webmanifest");
  const m = await res.json();
  expect(m).toMatchObject({
    name: expect.stringContaining("Mi Agenda"),
    short_name: "Mi Agenda",
    display: "standalone",
  });
  for (const icon of m.icons) expect((await page.request.get(icon.src)).status()).toBe(200);
  expect((await page.request.get("/icons/apple-touch-icon.png")).status()).toBe(200);
  expect((await page.request.get("/sw.js")).status()).toBe(200);
  expect((await page.request.get("/offline.html")).status()).toBe(200);
  await page.goto("/dashboard");
  await expect
    .poll(() => page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration())))
    .toBe(true);

  const html = await page.request.get("/");
  const h = html.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  // Ningún secreto del servidor en el HTML/JS público
  expect(await html.text()).not.toMatch(/DATABASE_URL|VAPID_PRIVATE|SETUP_SECRET|neondb_owner/);
});

test("despacho por cron: rechaza sin secreto y acepta con CRON_SECRET", async () => {
  expect((await page.request.post("/api/push-dispatch")).status()).toBe(401);
  expect(
    (
      await page.request.post("/api/push-dispatch", {
        headers: { authorization: "Bearer incorrecto-0123456789ab" },
      })
    ).status(),
  ).toBe(401);
  const ok = await page.request.post("/api/push-dispatch", {
    headers: { authorization: "Bearer cron-secret-e2e-0123456789" },
  });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ ok: true });
  // Acciones desde la notificación: exigen mismo origen y sesión
  expect((await page.request.post("/api/reminder-action", { data: {} })).status()).toBe(403);
});

test("límite de intentos de inicio de sesión", async ({ browser }) => {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  for (let i = 0; i < 6; i++) {
    await p.goto("/");
    // Esperar a que la página termine de cargar (si no, lo escrito se pierde al hidratar)
    await p.waitForLoadState("networkidle");
    await p.getByLabel("Correo electrónico").fill(MIREYA.email);
    await p.getByPlaceholder("Contraseña").fill("incorrecta");
    await p.getByRole("button", { name: "Entrar a mi agenda" }).click();
    // Esperar la respuesta del servidor antes del próximo intento
    await expect(p.getByRole("alert")).toBeVisible();
  }
  await expect(p.getByText(/Demasiados intentos/)).toBeVisible();
  await ctx.close();
});

test("celular: navegación inferior, menú y sin desbordes horizontales", async () => {
  for (const path of [
    "/dashboard",
    "/tareas",
    "/calendario",
    "/habitos",
    "/mi-dia",
    "/recordatorios",
    "/notas",
    "/salud",
    "/listas",
    "/configuracion",
    "/perfil",
  ]) {
    await p2.goto(path);
    await p2.waitForTimeout(600);
    const overflow = await p2.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `desborde en ${path}`).toBeLessThanOrEqual(0);
  }
  // Agenda del día visible en el panel: hoy y mañana
  await p2.goto("/dashboard");
  await expect(p2.getByRole("region", { name: "Tu agenda" })).toContainText("Hoy tenés");
  await p2.getByRole("tab", { name: /Mañana/ }).click();
  await expect(p2.getByRole("region", { name: "Tu agenda" })).toContainText("Mañana tenés");
  // Instalar la app: aviso destacado y botón siempre visible para la persona invitada
  await p2.goto("/dashboard");
  await expect(p2.getByRole("region", { name: "Instalar la app" })).toBeVisible();
  await p2
    .getByRole("button", { name: /Instalar/ })
    .first()
    .click();
  await expect(p2.getByRole("dialog", { name: "Instalar Mi Agenda" })).toBeVisible();
  await expect(p2.getByText("Android (Chrome)")).toBeVisible();
  await p2.keyboard.press("Escape");
  await p2.getByRole("button", { name: "Abrir menú" }).click();
  await p2.getByRole("link", { name: "Hábitos y salud" }).click();
  await p2.waitForURL("**/habitos");
});

test("salud: Mireya registra su presión, ve la referencia y queda privada", async () => {
  await p2.goto("/salud");
  await expect(p2.getByText("Todavía no registraste presión arterial.")).toBeVisible();
  await p2.getByRole("button", { name: "Nueva medición" }).first().click();
  await p2.getByLabel("Máxima").fill("145");
  await p2.getByLabel("Mínima").fill("92");
  await p2.getByRole("textbox", { name: "Pulso" }).fill("70");
  await expect(p2.getByText("Referencia: Hipertensión etapa 2")).toBeVisible();
  await p2.getByRole("button", { name: "Guardar" }).click();
  await expect(p2.getByText("145/92 · 70 lpm").first()).toBeVisible();
  // Valor imposible: lo rechaza el servidor
  await p2.getByRole("button", { name: "Nueva medición" }).first().click();
  await p2.getByLabel("Máxima").fill("80");
  await p2.getByLabel("Mínima").fill("120");
  await p2.getByRole("button", { name: "Guardar" }).click();
  await expect(p2.getByText(/La mínima tiene que ser menor/)).toBeVisible();
  await p2.keyboard.press("Escape");
  // Mauro no ve las mediciones de Mireya
  await page.goto("/salud");
  await expect(page.getByText("Todavía no registraste presión arterial.")).toBeVisible();
});

test("plataforma: solo el propietario la ve; crea un cliente aislado, lo suspende y bloquea el ingreso", async ({
  browser,
}) => {
  await p2.goto("/admin");
  await expect(p2.getByText("Sin acceso")).toBeVisible();

  await page.goto("/admin");
  await expect(page.getByText("Espacio de Mauro")).toBeVisible();
  await page.getByRole("button", { name: "Nuevo cliente" }).click();
  await page.getByLabel("Nombre del cliente o espacio").fill("Consultorio Pérez");
  await page.getByLabel("Correo del administrador del cliente").fill("perez@e2e.local");
  await page.getByRole("button", { name: "Crear e invitar" }).click();
  const link = await page.getByRole("textbox", { name: "Enlace", exact: true }).inputValue();
  expect(link).toContain("/invitacion?token=");
  await page.getByRole("button", { name: "Listo" }).click();
  await expect(page.getByText("Consultorio Pérez")).toBeVisible();

  const ctx = await newContext(browser);
  const p3 = await ctx.newPage();
  await p3.goto(link);
  await p3.getByLabel("Nombre").fill("Dra. Pérez");
  await p3.getByPlaceholder("Elegí una contraseña (mín. 8)").fill("PerezPass123!");
  await p3.getByPlaceholder("Repetí la contraseña").fill("PerezPass123!");
  await p3.getByRole("button", { name: "Crear mi cuenta" }).click();
  await p3.waitForURL("**/dashboard");
  // Espacio nuevo: no ve nada de Mauro ni Mireya y no tiene con quién compartir todavía
  await p3.goto("/tareas");
  await p3.getByRole("tab", { name: /Todas/ }).click();
  await expect(p3.getByText(/Pagar la luz/)).toHaveCount(0);
  await p3.goto("/configuracion?tab=usuarios");
  await expect(p3.getByText(/1 de 2 usuarios/)).toBeVisible();
  await expect(p3.getByText("Mireya")).toHaveCount(0);

  // Registrar un pago y luego suspender
  await page.getByText("Consultorio Pérez").click();
  await page.getByRole("tab", { name: /Pagos/ }).click();
  await page.getByLabel(/Monto/).fill("5000");
  await page.getByRole("button", { name: "Registrar pago" }).click();
  await expect(page.getByText("Pago registrado")).toBeVisible();
  await page.getByRole("tab", { name: "Datos y plan" }).click();
  await page.getByRole("button", { name: "Suspender" }).click();
  await expect(page.getByText("Cambios guardados")).toBeVisible();

  await p3.goto("/dashboard");
  await p3.waitForURL("**/");
  await p3.getByLabel("Correo electrónico").fill("perez@e2e.local");
  await p3.getByPlaceholder("Contraseña").fill("PerezPass123!");
  await p3.getByRole("button", { name: "Entrar a mi agenda" }).click();
  await expect(p3.getByText(/está suspendido/)).toBeVisible();
  await ctx.close();
});

test("listas: plantilla de viaje, agregar, editar, marcar, recordatorio, audio, dictado y persistencia", async () => {
  await page.goto("/listas");
  await page.getByRole("button", { name: /Preparar viaje/ }).click();
  await page.getByLabel("Destino").fill("Bariloche");
  // Los números se pueden borrar y reescribir; la ropa acompaña a los días
  const days = page.getByLabel("Días", { exact: true });
  await days.fill("");
  await expect(days).toHaveValue("");
  await days.pressSequentially("12");
  await expect(page.getByLabel("Mudas de ropa")).toHaveValue("12");
  await page.getByRole("button", { name: "7 días" }).click();
  await expect(days).toHaveValue("7");
  await page.getByLabel("Cantidad de maletas").fill("2");
  await page.getByLabel("Mudas de ropa").fill("6");
  await page.getByLabel("Mudas de ropa").blur();
  await page.getByRole("button", { name: "Crear lista" }).click();
  await page.waitForURL(/\/listas\?id=/);
  await expect(page.getByRole("heading", { name: "Preparar viaje" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Maletas y equipaje" })).toContainText("x2");
  // Lista larga: las categorías arrancan cerradas (salvo la primera) y se abren al tocarlas
  const ropa = page.getByRole("region", { name: "Ropa" });
  await expect(ropa).toContainText("0 de 6");
  await ropa.getByRole("button", { name: /Ropa/ }).click();
  await expect(ropa).toContainText("Remeras / camisas x6");
  await expect(page.getByText(/^0 de \d+ completados/)).toBeVisible();

  // Agregar varios escribiendo
  const quick = page.getByRole("textbox", { name: "Nuevo elemento" });
  await quick.fill("Paraguas, Linterna");
  await page.getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(page.getByText("2 elementos agregados")).toBeVisible();

  // Marcar y desmarcar: el progreso cambia
  await page.getByRole("checkbox", { name: "Marcar Paraguas" }).click();
  await expect(page.getByText(/^1 de \d+ completados/)).toBeVisible();
  await page.getByRole("checkbox", { name: "Desmarcar Paraguas" }).click();
  await expect(page.getByText(/^0 de \d+ completados/)).toBeVisible();

  // Editar con observaciones y recordatorio
  await page.getByRole("button", { name: "Editar Linterna" }).click();
  const dlg = page.getByRole("dialog", { name: "Editar elemento" });
  await dlg.getByLabel("Elemento", { exact: true }).fill("Linterna con pilas");
  await dlg.getByRole("textbox", { name: "Observaciones" }).fill("La chica del cajón");
  await dlg.getByRole("switch", { name: /Recordatorio/ }).click();
  await dlg.getByLabel("Día", { exact: true }).fill(tomorrow());
  await dlg.getByLabel("Hora", { exact: true }).fill("10:00");
  await dlg.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Guardado · te vamos a avisar")).toBeVisible();
  await expect(page.getByText("La chica del cajón")).toBeVisible();
  await page.goto("/recordatorios");
  await expect(page.getByText("Preparar viaje: Linterna con pilas")).toBeVisible();
  await page.goBack();

  // Nota de audio: grabar, escuchar, confirmar y guardar
  await page.getByRole("button", { name: "Grabar audio" }).first().click();
  await expect(page.getByText(/Grabando…/)).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /Detener/ }).click();
  await expect(page.getByLabel("Grabación sin guardar")).toBeVisible();
  await page.getByRole("button", { name: "Guardar audio" }).click();
  await expect(page.getByText("Nota de audio guardada")).toBeVisible();
  await expect(page.getByLabel("Nota de audio")).toHaveCount(1);
  const audioOk = await page.evaluate(async () => {
    const src = (document.querySelector('audio[aria-label="Nota de audio"]') as HTMLAudioElement)
      .src;
    const r = await fetch(src);
    return r.ok && (r.headers.get("content-type") ?? "").startsWith("audio/");
  });
  expect(audioOk).toBe(true);

  // Dictado: se simula SOLO el servicio de reconocimiento del navegador (no disponible sin internet en las pruebas)
  await page.evaluate(() => {
    class FakeRecognition {
      lang = "";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(() => {
          this.onresult?.({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: "cepillo de dientes coma cargador" } }],
          });
          this.onend?.();
        }, 200);
      }
      stop() {}
      abort() {}
    }
    for (const name of ["SpeechRecognition", "webkitSpeechRecognition"]) {
      Object.defineProperty(window, name, {
        value: FakeRecognition,
        configurable: true,
        writable: true,
      });
    }
  });
  await page.getByRole("button", { name: "Dictar por voz" }).click();
  await expect(quick).toHaveValue("cepillo de dientes coma cargador");
  await page.getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(page.getByText("2 elementos agregados")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Marcar Cepillo de dientes" })).toBeVisible();

  // Persistencia: recargar y volver
  await page.reload();
  await expect(page.getByText("Linterna con pilas")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Marcar Cargador" })).toBeVisible();
  await expect(page.getByLabel("Nota de audio")).toHaveCount(1);

  // Eliminar uno, eliminar seleccionados y limpiar completados (con confirmación)
  await page.getByRole("button", { name: "Eliminar Paraguas" }).click();
  await expect(page.getByText("Elemento eliminado")).toBeVisible();
  await page.getByRole("button", { name: "Seleccionar" }).click();
  await page.getByRole("checkbox", { name: "Seleccionar Cargador" }).check();
  await page.getByRole("checkbox", { name: "Seleccionar Cepillo de dientes" }).check();
  await page.getByRole("button", { name: "Eliminar seleccionados (2)" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
  await expect(page.getByText("2 elementos eliminados")).toBeVisible();
  await page.getByRole("checkbox", { name: "Marcar Linterna con pilas" }).click();
  await page.getByRole("tab", { name: /Completados/ }).click();
  await expect(page.getByText("Linterna con pilas")).toBeVisible();
  await page.getByRole("button", { name: "Limpiar completados" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
  await expect(page.getByText("1 completados eliminados")).toBeVisible();

  // Volver a Mis listas: se ve el progreso
  await page.getByRole("link", { name: "Mis listas" }).click();
  await expect(page.getByRole("button", { name: /Preparar viaje.*completados/s })).toBeVisible();
});

test("listas: son privadas y funcionan en el celular", async () => {
  // Acceso directo: botón "Lista" del panel abre la creación; la barra inferior lleva a Listas
  await p2.goto("/dashboard");
  await p2.getByRole("link", { name: "Lista", exact: true }).click();
  await expect(p2.getByRole("dialog", { name: "Nueva lista" })).toBeVisible();
  await p2.keyboard.press("Escape");
  await p2.goto("/dashboard");
  await p2.locator("nav").getByRole("link", { name: "Listas", exact: true }).last().click();
  await p2.waitForURL(/\/listas$/);
  await expect(p2.getByText("Preparar viaje")).toHaveCount(1); // solo la tarjeta de plantilla
  await p2.getByRole("button", { name: "Lista en blanco" }).click();
  await p2.getByLabel("Nombre").fill("Compras de Mireya");
  await p2.getByRole("button", { name: "Crear lista" }).click();
  await p2.waitForURL(/\/listas\?id=/);
  await p2.getByRole("textbox", { name: "Nuevo elemento" }).fill("Leche");
  await p2.getByRole("button", { name: "Agregar", exact: true }).click();
  await p2.getByRole("checkbox", { name: "Marcar Leche" }).click();
  await expect(p2.getByText(/^1 de 1 completados/)).toBeVisible();
  await expect(p2.getByText("100%", { exact: true })).toBeVisible();
  const overflow = await p2.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
});

test("sin errores de JavaScript durante todo el recorrido", () => {
  expect(jsErrors).toEqual([]);
});
