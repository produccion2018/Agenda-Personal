# Mi Agenda — agenda personal multiempresa

Agenda privada con cuentas separadas y espacios de trabajo aislados (parejas, familias o equipos), datos en PostgreSQL (Neon) y la estética violeta/lavanda original. El espacio original "Mauro y Mireya" conserva todos sus datos.
Stack: React 19 + TanStack Start/Router/Query + TypeScript + Tailwind 4 + Zod + PostgreSQL (`pg`) + Web Push.

## Módulos

| Pantalla | Qué hace |
| --- | --- |
| **Panel** (`/dashboard`) | Saludo, fecha, día y hora en vivo; tareas de hoy y vencidas; próximos compromisos (7 días); recordatorios próximos; hábitos del día; Mi día; notificaciones; notas recientes; completadas hoy; progreso diario y semanal calculado con datos reales. |
| **Mi día** (`/mi-dia`) | Listas de control diarias (se reinician cada día y queda historial de 60 días), porcentaje, pendientes y completados. Lista sugerida opcional. Compartibles. |
| **Tareas** (`/tareas`) | Título, descripción, categoría, prioridad, estados (pendiente, en progreso, completada, aplazada, cancelada), fecha/hora, subtareas, notas, etiquetas, repetición y recordatorio. Vistas: Hoy, Mañana, Esta semana, Próximas, Vencidas, Sin fecha, Completadas, Todas. Filtros y búsqueda. Editar, duplicar, eliminar, completar. Al completar una tarea recurrente se crea la siguiente. |
| **Calendario** (`/calendario`) | Vistas Día, Semana, Mes y Agenda. Eventos con horario o de todo el día, varios días, lugar, categoría, repetición (con fecha de fin), alerta y opción de compartir. Muestra también las tareas de cada fecha. |
| **Recordatorios** (`/recordatorios`) | Fecha, hora, repetición, sonido, volumen, repeticiones del sonido, modo alarma, vibración, posponer, descartar, atendido, historial. Las alertas de tareas, eventos y hábitos aparecen acá. |
| **Hábitos y salud** (`/habitos`) | Diarios, X veces por semana o días específicos; horarios, objetivo, recordatorios, rachas, historial y estadísticas. Medicamentos: cada toma se marca **realizada u omitida**; la indicación se guarda tal como la escribe el usuario (la app no sugiere ni modifica dosis). |
| **Mediciones de salud** (`/salud`) | Presión arterial (máxima/mínima/pulso), glucosa, peso, saturación, temperatura y pulso. Referencia orientativa (presión: AHA/ACC 2025; glucosa: ADA), gráfico de evolución, promedio, historial y exportación CSV. **Siempre privado** (no se comparte ni dentro del espacio). No diagnostica ni sugiere tratamientos. |
| **Plataforma** (`/admin`, solo propietario) | Clientes (espacios), usuarios, quién invitó a quién, dispositivos, último uso, estados, planes, precios, pruebas, límites, pagos manuales y actividad. Nunca muestra el contenido privado de los clientes. |
| **Listas y Checklist** (`/listas`) | Listas privadas con categoría, descripción, fecha límite, progreso, duplicar, archivar y eliminar. Plantillas: viaje (maletas, tipo, equipaje de mano, ropa, zapatos, objetos propios, clima → elementos sugeridos por categoría), supermercado y mudanza. Elementos con observaciones, fecha límite, recordatorio (push + alarma, nunca se completan solos), filtro Todos/Pendientes/Completados, eliminar seleccionados y limpiar completados con confirmación. Dictado por voz (Web Speech API, separa varios elementos con comas) y notas de audio por lista o por elemento con escucha previa antes de guardar. |
| **Notas** (`/notas`) | Crear, editar, eliminar, buscar, categorías, favoritas, asociar a fecha, compartir y **grabación de voz real** (MediaRecorder, guardada en la base). |
| **Perfil** (`/perfil`) | Nombre, correo, foto, teléfono, fecha de nacimiento, cambio de contraseña, sesiones abiertas y cierre de sesión en todos los dispositivos. |
| **Configuración** (`/configuracion`) | General (zona horaria, formato de fecha, inicio de semana), Apariencia (oscuro/claro/automático), Sonidos (con vista previa y sonido personalizado), Vibración, Notificaciones (push por dispositivo, prueba, horario de silencio), Categorías, Privacidad (qué compartís y qué te compartieron), Mi espacio (solo administradores del espacio: invitar, roles, quitar acceso) e Instalar app. |

