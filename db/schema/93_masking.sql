-- 93 Masking for non-production copies (REQ-081, REQ-108, rule group 6).
-- The {class:..., mask:...} tags in the column comments are the single source: mask_personal_data()
-- reads them from the catalogue and rewrites every personal, sensitive and confidential column of a
-- COPY of the database, so developers and testers never see real people. It refuses to run unless
-- the database name ends in _masked, which makes running it on production impossible by mistake:
--   CREATE DATABASE talentra_masked TEMPLATE talentra_hackathon;   -- or pg_restore a backup into it
--   \c talentra_masked
--   SELECT * FROM mask_personal_data();
-- Masks: name -> 'Person <id>'; email -> masked.<id>@example.invalid; phone -> +91 and the zero-padded id;
-- range -> birth year to its decade, amounts to two significant digits; redact -> '[redacted]' or {};
-- full -> a fixed dummy (password) or a hash of the id (tokens); none on free text or dates -> '[redacted]'
-- or 1 January of the year; none_hashed and partial are already safe and are kept. Ids and foreign keys
-- are kept, so the copy still joins and the generator's distributions survive.

CREATE FUNCTION mask_personal_data() RETURNS TABLE (table_name text, column_name text, mask text, rows_changed bigint)
LANGUAGE plpgsql AS $$
DECLARE r record; v_expr text; v_n bigint;
BEGIN
  IF current_database() !~ '_masked$' THEN
    RAISE EXCEPTION 'mask_personal_data runs only on a copy whose name ends in _masked (this is %)', current_database()
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  SET LOCAL session_replication_role = replica;   -- append-only and audit triggers stay quiet for the rewrite
  FOR r IN
    SELECT c.relname AS tbl, a.attname AS col, format_type(a.atttypid, a.atttypmod) AS typ,
           substring(col_description(c.oid, a.attnum) from 'mask:([a-z_]+)') AS mask
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
      AND substring(col_description(c.oid, a.attnum) from 'class:([a-z]+)') IN ('personal', 'sensitive', 'confidential')
    ORDER BY 1, 2
  LOOP
    v_expr := CASE
      WHEN r.mask IN ('none_hashed', 'partial') THEN NULL
      WHEN r.mask = 'name' THEN format('''Person '' || id')
      WHEN r.mask = 'email' THEN format('''masked.'' || id || ''@example.invalid''')
      WHEN r.mask = 'phone' THEN format('''+91'' || lpad(id::text, 10, ''0'')')
      WHEN r.mask = 'range' AND r.typ IN ('smallint', 'integer') THEN format('(%I / 10) * 10', r.col)
      WHEN r.mask = 'range' AND r.typ LIKE 'numeric%' THEN
        format('greatest(round(%1$I, 2 - length(floor(abs(%1$I))::bigint::text)), 1)', r.col)
      WHEN r.mask = 'full' AND r.col = 'password_hash' THEN
        quote_literal('$argon2id$v=19$m=65536,t=3,p=4$bWFza2Vk$bWFza2VkLWNvcHktbm90LWEtcmVhbC1oYXNoLXZhbHVl')
      WHEN r.mask = 'full' THEN 'encode(sha256(convert_to(''masked-'' || id, ''UTF8'')), ''hex'')'
      WHEN r.typ = 'jsonb' THEN '''{}''::jsonb'
      WHEN r.typ IN ('text') OR r.typ LIKE 'character varying%' THEN '''[redacted]'''
      WHEN r.typ = 'date' THEN format('make_date(extract(year FROM %I)::int, 1, 1)', r.col)
      ELSE NULL   -- ids, flags and numbers tagged none (for example a city id or a score) are kept
    END;
    IF v_expr IS NULL THEN CONTINUE; END IF;
    EXECUTE format('UPDATE %I SET %I = %s WHERE %I IS NOT NULL', r.tbl, r.col, v_expr, r.col);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    table_name := r.tbl; column_name := r.col; mask := coalesce(r.mask, 'none'); rows_changed := v_n;
    RETURN NEXT;
  END LOOP;
END $$;
COMMENT ON FUNCTION mask_personal_data() IS 'Rewrite every personal, sensitive and confidential column of a non-production copy (name must end in _masked) according to its mask tag. Ids and keys are kept.';
REVOKE ALL ON FUNCTION mask_personal_data() FROM PUBLIC;
