-- Publica el aviso completo y abre la modalidad ordinaria en una sola transacción.
-- Requiere -v notice_text='<aviso aprobado>' y -v publish_pilot=true para confirmar.
\set ON_ERROR_STOP on
\if :{?publish_pilot}
\else
  \set publish_pilot false
\endif

BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $pilot$
BEGIN
  IF current_database() <> 'sia_unsch_piloto' OR NOT EXISTS (
    SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl
  ) THEN
    RAISE EXCEPTION 'Se requiere TLS y la base sia_unsch_piloto.';
  END IF;
  IF (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date < date '2026-12-08'
    OR CURRENT_TIMESTAMP >= timestamptz '2026-12-15 18:00:00-05' THEN
    RAISE EXCEPTION 'La fecha actual está fuera de la ventana académica aprobada.';
  END IF;
END
$pilot$;

CREATE TEMP TABLE approved_pilot_notice ON COMMIT DROP AS
SELECT btrim(:'notice_text') AS body;

DO $pilot$
BEGIN
  IF EXISTS (SELECT 1 FROM approved_pilot_notice WHERE length(body) < 300
    OR body ~ '\[[^]]+\]' OR body !~* 'sin validez institucional' OR body !~* 'siete días') THEN
    RAISE EXCEPTION 'El aviso debe estar completo y declarar el alcance académico y la retención.';
  END IF;
END
$pilot$;

SELECT id FROM convocatorias.admission_calls WHERE code = '2027-I' AND status = 'PUBLISHED' FOR UPDATE;

CREATE TEMP TABLE pilot_previous_schedule ON COMMIT DROP AS
SELECT s.id, s.code, s.starts_at, s.ends_at
FROM convocatorias.schedule_stages s JOIN convocatorias.admission_calls c ON c.id = s.call_id
WHERE c.code = '2027-I' AND c.status = 'PUBLISHED' AND s.code IN ('ORD_REGULAR', 'ORD_FICHA');

DO $pilot$
BEGIN
  IF (SELECT count(*) FROM pilot_previous_schedule) <> 2 THEN
    RAISE EXCEPTION 'No se encontraron las dos etapas ordinarias de la convocatoria publicada.';
  END IF;
END
$pilot$;

SELECT code, starts_at AS inicio_anterior, ends_at AS cierre_anterior,
       CURRENT_TIMESTAMP AS apertura_efectiva, timestamptz '2026-12-15 18:00:00-05' AS cierre_aprobado
FROM pilot_previous_schedule ORDER BY code;

\if :publish_pilot
  INSERT INTO usuarios.consent_documents (version, text_md, text_hash, published_at)
  SELECT 'piloto-2026-12-08', body, encode(sha256(convert_to(body, 'UTF8')), 'hex'), CURRENT_TIMESTAMP
  FROM approved_pilot_notice;

  UPDATE convocatorias.schedule_stages AS s
  SET starts_at = CURRENT_TIMESTAMP, ends_at = timestamptz '2026-12-15 18:00:00-05'
  FROM pilot_previous_schedule prior WHERE s.id = prior.id;

  INSERT INTO seguridad.audit_events (id, occurred_at, action, resource_type, resource_id, before, after)
  SELECT gen_random_uuid(), CURRENT_TIMESTAMP, 'call.stage_updated', 'schedule_stage', '2027-I/' || s.code,
         jsonb_build_object('startsAt', prior.starts_at, 'endsAt', prior.ends_at),
         jsonb_build_object('startsAt', s.starts_at, 'endsAt', s.ends_at, 'consentVersion', 'piloto-2026-12-08')
  FROM convocatorias.schedule_stages s JOIN pilot_previous_schedule prior ON prior.id = s.id;
  COMMIT;
\else
  ROLLBACK;
\endif
