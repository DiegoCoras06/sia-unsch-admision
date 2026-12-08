import { describe, expect, it, jest } from '@jest/globals';
import { IdentityPreview } from '../../../src/modules/usuarios/application/identity-preview.js';
import { createPreviewInvitations } from '../../../src/modules/usuarios/infrastructure/identity-preview-invitations.js';
import { IDENTITY_PREVIEW_PATH, identityPreviewHandler } from '../../../src/modules/usuarios/presentation/identity-preview-handler.js';

const origin = 'https://portal.example.invalid';
const documentNumber = '00000000';
const gateway = (body: object, source = origin) => ({
  rawPath: IDENTITY_PREVIEW_PATH,
  headers: { origin: source },
  requestContext: { http: { method: 'POST' } },
  body: JSON.stringify(body),
});

function fixture() {
  const used = new Set<string>();
  const invitations = createPreviewInvitations(async () => Buffer.alloc(32, 12), origin, async (id) => {
    if (used.has(id)) return false;
    used.add(id);
    return true;
  });
  const lookupDni = jest.fn(async (_documentNumber: string) => ({
    kind: 'MATCHED' as const, firstNames: 'Caso ficticio', paternalSurname: 'Primero',
    maternalSurname: 'Segundo', fullName: 'Primero Segundo Caso ficticio', checkDigit: '0', birthDate: '',
  }));
  const preview = new IdentityPreview(invitations, async () => ({ lookupDni }));
  return { preview, lookupDni, handler: identityPreviewHandler(preview, origin) };
}

describe('Consulta controlada de ApiPeru para el formulario público', () => {
  it('separa la emisión por IAM del cuerpo recibido por API Gateway y exige consentimiento', async () => {
    const { handler, preview, lookupDni } = fixture();
    expect(await preview.issue(documentNumber, false)).toBeNull();
    expect(await preview.issue('99900048', true)).toBeNull();
    const operation = { operation: 'issue-invitation', documentNumber, consent: true };
    expect(await handler(gateway(operation))).toMatchObject({ statusCode: 403 });
    const issued = await handler(operation);
    expect(issued).toMatchObject({ invitation: expect.any(String) });
    if (!('invitation' in issued)) throw new Error('Falta invitación');
    expect(issued.invitation).not.toContain(documentNumber);
    expect(await handler(gateway({ invitation: issued.invitation, documentNumber, consent: false })))
      .toMatchObject({ statusCode: 403 });
    expect(await handler(gateway({ invitation: issued.invitation, documentNumber, consent: true }, 'https://externo.invalid')))
      .toMatchObject({ statusCode: 403 });
    expect(lookupDni).not.toHaveBeenCalled();
  });

  it('usa la invitación una sola vez incluso bajo concurrencia y devuelve solo los campos permitidos', async () => {
    const { handler, preview, lookupDni } = fixture();
    const invitation = await preview.issue(documentNumber, true);
    const event = gateway({ invitation, documentNumber, consent: true });
    const both = await Promise.all([handler(event), handler(event)]);
    expect(lookupDni).toHaveBeenCalledTimes(1);
    expect(lookupDni).toHaveBeenCalledWith(documentNumber);
    const [denied, granted] = both.map(r => 'statusCode' in r ? r : null).sort((a, b) => (b?.statusCode ?? 0) - (a?.statusCode ?? 0));
    expect(denied?.statusCode).toBe(403);
    expect(granted?.statusCode).toBe(200);
    expect(granted?.headers['Cache-Control']).toBe('no-store, private');
    expect(JSON.parse(granted!.body)).toEqual({ data: {
      simulated: false, found: true, alreadyRegistered: false, birthDate: null,
      firstNames: 'Caso ficticio', paternalSurname: 'Primero', maternalSurname: 'Segundo',
      fullName: 'Primero Segundo Caso ficticio', checkDigit: '0',
    } });
  });

  it('consume el intento incorrecto y permite la captura manual si ApiPeru falla', async () => {
    const { preview, lookupDni } = fixture();
    const invitation = (await preview.issue(documentNumber, true))!;
    expect(await preview.lookup(invitation, '00000001', true)).toEqual({ status: 'DENIED' });
    expect(await preview.lookup(invitation, documentNumber, true)).toEqual({ status: 'DENIED' });
    expect(lookupDni).not.toHaveBeenCalled();
    lookupDni.mockRejectedValueOnce(new Error('detalle privado'));
    const another = (await preview.issue(documentNumber, true))!;
    expect(await preview.lookup(another, documentNumber, true)).toMatchObject({ status: 'AVAILABLE', data: { found: false, unavailable: true } });
  });

  it('canjea una sola vez y permite una consulta adicional del mismo DNI con consentimiento', async () => {
    const { handler, preview, lookupDni } = fixture();
    const invitation = await preview.issue(documentNumber, true);
    const open = gateway({ invitation, documentNumber, consent: true, startSession: true });
    const opened = await Promise.all([handler(open), handler(open)]);
    const granted = opened.find((response) => 'statusCode' in response && response.statusCode === 200);
    if (!granted || !('body' in granted)) throw new Error('Falta sesión');
    expect(opened.filter((response) => 'statusCode' in response && response.statusCode === 403)).toHaveLength(1);
    const { data } = JSON.parse(granted.body);
    expect(data).toMatchObject({ found: true, firstNames: 'Caso ficticio', session: expect.any(String) });
    const session = data.session as string;
    expect(session).not.toContain(documentNumber);
    expect(await handler(gateway({ session, documentNumber: '00000001', consent: true }))).toMatchObject({ statusCode: 403 });
    expect(await handler(gateway({ session, documentNumber, consent: false }))).toMatchObject({ statusCode: 403 });
    expect(await handler(gateway({ session: invitation, documentNumber, consent: true }))).toMatchObject({ statusCode: 403 });
    expect(await handler(gateway({ invitation: session, documentNumber, consent: true }))).toMatchObject({ statusCode: 403 });
    const retry = gateway({ session, documentNumber, consent: true });
    const responses = await Promise.all([handler(retry), handler(retry)]);
    expect(responses.filter((response) => 'statusCode' in response && response.statusCode === 200)).toHaveLength(1);
    expect(responses.filter((response) => 'statusCode' in response && response.statusCode === 403)).toHaveLength(1);
    expect(lookupDni.mock.calls).toEqual([[documentNumber], [documentNumber]]);
  });

  it('permite reintentar tras un fallo y rechaza una sesión vencida', async () => {
    const { preview, lookupDni } = fixture();
    const invitation = (await preview.issue(documentNumber, true))!;
    lookupDni.mockRejectedValueOnce(new Error('proveedor no disponible'));
    const first = await preview.startSession(invitation, documentNumber, true);
    expect(first).toMatchObject({ status: 'AVAILABLE', data: { found: false, unavailable: true, session: expect.any(String) } });
    if (first.status !== 'AVAILABLE' || !first.data.session) throw new Error('Falta sesión');
    jest.useFakeTimers({ now: Date.now() + 11 * 60_000 });
    try {
      expect(await preview.lookupInSession(first.data.session, documentNumber, true)).toEqual({ status: 'DENIED' });
    } finally {
      jest.useRealTimers();
    }
    expect(await preview.lookupInSession(first.data.session, documentNumber, true)).toMatchObject({ status: 'AVAILABLE', data: { found: true } });
    expect(lookupDni).toHaveBeenCalledTimes(2);
  });
});
