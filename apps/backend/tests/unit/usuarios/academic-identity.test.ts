import { describe, expect, it, jest } from '@jest/globals';
import { AcademicIdentity, type AcademicWindow } from '../../../src/modules/usuarios/application/academic-identity.js';
import { academicCredentials } from '../../../src/modules/usuarios/infrastructure/academic-credentials.js';
import { academicIdentityHandler } from '../../../src/modules/usuarios/presentation/academic-identity-handler.js';
import { pilotSelfServiceHandler } from '../../../src/modules/usuarios/presentation/pilot-self-service-handler.js';

const origin = 'https://portal.example.invalid';
const dni = '00000000';
const other = '00000001';

function fixture() {
  let window: AcademicWindow | undefined;
  let revision = 0;
  let now = Date.now();
  const claims = new Set<string>();
  const store = {
    async read() {
      if (!window) throw new Error('Falta ventana');
      return { window: { ...window }, version: String(revision) };
    },
    async write(candidate: AcademicWindow, version?: string) {
      if (window ? version !== String(revision) : version !== undefined) return false;
      window = { ...candidate };
      revision++;
      return true;
    },
    async claim(id: string) {
      if (claims.has(id)) return false;
      claims.add(id);
      return true;
    },
  };
  const lookup = jest.fn(async (_dni: string) => ({
    found: true, simulated: false, alreadyRegistered: false, birthDate: null,
    firstNames: 'Nombre de prueba', paternalSurname: 'Primero', maternalSurname: 'Segundo',
  }));
  const academic = new AcademicIdentity(store, academicCredentials(async () => Buffer.alloc(32, 17), origin), lookup, () => now);
  return {
    academic,
    lookup,
    handler: academicIdentityHandler(academic, origin),
    pilot: new AcademicIdentity(store, academicCredentials(async () => Buffer.alloc(32, 17), 'https://piloto.example.invalid'), lookup, () => now),
    advance: (ms: number) => { now += ms; },
  };
}

const gateway = (body: object, cookies?: string[], source = origin) => ({
  rawPath: '/api/v1/identity/preview', headers: { origin: source }, cookies,
  requestContext: { http: { method: 'POST' } }, body: JSON.stringify(body),
});

