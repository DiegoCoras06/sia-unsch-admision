import { randomBytes, timingSafeEqual } from 'node:crypto';
import { EncryptJWT, jwtDecrypt, type JWTPayload } from 'jose';
import { z } from 'zod';
import type { PublicDniVerification } from '../application/public-dni-verification.js';

export const VERIFICATION_PATH = '/api/v1/identity/verification';
const challengeName = '__Secure-sia-id-challenge';
const resultName = '__Secure-sia-id-result';
const opaque = () => randomBytes(32).toString('base64url');
const dni = z.string().regex(/^\d{8}$/);
const challenge = z.object({
  documentNumber: dni,
  state: z.string().length(43),
  nonce: z.string().length(43),
  verifier: z.string().length(43),
});
const startInput = z.strictObject({
  documentNumber: dni,
  consent: z.literal(true),
  captchaToken: z.string().min(1).max(2048),
});
const headers = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store, private',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

export interface VerificationEvent {
  rawPath?: string;
  headers?: Record<string, string | undefined>;
  cookies?: string[];
  requestContext?: { http?: { method?: string; sourceIp?: string } };
  queryStringParameters?: Record<string, string | undefined>;
  isBase64Encoded?: boolean;
  body?: string;
}

const json = (statusCode: number, value: object, cookies: string[] = []) => ({
  statusCode,
  headers,
  cookies,
  body: JSON.stringify(value),
});
const unavailable = () =>
  json(503, { error: { message: 'La verificación no está disponible. Puedes ingresar tus datos manualmente.' } });
const denied = () =>
  json(400, { error: { message: 'Completa el consentimiento y el CAPTCHA e inténtalo nuevamente.' } });
const missing = () => json(404, { error: { message: 'La verificación de identidad está deshabilitada.' } });

const browserCookie = (name: string, value: string, ttl: number) =>
  `${name}=${value}; Path=${VERIFICATION_PATH}; Max-Age=${ttl}; Secure; HttpOnly; SameSite=Lax`;

function readCookie(event: VerificationEvent, name: string) {
  return (event.cookies ?? event.headers?.['cookie']?.split(';') ?? [])
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function equalState(actual: string | undefined, expected: string) {
  return actual?.length === expected.length && timingSafeEqual(Buffer.from(actual, 'utf8'), Buffer.from(expected));
}

export function publicIdentityHandler(deps?: {
  verification: PublicDniVerification;
  frontendOrigin: string;
  captchaSiteKey: string;
  syntheticRegistrationOnly: boolean;
  cookieKey: () => Promise<Uint8Array>;
}) {
  if (!deps) return async (_event: VerificationEvent) => missing();

  const redirect = (success: boolean, cookies: string[]) => ({
    statusCode: 303,
    headers: {
      ...headers,
      Location: `${deps.frontendOrigin}/inscripcion?verificacion=${success ? 'lista' : 'manual'}`,
    },
    cookies,
    body: '',
  });
  const seal = async (payload: JWTPayload, audience: string, ttl: string) =>
    new EncryptJWT(payload)
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setIssuer(deps.frontendOrigin)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime(ttl)
      .encrypt(await deps.cookieKey());
  const open = async (token: string, audience: string) =>
    (
      await jwtDecrypt(token, await deps.cookieKey(), {
        issuer: deps.frontendOrigin,
        audience,
        keyManagementAlgorithms: ['dir'],
        contentEncryptionAlgorithms: ['A256GCM'],
        requiredClaims: ['exp', 'iat'],
      })
    ).payload;

  return async (event: VerificationEvent) => {
    const method = event.requestContext?.http?.method;
    const path = event.rawPath;
    const source = event.requestContext?.http?.sourceIp ?? '';
    if (method === 'GET' && path === VERIFICATION_PATH) {
      return json(200, {
        data: { captchaSiteKey: deps.captchaSiteKey, syntheticRegistrationOnly: deps.syntheticRegistrationOnly },
      });
    }
    if (method === 'GET' && path === `${VERIFICATION_PATH}/callback`) {
      const clear = browserCookie(challengeName, '', 0);
      const query = event.queryStringParameters;
      const stored = readCookie(event, challengeName);
      try {
        if (!stored || !source || !query?.['code'] || query['error'] || query['code'].length > 2048)
          return redirect(false, [clear]);
        const flow = challenge.parse(await open(stored, 'public-dni-challenge'));
        if (!equalState(query['state'], flow.state)) return redirect(false, [clear]);
        const result = await deps.verification.complete(query['code'], flow, source);
        if (!result) return redirect(false, [clear]);
        const sealed = await seal(result, 'public-dni-result', '90s');
        return redirect(true, [clear, browserCookie(resultName, sealed, 90)]);
      } catch {
        return redirect(false, [clear]);
      }
    }
    if (method !== 'POST' || event.headers?.['origin'] !== deps.frontendOrigin) return missing();
    if (path === `${VERIFICATION_PATH}/result`) {
      const stored = readCookie(event, resultName);
      const clear = browserCookie(resultName, '', 0);
      try {
        if (!stored) return missing();
        const { iss: _iss, aud: _aud, iat: _iat, exp: _exp, ...data } = await open(stored, 'public-dni-result');
        return json(200, { data }, [clear]);
      } catch {
        return json(404, { error: { message: 'La verificación expiró. Puedes ingresar tus datos manualmente.' } }, [
          clear,
        ]);
      }
    }
    if (path !== VERIFICATION_PATH) return missing();
    if (!source || !event.body || event.body.length > 4096 || event.isBase64Encoded) return denied();
    try {
      const input = startInput.safeParse(JSON.parse(event.body));
      if (!input.success) return denied();
      const flow = { documentNumber: input.data.documentNumber, state: opaque(), nonce: opaque(), verifier: opaque() };
      const location = await deps.verification.start(flow, input.data.captchaToken, source);
      if (!location) return denied();
      const stored = await seal(flow, 'public-dni-challenge', '5m');
      return json(200, { data: { authorizationUrl: location } }, [
        browserCookie(challengeName, stored, 300),
        browserCookie(resultName, '', 0),
      ]);
    } catch {
      return unavailable();
    }
  };
}
