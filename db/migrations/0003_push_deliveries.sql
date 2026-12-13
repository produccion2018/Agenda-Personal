-- Entregas Web Push confiables: una fila por (recordatorio, ocurrencia, dispositivo).
-- Permite reintentos controlados, evita duplicados y deja registro de cada intento.

CREATE TABLE push_deliveries (
  id              bigserial PRIMARY KEY,
  reminder_id     uuid NOT NULL REFERENCES reminders(id) ON DELETE CASCADE,
  occurrence      timestamptz NOT NULL,
  device_id       uuid REFERENCES notification_devices(id) ON DELETE SET NULL,
  device_endpoint text NOT NULL,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status          text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'sending', 'sent', 'retry', 'failed', 'gone', 'skipped')),
  attempts        smallint NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_until    timestamptz,
  last_error      text,
  sent_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reminder_id, occurrence, device_endpoint)
);
CREATE INDEX push_deliveries_queue_idx ON push_deliveries (status, next_attempt_at);
CREATE INDEX push_deliveries_user_idx ON push_deliveries (user_id, created_at DESC);

-- Registro de cada ejecución del despachador (cron, app abierta o manual)
CREATE TABLE dispatch_runs (
  id          bigserial PRIMARY KEY,
  source      text NOT NULL,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  enqueued    integer NOT NULL DEFAULT 0,
  sent        integer NOT NULL DEFAULT 0,
  retried     integer NOT NULL DEFAULT 0,
  failed      integer NOT NULL DEFAULT 0,
  error       text
);
CREATE INDEX dispatch_runs_started_idx ON dispatch_runs (started_at DESC);

-- Índices para consultas frecuentes
CREATE INDEX reminders_due_idx ON reminders ((coalesce(snoozed_until, remind_at))) WHERE status = 'active';
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;
CREATE INDEX shared_items_owner_idx ON shared_items (owner_id, item_type);
CREATE INDEX shared_items_item_idx ON shared_items (item_type, item_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);
CREATE INDEX notification_devices_user_idx ON notification_devices (user_id);
