/**
 * Composición del monolito modular (ADR-001, ADR-002): aquí, y solo aquí, se decide qué
 * adaptador implementa cada puerto. Los módulos no se conocen entre sí salvo por su index.ts.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { AuditLog } from './shared/audit/audit.js';
import { shiftedClock, systemClock, type Clock } from './shared/clock/clock.js';
import type { Env } from './shared/config/env.js';
import { createPrismaClient, type Db } from './shared/db/prisma.js';
import { ConsoleEmailSender, FileEmailSender, type EmailSender } from './shared/email/email-sender.js';
import { DemoMailbox } from './shared/email/demo-mailbox.js';
import { SesEmailSender } from './shared/email/ses-email-sender.js';
import { SesSandboxSender } from './shared/email/ses-sandbox-sender.js';
import { PilotSesSender } from './shared/email/pilot-ses-sender.js';
import { Outbox } from './shared/events/outbox.js';
import { SqsEventQueue, type EventQueue } from './shared/events/event-queue.js';
import { errorHandler, handle, notFoundHandler, requestContext } from './shared/http/middleware.js';
import { idempotency } from './shared/reliability/idempotency.js';
import { CircuitBreakerRegistry, CircuitOpenError } from './shared/reliability/circuit-breaker.js';
import { ReliabilityMetrics } from './shared/reliability/metrics.js';
import { RateLimiter } from './shared/rate-limit/rate-limiter.js';
import type { PilotAccess } from './shared/security/pilot-access.js';
import { createLogger } from './shared/telemetry/logger.js';
import { createConfiguracionModule } from './modules/configuracion/index.js';
import { createConvocatoriasModule } from './modules/convocatorias/index.js';
import { createSeguridadModule } from './modules/seguridad/index.js';
import { createIdentityProvider, createUsuariosModule, pilotIdentityAccess } from './modules/usuarios/index.js';
import type { UsabilitySurveyService } from './modules/inscripciones/index.js';
import { createInscripcionesModule } from './modules/inscripciones/index.js';
import {
  createPagosModule,
  createPaymentGateway,
  createTesoreria,
  type PaymentGateway,
} from './modules/pagos/index.js';
import { createAsistenteModule, type LlmProvider } from './modules/asistente/index.js';
import { LocalFileStorage, type FileStorage } from './shared/storage/file-storage.js';
import { S3FileStorage } from './shared/storage/s3-file-storage.js';
import { adminRoutes } from './admin-routes.js';
import { createReportesModule } from './modules/reportes/index.js';
import { SecurityAdmin, hasPermission } from './modules/seguridad/index.js';
import { createExpedientesModule } from './modules/expedientes/index.js';
import { createExamenesModule } from './modules/examenes/index.js';
import { createNotificacionesModule, RecordingEmailSender } from './modules/notificaciones/index.js';
import { createResultadosModule } from './modules/resultados/index.js';
import { montarSwagger } from '../swagger/swagger.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export interface AppOverrides {
  clock?: Clock;
  db?: Db;
  email?: EmailSender;
  logger?: Logger;
  storage?: FileStorage;
  paymentGateway?: PaymentGateway;
  /** Proveedor de IA del asistente (pruebas); `null` fuerza el modo básico. */
  assistantAi?: LlmProvider | null;
  /** Cola de eventos (ADR-021) en pruebas; `null` fuerza el modo local. */
  eventQueue?: EventQueue | null;
  pilotAccess?: PilotAccess;
}

export interface Application {
  app: Express;
  db: Db;
  outbox: Outbox;
  limiter: RateLimiter;
  clock: Clock;
  logger: Logger;
  metrics: ReliabilityMetrics;
  circuits: CircuitBreakerRegistry;
  /** Para tareas programadas (retención del asistente) y pruebas. */
  assistant: { purgeExpired(): Promise<number> };
  /** Ciclos periódicos de M11 (avisos y cola de correo) y M09 (publicación y ingreso). */
  notifications: { tick(): Promise<{ queued: number; sent: number }> };
  results: { tick(): Promise<{ queued: number; lost: number }> };
  reconcileDemoDossier(applicantCode: string): Promise<boolean>;
  /** RF-13.10: anonimiza las inscripciones que superan `retencion.inscripciones_anios`. */
  retention: { inscriptions(): Promise<number> };
  /** AC01: carga de antemano el catálogo en la caché (al arrancar y cada pocos minutos). */
  warmCatalog(): Promise<void>;
  /** AC07: encuesta SUS (resumen para el panel y pruebas). */
  usability: UsabilitySurveyService;
}

