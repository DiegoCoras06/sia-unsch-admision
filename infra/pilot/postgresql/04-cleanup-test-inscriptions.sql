-- Ejecutar con psql y un DBA del piloto. La opción predeterminada muestra un plan y revierte.
\set ON_ERROR_STOP on
\if :{?commit_cleanup}
\else
  \set commit_cleanup false
\endif

BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

DO $pilot$
BEGIN
  IF current_database() <> 'sia_unsch_piloto' OR NOT EXISTS (
    SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl
  ) THEN
    RAISE EXCEPTION 'Se requiere TLS y la base sia_unsch_piloto.';
  END IF;
END
$pilot$;

CREATE TEMP TABLE cleanup_codes (code text PRIMARY KEY CHECK (code ~ '^[0-9]{8}$')) ON COMMIT DROP;
INSERT INTO cleanup_codes SELECT btrim(code) FROM unnest(string_to_array(:'applicant_codes', ',')) AS input(code);

CREATE TEMP TABLE cleanup_apps ON COMMIT DROP AS
SELECT a.id, a.applicant_code, a.document_type, a.document_number, a.email, a.photo_key
FROM inscripciones.applications a JOIN cleanup_codes c ON c.code = a.applicant_code
WHERE a.call_code = '2027-I'
  AND a.created_at >= timestamptz '2026-12-08 00:00:00-05'
  AND a.created_at <= timestamptz '2026-12-15 18:00:00-05';

DO $pilot$
BEGIN
  IF (SELECT count(*) FROM cleanup_codes) NOT BETWEEN 1 AND 20
    OR (SELECT count(*) FROM cleanup_apps) <> (SELECT count(*) FROM cleanup_codes) THEN
    RAISE EXCEPTION 'Incluye únicamente de 1 a 20 códigos de prueba de la convocatoria y periodo aprobados.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM inscripciones.applications a JOIN cleanup_apps t
      ON a.reinscription_of = t.applicant_code
      OR (a.document_type = t.document_type AND a.document_number = t.document_number)
    WHERE NOT EXISTS (SELECT 1 FROM cleanup_apps s WHERE s.id = a.id)
  ) THEN
    RAISE EXCEPTION 'Algún código tiene otra inscripción vinculada fuera de la selección.';
  END IF;
END
$pilot$;

CREATE TEMP TABLE cleanup_users ON COMMIT DROP AS
SELECT DISTINCT u.id
FROM usuarios.users u JOIN usuarios.applicants a ON a.user_id = u.id
JOIN cleanup_apps t ON t.applicant_code = a.applicant_code
  AND t.document_type = a.document_type::text AND t.document_number = a.document_number
WHERE u.type = 'APPLICANT' AND u.created_at >= timestamptz '2026-12-08 00:00:00-05'
  AND NOT EXISTS (SELECT 1 FROM usuarios.staff_profiles s WHERE s.user_id = u.id)
  AND NOT EXISTS (
    SELECT 1 FROM seguridad.user_roles ur JOIN seguridad.roles r ON r.id = ur.role_id
    WHERE ur.user_id = u.id AND r.code <> 'APPLICANT'
  );

CREATE TEMP TABLE cleanup_payments ON COMMIT DROP AS
SELECT p.id, p.order_id, p.transaction_id, p.status, p.reference_number
FROM pagos.payment_attempts p JOIN pagos.payment_orders o ON o.id = p.order_id
JOIN cleanup_apps a ON a.applicant_code = o.applicant_code;

CREATE TEMP TABLE cleanup_events ON COMMIT DROP AS
SELECT e.id, e.processed_at, e.dead_lettered_at FROM shared.outbox e
WHERE e.occurred_at >= timestamptz '2026-12-08 00:00:00-05'
  AND (e.payload->>'applicantCode' IN (SELECT applicant_code::text FROM cleanup_apps)
    OR e.payload->>'userId' IN (SELECT id::text FROM cleanup_users));

CREATE TEMP TABLE cleanup_files ON COMMIT DROP AS
SELECT photo_key AS key FROM cleanup_apps WHERE photo_key <> ''
UNION SELECT file_key FROM inscripciones.application_documents WHERE applicant_code IN (SELECT applicant_code FROM cleanup_apps)
UNION SELECT f.file_key FROM expedientes.dossier_documents f JOIN expedientes.dossiers d ON d.id = f.dossier_id
WHERE d.applicant_code IN (SELECT applicant_code FROM cleanup_apps);

