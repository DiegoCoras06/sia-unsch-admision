-- Revisión previa. Ejecutar con el DBA tras aprobación, fuera de un bloque BEGIN/COMMIT.
\set ON_ERROR_STOP on

DO $demo$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_database WHERE datname = 'sia_unsch_demo')
     OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sia_demo_lambda') THEN
    RAISE EXCEPTION 'La base o el rol ya existen. Revisar su origen antes de continuar.';
  END IF;
END
$demo$;

CREATE ROLE sia_demo_lambda
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 5;

CREATE DATABASE sia_unsch_demo WITH TEMPLATE template0 ALLOW_CONNECTIONS false;
REVOKE ALL ON DATABASE sia_unsch_demo FROM PUBLIC;
ALTER DATABASE sia_unsch_demo ALLOW_CONNECTIONS true;

-- Comprobar el nombre de la base de destino y aplicar las migraciones originales y la semilla sintética como DBA.
