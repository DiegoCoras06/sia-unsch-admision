-- Valida el aviso en una vista previa por defecto. No cambia el calendario.
\set ON_ERROR_STOP on
\if :{?publish_notice}
\else
  \set publish_notice false
\endif

BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';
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

LOCK TABLE convocatorias.admission_calls, convocatorias.schedule_stages IN SHARE MODE;
LOCK TABLE usuarios.consent_documents IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE approved_pilot_notice ON COMMIT DROP AS
SELECT 'piloto-2026-12-08'::text AS version, btrim(:'notice_text') AS body;

DO $pilot$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM convocatorias.admission_calls WHERE code = '2027-I' AND status = 'PUBLISHED')
    OR EXISTS (
      SELECT 1 FROM convocatorias.schedule_stages s JOIN convocatorias.admission_calls c ON c.id = s.call_id
      WHERE c.code = '2027-I' AND CURRENT_TIMESTAMP BETWEEN s.starts_at AND s.ends_at
        AND ((s.scope IN ('ORD', 'EXO', 'CEPRE') AND s.kind IN ('REGULAR', 'EXTEMPORANEOUS')) OR s.scope = 'REINS')
    ) THEN
    RAISE EXCEPTION 'Se requiere la convocatoria 2027-I con inscripción y reinscripción cerradas.';
  END IF;

  IF EXISTS (SELECT 1 FROM approved_pilot_notice WHERE length(body) < 300 OR body ~ '\[[^]]+\]'
    OR body !~* 'sin validez institucional' OR body !~* 'siete días' OR body !~* 'autorización institucional') THEN
    RAISE EXCEPTION 'El aviso debe incluir el alcance académico, el control de apertura y la retención.';
  END IF;

  IF EXISTS (SELECT 1 FROM usuarios.consent_documents d CROSS JOIN approved_pilot_notice a
    WHERE d.version <> a.version OR d.text_md IS DISTINCT FROM a.body
       OR btrim(d.text_hash) <> encode(sha256(convert_to(a.body, 'UTF8')), 'hex')) THEN
    RAISE EXCEPTION 'Existe otro aviso o esta versión tiene contenido diferente.';
  END IF;
END
$pilot$;

SELECT version, length(body) AS caracteres, encode(sha256(convert_to(body, 'UTF8')), 'hex') AS huella
FROM approved_pilot_notice;

\if :publish_notice
  WITH inserted AS (
    INSERT INTO usuarios.consent_documents (version, text_md, text_hash, published_at)
    SELECT version, body, encode(sha256(convert_to(body, 'UTF8')), 'hex'), CURRENT_TIMESTAMP
    FROM approved_pilot_notice
    ON CONFLICT (version) DO NOTHING
    RETURNING version, text_hash
  )
  INSERT INTO seguridad.audit_events (id, occurred_at, action, resource_type, resource_id, after)
  SELECT gen_random_uuid(), CURRENT_TIMESTAMP, 'consent.published', 'consent_document', version,
    jsonb_build_object('textHash', text_hash, 'calendarChanged', false)
  FROM inserted;
  COMMIT;
\else
  ROLLBACK;
\endif
