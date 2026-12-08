import { createHmac } from 'node:crypto';
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import type { Clock } from '../clock/clock.js';
import type { RateLimiter } from '../rate-limit/rate-limiter.js';
import type { EmailMessage, EmailSender } from './email-sender.js';
import { SES_SANDBOX_FUNCTION } from './ses-sandbox-sender.js';

export function activationSignature(secret: string, code: string, expiresAt: number): string {
  return createHmac('sha256', secret).update(`pilot-ses-activation:${code}:${expiresAt}`).digest('hex');
}

/** Envía solo códigos de activación del PILOTO al destinatario autorizado en SES. */
export class PilotSesSender implements EmailSender {
  constructor(
    private readonly fallback: EmailSender,
    private readonly clock: Clock,
    private readonly limiter: Pick<RateLimiter, 'hit'>,
    private readonly recipient: string,
    private readonly secret: string,
    endpoint: string,
    private readonly client: Pick<LambdaClient, 'send'> = new LambdaClient({ endpoint, maxAttempts: 1 }),
  ) {}

  async send(message: EmailMessage): Promise<void> {
    const code = message.verificationCode;
    if (!code || message.to.trim().toLowerCase() !== this.recipient.toLowerCase()) {
      return this.fallback.send(message);
    }
    if (await this.limiter.hit('pilot-ses-activation', 86_400) > 10) {
      throw new Error('Se alcanzó el límite diario de correos de activación del piloto.');
    }
    const expiresAt = this.clock.now().getTime() + 30_000;
    const result = await this.client.send(new InvokeCommand({
      FunctionName: SES_SANDBOX_FUNCTION,
      InvocationType: 'RequestResponse',
      Payload: Buffer.from(JSON.stringify({
        kind: 'pilot-activation', code, expiresAt, signature: activationSignature(this.secret, code, expiresAt),
      })),
    }), { abortSignal: AbortSignal.timeout(7000) });
    const reply = result.Payload && JSON.parse(Buffer.from(result.Payload).toString('utf8')) as { accepted?: boolean };
    if (result.FunctionError || !reply || reply.accepted !== true) throw new Error('SES no confirmó el correo del piloto.');
  }
}
