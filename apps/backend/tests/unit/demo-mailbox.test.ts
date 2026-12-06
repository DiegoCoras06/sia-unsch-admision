import { createDecipheriv, createHash } from 'node:crypto';
import { expect, it } from '@jest/globals';
import { DemoMailbox } from '../../src/shared/email/demo-mailbox.js';
import { MemoryEmailSender } from '../../src/shared/email/email-sender.js';
import { MemoryFileStorage } from '../../src/shared/storage/file-storage.js';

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