export function createApplication(env: Env, overrides: AppOverrides = {}): Application {
  const pilot = env.APP_ENV === 'pilot';
  const endpoint = env.PILOT_IDENTITY_ENDPOINT;
  if (pilot && !endpoint) throw new Error('No se configuró el verificador de titularidad del piloto.');
  const pilotAccess = pilot && endpoint
    ? pilotIdentityAccess(endpoint)
    : env.APP_ENV === 'test' ? overrides.pilotAccess : undefined;
  const logger = overrides.logger ?? createLogger(env.LOG_LEVEL, env.APP_ENV === 'dev', pilot);
  const clock = overrides.clock ?? (env.APP_FIXED_NOW ? shiftedClock(new Date(env.APP_FIXED_NOW)) : systemClock);
  const metrics = new ReliabilityMetrics();
  const circuits = new CircuitBreakerRegistry(clock, metrics);
  const db =
    overrides.db ??
    createPrismaClient(
      env.DATABASE_URL,
      env.dbMaxConnections,
      env.DB_SSL_CA ? path.resolve(backendDir, env.DB_SSL_CA) : undefined,
      env.APP_ENV === 'demo' || pilot,
    );
  const storage =
    overrides.storage ??
    (env.FILE_STORAGE === 's3' && env.S3_BUCKET
      ? new S3FileStorage({ bucket: env.S3_BUCKET, region: env.S3_REGION, keyPrefix: env.S3_KEY_PREFIX })
      : new LocalFileStorage(path.join(backendDir, '.dev-storage')));
  const rawTransport =
    overrides.email ??
    (env.EMAIL_PROVIDER === 'ses'
      ? new SesEmailSender(
          { from: env.EMAIL_FROM, region: env.SES_REGION, configurationSet: env.SES_CONFIGURATION_SET },
          logger,
        )
      : env.EMAIL_PROVIDER === 'console'
        ? new ConsoleEmailSender(logger)
        : new FileEmailSender(path.join(backendDir, '.dev-mail'), logger));
  const limiter = new RateLimiter(db, clock);
  let sandboxTransport = rawTransport;
  if (!overrides.email && env.SES_SANDBOX_ENDPOINT && env.SES_SANDBOX_SAMPLE && env.SES_SANDBOX_UNTIL) {
    sandboxTransport = new SesSandboxSender(rawTransport, clock, limiter, env.SES_SANDBOX_SAMPLE, new Date(env.SES_SANDBOX_UNTIL), env.SES_SANDBOX_ENDPOINT);
  }
  if (!overrides.email && pilot && endpoint && env.PILOT_SES_RECIPIENT) {
    sandboxTransport = new PilotSesSender(rawTransport, clock, limiter, env.PILOT_SES_RECIPIENT, env.HMAC_SECRET, endpoint);
  }
  const sender =
    !overrides.email && env.DEMO_MAILBOX_KEY && env.DEMO_MAILBOX_UNTIL
      ? new DemoMailbox(sandboxTransport, storage, clock, Buffer.from(env.DEMO_MAILBOX_KEY, 'hex'), new Date(env.DEMO_MAILBOX_UNTIL))
      : sandboxTransport;
  const transport: EmailSender = { send: (message) => circuits.execute('email', () => sender.send(message)) };
  logger.info(
    { provider: env.EMAIL_PROVIDER, region: env.EMAIL_PROVIDER === 'ses' ? env.SES_REGION : undefined },
    'Correo saliente',
  );
  // M11: cada correo que envía cualquier módulo queda registrado con su estado (RF-11.09).
  const email = new RecordingEmailSender(db, transport, clock);
  const eventQueue =
    overrides.eventQueue !== undefined
      ? overrides.eventQueue
      : env.SQS_QUEUE_URL
        ? new SqsEventQueue(env.SQS_QUEUE_URL, logger, undefined, env.SQS_REGION, env.SQS_ENDPOINT_URL)
        : null;
  logger.info({ queue: eventQueue ? 'sqs' : 'local' }, 'Cola de eventos');
  const outbox = new Outbox(db, clock, logger, eventQueue, env.OUTBOX_DISPATCH_MODE === 'inline');
  const audit = new AuditLog(db);

  if (env.APP_FIXED_NOW) logger.warn({ now: clock.now().toISOString() }, 'Reloj simulado activo (APP_FIXED_NOW)');

  // ── Módulos ──────────────────────────────────────────────────────────
  logger.info(
    { storage: env.FILE_STORAGE, bucket: env.FILE_STORAGE === 's3' ? env.S3_BUCKET : undefined },
    'Almacenamiento de archivos',
  );
  const convocatorias = createConvocatoriasModule(
    db,
    clock,
    audit,
    undefined,
    env.APP_ENV === 'test' ? 0 : env.CATALOG_CACHE_TTL_MS,
  );
  const configuracion = createConfiguracionModule(
    db,
    convocatorias.queries,
    clock,
    audit,
    outbox,
    storage,
    env.APP_ENV === 'test' ? 0 : env.CONTENT_CACHE_TTL_MS,
  );
  const seguridad = createSeguridadModule({
    db,
    clock,
    outbox,
    limiter,
    jwtSecret: env.JWT_SECRET,
    identityTokenSecret: env.IDENTITY_TOKEN_SECRET,
    currentCallCode: async () => (await convocatorias.queries.getCurrentCall()).code,
    audit,
    storage,
  });
  const rawIdentity = createIdentityProvider(
    { provider: env.IDENTITY_PROVIDER, url: env.APIPERU_URL, token: env.APIPERU_TOKEN },
    () => clock.now(),
  );
  const identity = {
    simulated: rawIdentity.simulated,
    name: rawIdentity.name,
    async lookupDni(dni: string, checkDigit?: string) {
      try {
        return await circuits.execute(
          'identity',
          () => rawIdentity.lookupDni(dni, checkDigit),
          (result) => result.kind === 'UNAVAILABLE',
        );
      } catch (error) {
        if (error instanceof CircuitOpenError) return { kind: 'UNAVAILABLE' as const };
        throw error;
      }
    },
  };
  const inscripciones = createInscripcionesModule({
    db,
    clock,
    outbox,
    audit,
    limiter,
    storage,
    identity,
    email,
    convocatorias: convocatorias.queries,
    access: seguridad.access,
    frontendOrigin: env.FRONTEND_ORIGIN,
    fichaSecret: `ficha-qr:${env.HMAC_SECRET}`,
    syntheticOnly: env.APP_ENV === 'demo',
    ...(pilotAccess && { pilotAccess }),
    // M02 se crea más abajo; la política vigente se consulta en cada inscripción.
    currentConsent: () => usuarios.auth.currentConsent(),
  });
  const rawPaymentGateway =
    overrides.paymentGateway ??
    createPaymentGateway({
      provider: env.PAYMENTS_PROVIDER,
      culqi: { publicKey: env.CULQI_PUBLIC_KEY, secretKey: env.CULQI_SECRET_KEY, apiUrl: env.CULQI_API_URL },
      sandboxFunction: env.CULQI_SANDBOX_FUNCTION,
      sandboxEndpoint: env.CULQI_SANDBOX_ENDPOINT,
    });
  const paymentGateway: PaymentGateway = {
    provider: rawPaymentGateway.provider,
    environment: rawPaymentGateway.environment,
    publicKey: rawPaymentGateway.publicKey,
    acceptsToken: (token) => rawPaymentGateway.acceptsToken(token),
    charge: (request) => circuits.execute('payments', () => rawPaymentGateway.charge(request)),
  };
  logger.info({ provider: paymentGateway.provider, environment: paymentGateway.environment }, 'Pasarela de pagos');
  const pagos = createPagosModule({
    db,
    clock,
    outbox,
    audit,
    limiter,
    logger,
    gateway: paymentGateway,
    inscriptions: inscripciones.service,
  });
  const asistente = createAsistenteModule({
    db,
    clock,
    limiter,
    audit,
    logger,
    convocatorias: convocatorias.queries,
    inscriptions: inscripciones.service,
    payments: pagos.service,
    support: seguridad.support,
    // Módulos creados más abajo: se resuelven al momento de cada consulta.
    progress: {
      dossier: (code) => expedientes.service.summaryFor(code),
      room: (code) => examenes.exams.roomFor(code),
      result: (code) => resultados.service.summaryFor(code),
    },
    openRouter: { apiKey: env.OPENROUTER_API_KEY, model: env.OPENROUTER_MODEL, referer: env.FRONTEND_ORIGIN },
    ...(env.CULQI_SANDBOX_ENDPOINT && env.OPENROUTER_DEMO_UNTIL && {
      openRouterDemo: { endpoint: env.CULQI_SANDBOX_ENDPOINT, until: new Date(env.OPENROUTER_DEMO_UNTIL) },
    }),
    ...(overrides.assistantAi !== undefined ? { aiOverride: overrides.assistantAi } : {}),
    aiDecorator: (provider) => ({
      mode: provider.mode,
      complete: (request) => circuits.execute('openrouter', () => provider.complete(request)),
    }),
    passSecret: `assistant-pass:${env.HMAC_SECRET}`,
    dailyBudgetUsd: env.CHAT_DAILY_BUDGET_USD,
    // Parámetro editable en el panel (RF-13.10); CHAT_RETENTION_DAYS queda como respaldo.
    retentionDays: async () =>
      Number(await configuracion.admin.parameter('retencion.conversaciones_dias')) || env.CHAT_RETENTION_DAYS,
  });
  // Retención de conversaciones (RF-10.11): se aplica al arrancar; el worker la repetirá a diario (ADR-012).
  if (env.APP_ENV !== 'demo' && !pilot) {
    setImmediate(() =>
      asistente.service
        .purgeExpired()
        .catch((error: unknown) => logger.warn({ err: error }, 'no se pudo aplicar la retención del asistente')),
    );
  }
  logger.info(
    { model: env.OPENROUTER_API_KEY ? env.OPENROUTER_MODEL : null },
    asistente.service.suggestions().aiEnabled ? 'Asistente: OpenRouter' : 'Asistente: modo básico',
  );
  const usuarios = createUsuariosModule({
    identityProvider: identity,
    syntheticOnly: env.APP_ENV === 'demo',
    ...(pilotAccess && { pilotAccess }),
    db,
    clock,
    outbox,
    audit,
    limiter,
    email,
    tokens: seguridad.tokens,
    sessions: seguridad.sessions,
    access: seguridad.access,
    authenticate: seguridad.authenticate,
    hmacSecret: env.HMAC_SECRET,
    frontendOrigin: env.FRONTEND_ORIGIN,
    cookieSecure: env.cookieSecure,
    guard: seguridad.guard,
    staffSecretKey: env.STAFF_SECRET_KEY ?? `staff:${env.HMAC_SECRET}`,
    inscriptionsOf: (type, number) => inscripciones.service.byDocument(type, number),
  });

  const expedientes = createExpedientesModule({
    db,
    clock,
    outbox,
    audit,
    limiter,
    storage,
    email,
    convocatorias: convocatorias.queries,
    inscriptions: inscripciones.service,
    // Evaluadores activos para el reparto equitativo (RF-06.03).
    evaluators: async () =>
      (await usuarios.staffAdmin.list())
        .filter((u) => u.status === 'ACTIVE' && u.roles.includes('EVALUADOR'))
        .map((u) => ({ id: u.id, name: u.fullName })),
    authenticate: seguridad.authenticate,
    guard: seguridad.guard,
    seesAll: (roles) => hasPermission(roles, 'expedientes.asignar'),
    frontendOrigin: env.FRONTEND_ORIGIN,
  });
  const examenes = createExamenesModule({
    db,
    clock,
    outbox,
    audit,
    limiter,
    storage,
    email,
    convocatorias: convocatorias.queries,
    inscriptions: inscripciones.service,
    // RN-60: las incidencias van a la Comisión (personal activo de Admisión y administración).
    commission: async () =>
      (await usuarios.staffAdmin.list())
        .filter((u) => u.status === 'ACTIVE' && (u.roles.includes('ADMISION') || u.roles.includes('ADMIN')))
        .map((u) => u.email),
    authenticate: seguridad.authenticate,
    guard: seguridad.guard,
    secret: `examen-qr:${env.HMAC_SECRET}`,
    frontendOrigin: env.FRONTEND_ORIGIN,
  });
  // El resumen administrativo tolera unos segundos de desfase y evita repetir sus agregaciones costosas.
  const reportes = createReportesModule(db, env.APP_ENV === 'test' ? 0 : 15_000);
  const notificaciones = createNotificacionesModule({
    db,
    clock,
    audit,
    limiter,
    transport,
    sources: {
      segment: (f) => inscripciones.service.segment(f),
      pendingPayments: (h) => inscripciones.service.pendingPayments(h),
      contact: async (doc, code) => inscripciones.service.examContext(code, doc),
      roomNotices: () => examenes.exams.roomNotices(),
      markRoomsNotified: (id) => examenes.exams.markRoomsNotified(id),
      examsSoon: (h) => examenes.exams.examsSoon(h),
    },
    authenticate: seguridad.authenticate,
    guard: seguridad.guard,
    frontendOrigin: env.FRONTEND_ORIGIN,
  });
  const resultados = createResultadosModule({
    db,
    clock,
    audit,
    limiter,
    storage,
    convocatorias: convocatorias.queries,
    ports: {
      exams: examenes.exams,
      inscriptions: inscripciones.service,
      notify: {
        render: (k, v) => notificaciones.service.render(k, v),
        enqueue: (items) => notificaciones.service.enqueue(items),
      },
      support: seguridad.support,
    },
    authenticate: seguridad.authenticate,
    guard: seguridad.guard,
    toExcel: reportes.toExcel,
    toPdf: reportes.toPdf,
    secret: `ingreso-qr:${env.HMAC_SECRET}`,
    frontendOrigin: env.FRONTEND_ORIGIN,
  });
  const tesoreria = createTesoreria({ db, audit, authenticate: seguridad.authenticate, guard: seguridad.guard });

  // ── HTTP ─────────────────────────────────────────────────────────────
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.APP_ENV === 'demo' ? true : 'loopback');
  app.use(helmet());
  // La inscripción trae la foto en base64 (≤ 2 MB); el resto de la API acepta cuerpos pequeños.
  const smallJson = express.json({ limit: '100kb' });
  const photoJson = express.json({ limit: '3mb' });
  // Documentos del expediente: hasta 5 MB por archivo, en base64 (en AWS se suben a S3 con URL prefirmada, ADR-010).
  const dossierJson = express.json({ limit: '8mb' });
  // Archivos CSV de la lectora óptica (M09) y de conciliación (M05), enviados como texto.
  const csvJson = express.json({ limit: '4mb' });
  app.use((req, res, next) => {
    if (
      req.method === 'POST' &&
      (/^\/api\/v1\/admin\/results\/exams\/[^/]+\/batches$/.test(req.path) ||
        req.path === '/api/v1/admin/reconciliations')
    )
      return csvJson(req, res, next);
    // Lista de adjudicados CEPRE (CSV) y cuadro de vacantes (.xlsx en base64).
    if (
      req.method === 'POST' &&
      (req.path === '/api/v1/admin/cepre-awardees' ||
        /^\/api\/v1\/admin\/calls\/[^/]+\/vacancies\/import/.test(req.path))
    )
      return csvJson(req, res, next);
    // Denuncia con evidencia: hasta 5 MB en total, en base64.
    if (req.method === 'POST' && req.path === '/api/v1/support/complaint') return dossierJson(req, res, next);
    if (req.method === 'POST' && req.path === '/api/v1/inscriptions') return photoJson(req, res, next);
    if (req.method === 'POST' && req.path === '/api/v1/dossier/documents') return dossierJson(req, res, next);
    // Imágenes del portal (≤ 3 MB) y documentos adicionales de la inscripción (≤ 5 MB), en base64.
    if (req.method === 'PUT' && req.path.startsWith('/api/v1/admin/site-assets/')) return dossierJson(req, res, next);
    if (req.method === 'POST' && req.path === '/api/v1/inscriptions/documents') return dossierJson(req, res, next);
    return smallJson(req, res, next);
  });
  app.use(cookieParser());
  app.use(requestContext(logger, env.HMAC_SECRET, metrics));
  app.use(idempotency(db, clock, metrics));

  const api = Router();
  const databaseStatus = () => db.$queryRaw`SELECT 1`.then(() => 'ok' as const).catch(() => 'degraded' as const);
  api.get('/health/live', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      data: { status: 'alive', uptimeSeconds: Math.round(process.uptime()), time: clock.now().toISOString() },
    });
  });
  api.get(
    '/health/ready',
    handle(async (_req, res) => {
      const database = await databaseStatus();
      res.setHeader('Cache-Control', 'no-store');
      res.status(database === 'ok' ? 200 : 503).json({
        data: { status: database === 'ok' ? 'ready' : 'unavailable', database, time: clock.now().toISOString() },
      });
    }),
  );
  api.get('/health/dependencies', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      data: {
        circuits: circuits.snapshot(),
        configured: {
          identity: env.IDENTITY_PROVIDER === 'apiperu',
          payments: env.PAYMENTS_PROVIDER !== 'mock',
          email: env.EMAIL_PROVIDER === 'ses',
          storage: env.FILE_STORAGE === 's3',
          openrouter: asistente.service.suggestions().aiEnabled,
        },
        time: clock.now().toISOString(),
      },
    });
  });
  api.get(
    '/health/metrics',
    handle(async (_req, res) => {
      const outboxStats = await outbox.stats().catch(() => null);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ data: { ...metrics.snapshot(), circuits: circuits.snapshot(), outbox: outboxStats } });
    }),
  );
  // Compatibilidad con monitores ya configurados: equivale a readiness.
  api.get(
    '/health',
    handle(async (_req, res) => {
      const database = await databaseStatus();
      res.setHeader('Cache-Control', 'no-store');
      res
        .status(database === 'ok' ? 200 : 503)
        .json({ data: { status: database === 'ok' ? 'ok' : 'degraded', database, time: clock.now().toISOString() } });
    }),
  );
  api.use(convocatorias.router);
  api.use(configuracion.router);
  api.use(seguridad.router);
  api.use(usuarios.router);
  api.use(inscripciones.router);
  api.use(pagos.router);
  api.use(asistente.router);
  api.use(expedientes.router);
  api.use(examenes.router);
  api.use(notificaciones.router);
  api.use(resultados.router);
  api.use(tesoreria.router);
  api.use(
    adminRoutes({
      authenticate: seguridad.authenticate,
      guard: seguridad.guard,
      calls: convocatorias.admin,
      catalog: convocatorias.catalog,
      content: configuracion.admin,
      siteAssets: configuracion.assets,
      security: new SecurityAdmin({ persistence: db, clock, audit, inscriptions: inscripciones.service, storage }),
      cepre: inscripciones.cepre,
      vacancyImport: convocatorias.vacancyImport,
      inscriptions: inscripciones.service,
      inscriptionDocuments: inscripciones.documents,
      usability: inscripciones.survey,
      reports: reportes.queries,
      exporters: reportes,
      knowledge: asistente.knowledge,
      assistant: asistente.service,
      integrations: () => integrationStatus(env, asistente.service.suggestions().aiEnabled),
      reliability: {
        status: async () => ({
          metrics: metrics.snapshot(),
          circuits: circuits.snapshot(),
          outbox: await outbox.stats(),
        }),
        deadLetters: (limit) => outbox.deadLetters(limit),
        retryDead: async (id, actorId, requestMeta) => {
          const retried = await outbox.retryDead(id);
          if (retried)
            await audit.record({
              actorUserId: actorId,
              action: 'outbox.retry',
              resourceType: 'outbox_event',
              resourceId: id,
              ...requestMeta,
            });
          return retried;
        },
      },
    }),
  );

  // Documentación OpenAPI con Swagger UI en /api/docs (carpeta swagger/).
  montarSwagger(app, { pilot });

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);

  const retention = {
    inscriptions: async () => {
      const years = Number(await configuracion.admin.parameter('retencion.inscripciones_anios')) || 5;
      return (await inscripciones.service.anonymizeExpired(years, null)).anonymized;
    },
  };
  return {
    app,
    db,
    outbox,
    limiter,
    clock,
    logger,
    metrics,
    circuits,
    assistant: asistente.service,
    notifications: notificaciones.service,
    results: resultados.service,
    reconcileDemoDossier: async (applicantCode) => {
      if (env.APP_ENV !== 'demo') throw new Error('La reconciliación manual requiere la demo.');
      const candidate = await db.application.findUnique({ where: { applicantCode }, select: { documentNumber: true } });
      if (!candidate || !/^999000(?:0[1-9]|[1-4]\d|50)$/.test(candidate.documentNumber)) {
        throw new Error('La reconciliación manual requiere una identidad sintética.');
      }
      return inscripciones.service.synchronizeDossierStatus(applicantCode);
    },
    retention,
    usability: inscripciones.survey,
    warmCatalog: async () => {
      await convocatorias.warmUp();
      await configuracion.warmUp();
    },
  };
}

