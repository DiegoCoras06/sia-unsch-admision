import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { z } from 'zod';
import { CulqiGateway } from './modules/pagos/infrastructure/culqi-gateway.js';
import { sandboxCharge, sandboxCredentials } from './modules/pagos/infrastructure/culqi-sandbox-lambda.js';

const eventSchema = z.strictObject({ operation: z.literal('charge'), request: sandboxCharge });
const client = new SecretsManagerClient({ maxAttempts: 1 });
let cache: { gateway: CulqiGateway; until: number } | undefined;

async function paymentGateway() {
  if (cache && Date.now() < cache.until) return cache.gateway;
  const id = process.env['CULQI_SANDBOX_SECRET_ARN'];
  if (!id) throw Error('Sandbox deshabilitado');
  const secret = await client.send(new GetSecretValueCommand({ SecretId: id }), { abortSignal: AbortSignal.timeout(2200) });
  const config = sandboxCredentials.parse(JSON.parse(secret.SecretString ?? ''));
  const gateway = new CulqiGateway(config, 8500);
  cache = { gateway, until: Date.now() + 60_000 };
  return gateway;
}

export async function handler(input: unknown) {
  const event = eventSchema.safeParse(input);
  if (!event.success) return { error: 'SANDBOX_REQUEST_INVALID' };
  try {
    return await (await paymentGateway()).charge(event.data.request);
  } catch {
    return { error: 'SANDBOX_RESULT_UNAVAILABLE' };
  }
}
