-- 01 Foundation: extensions, session helpers, languages and UI text (rule groups 3 and 7)
-- Conventions (rule groups 1-2): singular snake_case tables, bigint identity key "id", constraint names
-- pk_/fk_/uq_/ck_/ex_<table>_<column>, index names idx_<table>_<column>. Every table carries
-- created_at/created_by/updated_at/updated_by (rule group 4); the FKs and triggers for those columns
-- are added uniformly in 90_audit_columns.sql.
-- Column comments: "Definition. e.g. example {class:..., mask:..., retain:...}". The tags feed the
-- generated data dictionary and classification register (db/tools/build_docs.py).

CREATE EXTENSION IF NOT EXISTS btree_gist;   -- equality + range overlap in exclusion constraints
CREATE EXTENSION IF NOT EXISTS pg_trgm;      -- fuzzy name and title search
CREATE EXTENSION IF NOT EXISTS pgcrypto;     -- digest() for hashing identifiers in the generator

-- The acting user for this transaction. The application sets it with
--   SET LOCAL app.user_id = '<user_account.id>';
-- It feeds created_by/updated_by defaults, row-level security and the audit trail.
CREATE FUNCTION app_user_id() RETURNS bigint
LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::bigint $$;
COMMENT ON FUNCTION app_user_id() IS 'Acting user id from the app.user_id setting; NULL when not set.';

CREATE TABLE ui_text_key (
  id bigint GENERATED ALWAYS AS IDENTITY,
  text_key varchar(150) NOT NULL,
  description varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_ui_text_key PRIMARY KEY (id),
  CONSTRAINT uq_ui_text_key_text_key UNIQUE (text_key),
  CONSTRAINT ck_ui_text_key_text_key CHECK (text_key ~ '^[a-z0-9_.]+$')
);
COMMENT ON TABLE ui_text_key IS 'A translatable UI string, stored once by key (rule group 7). Lookups point here for their display name. {module:M01}';
COMMENT ON COLUMN ui_text_key.text_key IS 'Stable dotted key used by the UI. e.g. lookup.application_status.shortlisted';
COMMENT ON COLUMN ui_text_key.description IS 'Note for translators. NULL: no note needed. e.g. Shown on the application timeline';

CREATE TABLE language (
  id bigint GENERATED ALWAYS AS IDENTITY,
  code varchar(10) NOT NULL,
  native_name varchar(60) NOT NULL,
  label_key_id bigint NOT NULL,
  is_ui_language boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_language PRIMARY KEY (id),
  CONSTRAINT uq_language_code UNIQUE (code),
  CONSTRAINT fk_language_label_key_id FOREIGN KEY (label_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_language_code CHECK (code ~ '^[a-z]{2,3}(-[A-Z]{2})?$')
);
CREATE UNIQUE INDEX uq_language_is_default ON language (is_default) WHERE is_default;
COMMENT ON TABLE language IS 'Languages for UI text and for user content. Exactly one is the default used as fallback. {module:M01}';
COMMENT ON COLUMN language.code IS 'BCP 47 language code. e.g. ta';
COMMENT ON COLUMN language.native_name IS 'Name of the language in itself. e.g. தமிழ்';
COMMENT ON COLUMN language.is_ui_language IS 'True when the UI is translated into this language. e.g. true';
COMMENT ON COLUMN language.is_default IS 'True for the single fallback language (uq_language_is_default). e.g. true for en';

CREATE TABLE ui_text_translation (
  id bigint GENERATED ALWAYS AS IDENTITY,
  ui_text_key_id bigint NOT NULL,
  language_id bigint NOT NULL,
  text_value varchar(500) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint NOT NULL DEFAULT app_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL DEFAULT app_user_id(),
  CONSTRAINT pk_ui_text_translation PRIMARY KEY (id),
  CONSTRAINT uq_ui_text_translation_ui_text_key_id_language_id UNIQUE (ui_text_key_id, language_id),
  CONSTRAINT fk_ui_text_translation_ui_text_key_id FOREIGN KEY (ui_text_key_id) REFERENCES ui_text_key (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_ui_text_translation_language_id FOREIGN KEY (language_id) REFERENCES language (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ck_ui_text_translation_text_value CHECK (length(btrim(text_value)) > 0)
);
COMMENT ON TABLE ui_text_translation IS 'The text of one UI key in one language. Missing languages fall back to the default language (function ui_text). {module:M01}';
COMMENT ON COLUMN ui_text_translation.text_value IS 'Translated text, at most 500 characters (NFR-23). e.g. தேர்வுப்பட்டியலில்';

-- Resolve a key in a language, falling back to the default language, then to the key itself.
CREATE FUNCTION ui_text(p_key_id bigint, p_language_code varchar) RETURNS varchar
LANGUAGE sql STABLE PARALLEL SAFE AS
$$
  SELECT coalesce(
    (SELECT t.text_value FROM ui_text_translation t JOIN language l ON l.id = t.language_id
      WHERE t.ui_text_key_id = p_key_id AND l.code = p_language_code),
    (SELECT t.text_value FROM ui_text_translation t JOIN language l ON l.id = t.language_id
      WHERE t.ui_text_key_id = p_key_id AND l.is_default),
    (SELECT k.text_key FROM ui_text_key k WHERE k.id = p_key_id))
$$;
COMMENT ON FUNCTION ui_text(bigint, varchar) IS 'Display text for a key in a language, with fallback to the default language (rule group 7).';
