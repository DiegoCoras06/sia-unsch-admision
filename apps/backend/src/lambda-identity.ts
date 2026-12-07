import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { z } from 'zod';
import { IdentityPreview } from './modules/usuarios/application/identity-preview.js';
import { ApiPeruIdentityProvider } from './modules/usuarios/infrastructure/apiperu-identity-provider.js';
import { createPreviewInvitations } from './modules/usuarios/infrastructure/identity-preview-invitations.js';
import { identityPreviewHandler } from './modules/usuarios/presentation/identity-preview-handler.js';

const region = process.env['AWS_REGION'] ?? 'us-east-2';
const origin = process.env['IDENTITY_PREVIEW_ORIGIN'] ?? '';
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

const invitations = createPreviewInvitations(
  async () => Buffer.from((await configuration()).invitationKey, 'hex'),
  origin,
  async (id) => {
    try {
      await storage.send(new PutObjectCommand({
        Bucket: bucket,
        ExpectedBucketOwner: owner,
        Key: `sia-unsch-demo/identity-tickets/${id}`,
        Body: Buffer.alloc(0),
        IfNoneMatch: '*',
        ServerSideEncryption: 'AES256',
      }), { abortSignal: AbortSignal.timeout(2200) });
      return true;
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status === 412 || status === 409) return false;
      throw error;
    }
  },
);

export const handler = identityPreviewHandler(new IdentityPreview(
  invitations,
  async () => new ApiPeruIdentityProvider((await configuration()).apiPeruToken, undefined, 4200),
), origin);
