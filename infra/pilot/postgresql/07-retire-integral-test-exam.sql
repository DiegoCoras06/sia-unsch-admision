-- Vista previa por defecto. Ejecutar el retiro solo después de aprobar el alcance.
\set ON_ERROR_STOP on
\if :{?commit_exam_cleanup}
\else
  \set commit_exam_cleanup false
\endif

BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '20s';

DO $pilot$
BEGIN
  IF current_database() <> 'sia_unsch_piloto' OR NOT EXISTS (
    SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl
  ) THEN
    RAISE EXCEPTION 'Se requiere TLS y la base sia_unsch_piloto.';
  END IF;
END
$pilot$;

\if :commit_exam_cleanup
  LOCK TABLE examenes.exams, examenes.venues, examenes.rooms, examenes.exam_rooms,
    examenes.exam_assignments, examenes.assignment_changes, examenes.exam_incidents, examenes.accommodation_requests,
    resultados.score_batches, resultados.result_versions, resultados.exam_results IN SHARE ROW EXCLUSIVE MODE;
\endif

CREATE TEMP TABLE qa_exam ON COMMIT DROP AS
SELECT id FROM examenes.exams
WHERE call_code = '2027-I' AND code = 'QA-1208-EXO' AND name = 'Examen ficticio PILOTO QA'
  AND modalities = ARRAY['EXO']::varchar[] AND status = 'FINALIZADO'
  AND (created_at AT TIME ZONE 'America/Lima')::date = DATE '2026-12-08';

CREATE TEMP TABLE qa_room ON COMMIT DROP AS
SELECT r.id, v.id AS venue_id FROM examenes.rooms r JOIN examenes.venues v ON v.id = r.venue_id
WHERE r.code = 'QA-1208' AND r.building = 'QA' AND v.code = 'QA-1208' AND v.name = 'Local ficticio PILOTO QA'
  AND (r.created_at AT TIME ZONE 'America/Lima')::date = DATE '2026-12-08'
  AND (v.created_at AT TIME ZONE 'America/Lima')::date = DATE '2026-12-08';

CREATE TEMP TABLE qa_batch ON COMMIT DROP AS
SELECT id, rows FROM resultados.score_batches
WHERE exam_id IN (SELECT id FROM qa_exam) AND file_name = 'calificaciones-qa.csv'
  AND status = 'PROCESADO' AND valid_count = 1 AND jsonb_typeof(rows) = 'array';

CREATE TEMP TABLE qa_version ON COMMIT DROP AS
SELECT id FROM resultados.result_versions
WHERE exam_id IN (SELECT id FROM qa_exam) AND batch_id IN (SELECT id FROM qa_batch)
  AND call_code = '2027-I' AND version = 1 AND status = 'PUBLICADA';

CREATE TEMP TABLE qa_assignment ON COMMIT DROP AS
SELECT id FROM examenes.exam_assignments
WHERE exam_id IN (SELECT id FROM qa_exam) AND room_id IN (SELECT id FROM qa_room) AND applicant_code = '29960447';

