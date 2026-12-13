// Genera un par de claves VAPID para Web Push. Copiá el resultado a las variables de entorno.
import { generateVAPIDKeys } from "web-push";
const keys = generateVAPIDKeys();
console.log("VAPID_PUBLIC_KEY=" + keys.publicKey);
console.log("VAPID_PRIVATE_KEY=" + keys.privateKey);
