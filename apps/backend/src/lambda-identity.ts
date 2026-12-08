import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { z } from 'zod';
import { AcademicIdentity, type AcademicWindow } from './modules/usuarios/application/academic-identity.js';
import { lookupPreviewIdentity } from './modules/usuarios/application/identity-preview.js';
import { ApiPeruIdentityProvider } from './modules/usuarios/infrastructure/apiperu-identity-provider.js';
import { academicCredentials } from './modules/usuarios/infrastructure/academic-credentials.js';
import { academicIdentityHandler } from './modules/usuarios/presentation/academic-identity-handler.js';
import { PilotSelfService } from './modules/usuarios/application/pilot-self-service.js';
import { pilotHolderSessions, pilotOidcVerifier } from './modules/usuarios/infrastructure/pilot-oidc-verifier.js';
import { pilotSelfServiceHandler } from './modules/usuarios/presentation/pilot-self-service-handler.js';

const region = process.env['AWS_REGION'] ?? 'us-east-2';
const origin = process.env['IDENTITY_PREVIEW_ORIGIN'] ?? '';
const pilotOrigin = process.env['IDENTITY_PILOT_ORIGIN'];
const bucket = process.env['IDENTITY_PREVIEW_BUCKET'];
const owner = process.env['IDENTITY_BUCKET_OWNER'];
const secretId = process.env['IDENTITY_PREVIEW_SECRET_ARN'];
const secrets = new SecretsManagerClient({ region });
const storage = new S3Client({ region });
const secretSchema = z.strictObject({
  apiPeruToken: z.string().min(8).regex(/^\S+$/),
  invitationKey: z.string().regex(/^[a-f0-9]{64}$/i),
  pilotOidcClientSecret: z.unknown().optional(),
});
let saved: { value: z.infer<typeof secretSchema>; expiresAt: number } | undefined;

async function configuration() {
  if (!secretId || !bucket || !owner || !/^https:\/\/[a-z0-9.-]+$/i.test(origin)) throw new Error('Vista previa deshabilitada.');
  if (!saved || saved.expiresAt <= Date.now()) {
    const secret = await secrets.send(new GetSecretValueCommand({ SecretId: secretId }), {
      abortSignal: AbortSignal.timeout(2200),
    });
    saved = { value: secretSchema.parse(JSON.parse(secret.SecretString ?? '')), expiresAt: Date.now() + 60_000 };
  }
  return saved.value;
}

const prefix = 'sia-unsch-demo/identity-tickets/';
const windowKey = `${prefix}academic-window.json`;
const storageLocation = { Bucket: bucket, ExpectedBucketOwner: owner };
const windowSchema = z.strictObject({ id: z.uuid(), endsAt: z.number().int(), remaining: z.number().int().min(0).max(100) });
const timeout = () => ({ abortSignal: AbortSignal.timeout(2200) });

async function put(key: string, body: string | Buffer, version?: string): Promise<boolean> {
  try {
    await storage.send(new PutObjectCommand({
      ...storageLocation, Key: key, Body: body, ServerSideEncryption: 'AES256',
      ...(version ? { IfMatch: version } : { IfNoneMatch: '*' }),
    }), timeout());
    return true;
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 412 || status === 409) return false;
    throw error;
  }
}

function windowStore(prefix: string, windowKey: string) {
  return {
  async read() {
    const result = await storage.send(new GetObjectCommand({ ...storageLocation, Key: windowKey }), timeout());
    if (!result.ETag || !result.Body) throw new Error('Falta la configuración académica.');
    const window = windowSchema.parse(JSON.parse(await result.Body.transformToString()));
    return { window, version: result.ETag };
  },
  write: (window: AcademicWindow, version?: string) => put(windowKey, JSON.stringify(window), version),
  claim: (id: string) => put(`${prefix}${id}`, Buffer.alloc(0)),
  };
}
const store = windowStore(prefix, windowKey);

const credentials = academicCredentials(async () => Buffer.from((await configuration()).invitationKey, 'hex'), origin);
const provider = async () => new ApiPeruIdentityProvider((await configuration()).apiPeruToken, undefined, 4200);
const identify = (dni: string) => lookupPreviewIdentity(provider, dni);
const preview = academicIdentityHandler(new AcademicIdentity(store, credentials, identify), origin);

const quotaKey = 'sia-unsch-piloto/identity-access/quota.json';
const quotaState = z.object({
  used: z.number().int().min(0).max(100),
  holders: z.record(z.string().regex(/^[0-9a-f]{64}$/), z.number().int().min(1).max(2)),
});

