import { createDecipheriv, createHash } from 'node:crypto';
import { expect, it, jest } from '@jest/globals';
import type { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import { DemoMailbox } from '../../src/shared/email/demo-mailbox.js';
import { MemoryEmailSender } from '../../src/shared/email/email-sender.js';
import { MemoryFileStorage } from '../../src/shared/storage/file-storage.js';
import { SES_SANDBOX_FUNCTION, SesSandboxSender } from '../../src/shared/email/ses-sandbox-sender.js';

const recipient = 'activacion-99900039@example.invalid';
const now = new Date('2026-12-06T13:00:00Z');
const key = Buffer.alloc(32, 9);
const verificationCode = '124891';
const message = { to: recipient, subject: 'Verificación', html: '<p>124891</p>', text: '124891', verificationCode };

it('cifra el código para su destinatario y limita su vigencia al cierre de la demo', async () => {
  const storage = new MemoryFileStorage();
  const transport = new MemoryEmailSender();
  const closing = new Date('2026-12-06T13:06:00Z');
  const mailbox = new DemoMailbox(transport, storage, { now: () => now }, key, closing);
  await mailbox.send(message);
  const recipientKey = createHash('sha256').update(recipient).digest('hex');
  const contents = (await storage.get(`buzon-demo/${recipientKey}.bin`))!;
  expect(contents.includes(verificationCode)).toBe(false);
  const decipher = createDecipheriv('aes-256-gcm', key, contents.subarray(0, 12));
  decipher.setAAD(Buffer.from(recipientKey));
  decipher.setAuthTag(contents.subarray(12, 28));
  const opened = Buffer.concat([decipher.update(contents.subarray(28)), decipher.final()]);
  expect(JSON.parse(opened.toString())).toEqual({ code: verificationCode, expiresAt: closing.toISOString() });
  expect(transport.sent).toHaveLength(1);
});

it('omite direcciones ajenas al buzón, otros avisos y solicitudes después del cierre', async () => {
  const storage = new MemoryFileStorage();
  const transport = new MemoryEmailSender();
  const future = new Date('2026-12-07T13:00:00Z');
  const active = new DemoMailbox(transport, storage, { now: () => now }, key, future);
  await active.send({ ...message, to: 'otra-cuenta@example.invalid' });
  await active.send({ to: recipient, subject: 'Otro aviso', html: '', text: '' });
  const closed = new DemoMailbox(transport, storage, { now: () => future }, key, future);
  await closed.send(message);
  expect(storage.files.size).toBe(0);
});

it('envía solo la categoría al transporte SES y deja los códigos en el buzón privado', async () => {
  const fallback = new MemoryEmailSender();
  const storage = new MemoryFileStorage();
  const clock = { now: () => now };
  const closes = new Date('2026-12-07T13:00:00Z');
  const send = jest.fn<(command: InvokeCommand) => Promise<{ Payload?: Uint8Array }>>()
    .mockResolvedValue({ Payload: Buffer.from('{"accepted":true}') });
  const limiter = { hit: jest.fn<() => Promise<number>>().mockResolvedValue(1) };
  const sender = new SesSandboxSender(fallback, clock, limiter, recipient, closes, 'https://example.invalid', { send } as unknown as Pick<LambdaClient, 'send'>);
  await new DemoMailbox(sender, storage, clock, key, closes).send(message);
  const request = send.mock.calls[0]![0].input;
  expect(request.FunctionName).toBe(SES_SANDBOX_FUNCTION);
  expect(JSON.parse(Buffer.from(request.Payload as Uint8Array).toString())).toEqual({ kind: 'activation' });
  expect(storage.files.size).toBe(1);
  await sender.send({ ...message, to: 'other@example.invalid' });
  expect(fallback.sent).toHaveLength(1);
  expect(send).toHaveBeenCalledTimes(1);
});

it('no consume SES después del cierre ni más allá del presupuesto diario y reporta el rechazo del transporte', async () => {
  const fallback = new MemoryEmailSender();
  const clock = { now: () => now };
  const limiter = { hit: jest.fn<() => Promise<number>>().mockResolvedValueOnce(11).mockResolvedValueOnce(1) };
  const send = jest.fn<(command: InvokeCommand) => Promise<{ Payload?: Uint8Array }>>()
    .mockResolvedValue({ Payload: Buffer.from('{"accepted":false}') });
  const client = { send } as unknown as Pick<LambdaClient, 'send'>;
  await new SesSandboxSender(fallback, clock, limiter, recipient, now, 'https://example.invalid', client).send(message);
  expect(limiter.hit).not.toHaveBeenCalled();
  const transport = new SesSandboxSender(fallback, clock, limiter, recipient, new Date('2026-12-07T13:00:00Z'), 'https://example.invalid', client);
  await transport.send(message);
  expect(send).not.toHaveBeenCalled();
  expect(fallback.sent).toHaveLength(2);
  await expect(transport.send({ to: recipient, subject: 'prueba', html: '', text: '' })).rejects.toThrow('SES sandbox');
  expect(JSON.parse(Buffer.from(send.mock.calls[0]![0].input.Payload as Uint8Array).toString())).toEqual({ kind: 'notification' });
});
