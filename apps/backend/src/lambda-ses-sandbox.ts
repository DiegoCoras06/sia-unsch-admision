import { timingSafeEqual } from 'node:crypto';
import { SESv2Client } from '@aws-sdk/client-sesv2';
import { z } from 'zod';
import { SesEmailSender } from './shared/email/ses-email-sender.js';
import { createLogger } from './shared/telemetry/logger.js';
import { activationSignature } from './shared/email/pilot-ses-sender.js';

const event = z.union([
  z.strictObject({ kind: z.enum(['activation', 'notification']) }),
  z.strictObject({
    kind: z.literal('pilot-activation'), code: z.string().regex(/^\d{6}$/), expiresAt: z.number().int().positive(),
    signature: z.string().regex(/^[a-f0-9]{64}$/),
  }),
]);
const client = new SESv2Client({ maxAttempts: 1 });
const logger = createLogger('info', false);
const simulator = 'success@simulator.amazonses.com';

export async function handler(input: unknown) {
  const parsed = event.safeParse(input);
  const sender = z.email().safeParse(process.env['SES_SANDBOX_FROM']);
  if (!parsed.success || !sender.success) return { accepted: false };
  if (parsed.data.kind === 'pilot-activation') {
    const { code, expiresAt, signature } = parsed.data;
    const secret = process.env['PILOT_SES_SIGNING_KEY'];
    const recipient = z.email().safeParse(process.env['PILOT_SES_RECIPIENT']);
    const closesAt = Date.parse(process.env['PILOT_SES_UNTIL'] ?? '');
    const now = Date.now();
    if (!secret || secret.length < 32 || !recipient.success || !Number.isFinite(closesAt) || closesAt <= now ||
      expiresAt <= now || expiresAt - now > 30_000 ||
      !timingSafeEqual(Buffer.from(activationSignature(secret, code, expiresAt)), Buffer.from(signature))) return { accepted: false };
    const text = `Tu código de activación de Mi cuenta es ${code}. SIA-UNSCH es un proyecto académico sin validez institucional.`;
    try {
      const transport = new SesEmailSender({ from: sender.data, region: 'us-east-2', client }, logger);
      await transport.send({ to: recipient.data, subject: 'Activación de Mi cuenta - SIA-UNSCH', text, html: `<p>${text}</p>`, event: 'pilot-activation' });
      return { accepted: true };
    } catch {
      logger.warn('SES rechazó el correo de activación del piloto');
      return { accepted: false };
    }
  }
  const cutoff = Date.parse(process.env['SES_SANDBOX_UNTIL'] ?? '');
  if (!Number.isFinite(cutoff) || cutoff <= Date.now() || cutoff - Date.now() > 7 * 86_400_000) return { accepted: false };
  try {
    const transport = new SesEmailSender({ from: sender.data, region: 'us-east-2', client }, logger);
    const subject = parsed.data.kind === 'activation' ? 'Prueba de activación SIA-UNSCH' : 'Prueba de notificación SIA-UNSCH';
    const text = 'Validación académica del transporte de correo en el simulador de Amazon SES.';
    await transport.send({ to: simulator, subject, text, html: `<p>${text}</p>`, event: parsed.data.kind });
    return { accepted: true };
  } catch {
    logger.warn({ kind: parsed.data.kind }, 'SES sandbox rechazó el envío de prueba');
    return { accepted: false };
  }
}