La campanita (arriba a la derecha) muestra recordatorios disparados, elementos compartidos y avisos del sistema. La búsqueda global encuentra tareas, eventos, recordatorios y notas.

## Multiempresa, clientes y cobros

**Arquitectura.** Cada cuenta pertenece a un único espacio (`users.workspace_id`, obligatorio). Los datos siguen siendo de cada persona (`owner_id`): nadie ve lo de otro salvo que se lo compartan. El aislamiento entre clientes está en el backend y en la base, no solo en pantalla:

- `assertAccess` exige que dueño y usuario estén en el mismo espacio.
- Compartir solo acepta miembros del mismo espacio, y un trigger (`check_share_same_workspace`) lo impide en la base aunque falle el código.
- Invitaciones, enlaces de contraseña y gestión de miembros se filtran por espacio.

**Roles.**

- **Propietario de la plataforma** (`is_superadmin`, la primera cuenta): ve el panel `/admin` y nunca queda bloqueado.
- **Administrador del espacio**: invita, cambia roles y quita o devuelve el acceso dentro de su espacio.
- **Miembro**: usa la agenda y comparte con quien elija de su espacio.

**Crear un cliente.** En Plataforma → *Nuevo cliente* se cargan nombre, tipo, plan, estado, precio, límites y contacto, y el correo del administrador del cliente. Se genera un enlace de invitación (7 días, un solo uso) para mandar por WhatsApp o correo. Esa persona crea su usuario y contraseña, y desde Configuración → Mi espacio invita al resto.

**Compartir.** Todo es privado por defecto. Al compartir una tarea, evento, recordatorio, nota o lista se elige con quién del espacio (o con todos) y si puede ver o editar.

**Estados.**

| Estado | Efecto |
| --- | --- |
| Gratuito | Sin cargo. |
| Prueba | Pasa a *vencido* sola al llegar `trial_ends_at`. |
| Pago pendiente | Puede usar la app, pero ve un aviso. |
| Activo | Normal. Pasa a *vencido* 3 días después de `paid_until`. |
| Vencido / Suspendido / Dado de baja | No puede ingresar, no recibe push y se cierran sus sesiones. Los datos no se borran. |

**Planes.** Son configurables en Plataforma → Planes. Cada espacio puede tener límites y precio propios.

| Plan | Usuarios simultáneos | Dispositivos por persona | Prueba |
| --- | --- | --- | --- |
| Gratuito | 2 | 3 | — |
| Pareja | 2 | 3 | 14 días |
| Familia | 6 | 3 | 14 días |
| Equipo | 15 | 3 | 14 días |

- *Usuarios* cuenta las cuentas activas más las invitaciones pendientes.
- *Dispositivos por persona* limita las sesiones abiertas (al superarlo se cierra la más vieja) y los dispositivos con push.
- El espacio "Mauro y Mireya" quedó como Gratuito, con 2 usuarios y 5 dispositivos.

**Cobros.** Son manuales; no hay ninguna pasarela ni cobro automático. En la ficha del cliente, la pestaña *Pagos* sirve para registrar lo que te pagaron: monto, fecha, hasta cuándo cubre, medio y comprobante. Al registrar un pago se extiende `paid_until` y el espacio queda activo. Desde *Datos y plan* activás, suspendés o das de baja un cliente, y elegís si paga o es sin cargo. Todo queda en el historial de actividad.

## Seguridad y privacidad

