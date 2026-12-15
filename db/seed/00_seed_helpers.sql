-- 00 Seed helpers and bootstrap. Runs in the same transaction as 01 and 02 with the audit-column
-- foreign keys deferred, because the system user (id 1) needs lookups that themselves record
-- created_by = 1.
SET CONSTRAINTS ALL DEFERRED;
SELECT set_config('app.user_id', '1', true);

CREATE FUNCTION seed_text_key(p_key varchar, p_en varchar) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
  INSERT INTO ui_text_key (text_key) VALUES (p_key) ON CONFLICT (text_key) DO UPDATE SET text_key = EXCLUDED.text_key RETURNING id INTO v_id;
  IF p_en IS NOT NULL AND EXISTS (SELECT 1 FROM language WHERE code = 'en') THEN
    INSERT INTO ui_text_translation (ui_text_key_id, language_id, text_value)
    VALUES (v_id, (SELECT id FROM language WHERE code = 'en'), p_en)
    ON CONFLICT (ui_text_key_id, language_id) DO UPDATE SET text_value = EXCLUDED.text_value;
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION seed_translation(p_key varchar, p_language varchar, p_text varchar) RETURNS void LANGUAGE sql AS $$
  INSERT INTO ui_text_translation (ui_text_key_id, language_id, text_value)
  SELECT k.id, l.id, p_text FROM ui_text_key k, language l WHERE k.text_key = p_key AND l.code = p_language
  ON CONFLICT (ui_text_key_id, language_id) DO UPDATE SET text_value = EXCLUDED.text_value
$$;

CREATE FUNCTION seed_lookup(p_table varchar, p_code varchar, p_en varchar, p_sort integer, p_is_final boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_key bigint := seed_text_key(format('lookup.%s.%s', p_table, p_code), p_en);
BEGIN
  IF p_is_final IS NULL THEN
    EXECUTE format('INSERT INTO %I (code, label_key_id, sort_order) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING', p_table)
      USING p_code, v_key, p_sort;
  ELSE
    EXECUTE format('INSERT INTO %I (code, label_key_id, sort_order, is_final) VALUES ($1, $2, $3, $4) ON CONFLICT (code) DO NOTHING', p_table)
      USING p_code, v_key, p_sort, p_is_final;
  END IF;
END $$;

CREATE FUNCTION seed_transition(p_lookup varchar, p_from varchar, p_to varchar) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('INSERT INTO %I (from_status_id, to_status_id) SELECT f.id, t.id FROM %I f, %I t WHERE f.code = $1 AND t.code = $2
                  ON CONFLICT DO NOTHING', p_lookup || '_transition', p_lookup, p_lookup) USING p_from, p_to;
END $$;

CREATE FUNCTION lookup_id(p_table varchar, p_code varchar) RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE v_id bigint;
BEGIN
  EXECUTE format('SELECT id FROM %I WHERE code = $1', p_table) INTO v_id USING p_code;
  IF v_id IS NULL THEN RAISE EXCEPTION 'no % with code %', p_table, p_code; END IF;
  RETURN v_id;
END $$;
COMMENT ON FUNCTION lookup_id(varchar, varchar) IS 'Id of a lookup value by code; used by seeds and tests.';

-- Languages: English is the default and fallback (A-16); Hindi and Tamil carry sample translations.
INSERT INTO ui_text_key (text_key) VALUES ('language.en'), ('language.hi'), ('language.ta'), ('language.te'),
  ('language.kn'), ('language.ml'), ('language.mr'), ('language.bn');
INSERT INTO language (code, native_name, label_key_id, is_ui_language, is_default, sort_order)
SELECT v.code, v.native_name, k.id, v.ui, v.code = 'en', v.ord
FROM (VALUES ('en', 'English', true, 10), ('hi', 'हिन्दी', true, 20), ('ta', 'தமிழ்', true, 30), ('te', 'తెలుగు', false, 40),
             ('kn', 'ಕನ್ನಡ', false, 50), ('ml', 'മലയാളം', false, 60), ('mr', 'मराठी', false, 70), ('bn', 'বাংলা', false, 80)) AS v(code, native_name, ui, ord)
JOIN ui_text_key k ON k.text_key = 'language.' || v.code;
SELECT seed_text_key('language.' || code, CASE code WHEN 'en' THEN 'English' WHEN 'hi' THEN 'Hindi' WHEN 'ta' THEN 'Tamil'
  WHEN 'te' THEN 'Telugu' WHEN 'kn' THEN 'Kannada' WHEN 'ml' THEN 'Malayalam' WHEN 'mr' THEN 'Marathi' ELSE 'Bengali' END)
FROM language;
