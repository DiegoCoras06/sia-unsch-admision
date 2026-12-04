-- Propuesta para revisión. Aplicar después de migrar y sembrar exclusivamente los esquemas de la demo.
BEGIN;
SET LOCAL search_path = pg_catalog;

DO $demo$
DECLARE
  demo_schemas constant text[] := ARRAY[
    'sia_demo_convocatorias', 'sia_demo_configuracion', 'sia_demo_usuarios', 'sia_demo_seguridad',
    'sia_demo_inscripciones', 'sia_demo_pagos', 'sia_demo_expedientes', 'sia_demo_examenes',
    'sia_demo_resultados', 'sia_demo_notificaciones', 'sia_demo_asistente', 'sia_demo_shared'
  ];
  demo_schema text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'sia_demo_lambda'
      AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication)
  ) OR EXISTS (
    SELECT 1 FROM pg_auth_members WHERE member = 'sia_demo_lambda'::regrole
  ) THEN
    RAISE EXCEPTION 'El rol de la demo tiene atributos o membresías incompatibles';
  END IF;

  FOREACH demo_schema IN ARRAY demo_schemas LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = demo_schema AND c.relkind IN ('r', 'p')
    ) THEN
      RAISE EXCEPTION 'Faltan las tablas de demo en %', demo_schema;
    END IF;

    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO sia_demo_lambda', demo_schema);
    EXECUTE format('GRANT USAGE ON ALL SEQUENCES IN SCHEMA %I TO sia_demo_lambda', demo_schema);
  END LOOP;

  REVOKE UPDATE, DELETE ON sia_demo_seguridad.audit_events FROM sia_demo_lambda;

  IF has_database_privilege('sia_demo_lambda', current_database(), 'CREATE') OR EXISTS (
    SELECT 1 FROM pg_namespace n
    WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema'
      AND has_schema_privilege('sia_demo_lambda', n.oid, 'CREATE')
  ) THEN
    RAISE EXCEPTION 'La cuenta de la demo hereda permisos de creación';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema'
      AND n.nspname <> ALL (demo_schemas)
      AND has_schema_privilege('sia_demo_lambda', n.oid, 'USAGE')
      AND CASE WHEN c.relkind = 'S'
        THEN has_sequence_privilege('sia_demo_lambda', c.oid, 'USAGE, SELECT, UPDATE')
        WHEN c.relkind IN ('r', 'p', 'v', 'm', 'f') THEN
          has_table_privilege('sia_demo_lambda', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
          OR has_any_column_privilege('sia_demo_lambda', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
        ELSE false END
  ) OR EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema'
      AND n.nspname <> ALL (demo_schemas) AND p.prosecdef
      AND has_schema_privilege('sia_demo_lambda', n.oid, 'USAGE')
      AND has_function_privilege('sia_demo_lambda', p.oid, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'La cuenta hereda acceso a objetos existentes fuera de la demo. No habilitar LOGIN.';
  END IF;
END
$demo$;

COMMIT;

-- Después de aprobar y verificar el aislamiento, el DBA configura una clave SCRAM mediante
-- \password sia_demo_lambda en psql, de forma interactiva, antes de autorizar ALTER ROLE ... LOGIN.