- Login con correo y contraseña; contraseñas con **scrypt** (sal aleatoria, comparación en tiempo constante).
- Sesiones opacas en cookie **HttpOnly + Secure (producción) + SameSite=Lax**; en la base solo se guarda el hash SHA‑256 del token. Renovación deslizante de 30 días.
- La identidad **siempre** sale de la sesión en el servidor. Cada lectura/escritura verifica dueño o permiso explícito (`shared_items`).
- Todo es privado por defecto. Se comparten solo tareas, eventos, recordatorios, notas y listas, con permiso “solo ver” o “puede editar”. Hábitos, medicamentos, perfil y preferencias nunca se comparten.
- Sin registro público: la primera cuenta se crea en `/setup` con `SETUP_SECRET`; las demás solo por invitación, respetando el límite del plan de cada espacio.
- Límite de intentos: 5 fallidos por correo o 20 por IP cada 15 minutos.
- Protección CSRF: middleware de TanStack Start para funciones del servidor + verificación de origen en `/api/reminder-action` + SameSite.
- Consultas 100% parametrizadas y validación con Zod en todas las entradas.

## Variables de entorno

Ver `.env.example`. En Vercel → *Settings → Environment Variables*:

| Variable | Obligatoria | Para qué |
| --- | --- | --- |
| `DATABASE_URL` | Sí | Connection string **pooled** de Neon (`…-pooler…/neondb?sslmode=require`). |
| `SETUP_SECRET` | Sí (para el primer uso) | Clave para crear la cuenta del administrador en `/setup`. |
| `APP_URL` | Recomendada | URL pública, usada en enlaces de invitación y recuperación. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Para push | Generalas con `bun run vapid`. |
| `RESEND_API_KEY` / `MAIL_FROM` | No | Envío de invitaciones y recuperación por correo. Sin esto, los enlaces se copian desde Configuración → Usuarios. |
| `CRON_SECRET` | Sí (para push con la app cerrada) | Mín. 16 caracteres. Vercel lo envía solo en la tarea programada; también sirve para un cron externo (`Authorization: Bearer …`). |
| `PUSH_DISPATCH_SECRET` | No | Alternativa a `CRON_SECRET` para un disparador externo. |

Secretos de GitHub (Settings → Secrets → Actions) para la copia diaria: `NEON_DATABASE_URL` y `BACKUP_PASSPHRASE`.

## Puesta en marcha

```sh
bun install
cp .env.example .env          # completar DATABASE_URL, SETUP_SECRET, etc.
bun run db:migrate            # crea las tablas en Neon (migraciones versionadas en db/migrations)
bun run vapid                 # genera las claves VAPID para Web Push
bun run dev
```

En Vercel el build detecta `VERCEL` y compila con el preset `vercel` de Nitro (funciones Node.js). Las migraciones se corren una vez contra Neon con `DATABASE_URL=… bun run db:migrate` (no se ejecutan en cada deploy).

## Crear las primeras cuentas

1. Abrí `/setup` (o el enlace “Crear la cuenta del administrador” en el login). Ingresá `SETUP_SECRET`, tu nombre, correo y contraseña → cuenta de **Mauro (administrador)**.
2. En **Configuración → Mi espacio → Invitar**, escribí el correo de Mireya. Se genera un enlace de un solo uso (válido 7 días). Si Resend está configurado también se envía por correo; si no, copialo y mandáselo.
3. Mireya abre el enlace en su celular o computadora, elige su contraseña y entra a su propio espacio.
4. Si alguien olvida la contraseña: “¿Olvidaste tu contraseña?” (con correo configurado), o el administrador del espacio genera un enlace en Configuración → Mi espacio. Último recurso: `DATABASE_URL=… bun run user:reset-password correo "NuevaClave123"`.

## Instalar como app (PWA)

Incluye manifest, Service Worker, íconos 192/512 (+ maskable), Apple Touch Icon, pantalla sin conexión y `display: standalone`.

- **Android (Chrome):** menú ⋮ → *Instalar app*.
- **iPhone (Safari):** Compartir → *Agregar a pantalla de inicio*. Para notificaciones push, abrir la app desde el ícono (iOS 16.4+) y activarlas en Configuración → Notificaciones.
- **Computadora:** ícono de instalación en la barra de direcciones de Chrome/Edge.

