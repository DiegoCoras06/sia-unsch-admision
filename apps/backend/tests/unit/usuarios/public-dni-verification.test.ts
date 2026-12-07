import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  PublicDniVerification,
  type IdentityChallenge,
} from '../../../src/modules/usuarios/application/public-dni-verification.js';
import { OidcCitizenIdentity } from '../../../src/modules/usuarios/infrastructure/oidc-citizen-identity.js';
import {
  publicIdentityHandler,
  VERIFICATION_PATH,
} from '../../../src/modules/usuarios/presentation/public-identity-handler.js';

const origin = 'https://portal.example.invalid';
const issuer = 'https://intermediario.example.invalid';
const doc = '00000000';
const challenge: IdentityChallenge = {
  documentNumber: doc,
  state: 'a'.repeat(43),
  nonce: 'b'.repeat(43),
  verifier: 'c'.repeat(43),
};
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function fixture() {
  const captcha = jest.fn(async () => true);
  const limit = jest.fn(async (_phase: string, _source: string) => true);
  const verifiedDni = jest.fn(async () => doc as string | null);
  const authorizationUrl = jest.fn((flow: IdentityChallenge) => `${issuer}/authorize?state=${flow.state}`);
  const lookupDni = jest.fn(async (_dni: string) => ({
    kind: 'MATCHED' as const,
    firstNames: 'Prueba',
    paternalSurname: 'Apellido uno',
    maternalSurname: 'Apellido dos',
    birthDate: '',
    checkDigit: '0',
  }));
  const verification = new PublicDniVerification({
    captcha,
    limit,
    citizen: { verifiedDni, authorizationUrl },
    provider: async () => ({ lookupDni }),
  });
  return { verification, captcha, limit, verifiedDni, lookupDni };
}

describe('Verificación del titular antes del autocompletado', () => {
  it('evita consultar a ApiPeru por un DNI ajeno, sintético o con la cuota agotada', async () => {
    const t = fixture();
    t.verifiedDni.mockResolvedValueOnce('00000001');
    expect(await t.verification.complete('code', challenge, 'source')).toBeNull();
    expect(await t.verification.complete('code', { ...challenge, documentNumber: '99900048' }, 'source')).toBeNull();
    t.limit.mockResolvedValueOnce(false);
    expect(await t.verification.complete('code', challenge, 'source')).toEqual({
      status: 'UNAVAILABLE',
      documentNumber: doc,
    });
    expect(t.lookupDni).not.toHaveBeenCalled();
  });

  it('exige consentimiento, CAPTCHA, origen y estado; sella el resultado antes de volver a Angular', async () => {
    const t = fixture();
    const handler = publicIdentityHandler({
      verification: t.verification,
      frontendOrigin: origin,
      captchaSiteKey: 'key',
      syntheticRegistrationOnly: true,
      cookieKey: async () => Buffer.alloc(32, 11),
    });
    const post = {
      rawPath: VERIFICATION_PATH,
      requestContext: { http: { method: 'POST', sourceIp: '192.0.2.1' } },
      headers: { origin },
    };
    expect((await publicIdentityHandler()(post)).statusCode).toBe(404);
    const request = { ...post, body: JSON.stringify({ documentNumber: doc, consent: true, captchaToken: 'prueba' }) };
    expect((await handler({ ...request, headers: { origin: issuer } })).statusCode).toBe(404);
    expect((await handler({ ...post, body: JSON.stringify({ documentNumber: doc }) })).statusCode).toBe(400);
    t.captcha.mockResolvedValueOnce(false);
    expect((await handler(request)).statusCode).toBe(400);

    const started = await handler(request);
    const appCookie = started.cookies[0]!.split(';')[0]!;
    expect(started.cookies[0]).toContain('Secure; HttpOnly; SameSite=Lax');
    expect(appCookie).not.toContain(doc);
    const state = new URL(JSON.parse(started.body).data.authorizationUrl).searchParams.get('state')!;
    const callback = {
      rawPath: `${VERIFICATION_PATH}/callback`,
      cookies: [appCookie],
      requestContext: { http: { method: 'GET', sourceIp: '192.0.2.1' } },
    };
    const denied = await handler({ ...callback, queryStringParameters: { code: 'one', state: 'different' } });
    expect(denied.statusCode).toBe(303);
    expect(t.lookupDni).not.toHaveBeenCalled();

    const completed = await handler({ ...callback, queryStringParameters: { code: 'two', state } });
    expect(completed.statusCode).toBe(303);
    const resultCookie = completed.cookies[1]!.split(';')[0]!;
    expect(resultCookie).not.toContain('Apellido');
    expect(t.lookupDni).toHaveBeenCalledWith(doc);
    const result = await handler({ ...post, rawPath: `${VERIFICATION_PATH}/result`, cookies: [resultCookie] });
    expect(JSON.parse(result.body).data).toMatchObject({ status: 'MATCHED', documentNumber: doc, checkDigit: '0' });
    expect(result.headers['Cache-Control']).toBe('no-store, private');
    expect(result.cookies[0]).toContain('Max-Age=0');
  });

  it('valida firma, audiencia y nivel de autenticación de un ID token OIDC de prueba', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' };
    const now = Math.floor(Date.now() / 1000);
    const sign = (acr: string, audience: string) =>
      new SignJWT({ nonce: challenge.nonce, verified_dni: doc, acr, auth_time: now })
        .setProtectedHeader({ alg: 'RS256', kid: 'test' })
        .setIssuer(issuer)
        .setAudience(audience)
        .setIssuedAt(now)
        .setExpirationTime('2m')
        .setSubject('test-only')
        .sign(privateKey);
    let idToken = await sign('verified', 'site');
    globalThis.fetch = jest
      .fn<typeof fetch>()
      .mockImplementation(
        async (url) =>
          new Response(JSON.stringify(String(url).endsWith('/jwks') ? { keys: [jwk] } : { id_token: idToken }), {
            headers: { 'Content-Type': 'application/json' },
          }),
      );
    const verifier = new OidcCitizenIdentity({
      issuer,
      authorization: new URL(`${issuer}/authorize`),
      tokens: new URL(`${issuer}/token`),
      jwks: new URL(`${issuer}/jwks`),
      clientId: 'site',
      secret: async () => 'test-only',
      callback: `${origin}${VERIFICATION_PATH}/callback`,
      dniClaim: 'verified_dni',
      acr: 'verified',
      scope: 'openid',
    });
    expect(new URL(verifier.authorizationUrl(challenge)).searchParams.get('code_challenge_method')).toBe('S256');
    expect(await verifier.verifiedDni('code', challenge)).toBe(doc);
    idToken = await sign('login-unverified', 'site');
    expect(await verifier.verifiedDni('code', challenge)).toBeNull();
    idToken = await sign('verified', 'wrong-site');
    await expect(verifier.verifiedDni('code', challenge)).rejects.toThrow();
  });
});
