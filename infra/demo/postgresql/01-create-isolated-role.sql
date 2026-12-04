-- Propuesta para revisión. Ejecutar con un DBA en la base existente solo después de aprobar el SQL.
BEGIN;
SET LOCAL search_path = pg_catalog;

CREATE ROLE sia_demo_lambda
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 5;

DO $demo$
DECLARE
  module_name text;
  demo_schema text;
BEGIN
  FOREACH module_name IN ARRAY ARRAY[
    'convocatorias', 'configuracion', 'usuarios', 'seguridad', 'inscripciones', 'pagos',
    'expedientes', 'examenes', 'resultados', 'notificaciones', 'asistente', 'shared'
  ] LOOP
    demo_schema := 'sia_demo_' || module_name;
    -- Fallar si existe el esquema para evitar incorporar datos o permisos preexistentes.
    EXECUTE format('CREATE SCHEMA %I', demo_schema);
    EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC', demo_schema);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO sia_demo_lambda', demo_schema);
  END LOOP;

  EXECUTE format('GRANT CONNECT ON DATABASE %I TO sia_demo_lambda', current_database());
  EXECUTE format('ALTER ROLE sia_demo_lambda IN DATABASE %I SET search_path TO pg_catalog', current_database());
END
$demo$;

COMMIT;
