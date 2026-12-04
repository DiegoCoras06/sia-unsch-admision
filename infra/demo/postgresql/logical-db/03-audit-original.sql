-- Revisión previa. Ejecutar en la base original junto con -v original_database=<nombre>.
-- Solo lectura y metadatos de permisos.
\set ON_ERROR_STOP on

BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SELECT current_database() = :'original_database' AS sia_expected_database \gset
\if :sia_expected_database
\else
DO $demo$ BEGIN RAISE EXCEPTION 'La conexión no corresponde a la base original indicada.'; END $demo$;
\endif

DO $demo$
BEGIN
  IF current_database() = 'sia_unsch_demo' THEN
    RAISE EXCEPTION 'La auditoría se ejecuta en la base original, no en sia_unsch_demo.';
  END IF;

  IF has_database_privilege('sia_demo_lambda', current_database(), 'CREATE') OR EXISTS (
    SELECT 1 FROM pg_namespace WHERE left(nspname, 3) <> 'pg_' AND nspname <> 'information_schema'
      AND has_schema_privilege('sia_demo_lambda', oid, 'CREATE')
  ) OR EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema'
      AND has_schema_privilege('sia_demo_lambda', n.oid, 'USAGE')
      AND CASE WHEN c.relkind = 'S'
        THEN has_sequence_privilege('sia_demo_lambda', c.oid, 'USAGE, SELECT, UPDATE')
        WHEN c.relkind IN ('r', 'p', 'v', 'm', 'f') THEN
          has_table_privilege('sia_demo_lambda', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
          OR has_any_column_privilege('sia_demo_lambda', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
        ELSE false END
  ) OR EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema' AND p.prosecdef
      AND has_schema_privilege('sia_demo_lambda', n.oid, 'USAGE')
      AND has_function_privilege('sia_demo_lambda', p.oid, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'El rol hereda acceso a objetos de esta base. No habilitar LOGIN.';
  END IF;
END
$demo$;

SELECT has_database_privilege('sia_demo_lambda', current_database(), 'CONNECT') AS original_admite_conexion;
ROLLBACK;

-- Si la auditoría es satisfactoria, el DBA fija la clave SCRAM con \password sia_demo_lambda
-- en psql y luego ejecuta ALTER ROLE sia_demo_lambda LOGIN en la sesión administrativa aprobada.
