-- Standard-domain check (REQ-075, rule group 3) and audit-column check (REQ-076), read from the catalogue.
-- Every row in the result is a violation; the summary at the end counts them per rule.
\set ON_ERROR_STOP 1
\pset footer off
CREATE TEMP TABLE dom AS
SELECT c.relname AS tbl, a.attname AS col, format_type(a.atttypid, a.atttypmod) AS typ, a.attnotnull AS not_null,
       pg_get_expr(d.adbin, d.adrelid) AS default_expr, coalesce(col_description(c.oid, a.attnum), '') AS comment,
       c.oid AS relid, a.attnum
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition;

CREATE TEMP TABLE viol (rule text, tbl text, col text, detail text);
-- Person names: varchar(150).
INSERT INTO viol SELECT 'person name is varchar(150)', tbl, col, typ FROM dom
WHERE col IN ('full_name', 'display_name') AND tbl IN ('user_account', 'candidate_profile') AND typ <> 'character varying(150)';
-- E-mail: varchar(254) with a lowercase check.
INSERT INTO viol SELECT 'email is varchar(254), lowercase-checked', tbl, col, typ FROM dom
WHERE col ~ '(^|_)email$' AND (typ <> 'character varying(254)' OR NOT EXISTS (
  SELECT 1 FROM pg_constraint k WHERE k.conrelid = dom.relid AND k.contype = 'c' AND dom.attnum = ANY (k.conkey)
    AND pg_get_constraintdef(k.oid) ~* 'lower'));
-- Phone: E.164 check and a country column beside it.
INSERT INTO viol SELECT 'phone is E.164 with a country', tbl, col, typ FROM dom
WHERE col LIKE 'phone_e164%' AND (NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = dom.relid AND k.contype = 'c'
        AND dom.attnum = ANY (k.conkey) AND pg_get_constraintdef(k.oid) LIKE '%+%')
   OR NOT EXISTS (SELECT 1 FROM dom x WHERE x.tbl = dom.tbl AND x.col = 'phone_country_id'));
-- Money: numeric, and a currency column on the same table.
INSERT INTO viol SELECT 'money is numeric with a currency', tbl, col, typ FROM dom
WHERE col ~ '(amount|salary_min|salary_max|_price)$' AND col NOT LIKE '%credits%'
  AND (typ NOT LIKE 'numeric%' OR NOT EXISTS (SELECT 1 FROM dom x WHERE x.tbl = dom.tbl AND x.col LIKE '%currency_id')
       -- a line or refund takes its currency from its parent (invoice, payment order) through a foreign key
       AND NOT EXISTS (SELECT 1 FROM pg_constraint k JOIN dom x ON x.relid = k.confrelid AND x.col = 'currency_id'
                       WHERE k.conrelid = dom.relid AND k.contype = 'f'));
-- Timestamps: always with time zone (stored UTC).
INSERT INTO viol SELECT 'timestamps are timestamptz', tbl, col, typ FROM dom WHERE typ = 'timestamp without time zone';
-- Booleans: NOT NULL with a default.
-- Deviation D-024: recorded facts (consent given, login succeeded, download charged, ...) are NOT NULL without a
-- default, so a writer must state them; a silent default could record consent or a charge that never happened.
INSERT INTO viol SELECT 'booleans are NOT NULL with a default', tbl, col, typ FROM dom
-- Also D-024: verification_check.is_match is the one three-state boolean (NULL = provider has not answered yet).
WHERE typ = 'boolean' AND (tbl, col) <> ('verification_check', 'is_match') AND (NOT not_null OR (default_expr IS NULL AND (tbl, col) NOT IN (
  ('consent_record', 'is_granted'), ('integration_event', 'is_inbound'), ('login_attempt', 'is_success'),
  ('notification_preference', 'is_enabled'), ('profile_download', 'is_charged'), ('verification_check', 'is_match'))))
  AND tbl NOT LIKE 'an\_%';
-- Enumerations: no CHECK (col IN (...)) lists and no enum types; status/type/kind columns are foreign keys to lookups.
INSERT INTO viol SELECT 'enumerations are lookup tables', tbl, col, typ FROM dom
WHERE (SELECT typtype FROM pg_type WHERE oid = (SELECT atttypid FROM pg_attribute WHERE attrelid = dom.relid AND attnum = dom.attnum)) = 'e';
INSERT INTO viol SELECT 'enumerations are lookup tables', c.relname, NULL, pg_get_constraintdef(k.oid)
FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
WHERE k.contype = 'c' AND pg_get_constraintdef(k.oid) ~ 'ANY \(ARRAY\[''' AND NOT c.relispartition;
INSERT INTO viol SELECT 'enumerations are lookup tables', tbl, col, 'status/type column without a foreign key' FROM dom
WHERE col ~ '_(status|type)_id$' AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = dom.relid AND k.contype = 'f'
  AND dom.attnum = ANY (k.conkey));
-- Date ranges: every range column has a check or an exclusion constraint.
INSERT INTO viol SELECT 'date ranges are checked', tbl, col, typ FROM dom
WHERE typ IN ('tstzrange', 'daterange') AND tbl NOT LIKE 'an\_%' AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = dom.relid
  AND k.contype IN ('c', 'x') AND dom.attnum = ANY (k.conkey));
-- Paired start/end dates have an order check.
INSERT INTO viol SELECT 'date ranges are checked', s.tbl, s.col || '/' || e.col, 'no check relating the pair' FROM dom s
JOIN dom e ON e.tbl = s.tbl AND e.col = replace(s.col, 'start', 'end') AND s.col LIKE '%start%' AND s.col <> e.col
WHERE NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = s.relid AND k.contype = 'c'
  AND s.attnum = ANY (k.conkey) AND e.attnum = ANY (k.conkey));
-- Text is UTF-8.
INSERT INTO viol SELECT 'database encoding is UTF8', current_database(), NULL, pg_encoding_to_char(encoding)
FROM pg_database WHERE datname = current_database() AND pg_encoding_to_char(encoding) <> 'UTF8';
-- Audit columns (REQ-076).
INSERT INTO viol SELECT 'audit columns on every table', c.relname, x.col, 'missing'
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
CROSS JOIN (VALUES ('created_at'), ('created_by'), ('updated_at'), ('updated_by')) x(col)
WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
  AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = x.col AND NOT a.attisdropped);

\echo '== Domain and audit-column violations (REQ-075, REQ-076); empty means compliant =='
SELECT rule, tbl, col, detail FROM viol ORDER BY 1, 2, 3;
\echo '== Summary =='
SELECT r.rule, count(v.rule) AS violations, CASE WHEN count(v.rule) = 0 THEN 'pass' ELSE 'FAIL' END AS result
FROM (VALUES ('person name is varchar(150)'), ('email is varchar(254), lowercase-checked'), ('phone is E.164 with a country'),
             ('money is numeric with a currency'), ('timestamps are timestamptz'), ('booleans are NOT NULL with a default'),
             ('enumerations are lookup tables'), ('date ranges are checked'), ('database encoding is UTF8'),
             ('audit columns on every table')) r(rule)
LEFT JOIN viol v ON v.rule = r.rule GROUP BY r.rule ORDER BY r.rule;
SELECT (SELECT count(*) FROM dom) AS columns_checked, (SELECT count(DISTINCT tbl) FROM dom) AS tables_checked;