DO $pilot$
BEGIN
  IF (SELECT count(*) FROM qa_exam) <> 1 OR (SELECT count(*) FROM qa_room) <> 1
    OR (SELECT count(*) FROM qa_batch) <> 1 OR (SELECT count(*) FROM qa_version) <> 1
    OR NOT EXISTS (
      SELECT 1 FROM inscripciones.applications WHERE call_code = '2027-I' AND modality = 'EXO'
        AND applicant_code = '29960447' AND document_type = 'DNI' AND document_number = '99900047'
        AND email = 'qa-pilot-exam@example.invalid'
    ) THEN
    RAISE EXCEPTION 'El examen, sus registros o el postulante de prueba no coinciden con la evidencia.';
  END IF;

  IF (SELECT count(*) FROM examenes.exam_rooms l WHERE l.exam_id IN (SELECT id FROM qa_exam)
        AND l.room_id IN (SELECT id FROM qa_room)) <> 1
    OR EXISTS (SELECT 1 FROM examenes.exam_rooms l
      WHERE (l.exam_id IN (SELECT id FROM qa_exam)) <> (l.room_id IN (SELECT id FROM qa_room)))
    OR EXISTS (SELECT 1 FROM examenes.rooms r WHERE r.venue_id IN (SELECT venue_id FROM qa_room)
      AND r.id NOT IN (SELECT id FROM qa_room))
    OR (SELECT count(*) FROM qa_assignment) <> 1
    OR EXISTS (SELECT 1 FROM examenes.exam_assignments a
      WHERE (a.exam_id IN (SELECT id FROM qa_exam) OR a.room_id IN (SELECT id FROM qa_room))
        AND a.id NOT IN (SELECT id FROM qa_assignment))
    OR EXISTS (SELECT 1 FROM examenes.exam_incidents i
      WHERE i.exam_id IN (SELECT id FROM qa_exam) OR i.room_id IN (SELECT id FROM qa_room))
    OR EXISTS (SELECT 1 FROM examenes.accommodation_requests a WHERE a.exam_id IN (SELECT id FROM qa_exam))
    OR EXISTS (SELECT 1 FROM examenes.assignment_changes c WHERE
      (c.from_room_id IN (SELECT id FROM qa_room) OR c.to_room_id IN (SELECT id FROM qa_room))
      AND c.assignment_id NOT IN (SELECT id FROM qa_assignment))
    OR EXISTS (SELECT 1 FROM examenes.assignment_changes c WHERE c.assignment_id IN (SELECT id FROM qa_assignment)
      AND (c.to_room_id NOT IN (SELECT id FROM qa_room)
        OR (c.from_room_id IS NOT NULL AND c.from_room_id NOT IN (SELECT id FROM qa_room)))) THEN
    RAISE EXCEPTION 'Los vínculos de examen y aula cambiaron o requieren revisión manual.';
  END IF;

  IF (SELECT count(*) FROM resultados.exam_results WHERE version_id IN (SELECT id FROM qa_version)) <> 1
    OR NOT EXISTS (SELECT 1 FROM resultados.exam_results WHERE version_id IN (SELECT id FROM qa_version)
      AND applicant_code = '29960447' AND condition = 'NO_ADMITIDO')
    OR EXISTS (SELECT 1 FROM qa_batch WHERE jsonb_array_length(rows) <> 1
      OR (rows->0->>'applicantCode') IS DISTINCT FROM '29960447')
    OR EXISTS (SELECT 1 FROM resultados.score_batches WHERE exam_id IN (SELECT id FROM qa_exam)
      AND id NOT IN (SELECT id FROM qa_batch))
    OR EXISTS (SELECT 1 FROM resultados.result_versions
      WHERE (exam_id IN (SELECT id FROM qa_exam) OR batch_id IN (SELECT id FROM qa_batch))
        AND id NOT IN (SELECT id FROM qa_version))
    OR EXISTS (SELECT 1 FROM shared.outbox e WHERE e.processed_at IS NULL
      AND (e.payload->>'applicantCode' = '29960447' OR e.payload->>'examId' IN (SELECT id::text FROM qa_exam))) THEN
    RAISE EXCEPTION 'Los resultados cambiaron o quedan eventos pendientes del examen de prueba.';
  END IF;
END
$pilot$;

SELECT 'QA-1208-EXO' AS examen, 1 AS asignacion, 1 AS vinculo_aula,
  (SELECT count(*) FROM examenes.assignment_changes WHERE assignment_id IN (SELECT id FROM qa_assignment)) AS historial_asignacion,
  1 AS aula, 1 AS sede, 1 AS lote, 1 AS version_publicada, 1 AS calificacion;

\if :commit_exam_cleanup
  DELETE FROM resultados.result_versions WHERE id IN (SELECT id FROM qa_version);
  DELETE FROM resultados.score_batches WHERE id IN (SELECT id FROM qa_batch);
  DELETE FROM examenes.exams WHERE id IN (SELECT id FROM qa_exam);
  DELETE FROM examenes.rooms WHERE id IN (SELECT id FROM qa_room);
  DELETE FROM examenes.venues WHERE id IN (SELECT venue_id FROM qa_room);
  COMMIT;
\else
  ROLLBACK;
\endif