CREATE TEMP TABLE cleanup_notices ON COMMIT DROP AS
SELECT n.id FROM notificaciones.notifications n
WHERE n.campaign_id IS NULL AND n.created_at >= timestamptz '2026-12-08 00:00:00-05'
  AND EXISTS (SELECT 1 FROM cleanup_apps a WHERE
    (split_part(n.dedupe_key, ':', 1) = 'pago' AND split_part(n.dedupe_key, ':', 2) = a.applicant_code)
    OR (split_part(n.dedupe_key, ':', 1) IN ('aula', 'examen') AND split_part(n.dedupe_key, ':', 3) = a.applicant_code));

SELECT (SELECT count(*) FROM cleanup_apps) AS inscripciones,
       (SELECT count(*) FROM cleanup_users) AS cuentas_nuevas,
       (SELECT count(*) FROM cleanup_payments) AS intentos_pago,
       (SELECT count(*) FROM cleanup_events) AS eventos,
       (SELECT count(*) FROM cleanup_notices) AS avisos,
       (SELECT count(*) FROM cleanup_files) AS archivos;

-- Inventario privado para revisar S3 en la misma operación autorizada. No borra objetos.
SELECT 'sia-unsch-piloto/' || key AS s3_key FROM cleanup_files ORDER BY key;

\if :commit_cleanup
  DO $pilot$
  BEGIN
    IF EXISTS (SELECT 1 FROM cleanup_payments WHERE status = 'INICIADO'
      OR (status IN ('AUTORIZADO', 'DUPLICADO') AND coalesce(reference_number, '') !~ '^chr_test_')) THEN
      RAISE EXCEPTION 'Existe un pago abierto o un cargo sin referencia sandbox comprobable.';
    END IF;
    IF EXISTS (SELECT 1 FROM cleanup_events WHERE processed_at IS NULL) THEN
      RAISE EXCEPTION 'Existen eventos pendientes o fallidos. Revisar outbox, SQS y la DLQ antes de limpiar.';
    END IF;
    IF EXISTS (SELECT 1 FROM cleanup_files f WHERE f.key !~ '^(inscripciones|expedientes)/[A-Za-z0-9_-]+/'
      OR f.key LIKE '%..%') THEN
      RAISE EXCEPTION 'Un archivo está fuera de las rutas esperadas del piloto.';
    END IF;
  END
  $pilot$;

  DELETE FROM shared.outbox WHERE id IN (SELECT id FROM cleanup_events);
  DELETE FROM notificaciones.notifications WHERE id IN (SELECT id FROM cleanup_notices);
  DELETE FROM pagos.payment_notifications WHERE transaction_id IN (SELECT transaction_id FROM cleanup_payments);
  DELETE FROM pagos.payment_attempts WHERE id IN (SELECT id FROM cleanup_payments);
  DELETE FROM pagos.payment_orders WHERE applicant_code IN (SELECT applicant_code FROM cleanup_apps);
  DELETE FROM seguridad.sessions WHERE user_id IN (SELECT id FROM cleanup_users);
  DELETE FROM seguridad.user_roles WHERE user_id IN (SELECT id FROM cleanup_users);
  DELETE FROM usuarios.users WHERE id IN (SELECT id FROM cleanup_users);
  DELETE FROM resultados.exam_results WHERE applicant_code IN (SELECT applicant_code FROM cleanup_apps);
  DELETE FROM resultados.admissions WHERE applicant_code IN (SELECT applicant_code FROM cleanup_apps);
  DELETE FROM examenes.exam_incidents WHERE applicant_code IN (SELECT applicant_code FROM cleanup_apps);
  DELETE FROM examenes.exam_assignments WHERE applicant_code IN (SELECT applicant_code FROM cleanup_apps);
  DELETE FROM examenes.accommodation_requests WHERE applicant_code IN (SELECT applicant_code FROM cleanup_apps);
  DELETE FROM expedientes.dossiers WHERE applicant_code IN (SELECT applicant_code FROM cleanup_apps);
  DELETE FROM inscripciones.usability_surveys WHERE applicant_code IN (SELECT applicant_code FROM cleanup_apps);
  DELETE FROM inscripciones.application_documents WHERE applicant_code IN (SELECT applicant_code FROM cleanup_apps);
  DELETE FROM inscripciones.applications WHERE id IN (SELECT id FROM cleanup_apps);
  COMMIT;
\else
  ROLLBACK;
\endif
