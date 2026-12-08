\set ON_ERROR_STOP on

BEGIN;
SET LOCAL search_path = pg_catalog;

DO $pilot$
DECLARE
  modules constant text[] := ARRAY[
    'convocatorias', 'configuracion', 'usuarios', 'seguridad', 'inscripciones', 'pagos',
    'expedientes', 'examenes', 'resultados', 'notificaciones', 'asistente', 'shared'
  ];
  module_name text;
BEGIN
  IF current_database() <> 'sia_unsch_piloto' THEN
    RAISE EXCEPTION 'Destino incorrecto. Usa exclusivamente sia_unsch_piloto.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'sia_pilot_lambda' AND rolconnlimit = 5
      AND NOT (rolcanlogin OR rolcreatedb OR rolcreaterole OR rolsuper OR rolreplication OR rolbypassrls OR rolinherit)
  ) OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member = 'sia_pilot_lambda'::regrole) THEN
    RAISE EXCEPTION 'Atributos o membresías incompatibles con el rol de ejecución del piloto.';
  END IF;

  FOREACH module_name IN ARRAY modules LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = module_name AND c.relkind IN ('r', 'p')
    ) THEN
      RAISE EXCEPTION 'Faltan tablas migradas en %', module_name;
    END IF;
    EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC', module_name);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO sia_pilot_lambda', module_name);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO sia_pilot_lambda', module_name);
    EXECUTE format('GRANT USAGE ON ALL SEQUENCES IN SCHEMA %I TO sia_pilot_lambda', module_name);
  END LOOP;

  REVOKE ALL ON SCHEMA public FROM PUBLIC;
  GRANT CONNECT ON DATABASE sia_unsch_piloto TO sia_pilot_lambda;
  REVOKE UPDATE, DELETE ON seguridad.audit_events FROM sia_pilot_lambda;
  ALTER ROLE sia_pilot_lambda IN DATABASE sia_unsch_piloto SET search_path TO pg_catalog;
END
$pilot$;
COMMIT;
