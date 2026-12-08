-- Inventario de solo lectura para la validación del 8 de diciembre de 2026.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL statement_timeout = '15s';

DO $pilot$
BEGIN
  IF current_database() <> 'sia_unsch_piloto' OR NOT EXISTS (
    SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl
  ) THEN
    RAISE EXCEPTION 'Se requiere TLS y la base sia_unsch_piloto.';
  END IF;
END
$pilot$;

WITH expected(code, document_number, email) AS (VALUES
  ('29960446', '99900046', 'qa-pilot-culqi@example.invalid'),
  ('29960447', '99900047', 'qa-pilot-exam@example.invalid'),
  ('29960448', '99900048', 'qa-pilot-dossier@example.invalid')
), apps AS (
  SELECT a.applicant_code, a.document_type, a.document_number, a.photo_key
  FROM inscripciones.applications a
  JOIN expected p ON p.code = a.applicant_code AND p.document_number = a.document_number AND p.email = a.email
  WHERE a.call_code = '2027-I' AND a.document_type = 'DNI'
    AND a.created_at >= timestamptz '2026-12-08 00:00:00-05'
    AND a.created_at <= timestamptz '2026-12-15 18:00:00-05'
), exam AS (
  SELECT id FROM examenes.exams
  WHERE call_code = '2027-I' AND code = 'QA-1208-EXO'
    AND name = 'Examen ficticio PILOTO QA' AND modalities = ARRAY['EXO']::varchar[]
), venue AS (
  SELECT id FROM examenes.venues WHERE code = 'QA-1208' AND name = 'Local ficticio PILOTO QA'
), room AS (
  SELECT r.id FROM examenes.rooms r JOIN venue v ON v.id = r.venue_id
  WHERE r.code = 'QA-1208' AND r.building = 'QA'
), versions AS (
  SELECT v.id, v.batch_id, v.status FROM resultados.result_versions v JOIN exam e ON e.id = v.exam_id
), batches AS (
  SELECT b.id, b.rows FROM resultados.score_batches b JOIN exam e ON e.id = b.exam_id
), files AS (
  SELECT photo_key AS key FROM apps WHERE photo_key <> ''
  UNION SELECT d.file_key FROM inscripciones.application_documents d JOIN apps a USING (applicant_code)
  UNION SELECT f.file_key FROM expedientes.dossier_documents f JOIN expedientes.dossiers d ON d.id = f.dossier_id
    JOIN apps a USING (applicant_code)
)
SELECT
  (SELECT count(*) FROM apps) AS inscripciones,
  (SELECT count(*) FROM exam) AS examenes,
  (SELECT count(*) FROM venue) AS sedes,
  (SELECT count(*) FROM room) AS aulas,
  (SELECT count(*) FROM examenes.exam_assignments a JOIN exam e ON e.id = a.exam_id) AS asignaciones,
  (SELECT count(*) FROM batches) AS lotes,
  (SELECT count(*) FROM versions) AS versiones,
  (SELECT count(*) FROM versions WHERE status = 'PUBLICADA') AS versiones_publicadas,
  (SELECT count(*) FROM resultados.exam_results r JOIN versions v ON v.id = r.version_id) AS calificaciones,
  (SELECT count(*) FROM files) AS claves_referenciadas,
  (SELECT count(*) FROM inscripciones.applications a JOIN apps f
     ON a.reinscription_of = f.applicant_code OR (a.document_type = f.document_type AND a.document_number = f.document_number)
     WHERE a.applicant_code NOT IN (SELECT applicant_code FROM apps)) AS otras_inscripciones_vinculadas,
  (SELECT count(*) FROM examenes.exam_assignments a WHERE a.exam_id IN (SELECT id FROM exam)
     AND (a.applicant_code NOT IN (SELECT applicant_code FROM apps) OR a.room_id NOT IN (SELECT id FROM room)))
    + (SELECT count(*) FROM examenes.exam_assignments a WHERE a.room_id IN (SELECT id FROM room)
       AND a.exam_id NOT IN (SELECT id FROM exam)) AS asignaciones_fuera_de_alcance,
  (SELECT count(*) FROM examenes.exam_incidents i WHERE i.exam_id IN (SELECT id FROM exam)
     AND (i.applicant_code IS NULL OR i.applicant_code NOT IN (SELECT applicant_code FROM apps)))
    + (SELECT count(*) FROM examenes.accommodation_requests r WHERE r.exam_id IN (SELECT id FROM exam)
       AND r.applicant_code NOT IN (SELECT applicant_code FROM apps)) AS incidencias_o_adecuaciones_por_revisar,
  (SELECT count(*) FROM examenes.exam_rooms l WHERE (l.exam_id IN (SELECT id FROM exam)) <> (l.room_id IN (SELECT id FROM room)))
    + (SELECT count(*) FROM examenes.rooms r WHERE r.venue_id IN (SELECT id FROM venue) AND r.id NOT IN (SELECT id FROM room))
      AS vinculos_de_aula_fuera_de_alcance,
  (SELECT count(*) FROM resultados.exam_results r JOIN versions v ON v.id = r.version_id
     WHERE r.applicant_code NOT IN (SELECT applicant_code FROM apps))
    + (SELECT count(*) FROM batches b CROSS JOIN LATERAL jsonb_array_elements(b.rows) item
       WHERE (item->>'applicantCode') IS NULL OR (item->>'applicantCode') NOT IN (SELECT applicant_code FROM apps))
    + (SELECT count(*) FROM versions v WHERE v.batch_id NOT IN (SELECT id FROM batches)) AS calificaciones_fuera_de_alcance,
  (SELECT count(*) FROM inscripciones.applications a WHERE a.photo_key IN (SELECT key FROM files)
     AND a.applicant_code NOT IN (SELECT applicant_code FROM apps))
    + (SELECT count(*) FROM inscripciones.application_documents d WHERE d.file_key IN (SELECT key FROM files)
       AND d.applicant_code NOT IN (SELECT applicant_code FROM apps))
    + (SELECT count(*) FROM expedientes.dossier_documents f JOIN expedientes.dossiers d ON d.id = f.dossier_id
       WHERE f.file_key IN (SELECT key FROM files) AND d.applicant_code NOT IN (SELECT applicant_code FROM apps))
       AS archivos_compartidos_fuera_de_alcance,
  (SELECT count(*) FROM pagos.payment_attempts p JOIN pagos.payment_orders o ON o.id = p.order_id
     JOIN apps a USING (applicant_code)
     WHERE p.status = 'INICIADO'
       OR (p.status IN ('AUTORIZADO', 'DUPLICADO') AND coalesce(p.reference_number, '') !~ '^chr_test_'))
       AS pagos_que_bloquean_limpieza,
  (SELECT count(*) FROM shared.outbox e WHERE e.payload->>'applicantCode' IN (SELECT applicant_code FROM apps)
     AND e.processed_at IS NULL) AS eventos_pendientes;

ROLLBACK;
