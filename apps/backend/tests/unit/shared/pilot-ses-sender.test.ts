import { describe, expect, it, jest } from '@jest/globals';
import { MemoryEmailSender, type EmailMessage } from '../../../src/shared/email/email-sender.js';
import { activationSignature, PilotSesSender } from '../../../src/shared/email/pilot-ses-sender.js';

const recipient = 'pruebas@example.invalid';
const secret = 'pilot-test-secret-for-integrations-only';
const now = new Date('2026-12-08T14:00:00Z');
const message: EmailMessage = {
  to: recipient, subject: 'Prueba', text: 'Contenido de prueba', html: '<p>Contenido de prueba</p>', verificationCode: '123456',
};

function fixture(count = 1, accepted = true) {
  const fallback = new MemoryEmailSender();
  const hit = jest.fn(async () => count);
  const sent: Record<string, unknown>[] = [];
  const send = jest.fn(async (command: { input: { Payload?: Uint8Array } }) => {
    sent.push(JSON.parse(Buffer.from(command.input.Payload ?? []).toString()));
    return { Payload: Buffer.from(JSON.stringify({ accepted })) };
  });
  const transport = new PilotSesSender(fallback, { now: () => now }, { hit }, recipient, secret,
    'https://vpce-test.lambda.us-east-2.vpce.amazonaws.com', { send });
  return { fallback, sent, transport };
}

describe('Activación de Mi cuenta mediante SES del piloto', () => {
  it('envía exclusivamente un mensaje firmado y prescinde de la dirección y del HTML aportados', async () => {
    const { transport, sent, fallback } = fixture();
    await transport.send(message);
    const expiresAt = now.getTime() + 30_000;
    expect(sent).toEqual([{
      kind: 'pilot-activation', code: '123456', expiresAt, signature: activationSignature(secret, '123456', expiresAt),
    }]);
    expect(fallback.sent).toHaveLength(0);
  });

  it('preserva el transporte anterior para correos no autorizados y avisos sin código', async () => {
    const { transport, sent, fallback } = fixture();
    await transport.send({ ...message, to: 'tercero@example.invalid' });
    await transport.send({ ...message, verificationCode: undefined } as EmailMessage);
    expect(sent).toHaveLength(0);
    expect(fallback.sent).toHaveLength(2);
  });

  it('limita el consumo y señala el fallo de entrega para el reintento de la outbox', async () => {
    const capped = fixture(11);
    await expect(capped.transport.send(message)).rejects.toThrow('límite diario');
    expect(capped.sent).toHaveLength(0);
    const failure = fixture(1, false);
    await expect(failure.transport.send(message)).rejects.toThrow('no confirmó');
  });
});
