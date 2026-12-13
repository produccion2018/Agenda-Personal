-- LifeSync — esquema inicial
-- Agenda privada para dos usuarios. Todas las entidades personales tienen owner_id.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ───────────── Usuarios y sesiones ─────────────
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  name          text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  phone         text,
  birthday      date,
  bio           text,
  avatar_id     uuid,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

CREATE TABLE sessions (
  id           text PRIMARY KEY,            -- sha256 del token de la cookie
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_agent   text,
  ip           text,
  expires_at   timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE login_attempts (
  id         bigserial PRIMARY KEY,
  email      text NOT NULL,
  ip         text,
  success    boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_attempts_email_idx ON login_attempts (lower(email), created_at DESC);
CREATE INDEX login_attempts_ip_idx ON login_attempts (ip, created_at DESC);

CREATE TABLE password_resets (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invitations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email       text NOT NULL,
  name        text,
  token_hash  text NOT NULL UNIQUE,
  invited_by  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ───────────── Preferencias ─────────────
CREATE TABLE user_preferences (
  user_id          uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme            text NOT NULL DEFAULT 'system' CHECK (theme IN ('dark', 'light', 'system')),
  timezone         text NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
  date_format      text NOT NULL DEFAULT 'dd/MM/yyyy',
  week_starts_on   smallint NOT NULL DEFAULT 1 CHECK (week_starts_on IN (0, 1)),
  sounds_enabled   boolean NOT NULL DEFAULT true,
  volume           smallint NOT NULL DEFAULT 70 CHECK (volume BETWEEN 0 AND 100),
  reminder_sound   text NOT NULL DEFAULT 'campanilla',
  alarm_sound      text NOT NULL DEFAULT 'despertador',
  custom_sound_id  uuid,
  vibration        boolean NOT NULL DEFAULT true,
  share_by_default boolean NOT NULL DEFAULT false,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notification_preferences (
  user_id       uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  in_app        boolean NOT NULL DEFAULT true,
  browser       boolean NOT NULL DEFAULT true,
  push          boolean NOT NULL DEFAULT true,
  notify_shared boolean NOT NULL DEFAULT true,
  quiet_start   time,
  quiet_end     time,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notification_devices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint     text NOT NULL UNIQUE,
  p256dh       text NOT NULL,
  auth         text NOT NULL,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

-- Bandeja de la campanita (notificaciones dentro de la app)
CREATE TABLE notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL,              -- reminder | shared | system
  title      text NOT NULL,
  body       text,
  link       text,
  ref_id     uuid,
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

-- ───────────── Categorías ─────────────
CREATE TABLE categories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       text NOT NULL,
  color      text NOT NULL DEFAULT '#a78bfa',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX categories_owner_name ON categories (owner_id, lower(name));

-- ───────────── Tareas ─────────────
CREATE TABLE tasks (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title               text NOT NULL,
  description         text,
  notes               text,
  category_id         uuid REFERENCES categories(id) ON DELETE SET NULL,
  priority            text NOT NULL DEFAULT 'media' CHECK (priority IN ('alta', 'media', 'baja')),
  status              text NOT NULL DEFAULT 'pendiente'
                      CHECK (status IN ('pendiente', 'en_progreso', 'completada', 'aplazada', 'cancelada')),
  due_date            date,
  due_time            time,
  recurrence          text NOT NULL DEFAULT 'none',
  recurrence_interval smallint NOT NULL DEFAULT 1,
  recurrence_days     smallint[] NOT NULL DEFAULT '{}',
  reminder_minutes    integer,
  tags                text[] NOT NULL DEFAULT '{}',
  parent_series_id    uuid,
  completed_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tasks_owner_idx ON tasks (owner_id, status, due_date);

CREATE TABLE task_subtasks (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id    uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title      text NOT NULL,
  done       boolean NOT NULL DEFAULT false,
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_subtasks_task_idx ON task_subtasks (task_id, position);

-- ───────────── Hábitos ─────────────
CREATE TABLE habits (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name             text NOT NULL,
  description      text,
  icon             text NOT NULL DEFAULT '✨',
  color            text NOT NULL DEFAULT '#a78bfa',
  frequency        text NOT NULL DEFAULT 'daily' CHECK (frequency IN ('daily', 'weekly', 'custom')),
  days_of_week     smallint[] NOT NULL DEFAULT '{}',
  weekly_goal      smallint NOT NULL DEFAULT 1,
  times            text[] NOT NULL DEFAULT '{}',   -- horarios HH:MM (ej. tomas de medicamento)
  goal_text        text,
  is_medication    boolean NOT NULL DEFAULT false,
  dose_label       text,                           -- texto libre tal como lo indicó el médico
  reminder_enabled boolean NOT NULL DEFAULT false,
  archived         boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX habits_owner_idx ON habits (owner_id, archived);

CREATE TABLE habit_completions (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  habit_id  uuid NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  owner_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day       date NOT NULL,
  slot      text NOT NULL DEFAULT '',
  status    text NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'skipped')),
  logged_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (habit_id, day, slot)
);
CREATE INDEX habit_completions_owner_day ON habit_completions (owner_id, day);

-- ───────────── Calendario ─────────────
CREATE TABLE calendar_events (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title               text NOT NULL,
  description         text,
  location            text,
  category_id         uuid REFERENCES categories(id) ON DELETE SET NULL,
  start_date          date NOT NULL,
  start_time          time,
  end_date            date,
  end_time            time,
  all_day             boolean NOT NULL DEFAULT false,
  timezone            text NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
  recurrence          text NOT NULL DEFAULT 'none',
  recurrence_interval smallint NOT NULL DEFAULT 1,
  recurrence_days     smallint[] NOT NULL DEFAULT '{}',
  recurrence_until    date,
  alert_minutes       integer,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX calendar_events_owner_idx ON calendar_events (owner_id, start_date);

-- ───────────── Recordatorios ─────────────
CREATE TABLE reminders (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title               text NOT NULL,
  notes               text,
  remind_at           timestamptz NOT NULL,
  snoozed_until       timestamptz,
  timezone            text NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
  recurrence          text NOT NULL DEFAULT 'none',
  recurrence_interval smallint NOT NULL DEFAULT 1,
  recurrence_days     smallint[] NOT NULL DEFAULT '{}',
  sound               text NOT NULL DEFAULT 'default',
  volume              smallint,
  vibrate             boolean NOT NULL DEFAULT true,
  repeat_count        smallint NOT NULL DEFAULT 3,  -- cuántas veces se repite el sonido
  is_alarm            boolean NOT NULL DEFAULT false,
  status              text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'done', 'dismissed')),
  source_type         text CHECK (source_type IN ('task', 'event', 'habit')),
  source_id           uuid,
  source_slot         text,
  last_fired_for      timestamptz,
  pushed_for          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reminders_owner_idx ON reminders (owner_id, status, remind_at);
CREATE UNIQUE INDEX reminders_source_unique ON reminders (source_type, source_id, coalesce(source_slot, ''))
  WHERE source_type IS NOT NULL;

CREATE TABLE reminder_history (
  id          bigserial PRIMARY KEY,
  reminder_id uuid REFERENCES reminders(id) ON DELETE SET NULL,
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       text NOT NULL,
  action      text NOT NULL CHECK (action IN ('fired', 'pushed', 'snoozed', 'dismissed', 'done')),
  occurrence  timestamptz,
  details     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reminder_history_owner_idx ON reminder_history (owner_id, created_at DESC);

-- ───────────── Notas ─────────────
CREATE TABLE notes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       text NOT NULL DEFAULT '',
  content     text NOT NULL DEFAULT '',
  category_id uuid REFERENCES categories(id) ON DELETE SET NULL,
  favorite    boolean NOT NULL DEFAULT false,
  note_date   date,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notes_owner_idx ON notes (owner_id, updated_at DESC);

-- Archivos binarios (audio de notas de voz, sonidos personalizados, fotos de perfil)
CREATE TABLE note_attachments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note_id     uuid REFERENCES notes(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('audio', 'sound', 'avatar')),
  mime        text NOT NULL,
  size_bytes  integer NOT NULL,
  duration_ms integer,
  data        bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX note_attachments_note_idx ON note_attachments (note_id);

-- ───────────── Rutinas / listas de "Mi día" ─────────────
CREATE TABLE routines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL,
  kind        text NOT NULL DEFAULT 'checklist' CHECK (kind IN ('checklist', 'manana', 'noche', 'personalizada')),
  icon        text NOT NULL DEFAULT '☀️',
  position    integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE routine_items (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  routine_id uuid NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  title      text NOT NULL,
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE routine_checks (
  item_id    uuid NOT NULL REFERENCES routine_items(id) ON DELETE CASCADE,
  day        date NOT NULL,
  checked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, day)
);

-- ───────────── Compartidos ─────────────
CREATE TABLE shared_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shared_with_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_type      text NOT NULL CHECK (item_type IN ('task', 'event', 'reminder', 'note', 'routine')),
  item_id        uuid NOT NULL,
  permission     text NOT NULL DEFAULT 'view' CHECK (permission IN ('view', 'edit')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_type, item_id, shared_with_id),
  CHECK (owner_id <> shared_with_id)
);
CREATE INDEX shared_items_with_idx ON shared_items (shared_with_id, item_type);
