import { resetDatabase } from "../integration/setup";

/** Base de prueba limpia antes de los flujos de extremo a extremo. */
export default async function globalSetup() {
  if (!process.env.E2E_BASE_URL) await resetDatabase();
}
