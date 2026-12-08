import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { z } from 'zod';
import { AcademicIdentity, type AcademicWindow } from './modules/usuarios/application/academic-identity.js';
import { lookupPreviewIdentity } from './modules/usuarios/application/identity-preview.js';
import { ApiPeruIdentityProvider } from './modules/usuarios/infrastructure/apiperu-identity-provider.js';
import { academicCredentials } from './modules/usuarios/infrastructure/academic-credentials.js';
import { academicIdentityHandler } from './modules/usuarios/presentation/academic-identity-handler.js';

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

const store = {
  async read() {
    const result = await storage.send(new GetObjectCommand({ ...storageLocation, Key: windowKey }), timeout());
    if (!result.ETag || !result.Body) throw new Error('Falta la configuración académica.');
    const window = windowSchema.parse(JSON.parse(await result.Body.transformToString()));
    return { window, version: result.ETag };
  },
  write: (window: AcademicWindow, version?: string) => put(windowKey, JSON.stringify(window), version),
  claim: (id: string) => put(`${prefix}${id}`, Buffer.alloc(0)),
};

const credentials = academicCredentials(async () => Buffer.from((await configuration()).invitationKey, 'hex'), origin);
const provider = async () => new ApiPeruIdentityProvider((await configuration()).apiPeruToken, undefined, 4200);
const identify = (dni: string) => lookupPreviewIdentity(provider, dni);
const preview = academicIdentityHandler(new AcademicIdentity(store, credentials, identify), origin);

const pilot = pilotOrigin && pilotOrigin !== origin && /^https:\/\/[a-z0-9.-]+$/i.test(pilotOrigin)
  ? new AcademicIdentity(store, academicCredentials(async () => Buffer.from((await configuration()).invitationKey, 'hex'), pilotOrigin), identify)
  : undefined;
const pilotHttp = pilot && pilotOrigin ? academicIdentityHandler(pilot, pilotOrigin, '/api/v1') : undefined;
const pilotInvocation = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('pilot-issue'), documentNumber: z.string().regex(/^\d{8}$/), consent: z.literal(true) }),
  z.strictObject({
    operation: z.literal('pilot-verify'),
    documentNumber: z.string().regex(/^\d{8}$/),
    session: z.string().min(32).max(1000).regex(/^[A-Za-z0-9._-]+$/),
  }),
]);
const requestOrigin = z.object({ headers: z.object({ origin: z.string() }) });

export async function handler(event: unknown) {
  const input = pilotInvocation.safeParse(event);
  if (input.success) {
    if (!pilot) return { error: 'PILOT_DISABLED' };
    try {
      if (input.data.operation === 'pilot-verify') {
        return { authorized: await pilot.sessionAuthorizes(input.data.session, input.data.documentNumber) };
      }
      const accessCode = await pilot.issue(input.data.documentNumber, { allowWithoutQuota: true });
      return accessCode ? { accessCode } : { error: 'ACADEMIC_DENIED' };
    } catch {
      return { error: 'ACADEMIC_UNAVAILABLE' };
    }
  }
  const browser = requestOrigin.safeParse(event);
  if (pilotHttp && browser.success && browser.data.headers.origin === pilotOrigin) return pilotHttp(event);
  return preview(event);
}
