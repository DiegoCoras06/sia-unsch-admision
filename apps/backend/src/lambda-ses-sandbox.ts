import { SESv2Client } from '@aws-sdk/client-sesv2';
import { z } from 'zod';
import { SesEmailSender } from './shared/email/ses-email-sender.js';
import { createLogger } from './shared/telemetry/logger.js';

const event = z.strictObject({ kind: z.enum(['activation', 'notification']) });
const client = new SESv2Client({ maxAttempts: 1 });
const logger = createLogger('info', false);
const simulator = 'success@simulator.amazonses.com';

export async function handler(input: unknown) {
  const parsed = event.safeParse(input);
  const sender = z.email().safeParse(process.env['SES_SANDBOX_FROM']);
  if (!parsed.success || !sender.success) return { accepted: false };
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
