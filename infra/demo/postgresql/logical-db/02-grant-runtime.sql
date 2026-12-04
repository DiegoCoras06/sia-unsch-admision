-- Revisión previa. Ejecutar en sia_unsch_demo únicamente después de migrar y sembrar la base nueva.
\set ON_ERROR_STOP on

BEGIN;
SET LOCAL search_path = pg_catalog;

DO $demo$
DECLARE
  module_schemas constant text[] := ARRAY[
    'convocatorias', 'configuracion', 'usuarios', 'seguridad', 'inscripciones', 'pagos',
    'expedientes', 'examenes', 'resultados', 'notificaciones', 'asistente', 'shared'
  ];
  module_schema text;
BEGIN
  IF current_database() <> 'sia_unsch_demo' THEN
    RAISE EXCEPTION 'Destino incorrecto. Usar exclusivamente sia_unsch_demo.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'sia_demo_lambda' AND rolconnlimit = 5
      AND NOT (rolcanlogin OR rolcreatedb OR rolcreaterole OR rolsuper OR rolreplication OR rolbypassrls OR rolinherit)
  ) OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member = 'sia_demo_lambda'::regrole) THEN
    RAISE EXCEPTION 'El rol de la demo tiene atributos o membresías incompatibles';
  END IF;

  FOREACH module_schema IN ARRAY module_schemas LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = module_schema AND c.relkind IN ('r', 'p')
    ) THEN
      RAISE EXCEPTION 'Faltan tablas de la demo en %', module_schema;
    END IF;

    EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC', module_schema);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO sia_demo_lambda', module_schema);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO sia_demo_lambda', module_schema);
    EXECUTE format('GRANT USAGE ON ALL SEQUENCES IN SCHEMA %I TO sia_demo_lambda', module_schema);
  END LOOP;

  REVOKE ALL ON SCHEMA public FROM PUBLIC;
  GRANT CONNECT ON DATABASE sia_unsch_demo TO sia_demo_lambda;
  REVOKE UPDATE, DELETE ON seguridad.audit_events FROM sia_demo_lambda;
  ALTER ROLE sia_demo_lambda IN DATABASE sia_unsch_demo SET search_path TO pg_catalog;
END
$demo$;

COMMIT;