describe('Acceso académico con presupuesto compartido', () => {
  it('canjea acceso una sola vez y mantiene el navegador autorizado con una cookie de servidor', async () => {
    const { academic, handler, lookup } = fixture();
    await academic.openWindow(2, 60);
    expect(await academic.issue('99900047')).toBeNull();
    const code = (await academic.issue(dni))!;
    expect(await handler(gateway({ operation: 'academic-issue', documentNumber: dni, consent: true }))).toMatchObject({ statusCode: 403 });
    expect(await handler(gateway({ operation: 'academic-redeem', code }, undefined, 'https://externo.invalid'))).toMatchObject({ statusCode: 403 });
    const redeemed = await handler(gateway({ operation: 'academic-redeem', code }));
    expect(redeemed).toMatchObject({ statusCode: 200, headers: { 'Cache-Control': 'no-store, private' } });
    if (!('cookies' in redeemed) || !redeemed.cookies?.[0]) throw new Error('Falta cookie de sesión');
    expect(redeemed.cookies[0]).toMatch(/; Secure; HttpOnly; SameSite=Strict$/);
    expect(redeemed.body).toBe('{"data":{"active":true}}');
    const cookies = [redeemed.cookies[0].split(';')[0]!];
    expect(await handler(gateway({ operation: 'academic-redeem', code }))).toMatchObject({ statusCode: 403 });
    expect(await handler(gateway({ operation: 'academic-status' }, cookies))).toMatchObject({ statusCode: 200, body: '{"data":{"active":true}}' });
    expect(await handler(gateway({ operation: 'academic-lookup', documentNumber: other }, cookies))).toMatchObject({ statusCode: 403 });
    expect(lookup).not.toHaveBeenCalled();
    expect(await handler(gateway({ operation: 'academic-lookup', documentNumber: dni }, cookies))).toMatchObject({ statusCode: 200 });
    expect(lookup).toHaveBeenCalledWith(dni);
  });

  it('aplica el tope global antes de consultar al proveedor, incluso con sesiones concurrentes', async () => {
    const { academic, lookup } = fixture();
    expect(await academic.openWindow(1, 60)).toBe(true);
    expect(await academic.openWindow(100, 60)).toBe(false);
    const session1 = (await academic.redeem((await academic.issue(dni))!))!;
    const session2 = (await academic.redeem((await academic.issue(other))!))!;
    const results = await Promise.all([academic.lookup(session1, dni), academic.lookup(session2, other)]);
    expect(results.filter((result) => result === 'LIMIT')).toHaveLength(1);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('separa la autorización de DEMO y PILOTO y comprueba titularidad sin gastar consultas', async () => {
    const { academic, pilot, lookup } = fixture();
    await academic.openWindow(1, 60);
    const demoCode = (await academic.issue(dni))!;
    expect(await pilot.redeem(demoCode)).toBeNull();
    const demoSession = (await academic.redeem(demoCode))!;
    const pilotSession = (await pilot.redeem((await pilot.issue(dni))!))!;
    expect(await pilot.sessionAuthorizes(demoSession, dni)).toBe(false);
    expect(await pilot.sessionAuthorizes(pilotSession, other)).toBe(false);
    expect(await pilot.sessionAuthorizes(pilotSession, dni)).toBe(true);
    expect(lookup).not.toHaveBeenCalled();
    expect(await academic.closeWindow()).toBe(true);
    expect(await pilot.sessionAuthorizes(pilotSession, dni)).toBe(false);
  });

  it('permite el registro manual del titular del piloto aunque se agote el cupo', async () => {
    const { academic, pilot, lookup } = fixture();
    await academic.openWindow(1, 60);
    const previous = (await academic.redeem((await academic.issue(dni))!))!;
    await academic.lookup(previous, dni);
    expect(await academic.issue(other)).toBeNull();
    const code = (await pilot.issue(other, { allowWithoutQuota: true }))!;
    const session = (await pilot.redeem(code))!;
    expect(await pilot.lookup(session, other)).toBe('LIMIT');
    expect(await pilot.sessionAuthorizes(session, other)).toBe(true);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('canjea un código del piloto una sola vez y mantiene el DNI acreditado al guardar', async () => {
    const { academic, lookup } = fixture();
    const handler = pilotSelfServiceHandler({ method: 'academic', identity: academic }, origin);
    await academic.openWindow(2, 60);
    const code = (await academic.issue(dni))!;
    expect(await handler(gateway({ operation: 'pilot-academic-issue', documentNumber: dni, consent: true })))
      .toMatchObject({ statusCode: 403 });
    const input = gateway({ operation: 'pilot-academic-redeem', code });
    const result = await handler(input);
    expect(result.statusCode).toBe(200);
    expect(result.cookies?.[0]).toContain('Path=/api/v1;');
    const cookie = result.cookies![0]!.split(';')[0]!;
    const session = cookie.slice(cookie.indexOf('=') + 1);
    expect(await handler(input)).toMatchObject({ statusCode: 403 });
    expect(await handler(gateway({ operation: 'academic-lookup', documentNumber: other }, [cookie])))
      .toMatchObject({ statusCode: 403 });
    expect(lookup).not.toHaveBeenCalled();
    await expect(academic.sessionAuthorizes(session, dni)).resolves.toBe(true);
    expect(await handler(gateway({ operation: 'academic-lookup', documentNumber: dni }, [cookie])))
      .toMatchObject({ statusCode: 200 });
  });

  it('conserva dos consultas por titular y deja vencer o cerrar la ventana sin guardar datos', async () => {
    const { academic, advance, lookup } = fixture();
    expect(await academic.openWindow(10, 60)).toBe(true);
    const session = (await academic.redeem((await academic.issue(dni))!))!;
    await academic.lookup(session, dni);
    await academic.lookup(session, dni);
    expect(await academic.lookup(session, dni)).toBe('LIMIT');
    advance(60 * 60_000);
    expect(await academic.sessionIsActive(session)).toBe(false);
    expect(await academic.openWindow(10, 60)).toBe(true);
    const next = (await academic.redeem((await academic.issue(dni))!))!;
    expect(await academic.closeWindow()).toBe(true);
    expect(await academic.lookup(next, dni)).toBe('DENIED');
    expect(lookup).toHaveBeenCalledTimes(2);
  });
});
