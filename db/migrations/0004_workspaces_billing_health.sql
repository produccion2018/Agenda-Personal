-- Multiempresa (espacios de trabajo), control comercial y módulo de salud.
-- Conserva todos los datos existentes: los usuarios actuales pasan al espacio "Mauro y Mireya".

-- ───────────── Planes ─────────────
CREATE TABLE plans (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL UNIQUE,
  description   text,
  price_cents   integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  currency      text NOT NULL DEFAULT 'ARS',
  billing_period text NOT NULL DEFAULT 'monthly' CHECK (billing_period IN ('monthly', 'yearly')),
  max_users     smallint NOT NULL DEFAULT 2 CHECK (max_users BETWEEN 1 AND 500),
  max_devices   smallint NOT NULL DEFAULT 3 CHECK (max_devices BETWEEN 1 AND 50),
  trial_days    smallint NOT NULL DEFAULT 14 CHECK (trial_days BETWEEN 0 AND 365),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

INSERT INTO plans (name, description, price_cents, max_users, max_devices, trial_days) VALUES
  ('Gratuito', 'Uso sin cargo decidido por el propietario', 0, 2, 3, 0),
  ('Pareja', 'Dos personas', 0, 2, 3, 14),
  ('Familia', 'Hasta 6 personas', 0, 6, 3, 14),
  ('Equipo', 'Hasta 15 personas', 0, 15, 3, 14);

-- ───────────── Espacios de trabajo (clientes) ─────────────
CREATE TABLE workspaces (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  kind            text NOT NULL DEFAULT 'pareja' CHECK (kind IN ('personal', 'pareja', 'familia', 'equipo')),
  plan_id         uuid REFERENCES plans(id) ON DELETE SET NULL,
  status          text NOT NULL DEFAULT 'trial'
                  CHECK (status IN ('free', 'trial', 'pending', 'active', 'expired', 'suspended', 'cancelled')),
  billable        boolean NOT NULL DEFAULT true,         -- el propietario decide quién paga
  price_cents     integer CHECK (price_cents IS NULL OR price_cents >= 0), -- precio propio (si no, el del plan)
  currency        text NOT NULL DEFAULT 'ARS',
  max_users       smallint NOT NULL DEFAULT 2 CHECK (max_users BETWEEN 1 AND 500),
  max_devices     smallint NOT NULL DEFAULT 3 CHECK (max_devices BETWEEN 1 AND 50),
  trial_ends_at   date,
  paid_until      date,
  contact_name    text,
  contact_email   text,
  contact_phone   text,
  notes           text,
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspaces_status_idx ON workspaces (status);

CREATE TABLE payments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  amount_cents integer NOT NULL CHECK (amount_cents >= 0),
  currency     text NOT NULL DEFAULT 'ARS',
  paid_at      date NOT NULL DEFAULT current_date,
  period_from  date,
  period_to    date,
  method       text,
  reference    text,
  notes        text,
  recorded_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_workspace_idx ON payments (workspace_id, paid_at DESC);

CREATE TABLE activity_log (
  id           bigserial PRIMARY KEY,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  action       text NOT NULL,
  details      text,
  ip           text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_log_ws_idx ON activity_log (workspace_id, created_at DESC);
CREATE INDEX activity_log_created_idx ON activity_log (created_at DESC);

-- ───────────── Usuarios ↔ espacio ─────────────
ALTER TABLE users ADD COLUMN workspace_id uuid REFERENCES workspaces(id) ON DELETE RESTRICT;
ALTER TABLE users ADD COLUMN is_superadmin boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN invited_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN last_login_at timestamptz;
ALTER TABLE invitations ADD COLUMN workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE;
ALTER TABLE invitations ADD COLUMN role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member'));

-- Migración de los datos actuales: un espacio para las cuentas existentes
DO $$
DECLARE ws uuid; plan uuid; first_admin uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM users) THEN
    SELECT id INTO plan FROM plans WHERE name = 'Gratuito';
    SELECT id INTO first_admin FROM users WHERE role = 'admin' ORDER BY created_at LIMIT 1;
    INSERT INTO workspaces (name, kind, plan_id, status, billable, max_users, max_devices, created_by)
    VALUES ('Mauro y Mireya', 'pareja', plan, 'free', false, 2, 5, first_admin)
    RETURNING id INTO ws;
    UPDATE users SET workspace_id = ws;
    UPDATE invitations SET workspace_id = ws;
    -- El primer administrador es el propietario de la plataforma
    UPDATE users SET is_superadmin = true WHERE id = first_admin;
    UPDATE users u SET invited_by = i.invited_by
      FROM invitations i WHERE i.accepted_at IS NOT NULL AND lower(i.email) = lower(u.email);
  END IF;
END $$;

ALTER TABLE users ALTER COLUMN workspace_id SET NOT NULL;
ALTER TABLE invitations ALTER COLUMN workspace_id SET NOT NULL;
CREATE INDEX users_workspace_idx ON users (workspace_id);

-- Compartir solo dentro del mismo espacio (defensa en la base de datos)
CREATE FUNCTION check_share_same_workspace() RETURNS trigger AS $$
BEGIN
  IF (SELECT workspace_id FROM users WHERE id = NEW.owner_id) IS DISTINCT FROM
     (SELECT workspace_id FROM users WHERE id = NEW.shared_with_id) THEN
    RAISE EXCEPTION 'No se puede compartir con usuarios de otro espacio';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER shared_items_same_workspace BEFORE INSERT OR UPDATE ON shared_items
  FOR EACH ROW EXECUTE FUNCTION check_share_same_workspace();

-- ───────────── Salud: mediciones ─────────────
CREATE TABLE health_measurements (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('presion', 'glucosa', 'peso', 'temperatura', 'saturacion', 'pulso')),
  value1      numeric(7, 2) NOT NULL,   -- presión: sistólica; resto: valor principal
  value2      numeric(7, 2),            -- presión: diastólica
  value3      numeric(7, 2),            -- presión: pulso
  context     text,                     -- ej. ayunas, después de comer, brazo izquierdo
  notes       text,
  measured_at timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX health_measurements_owner_idx ON health_measurements (owner_id, kind, measured_at DESC);
