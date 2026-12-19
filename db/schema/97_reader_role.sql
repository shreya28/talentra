------------------------------------------------------------------------------------------------
-- Read-only role for the in-app database explorer (D-030).
--
-- talentra_reader can SELECT, never write: it gets no INSERT, UPDATE or DELETE grant, so the
-- row-level security policies it is added to below decide only which rows it sees. The explorer
-- connects through a separate LOGIN role that is a member of talentra_reader; that role and its
-- password are created outside the schema (the password lives in the application's .env only).
-- Role settings are not inherited, so give the login role the same two settings:
--   CREATE ROLE talentra_explorer LOGIN PASSWORD '...' IN ROLE talentra_reader;
--   ALTER ROLE talentra_explorer SET default_transaction_read_only = on;
--   ALTER ROLE talentra_explorer SET statement_timeout = '5s';
--
-- Credentials and session tokens are not readable at all: their hashes have no use in an explorer.
------------------------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'talentra_reader') THEN CREATE ROLE talentra_reader NOLOGIN; END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO talentra_reader', current_database());
END $$;

GRANT USAGE ON SCHEMA public TO talentra_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO talentra_reader;
REVOKE SELECT ON credential, user_session, login_attempt FROM talentra_reader;
ALTER ROLE talentra_reader SET default_transaction_read_only = on;
ALTER ROLE talentra_reader SET statement_timeout = '5s';

-- Rows are visible to the reader under the same policies as the application, so the explorer sees
-- exactly what the acting user (app.user_id) would see. It sets a staff user, as an admin would.
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT policyname, tablename, roles FROM pg_policies
           WHERE schemaname = 'public' AND NOT ('talentra_reader' = ANY (roles))
  LOOP
    EXECUTE format('ALTER POLICY %I ON %I TO %s', p.policyname, p.tablename,
                   (SELECT string_agg(quote_ident(r), ', ') FROM unnest(p.roles || 'talentra_reader'::name) r));
  END LOOP;
END $$;
