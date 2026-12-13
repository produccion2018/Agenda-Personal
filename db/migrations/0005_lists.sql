-- Listas y checklist (viajes, compras, hogar…): privadas de cada persona.

CREATE TABLE lists (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       text NOT NULL,
  description text,
  category    text NOT NULL DEFAULT 'general'
              CHECK (category IN ('general', 'viaje', 'compras', 'hogar', 'trabajo', 'salud', 'eventos', 'otros')),
  template    text,
  due_date    date,
  trip        jsonb,
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lists_owner_idx ON lists (owner_id, archived_at, updated_at DESC);

CREATE TABLE list_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id     uuid NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  section     text NOT NULL DEFAULT '',
  title       text NOT NULL,
  notes       text,
  done        boolean NOT NULL DEFAULT false,
  done_at     timestamptz,
  due_date    date,
  remind_at   timestamptz,
  position    integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX list_items_list_idx ON list_items (list_id, position);
CREATE INDEX list_items_due_idx ON list_items (owner_id, due_date) WHERE NOT done;

-- Notas de audio de una lista o de un elemento (mismo almacenamiento que las notas)
ALTER TABLE note_attachments ADD COLUMN list_id uuid REFERENCES lists(id) ON DELETE CASCADE;
ALTER TABLE note_attachments ADD COLUMN list_item_id uuid REFERENCES list_items(id) ON DELETE CASCADE;
CREATE INDEX note_attachments_list_idx ON note_attachments (list_id) WHERE list_id IS NOT NULL;

-- Recordatorios de elementos de lista
ALTER TABLE reminders DROP CONSTRAINT reminders_source_type_check;
ALTER TABLE reminders ADD CONSTRAINT reminders_source_type_check
  CHECK (source_type IN ('task', 'event', 'habit', 'list_item'));
