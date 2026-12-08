-- Ejecutar como DBA tras la aprobación, en la instancia admision-unsch-db.
\set ON_ERROR_STOP on

DO $pilot$
BEGIN
  IF current_database() <> 'postgres' THEN
    RAISE EXCEPTION 'Usa postgres como base administrativa de conexión.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_database WHERE datname = 'sia_unsch_piloto')
     OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sia_pilot_lambda') THEN
    RAISE EXCEPTION 'La base o el rol del piloto ya existen. Revisa su origen antes de continuar.';
  END IF;
END
$pilot$;

CREATE ROLE sia_pilot_lambda
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 5;
CREATE DATABASE sia_unsch_piloto WITH TEMPLATE template0 ALLOW_CONNECTIONS false;
REVOKE ALL ON DATABASE sia_unsch_piloto FROM PUBLIC;
ALTER DATABASE sia_unsch_piloto ALLOW_CONNECTIONS true;

-- Aplica las migraciones en sia_unsch_piloto con una credencial de administración.
