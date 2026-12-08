-- Ejecutar por separado en postgres y sia_unsch_demo antes de dar LOGIN al rol del piloto.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;

DO $pilot$
DECLARE
  runtime constant name := 'sia_pilot_lambda';
BEGIN
  IF current_database() NOT IN ('postgres', 'sia_unsch_demo') THEN
    RAISE EXCEPTION 'Audita solo las bases existentes indicadas.';
  END IF;
  IF NOT has_database_privilege(runtime, current_database(), 'CONNECT') THEN RETURN; END IF;
  IF has_database_privilege(runtime, current_database(), 'CREATE') OR EXISTS (
    SELECT 1 FROM pg_namespace n
    WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
      AND has_schema_privilege(runtime, n.oid, 'CREATE')
  ) OR EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
      AND has_schema_privilege(runtime, n.oid, 'USAGE')
      AND CASE WHEN c.relkind = 'S'
        THEN has_sequence_privilege(runtime, c.oid, 'USAGE, SELECT, UPDATE')
        WHEN c.relkind IN ('r', 'v', 'm', 'f', 'p') THEN
          has_table_privilege(runtime, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
          OR has_any_column_privilege(runtime, c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
        ELSE false END
  ) OR EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
      AND p.prosecdef AND has_schema_privilege(runtime, n.oid, 'USAGE')
      AND has_function_privilege(runtime, p.oid, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'El rol puede acceder a objetos o crear objetos persistentes en %. Mantén NOLOGIN.', current_database();
  END IF;
END
$pilot$;
SELECT current_database() AS database,
       has_database_privilege('sia_pilot_lambda', current_database(), 'CONNECT') AS inherits_connect,
       has_database_privilege('sia_pilot_lambda', current_database(), 'TEMP') AS inherits_temp;
ROLLBACK;
