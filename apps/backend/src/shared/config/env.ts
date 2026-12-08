import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_ENV: z.enum(['dev', 'test', 'demo', 'pilot']).default('dev'),
    API_HOST: z.string().default('127.0.0.1'),
    API_PORT: z.coerce.number().int().positive().default(3000),
    FRONTEND_ORIGIN: z.url().default('http://127.0.0.1:4200'),
    DATABASE_URL: z.string().startsWith('postgresql://'),
    DB_MAX_CONNECTIONS: z.coerce.number().int().positive().optional(),
    CATALOG_CACHE_TTL_MS: z.coerce.number().int().nonnegative().default(300_000),
    CONTENT_CACHE_TTL_MS: z.coerce.number().int().nonnegative().default(60_000),
    JWT_SECRET: z.string().min(32),
    IDENTITY_TOKEN_SECRET: z.string().min(32),
    HMAC_SECRET: z.string().min(32),
    // Consulta de DNI (RENIEC): 'mock' (identidades sintéticas) o 'apiperu' (apiperu.dev, con token).
    IDENTITY_PROVIDER: z.enum(['mock', 'apiperu']).default('mock'),
    APIPERU_TOKEN: z.string().min(8).optional(),
    APIPERU_URL: z.url().optional(),
    PILOT_IDENTITY_ENDPOINT: z.string().regex(/^https:\/\/vpce-[a-z0-9-]+\.lambda\.us-east-2\.vpce\.amazonaws\.com$/).optional(),
    /** Ruta al certificado raíz de RDS (global-bundle.pem) para verificar SSL. */
    DB_SSL_CA: z.string().optional(),
    // Archivos privados (ADR-010): 'local' en desarrollo (apps/backend/.dev-storage) o 's3' (bucket privado).
    FILE_STORAGE: z.enum(['local', 's3']).default('local'),
    S3_BUCKET: z.string().min(3).max(63).optional(),
    S3_KEY_PREFIX: z
      .string()
      .regex(/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/)
      .optional(),
    S3_REGION: z.string().default('us-east-2'),
    /** Pasarela de pagos (ADR-024): 'culqi' cobra tarjeta y Yape; 'mock' la simula en desarrollo y pruebas. */
    PAYMENTS_PROVIDER: z.enum(['mock', 'culqi', 'culqi-sandbox']).default('mock'),
    CULQI_SANDBOX_FUNCTION: z.literal('SiaUnsch-demo-Api-CulqiSandbox').optional(),
    CULQI_SANDBOX_ENDPOINT: z.string().regex(/^https:\/\/vpce-[a-z0-9-]+\.lambda\.us-east-2\.vpce\.amazonaws\.com$/).optional(),
    // Culqi (ADR-024): CulqiPanel > Desarrollo > API Keys.
    CULQI_PUBLIC_KEY: z
      .string()
      .regex(/^pk_(test|live)_/, 'CULQI_PUBLIC_KEY empieza con pk_test_ o pk_live_')
      .optional()
      .or(z.literal('').transform(() => undefined)),
    CULQI_SECRET_KEY: z
      .string()
      .regex(/^sk_(test|live)_/, 'CULQI_SECRET_KEY empieza con sk_test_ o sk_live_')
      .optional()
      .or(z.literal('').transform(() => undefined)),
    CULQI_API_URL: z.url().optional(),
    /** URL pública de la API para la notificación IPN (https; en local no se envía). */
    PUBLIC_API_URL: z.url().optional(),
    /** Clave para cifrar el segundo factor del personal (ADR-018); si falta se deriva de HMAC_SECRET. */
    STAFF_SECRET_KEY: z.string().min(32).optional(),
    /** Asistente virtual (ADR-017): sin clave funciona en modo básico por reglas. */
    OPENROUTER_API_KEY: z.string().min(10).optional(),
    OPENROUTER_DEMO_UNTIL: z.iso.datetime({ offset: true }).optional(),
    OPENROUTER_MODEL: z.string().default('anthropic/claude-haiku-5.5'),
    CHAT_DAILY_BUDGET_USD: z.coerce.number().nonnegative().default(1),
    CHAT_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
    EMAIL_PROVIDER: z.enum(['file', 'console', 'ses']).default('file'),
    SES_SANDBOX_ENDPOINT: z.string().regex(/^https:\/\/vpce-[a-z0-9-]+\.lambda\.us-east-2\.vpce\.amazonaws\.com$/).optional(),
    SES_SANDBOX_SAMPLE: z.string().regex(/^activacion-999000(?:0[1-9]|[1-4]\d|50)@example\.invalid$/).optional(),
    SES_SANDBOX_UNTIL: z.iso.datetime({ offset: true }).optional(),
    PILOT_SES_RECIPIENT: z.email().optional(),
    DEMO_MAILBOX_KEY: z.string().regex(/^[0-9a-f]{64}$/i).optional(),
    DEMO_MAILBOX_UNTIL: z.iso.datetime({ offset: true }).optional(),
    EMAIL_FROM: z.string().default('Admisión UNSCH (proyecto académico) <no-reply@sia-unsch.local>'),
    // Amazon SES: región de la identidad verificada y, opcional, el conjunto de configuración para eventos de entrega/rebote.
    SES_REGION: z.string().default('us-east-2'),
    SES_CONFIGURATION_SET: z.string().optional(),
    /** ADR-021: cola de eventos en Amazon SQS. Vacía o sin definir: la bandeja de eventos se procesa en el mismo proceso. */
    SQS_QUEUE_URL: z
      .url()
      .optional()
      .or(z.literal('').transform(() => undefined)),
    SQS_REGION: z.string().default('us-east-2'),
    SQS_ENDPOINT_URL: z.url({ protocol: /^https$/ }).optional(),
    OUTBOX_DISPATCH_MODE: z.enum(['inline', 'worker']).default('inline'),
    APP_FIXED_NOW: z.iso.datetime({ offset: true }).optional(),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
  })
  .refine((e) => e.FILE_STORAGE !== 's3' || e.S3_BUCKET, {
    message:
      'FILE_STORAGE=s3 requiere S3_BUCKET (y credenciales de AWS: el rol de la Lambda o AWS_ACCESS_KEY_ID y AWS_SECRET_ACCESS_KEY en local)',
    path: ['FILE_STORAGE'],
  })
  .refine((e) => e.EMAIL_PROVIDER !== 'ses' || !/\.local>?\s*$/.test(e.EMAIL_FROM), {
    message:
      'EMAIL_PROVIDER=ses requiere EMAIL_FROM con una dirección verificada en SES, p. ej. "Admisión UNSCH <tu-correo@dominio>" (y credenciales de AWS con permiso ses:SendEmail)',
    path: ['EMAIL_FROM'],
  })
  .refine((e) => !(e.SES_SANDBOX_ENDPOINT || e.SES_SANDBOX_SAMPLE || e.SES_SANDBOX_UNTIL) || (
    e.APP_ENV === 'demo' && e.EMAIL_PROVIDER === 'console' && Boolean(e.SES_SANDBOX_ENDPOINT && e.SES_SANDBOX_SAMPLE && e.SES_SANDBOX_UNTIL)
  ), { message: 'SES sandbox requiere la demo y una identidad de prueba autorizada.', path: ['SES_SANDBOX_ENDPOINT'] })
  .refine((e) => !e.PILOT_SES_RECIPIENT || (e.APP_ENV === 'pilot' && e.EMAIL_PROVIDER === 'console' && e.PILOT_IDENTITY_ENDPOINT), {
    message: 'El destinatario de activación SES requiere el endpoint privado y el entorno piloto.', path: ['PILOT_SES_RECIPIENT'],
  })
  .refine(
    (e) =>
      (!e.DEMO_MAILBOX_KEY && !e.DEMO_MAILBOX_UNTIL) ||
      (e.APP_ENV === 'demo' &&
        e.EMAIL_PROVIDER === 'console' &&
        e.FILE_STORAGE === 's3' &&
        e.S3_KEY_PREFIX === 'sia-unsch-demo' &&
        Boolean(e.DEMO_MAILBOX_KEY && e.DEMO_MAILBOX_UNTIL)),
    { message: 'El buzón requiere el almacenamiento privado y el correo de prueba de la demo.', path: ['DEMO_MAILBOX_KEY'] },
  )
  .refine((e) => e.IDENTITY_PROVIDER !== 'apiperu' || e.APIPERU_TOKEN, {
    message: 'IDENTITY_PROVIDER=apiperu requiere APIPERU_TOKEN (token de apiperu.dev, sección «Api Tokens»)',
    path: ['IDENTITY_PROVIDER'],
  })
  .refine((e) => e.APP_ENV !== 'demo' || (e.IDENTITY_PROVIDER === 'mock' && !e.APIPERU_TOKEN), {
    message: 'La demo pública requiere el catálogo sintético. Comprueba ApiPeru desde la vista previa local.',
    path: ['IDENTITY_PROVIDER'],
  })
  .refine((e) => e.PAYMENTS_PROVIDER !== 'culqi' || (e.CULQI_PUBLIC_KEY && e.CULQI_SECRET_KEY), {
    message:
      'PAYMENTS_PROVIDER=culqi requiere CULQI_PUBLIC_KEY y CULQI_SECRET_KEY (CulqiPanel > Desarrollo > API Keys)',
    path: ['PAYMENTS_PROVIDER'],
  })
  .refine((e) => e.PAYMENTS_PROVIDER !== 'culqi-sandbox' || (
    (e.APP_ENV === 'demo' || e.APP_ENV === 'pilot') && /^pk_test_[A-Za-z0-9]+$/.test(e.CULQI_PUBLIC_KEY ?? '') &&
    e.CULQI_SANDBOX_FUNCTION && e.CULQI_SANDBOX_ENDPOINT && !e.CULQI_SECRET_KEY && !e.CULQI_API_URL
  ), { message: 'Culqi sandbox requiere la función de pruebas y una llave pública de prueba.', path: ['PAYMENTS_PROVIDER'] })
  .refine((e) => e.APP_ENV !== 'demo' || e.PAYMENTS_PROVIDER !== 'culqi', {
    message: 'La demo AWS solo admite el simulador o Culqi sandbox.', path: ['PAYMENTS_PROVIDER'],
  })
  .refine((e) => !e.OPENROUTER_DEMO_UNTIL || (
    e.APP_ENV === 'demo' && e.CULQI_SANDBOX_ENDPOINT && !e.OPENROUTER_API_KEY
  ), { message: 'OpenRouter en la demo requiere el endpoint Lambda compartido.', path: ['OPENROUTER_DEMO_UNTIL'] })
  .refine((e) => !(e.APP_ENV === 'demo' && e.APP_FIXED_NOW), {
    message: 'APP_FIXED_NOW está prohibida en el entorno demo (research R-03)',
    path: ['APP_FIXED_NOW'],
  })
  .superRefine((e, ctx) => {
    const database = URL.canParse(e.DATABASE_URL) ? new URL(e.DATABASE_URL) : null;
    const pilotDatabase = database?.pathname === '/sia_unsch_piloto';
    if (e.APP_ENV !== 'pilot' && !pilotDatabase) return;
    const requireSetting = (condition: unknown, path: string, message: string) => {
      if (!condition) ctx.addIssue({ code: 'custom', path: [path], message });
    };
    requireSetting(pilotDatabase && e.APP_ENV === 'pilot' && database.username === 'sia_pilot_lambda' &&
      /^admision-unsch-db\.[a-z0-9]+\.us-east-2\.rds\.amazonaws\.com$/.test(database.hostname),
      'DATABASE_URL', 'El piloto exige la base RDS sia_unsch_piloto y el usuario sia_pilot_lambda.');
    if (e.APP_ENV !== 'pilot') return;
    requireSetting(e.DB_SSL_CA && (e.DB_MAX_CONNECTIONS ?? 1) === 1, 'DB_SSL_CA', 'El piloto usa TLS verificado y una conexión por entorno.');
    requireSetting(URL.canParse(e.FRONTEND_ORIGIN) && new URL(e.FRONTEND_ORIGIN).origin === e.FRONTEND_ORIGIN && e.FRONTEND_ORIGIN.startsWith('https://'),
      'FRONTEND_ORIGIN', 'El piloto necesita un origen HTTPS exacto.');
    requireSetting(e.IDENTITY_PROVIDER === 'mock' && !e.APIPERU_TOKEN && !e.APIPERU_URL && e.PILOT_IDENTITY_ENDPOINT,
      'PILOT_IDENTITY_ENDPOINT', 'El piloto delega la identidad a la Lambda autorizada, sin claves de ApiPeru en la API.');
    requireSetting(e.FILE_STORAGE === 's3' && e.S3_KEY_PREFIX === 'sia-unsch-piloto',
      'S3_KEY_PREFIX', 'El piloto requiere un prefijo privado de documentos exclusivo.');
    requireSetting(e.OUTBOX_DISPATCH_MODE === 'worker' &&
      /^https:\/\/vpce-[a-z0-9-]+\.sqs\.us-east-2\.vpce\.amazonaws\.com$/.test(e.SQS_ENDPOINT_URL ?? '') &&
      /^https:\/\/sqs\.us-east-2\.amazonaws\.com\/\d{12}\/sia-unsch-piloto-events$/.test(e.SQS_QUEUE_URL ?? ''),
      'SQS_QUEUE_URL', 'El piloto requiere un Worker y una cola privada exclusiva.');
    requireSetting(e.PAYMENTS_PROVIDER !== 'culqi', 'PAYMENTS_PROVIDER', 'El piloto solo admite pagos de prueba.');
    requireSetting(!e.OPENROUTER_API_KEY && !e.OPENROUTER_DEMO_UNTIL, 'OPENROUTER_API_KEY',
      'El asistente del piloto usa reglas locales hasta que exista un canal sin datos personales.');
    requireSetting(e.EMAIL_PROVIDER === 'console', 'EMAIL_PROVIDER',
      'El piloto usa correo de prueba hasta que se configure una lista de destinatarios verificados.');
    requireSetting(!e.APP_FIXED_NOW, 'APP_FIXED_NOW', 'El piloto usa la hora real.');
  });

export type Env = z.infer<typeof schema> & {
  /** La cookie de sesión exige HTTPS fuera del entorno local. */
  cookieSecure: boolean;
  dbMaxConnections: number;
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Una variable vacía en .env (p. ej. `PUBLIC_API_URL=`) cuenta como no definida.
  const parsed = schema.safeParse(Object.fromEntries(Object.entries(source).filter(([, v]) => v !== '')));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuración inválida:\n${issues}`);
  }
  const env = parsed.data;
  return {
    ...env,
    cookieSecure: env.APP_ENV === 'demo' || env.APP_ENV === 'pilot',
    dbMaxConnections: env.DB_MAX_CONNECTIONS ?? (env.APP_ENV === 'demo' || env.APP_ENV === 'pilot' ? 1 : 10),
  };
}