## Tablas

`users`, `sessions`, `login_attempts`, `password_resets`, `invitations`, `user_preferences`, `notification_preferences`, `notification_devices`, `notifications`, `categories`, `tasks`, `task_subtasks`, `habits`, `habit_completions`, `calendar_events`, `reminders`, `reminder_history`, `notes`, `note_attachments`, `routines`, `routine_items`, `routine_checks`, `shared_items`, `push_deliveries`, `dispatch_runs`, `plans`, `workspaces`, `payments`, `activity_log`, `health_measurements` (+ `schema_migrations`).

## Cómo funcionan los avisos (y sus límites)

- **App abierta** (pestaña o PWA en primer plano): el navegador consulta cada 20 s los avisos vencidos y los de los próximos 15 minutos, y programa un temporizador exacto. Al sonar: alarma a pantalla completa, sonido elegido (Web Audio), vibración y notificación del sistema si la app está en segundo plano. Las acciones (posponer/descartar/atendido) se guardan en la base.
- **App cerrada:** Web Push real (VAPID, suscripción por dispositivo). La tarea programada de Vercel (`vercel.json` → `schedules`) llama a `/api/push-dispatch` cada 15 minutos (máximo del plan Hobby, con hasta 15 min de demora variable). Para avisos al minuto, configurá además un cron externo gratuito (p. ej. cron-job.org) cada 1 minuto con `Authorization: Bearer <CRON_SECRET>`. También se despacha cada vez que alguien abre la app.
- Cada aviso se encola por dispositivo en `push_deliveries`: se marca *enviado* solo después de que el servicio push lo confirma. Si falla, se reintenta (1, 2, 5 y 15 min, hasta 5 veces). Los dispositivos dados de baja se eliminan, y no se envía si el aviso ya se atendió o tiene más de 6 h. Los envíos concurrentes no se duplican (`FOR UPDATE SKIP LOCKED` + clave única), y cada corrida queda en `dispatch_runs`.
- No es una alarma garantizada al segundo: depende del servicio push del sistema operativo y del ahorro de batería del celular.
- El push usa el sonido del sistema del celular; el sonido personalizado, el volumen y la vibración larga solo aplican con la app abierta. iPhone no soporta `navigator.vibrate`.
- Los navegadores bloquean el audio hasta el primer toque en la página; si una alarma suena antes, aparece un botón “Tocá para activarlo”. La app nunca reproduce sonidos al abrirse.

## Pruebas

```sh
# Base PostgreSQL LOCAL y vacía (las pruebas la borran; se niegan a usar Neon)
export TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/miagenda_test
bun run test:unit           # utilidades, fechas, repetición, salud
bun run test:integration    # seguridad, privacidad, multiempresa, push, copias
bun run build:node && PLAYWRIGHT_CHROMIUM_EXECUTABLE=/ruta/a/chrome bun run test:e2e   # navegador real
bun run typecheck && bun run lint
```

## Copias de seguridad

- `DATABASE_URL=… BACKUP_PASSPHRASE=… bun run db:backup` genera un JSON comprimido y cifrado (AES-256-GCM) en `backups/`.
- `bun run db:restore archivo` restaura en una base vacía (o `--force`).
- `.github/workflows/backup.yml` hace la copia todos los días, **solo si** cargás los secretos `NEON_DATABASE_URL` y `BACKUP_PASSPHRASE` en GitHub. Se guarda 30 días como artefacto.
- Neon (plan gratuito) permite volver a cualquier punto de las últimas 6 h. Los snapshots programados de Neon requieren un plan pago.

## Scripts

`dev`, `build`, `build:node`, `lint`, `typecheck`, `test`, `test:unit`, `test:integration`, `test:e2e`, `db:migrate`, `db:backup`, `db:restore`, `vapid`, `user:reset-password`.

Este proyecto sigue conectado a [Lovable](https://lovable.dev/projects/fa421b32-2cfb-4e55-9857-81803dc05da7).
