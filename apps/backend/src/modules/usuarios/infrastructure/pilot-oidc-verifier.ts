import { createHash, createHmac, randomBytes } from 'node:crypto';
import { EncryptJWT, createRemoteJWKSet, jwtDecrypt, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';
import type { HolderVerifier, PilotHolderSessions } from '../application/pilot-self-service.js';

const transactionShape = z.object({ state: z.string(), nonce: z.string(), verifier: z.string() });
const tokenResponse = z.object({ id_token: z.string().max(16_384) });
const documentHash = z.string().regex(/^[a-f0-9]{64}$/);
const cryptoPolicy = { keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'] };
const random = () => randomBytes(32).toString('base64url');

export type PilotOidcConfig = {
  issuer: string;
  authorizationUrl: string;
  tokenUrl: string;
  jwksUrl: string;
  clientId: string;
  requiredAcr: string;
  documentClaim: string;
  scope: string;
};

function secureUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('URL OIDC no admitida.');
  return url;
}

export function pilotOidcVerifier(
  config: PilotOidcConfig,
  origin: string,
  key: () => Promise<Uint8Array>,
  clientSecret: () => Promise<string | undefined>,
  fetchToken = fetch,
  keys: JWTVerifyGetKey = createRemoteJWKSet(secureUrl(config.jwksUrl), { timeoutDuration: 2500 }),
): HolderVerifier {
  const authorizationUrl = secureUrl(config.authorizationUrl);
  const tokenUrl = secureUrl(config.tokenUrl);
  secureUrl(config.issuer);
  const redirect = `${origin}/inscripcion`;
  const audience = 'sia-pilot-oidc-transaction';
  return {
    async start() {
      const request = { state: random(), nonce: random(), verifier: random() };
      const url = new URL(authorizationUrl);
      for (const [name, value] of Object.entries({
        response_type: 'code', client_id: config.clientId, redirect_uri: redirect, scope: config.scope,
        state: request.state, nonce: request.nonce, acr_values: config.requiredAcr, max_age: '300',
        code_challenge: createHash('sha256').update(request.verifier).digest('base64url'),
        code_challenge_method: 'S256',
      })) url.searchParams.set(name, value);
      const transaction = await new EncryptJWT(request)
        .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setIssuer(origin).setAudience(audience)
        .setExpirationTime('5m').encrypt(await key());
      return { url: url.toString(), transaction };
    },
    async finish(input) {
      try {
        const { payload } = await jwtDecrypt(input.transaction, await key(), {
          ...cryptoPolicy, issuer: origin, audience, requiredClaims: ['exp'],
        });
        const request = transactionShape.parse(payload);
        if (request.state !== input.state) return null;
        const secret = await clientSecret();
        const body = new URLSearchParams({
          grant_type: 'authorization_code', code: input.code, redirect_uri: redirect,
          client_id: config.clientId, code_verifier: request.verifier,
        });
        if (secret) body.set('client_secret', secret);
        const response = await fetchToken(tokenUrl, {
          method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(3500),
        });
        if (!response.ok) return null;
        const { id_token: idToken } = tokenResponse.parse(await response.json());
        const { payload: claims } = await jwtVerify(idToken, keys, {
          issuer: config.issuer, audience: config.clientId, algorithms: ['RS256', 'ES256'],
          maxTokenAge: 300, requiredClaims: ['exp', 'iat', 'sub', 'nonce', 'acr', 'auth_time'],
        });
        if (claims.nonce !== request.nonce || claims.acr !== config.requiredAcr) return null;
        const now = Math.floor(Date.now() / 1000);
        if (typeof claims.auth_time !== 'number' || claims.auth_time > now || now - claims.auth_time > 300) return null;
        if ((Array.isArray(claims.aud) && claims.aud.length !== 1 && !claims.azp) ||
            (claims.azp !== undefined && claims.azp !== config.clientId)) return null;
        const dni = z.string().regex(/^\d{8}$/).safeParse(claims[config.documentClaim]);
        return dni.success ? { dni: dni.data } : null;
      } catch {
        return null;
      }
    },
  };
}

export function pilotHolderSessions(origin: string, key: () => Promise<Uint8Array>): PilotHolderSessions {
  const audience = 'sia-pilot-self-service';
  return {
    digest: async (dni) => createHmac('sha256', await key()).update(`sia-pilot-holder:${dni}`).digest('hex'),
    issue: async (hash) => new EncryptJWT({ documentHash: hash })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setIssuer(origin).setAudience(audience)
      .setExpirationTime('4h').encrypt(await key()),
    open: async (token) => {
      try {
        const { payload } = await jwtDecrypt(token, await key(), {
          ...cryptoPolicy, issuer: origin, audience, requiredClaims: ['exp'],
        });
        return { documentHash: documentHash.parse(payload.documentHash) };
      } catch {
        return null;
      }
    },
  };
}
