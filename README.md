# LifeSync — Agenda personal de Mauro y Mireya

Agenda privada para dos personas, con cuentas separadas, datos en PostgreSQL (Neon) y la estética violeta/lavanda original.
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
| **Notas** (`/notas`) | Crear, editar, eliminar, buscar, categorías, favoritas, asociar a fecha, compartir y **grabación de voz real** (MediaRecorder, guardada en la base). |
| **Perfil** (`/perfil`) | Nombre, correo, foto, teléfono, fecha de nacimiento, cambio de contraseña, sesiones abiertas y cierre de sesión en todos los dispositivos. |
| **Configuración** (`/configuracion`) | General (zona horaria, formato de fecha, inicio de semana), Apariencia (oscuro/claro/automático), Sonidos (con vista previa y sonido personalizado), Vibración, Notificaciones (push por dispositivo, prueba, horario de silencio), Categorías, Privacidad (qué compartís y qué te compartieron), Usuarios (solo administrador) e Instalar app. |

La campanita (arriba a la derecha) muestra recordatorios disparados, elementos compartidos y avisos del sistema. La búsqueda global encuentra tareas, eventos, recordatorios y notas.

## Seguridad y privacidad

- Login con correo y contraseña; contraseñas con **scrypt** (sal aleatoria, comparación en tiempo constante).
- Sesiones opacas en cookie **HttpOnly + Secure (producción) + SameSite=Lax**; en la base solo se guarda el hash SHA‑256 del token. Renovación deslizante de 30 días.
- La identidad **siempre** sale de la sesión en el servidor. Cada lectura/escritura verifica dueño o permiso explícito (`shared_items`).
- Todo es privado por defecto. Se comparten solo tareas, eventos, recordatorios, notas y listas, con permiso “solo ver” o “puede editar”. Hábitos, medicamentos, perfil y preferencias nunca se comparten.
- Sin registro público: la primera cuenta se crea en `/setup` con `SETUP_SECRET`; las demás solo por invitación (máximo `MAX_USERS`, por defecto 2).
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
| `MAX_USERS` | No | Por defecto 2. |
| `RESEND_API_KEY` / `MAIL_FROM` | No | Envío de invitaciones y recuperación por correo. Sin esto, los enlaces se copian desde Configuración → Usuarios. |
| `PUSH_DISPATCH_SECRET` | No | Habilita `POST /api/push-dispatch` para un disparador externo opcional. |

## Puesta en marcha

```sh
bun install
cp .env.example .env          # completar DATABASE_URL, SETUP_SECRET, etc.
bun run db:migrate            # crea las tablas en Neon (migraciones versionadas en db/migrations)
bun run vapid                 # genera las claves VAPID para Web Push
bun run dev
```

En Vercel el build detecta `VERCEL` y compila con el preset `vercel` de Nitro (funciones Node.js). Las migraciones se corren una vez contra Neon con `DATABASE_URL=… bun run db:migrate` (no se ejecutan en cada deploy).

## Crear las dos cuentas

1. Abrí `/setup` (o el enlace “Crear la cuenta del administrador” en el login). Ingresá `SETUP_SECRET`, tu nombre, correo y contraseña → cuenta de **Mauro (administrador)**.
2. En **Configuración → Usuarios → Invitar**, escribí el correo de Mireya. Se genera un enlace de un solo uso (válido 7 días). Si Resend está configurado también se envía por correo; si no, copialo y mandáselo.
3. Mireya abre el enlace en su celular o computadora, elige su contraseña y entra a su propio espacio.
4. Si alguien olvida la contraseña: “¿Olvidaste tu contraseña?” (con correo configurado), o el administrador genera un enlace en Configuración → Usuarios. Último recurso: `DATABASE_URL=… bun run user:reset-password correo "NuevaClave123"`.

## Instalar como app (PWA)

Incluye manifest, Service Worker, íconos 192/512 (+ maskable), Apple Touch Icon, pantalla sin conexión y `display: standalone`.

- **Android (Chrome):** menú ⋮ → *Instalar app*.
- **iPhone (Safari):** Compartir → *Agregar a pantalla de inicio*. Para notificaciones push, abrir la app desde el ícono (iOS 16.4+) y activarlas en Configuración → Notificaciones.
- **Computadora:** ícono de instalación en la barra de direcciones de Chrome/Edge.

## Tablas

`users`, `sessions`, `login_attempts`, `password_resets`, `invitations`, `user_preferences`, `notification_preferences`, `notification_devices`, `notifications`, `categories`, `tasks`, `task_subtasks`, `habits`, `habit_completions`, `calendar_events`, `reminders`, `reminder_history`, `notes`, `note_attachments`, `routines`, `routine_items`, `routine_checks`, `shared_items` (+ `schema_migrations`).

## Cómo funcionan los avisos (y sus límites)

- **App abierta** (pestaña o PWA en primer plano): el navegador consulta cada 20 s los avisos vencidos y los de los próximos 15 minutos, y programa un temporizador exacto. Al sonar: alarma a pantalla completa, sonido elegido (Web Audio), vibración y notificación del sistema si la app está en segundo plano. Las acciones (posponer/descartar/atendido) se guardan en la base.
- **App cerrada:** Web Push real (VAPID, suscripción por dispositivo). Como el proyecto no usa cron, el servidor envía los push pendientes **cada vez que algún dispositivo de los dos tiene la app abierta** (máximo cada 30 s). Si ninguno la tiene abierta, el push puede llegar tarde. Para garantizarlo habría que agregar un disparador periódico externo a `POST /api/push-dispatch` (soportado, pero no incluido a propósito).
- El push usa el sonido del sistema del celular; el sonido personalizado, el volumen y la vibración larga solo aplican con la app abierta. iPhone no soporta `navigator.vibrate`.
- Los navegadores bloquean el audio hasta el primer toque en la página; si una alarma suena antes, aparece un botón “Tocá para activarlo”. La app nunca reproduce sonidos al abrirse.

## Scripts

`dev`, `build`, `lint`, `typecheck`, `db:migrate`, `vapid`, `user:reset-password`.

Este proyecto sigue conectado a [Lovable](https://lovable.dev/projects/fa421b32-2cfb-4e55-9857-81803dc05da7).
