import { fromEnv } from '@aws-sdk/credential-provider-env';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { Sha256Node } from '@smithy/core/checksum';
import { HttpRequest } from '@smithy/core/protocols';
import { SignatureV4 } from '@smithy/signature-v4';
import { z } from 'zod';
import { PublicDniVerification } from './modules/usuarios/application/public-dni-verification.js';
import { ApiPeruIdentityProvider } from './modules/usuarios/infrastructure/apiperu-identity-provider.js';
import { OidcCitizenIdentity } from './modules/usuarios/infrastructure/oidc-citizen-identity.js';
import { VERIFICATION_PATH, publicIdentityHandler } from './modules/usuarios/presentation/public-identity-handler.js';

const httpsUrl = z.url({ protocol: /^https$/ }).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password && !url.hash && !url.search;
});
const config = z
  .object({
    IDENTITY_PUBLIC_ENABLED: z.literal('true'),
    IDENTITY_ISSUER: httpsUrl,
    IDENTITY_AUTHORIZE_URL: httpsUrl,
    IDENTITY_TOKEN_URL: httpsUrl,
    IDENTITY_JWKS_URL: httpsUrl,
    IDENTITY_CLIENT_ID: z.string().min(1),
    IDENTITY_DNI_CLAIM: z.string().min(1),
    IDENTITY_REQUIRED_ACR: z.string().min(1),
    IDENTITY_SCOPE: z
      .string()
      .refine((value) => value.split(/\s+/).includes('openid'))
      .default('openid'),
    IDENTITY_API_ID: z.string().regex(/^[a-z0-9]{10}$/),
    IDENTITY_SECRET_ARN: z.string().startsWith('arn:aws:secretsmanager:'),
    IDENTITY_CAPTCHA_SITE_KEY: z.string().min(1),
    IDENTITY_FRONTEND_ORIGIN: httpsUrl.transform((value) => new URL(value).origin),
    IDENTITY_ENVIRONMENT: z.enum(['dev', 'demo']),
  })
  .safeParse(process.env);

const secretShape = z.object({
  apiPeruToken: z.string().min(8).regex(/^\S+$/),
  turnstileSecret: z.string().min(1),
  oidcClientSecret: z.string().min(1),
  cookieKey: z.string().regex(/^[a-f0-9]{64}$/i),
});

function handlerFor(cfg: NonNullable<typeof config.data>) {
  const region = process.env['AWS_REGION'] ?? 'us-east-2';
  const hostname = `${cfg.IDENTITY_API_ID}.execute-api.${region}.amazonaws.com`;
  const quotaPath = '/api/v1/internal/identity/quota';
  const secrets = new SecretsManagerClient({ region });
  const signer = new SignatureV4({ credentials: fromEnv(), region, service: 'execute-api', sha256: Sha256Node });
  const windows = {
    start: { period: 3600_000, limit: 6, id: -1, attempts: new Map<string, number>() },
    lookup: { period: 86400_000, limit: 3, id: -1, attempts: new Map<string, number>() },
  };
  let cached: { value: z.infer<typeof secretShape>; expiresAt: number } | undefined;
  const credentials = async () => {
    if (!cached || cached.expiresAt <= Date.now()) {
      const item = await secrets.send(new GetSecretValueCommand({ SecretId: cfg.IDENTITY_SECRET_ARN }), {
        abortSignal: AbortSignal.timeout(2500),
      });
      cached = { value: secretShape.parse(JSON.parse(item.SecretString ?? '')), expiresAt: Date.now() + 60_000 };
    }
    return cached.value;
  };
  const verification = new PublicDniVerification({
    citizen: new OidcCitizenIdentity({
      issuer: cfg.IDENTITY_ISSUER,
      authorization: new URL(cfg.IDENTITY_AUTHORIZE_URL),
      tokens: new URL(cfg.IDENTITY_TOKEN_URL),
      jwks: new URL(cfg.IDENTITY_JWKS_URL),
      clientId: cfg.IDENTITY_CLIENT_ID,
      secret: async () => (await credentials()).oidcClientSecret,
      callback: `${cfg.IDENTITY_FRONTEND_ORIGIN}${VERIFICATION_PATH}/callback`,
      dniClaim: cfg.IDENTITY_DNI_CLAIM,
      acr: cfg.IDENTITY_REQUIRED_ACR,
      scope: cfg.IDENTITY_SCOPE,
    }),
    captcha: async (token) => {
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret: (await credentials()).turnstileSecret, response: token }),
        redirect: 'error',
        signal: AbortSignal.timeout(3500),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { success?: boolean; hostname?: string; action?: string };
      return (
        data.success === true &&
        data.hostname === new URL(cfg.IDENTITY_FRONTEND_ORIGIN).hostname &&
        data.action === 'inscripcion_dni'
      );
    },
    limit: async (phase, source) => {
      const bucket = windows[phase];
      const id = Math.floor(Date.now() / bucket.period);
      if (bucket.id !== id) {
        bucket.attempts.clear();
        bucket.id = id;
      }
      const count = bucket.attempts.get(source) ?? 0;
      if (count >= bucket.limit || (!count && bucket.attempts.size >= 1000)) return false;
      bucket.attempts.set(source, count + 1);
      const request = await signer.sign(
        new HttpRequest({
          hostname,
          protocol: 'https:',
          method: 'POST',
          path: quotaPath,
          headers: { host: hostname, 'content-type': 'application/json' },
          body: JSON.stringify({ phase }),
        }),
      );
      const response = await fetch(`https://${hostname}${quotaPath}`, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        redirect: 'error',
        signal: AbortSignal.timeout(3500),
      });
      await response.body?.cancel();
      return response.status === 204;
    },
    provider: async () => new ApiPeruIdentityProvider((await credentials()).apiPeruToken, undefined, 3800),
  });
  return publicIdentityHandler({
    verification,
    frontendOrigin: cfg.IDENTITY_FRONTEND_ORIGIN,
    captchaSiteKey: cfg.IDENTITY_CAPTCHA_SITE_KEY,
    syntheticRegistrationOnly: cfg.IDENTITY_ENVIRONMENT === 'demo',
    cookieKey: async () => Buffer.from((await credentials()).cookieKey, 'hex'),
  });
}

export const handler = config.success ? handlerFor(config.data) : publicIdentityHandler();
