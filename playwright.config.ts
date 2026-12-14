import { defineConfig, devices } from "@playwright/test";
import { generateVAPIDKeys } from "web-push";

/**
 * Pruebas de extremo a extremo (navegador real contra la app compilada y una base de PRUEBA).
 * Uso: ver README → "Pruebas". Necesita TEST_DATABASE_URL (base local vacía).
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;
const chrome = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const vapid = generateVAPIDKeys(); // claves efímeras solo para la prueba

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 240_000,
  expect: { timeout: 20_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    timezoneId: "America/Argentina/Buenos_Aires",
    locale: "es-AR",
    launchOptions: {
      ...(chrome ? { executablePath: chrome } : {}),
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "node .output/server/index.mjs",
        url: `${baseURL}/manifest.webmanifest`,
        reuseExistingServer: false,
        timeout: 60_000,
        env: {
          PORT: String(PORT),
          NODE_ENV: "production",
          DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
          SETUP_SECRET: "clave-instalacion-e2e",
          APP_URL: baseURL,
          VAPID_PUBLIC_KEY: vapid.publicKey,
          VAPID_PRIVATE_KEY: vapid.privateKey,
          CRON_SECRET: "cron-secret-e2e-0123456789",
        },
      },
});
