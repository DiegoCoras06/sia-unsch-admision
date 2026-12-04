import { randomBytes, randomUUID } from 'node:crypto';
import { expect, it } from '@jest/globals';
import { Client } from 'pg';
import { nextCounterValue } from '../../src/shared/db/counters.js';
import { createPrismaClient } from '../../src/shared/db/prisma.js';
import { Outbox } from '../../src/shared/events/outbox.js';
import { RateLimiter } from '../../src/shared/rate-limit/rate-limiter.js';
import { createLogger } from '../../src/shared/telemetry/logger.js';

const schemas = [
  'convocatorias',
  'configuracion',
  'usuarios',
  'seguridad',
  'inscripciones',
  'pagos',
  'expedientes',
  'examenes',
  'resultados',
  'notificaciones',
  'asistente',
  'shared',
];

it('usa los 12 esquemas con el rol de la demo y bloquea la lectura de otra base de la instancia', async () => {
  const url = new URL(process.env['TEST_DATABASE_URL'] ?? '');
  if (url.hostname !== '127.0.0.1' || url.port !== '5434' || url.pathname !== '/sia_test') {
    throw new Error('La prueba requiere el PostgreSQL temporal de Jest.');
  }
  const password = randomBytes(24).toString('hex');
  const runtimeUrl = new URL(url);
  runtimeUrl.username = 'fixture_demo_runtime';
  runtimeUrl.password = password;
  const otherUrl = new URL(url);
  otherUrl.pathname = '/sia_fixture_original';
  const otherRuntimeUrl = new URL(otherUrl);
  otherRuntimeUrl.username = runtimeUrl.username;
  otherRuntimeUrl.password = password;

  const admin = new Client({ connectionString: url.toString() });
  const otherAdmin = new Client({ connectionString: otherUrl.toString() });
  const otherRuntime = new Client({ connectionString: otherRuntimeUrl.toString() });
  const opened: Client[] = [];
  const db = createPrismaClient(runtimeUrl.toString(), 1);
  try {
    await admin.connect();
    opened.push(admin);
    await admin.query('CREATE DATABASE sia_fixture_original TEMPLATE template0');
    // Contraseña aleatoria de la prueba local, generada únicamente con caracteres hexadecimales.
    await admin.query(`CREATE ROLE fixture_demo_runtime LOGIN NOINHERIT CONNECTION LIMIT 5 PASSWORD '${password}'`);
    await admin.query('ALTER ROLE fixture_demo_runtime IN DATABASE sia_test SET search_path TO pg_catalog');
    for (const schema of schemas) {
      await admin.query(`GRANT USAGE ON SCHEMA "${schema}" TO fixture_demo_runtime`);
      await admin.query(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO fixture_demo_runtime`,
      );
    }
    await admin.query('REVOKE UPDATE, DELETE ON seguridad.audit_events FROM fixture_demo_runtime');

    await otherAdmin.connect();
    opened.push(otherAdmin);
    await otherAdmin.query('CREATE SCHEMA shared; CREATE TABLE shared.counters (key text PRIMARY KEY, value integer)');
    const key = `DB-DEMO-${randomBytes(12).toString('hex')}`;
    await otherAdmin.query('INSERT INTO shared.counters (key, value) VALUES ($1, 999)', [key]);

    const counts = await Promise.all([
      db.admissionCall.count(),
      db.announcement.count(),
      db.user.count(),
      db.session.count(),
      db.cepreAwardee.count(),
      db.paymentOrder.count(),
      db.dossier.count(),
      db.exam.count(),
      db.scoreBatch.count(),
      db.notification.count(),
      db.knowledgeEntry.count(),
      db.rateLimitCounter.count(),
    ]);
    expect(counts).toEqual(Array.from({ length: schemas.length }, () => expect.any(Number)));
    expect(await nextCounterValue(db, key, 10)).toBe(10);
    expect(await nextCounterValue(db, key, 10)).toBe(11);
    const clock = { now: () => new Date() };
    const limiter = new RateLimiter(db, clock);
    expect(await limiter.hit(key, 60)).toBe(1);
    expect(await limiter.hit(key, 60)).toBe(2);

    const event = await db.outboxEvent.create({
      data: { eventType: 'CasoContactoCreado', payload: { fixture: true } },
    });
    const outbox = new Outbox(db, clock, createLogger('silent', false), {
      send: async (ids) => ({ sent: ids, failed: [] }),
    });
    await outbox.dispatch();
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: event.id } })).queuedAt).not.toBeNull();

    const examId = randomUUID();
    expect(
      await db.$executeRaw`UPDATE examenes.exam_assignments SET seat = -seat WHERE exam_id = ${examId}::uuid`,
    ).toBe(0);
    await expect(db.$executeRaw`DELETE FROM seguridad.audit_events WHERE false`).rejects.toMatchObject({
      code: 'P2010',
    });

    await otherRuntime.connect();
    opened.push(otherRuntime);
    await expect(otherRuntime.query('SELECT value FROM shared.counters WHERE key = $1', [key])).rejects.toMatchObject({
      code: '42501',
    });
    expect((await otherAdmin.query('SELECT value FROM shared.counters WHERE key = $1', [key])).rows).toEqual([
      { value: 999 },
    ]);
  } finally {
    await db.$disconnect();
    await Promise.all(opened.map((client) => client.end()));
  }
});