async function reservePilotQuota(hash: string, limit: number): Promise<boolean> {
  if (limit === 0) return false;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await storage.send(new GetObjectCommand({ ...storageLocation, Key: quotaKey }), timeout());
      if (!result.ETag || !result.Body) throw new Error('No se pudo leer la cuota.');
      const state = quotaState.parse(JSON.parse(await result.Body.transformToString()));
      const usedByHolder = state.holders[hash] ?? 0;
      if (state.used >= limit || usedByHolder >= 2) return false;
      state.used++;
      state.holders[hash] = usedByHolder + 1;
      if (await put(quotaKey, JSON.stringify(state), result.ETag)) return true;
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status !== 404 && status !== 403) throw error;
      if (await put(quotaKey, JSON.stringify({ used: 1, holders: { [hash]: 1 } }))) return true;
    }
  }
  throw new Error('No se pudo reservar una consulta del piloto.');
}

const pilotConfig = z.strictObject({
  issuer: z.url(), authorizationUrl: z.url(), tokenUrl: z.url(), jwksUrl: z.url(),
  clientId: z.string().min(1), requiredAcr: z.string().min(1), documentClaim: z.string().min(1),
  scope: z.string().regex(/^openid(?: |$)/), quota: z.number().int().min(0).max(100),
});
function createPilot(frontend: string): PilotSelfService | undefined {
  try {
    const config = pilotConfig.parse(JSON.parse(process.env['IDENTITY_PILOT_OIDC_CONFIG'] ?? 'null'));
    const key = async () => Buffer.from((await configuration()).invitationKey, 'hex');
    const verifier = pilotOidcVerifier(config, frontend, key, async () => {
      const secret = (await configuration()).pilotOidcClientSecret;
      return secret === undefined ? undefined : z.string().min(1).parse(secret);
    });
    return new PilotSelfService(verifier, pilotHolderSessions(frontend, key), (hash) => reservePilotQuota(hash, config.quota), identify);
  } catch {
    return undefined;
  }
}
const validPilotOrigin = pilotOrigin && pilotOrigin !== origin && /^https:\/\/[a-z0-9.-]+$/i.test(pilotOrigin) ? pilotOrigin : undefined;
const pilotAcademic = validPilotOrigin && process.env['IDENTITY_PILOT_ACCESS_MODE'] === 'academic'
  ? new AcademicIdentity(
      windowStore('sia-unsch-piloto/identity-access/', 'sia-unsch-piloto/identity-access/academic-window.json'),
      academicCredentials(async () => Buffer.from((await configuration()).invitationKey, 'hex'), validPilotOrigin),
      identify,
    )
  : undefined;
const pilot = validPilotOrigin && !pilotAcademic ? createPilot(validPilotOrigin) : undefined;
const pilotHttp = validPilotOrigin ? pilotSelfServiceHandler(
  pilotAcademic ? { method: 'academic', identity: pilotAcademic } : pilot ? { method: 'oidc', identity: pilot } : undefined,
  validPilotOrigin,
) : undefined;
const pilotInvocation = z.strictObject({
  operation: z.literal('pilot-verify'),
  documentNumber: z.string().regex(/^\d{8}$/),
  session: z.string().min(32).max(1000).regex(/^[A-Za-z0-9._-]+$/),
});
const requestOrigin = z.object({ headers: z.object({ origin: z.string() }) });
const academicOperator = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('pilot-academic-open'), limit: z.number().int().min(1).max(100),
    minutes: z.number().int().min(1).max(180),
  }),
  z.strictObject({ operation: z.literal('pilot-academic-close') }),
  z.strictObject({ operation: z.literal('pilot-academic-issue'), documentNumber: z.string().regex(/^\d{8}$/), consent: z.literal(true) }),
]);

export async function handler(event: unknown) {
  const input = pilotInvocation.safeParse(event);
  if (input.success) {
    const active = pilotAcademic ?? pilot;
    if (!active) return { error: 'PILOT_DISABLED' };
    try {
      return { authorized: await active.sessionAuthorizes(input.data.session, input.data.documentNumber) };
    } catch {
      return { error: 'ACADEMIC_UNAVAILABLE' };
    }
  }
  const operator = academicOperator.safeParse(event);
  if (operator.success) {
    if (!pilotAcademic) return { error: 'PILOT_DISABLED' };
    try {
      const request = operator.data;
      if (request.operation === 'pilot-academic-open') return { ok: await pilotAcademic.openWindow(request.limit, request.minutes) };
      if (request.operation === 'pilot-academic-close') return { ok: await pilotAcademic.closeWindow() };
      const accessCode = await pilotAcademic.issue(request.documentNumber, { allowWithoutQuota: true });
      return accessCode ? { accessCode } : { error: 'ACADEMIC_DENIED' };
    } catch {
      return { error: 'ACADEMIC_UNAVAILABLE' };
    }
  }
  const browser = requestOrigin.safeParse(event);
  if (pilotHttp && browser.success && browser.data.headers.origin === validPilotOrigin) return pilotHttp(event);
  return preview(event);
}
