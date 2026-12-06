import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import type { Clock } from '../clock/clock.js';
import type { FileStorage } from '../storage/file-storage.js';
import type { EmailMessage, EmailSender } from './email-sender.js';

/** Buzón privado para los códigos de activación de las identidades sintéticas de la demo. */
export class DemoMailbox implements EmailSender {
  constructor(
    private readonly defaultSender: EmailSender,
    private readonly storage: FileStorage,
    private readonly clock: Clock,
    private readonly key: Buffer,
    private readonly closesAt: Date,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    const recipient = message.to.trim().toLowerCase();
    const now = this.clock.now();
    if (/^activacion-\d{8}@example\.invalid$/.test(recipient) && message.verificationCode && now < this.closesAt) {
      const recipientKey = createHash('sha256').update(recipient).digest('hex');
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', this.key, nonce);
      cipher.setAAD(Buffer.from(recipientKey));
      const content = JSON.stringify({
        code: message.verificationCode,
        expiresAt: new Date(Math.min(now.getTime() + 15 * 60_000, this.closesAt.getTime())).toISOString(),
      });
      const encrypted = Buffer.concat([cipher.update(content, 'utf8'), cipher.final()]);
      await this.storage.put(
        `buzon-demo/${recipientKey}.bin`,
        Buffer.concat([nonce, cipher.getAuthTag(), encrypted]),
        'application/octet-stream',
      );
    }
    await this.defaultSender.send(message);
  }
}
