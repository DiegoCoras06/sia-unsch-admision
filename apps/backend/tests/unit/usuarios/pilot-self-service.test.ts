import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { generateKeyPair, SignJWT } from 'jose';
import { PilotSelfService } from '../../../src/modules/usuarios/application/pilot-self-service.js';
import {
  pilotHolderSessions, pilotOidcVerifier,
} from '../../../src/modules/usuarios/infrastructure/pilot-oidc-verifier.js';
import { pilotSelfServiceHandler } from '../../../src/modules/usuarios/presentation/pilot-self-service-handler.js';

const origin = 'https://pilot.example.invalid';
const config = {
  issuer: 'https://holder.example.invalid', authorizationUrl: 'https://holder.example.invalid/authorize',
  tokenUrl: 'https://holder.example.invalid/token', jwksUrl: 'https://holder.example.invalid/jwks',
  clientId: 'registered-pilot', documentClaim: 'verified_document', requiredAcr: 'document-holder', scope: 'openid identity',
};
const key = async () => Buffer.alloc(32, 8);
const dni = '00000031';
const otherDni = '00000032';
let signing: Awaited<ReturnType<typeof generateKeyPair>>;
beforeAll(async () => { signing = await generateKeyPair('RS256'); });

function fixture() {
  const claims = { verified_document: dni, sub: 'test-holder' };
  let nonce: string | null;
  const exchange = jest.fn<typeof fetch>(async (_url, options) => {
    expect(String(options?.body)).toContain('code_verifier=');
    const token = await new SignJWT({
      ...claims, nonce, acr: config.requiredAcr, auth_time: Math.floor(Date.now() / 1000),
    }).setIssuer(config.issuer).setAudience(config.clientId).setIssuedAt().setExpirationTime('5m')
      .setProtectedHeader({ alg: 'RS256' }).sign(signing.privateKey);
    return Response.json({ id_token: token });
  });
  const verifier = pilotOidcVerifier(config, origin, key, async () => undefined, exchange, async () => signing.publicKey);
  const sessions = pilotHolderSessions(origin, key);
  const reserve = jest.fn<(hash: string) => Promise<boolean>>().mockResolvedValueOnce(true).mockResolvedValue(false);
  const identify = jest.fn(async () => ({
    found: true, simulated: false, alreadyRegistered: false, birthDate: null,
    firstNames: 'Ejemplo', paternalSurname: 'Prueba', maternalSurname: null,
  }));
  const service = new PilotSelfService(verifier, sessions, reserve, identify);
  const start = async () => {
    const { url, transaction } = await verifier.start();
    const params = new URL(url).searchParams;
    nonce = params.get('nonce');
    expect(params.get('code_challenge_method')).toBe('S256');
    return { state: params.get('state')!, transaction, code: 'issued-by-institution' };
  };
  return { service, start, reserve, identify, exchange, wrongNonce: () => { nonce = 'incorrecto'; } };
}

describe('Titularidad autónoma del piloto', () => {
  it('liga la sesión solamente al DNI que declara el proveedor verificado', async () => {
    const { service, start, identify, reserve } = fixture();
    const session = (await service.finish(await start()))!;
    expect(await service.lookup(session, otherDni)).toBe('DENIED');
    expect(reserve).not.toHaveBeenCalled();
    expect(await service.lookup(session, dni)).toMatchObject({ found: true });
    expect(await service.lookup(session, dni)).toBe('LIMIT');
    expect(identify).toHaveBeenCalledTimes(1);
    expect(await service.sessionAuthorizes(session, dni)).toBe(true);
  });

  it('rechaza state y nonce ajenos, y los intentos de canjear un código manual', async () => {
    const { service, start, exchange, wrongNonce } = fixture();
    const input = await start();
    expect(await service.finish({ ...input, state: 'ajeno' })).toBeNull();
    expect(exchange).not.toHaveBeenCalled();
    wrongNonce();
    expect(await service.finish(input)).toBeNull();
    const response = await pilotSelfServiceHandler({ method: 'oidc', identity: service }, origin)({
      rawPath: '/api/v1/identity/preview', headers: { origin }, requestContext: { http: { method: 'POST' } },
      body: JSON.stringify({ operation: 'academic-redeem', code: 'codigo-manual-no-admitido-en-piloto' }),
    });
    expect(response.statusCode).toBe(403);
  });
});