/** Estado de las integraciones para el panel (RF-14.04 a RF-14.07): nunca muestra secretos completos. */
function integrationStatus(env: Env, assistantAiEnabled: boolean): Record<string, { label: string; value: string; ok: boolean }> {
  const mask = (v: string | undefined) => (v ? `configurada (…${v.slice(-4)})` : 'sin configurar');
  return {
    identidad: {
      label: 'Consulta de identidad (RENIEC)',
      value:
        env.IDENTITY_PROVIDER === 'apiperu'
          ? `apiperu.dev, token ${mask(env.APIPERU_TOKEN)}`
          : 'Simulado con DNI de prueba',
      ok: env.IDENTITY_PROVIDER === 'apiperu',
    },
    pagos: {
      label: 'Pasarela de pagos',
      value:
        env.PAYMENTS_PROVIDER === 'culqi-sandbox'
          ? 'Culqi sandbox de AWS (tarjeta y Yape)'
          : env.PAYMENTS_PROVIDER === 'culqi'
          ? `Culqi ${env.CULQI_SECRET_KEY?.startsWith('sk_live') ? 'producción' : 'pruebas'} (tarjeta y Yape), llave ${mask(env.CULQI_PUBLIC_KEY)}`
          : 'Simulada (sin cobros)',
      ok: env.PAYMENTS_PROVIDER !== 'mock',
    },
    ia: {
      label: 'Asistente con IA (OpenRouter)',
      value: env.OPENROUTER_API_KEY
        ? `${env.OPENROUTER_MODEL}, clave ${mask(env.OPENROUTER_API_KEY)}, tope US$ ${env.CHAT_DAILY_BUDGET_USD}/día`
        : assistantAiEnabled ? 'OpenRouter en las preguntas públicas habilitadas de la demo' : 'Modo básico',
      ok: assistantAiEnabled,
    },
    correo: {
      label: 'Correo',
      value: env.EMAIL_PROVIDER === 'ses' ? 'Amazon SES' : 'Archivos locales (.dev-mail)',
      ok: env.EMAIL_PROVIDER === 'ses',
    },
    baseDatos: {
      label: 'Base de datos',
      value: env.DB_SSL_CA ? 'PostgreSQL en Amazon RDS con SSL verificado' : 'PostgreSQL local (embebido)',
      ok: true,
    },
  };
}
