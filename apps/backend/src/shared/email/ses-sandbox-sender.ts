import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import type { EmailMessage, EmailSender } from './email-sender.js';
import type { Clock } from '../clock/clock.js';
import type { RateLimiter } from '../rate-limit/rate-limiter.js';

export const SES_SANDBOX_FUNCTION = 'SiaUnsch-demo-Api-SesSandbox';
const DAY = 86_400;

/** Envía al simulador solo la categoría del mensaje destinado a la identidad de prueba seleccionada. */
export class SesSandboxSender implements EmailSender {
  constructor(
    private readonly fallback: EmailSender,
    private readonly clock: Clock,
    private readonly limiter: Pick<RateLimiter, 'hit'>,
    private readonly sampleAddress: string,
    private readonly closesAt: Date,
    endpoint: string,
    private readonly client: Pick<LambdaClient, 'send'> = new LambdaClient({ endpoint, maxAttempts: 1 }),
  ) {}

  async send(message: EmailMessage): Promise<void> {
    const remaining = this.closesAt.getTime() - this.clock.now().getTime();
    if (message.to.trim().toLowerCase() !== this.sampleAddress || remaining <= 0 || remaining > 7 * DAY * 1000) {
      return this.fallback.send(message);
    }
    // Diez intentos por día UTC. Una ventana de siete días puede abarcar ocho días calendario.
    if (await this.limiter.hit('demo-ses-sandbox', DAY) > 10) return this.fallback.send(message);
    const response = await this.client.send(new InvokeCommand({
      FunctionName: SES_SANDBOX_FUNCTION,
      InvocationType: 'RequestResponse',
      Payload: Buffer.from(JSON.stringify({ kind: message.verificationCode ? 'activation' : 'notification' })),
    }), { abortSignal: AbortSignal.timeout(5500) });
    const payload = response.Payload && JSON.parse(Buffer.from(response.Payload).toString('utf8')) as { accepted?: boolean };
    if (response.FunctionError || !payload || payload.accepted !== true) throw new Error('SES sandbox no confirmó el envío.');
  }
}
