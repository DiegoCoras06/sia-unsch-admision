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
});
