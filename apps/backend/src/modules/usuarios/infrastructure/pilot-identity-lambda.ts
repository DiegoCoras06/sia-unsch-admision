import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import { gatewayUnavailable } from '../../../shared/http/errors.js';
import { requirePilotHolder, type PilotAccess } from '../../../shared/security/pilot-access.js';

const identityFunction = 'SiaUnsch-demo-Api-IdentityPreview';

export function pilotIdentityAccess(endpoint: string): PilotAccess {
  const lambda = new LambdaClient({ endpoint, region: 'us-east-2', maxAttempts: 1 });
  return requirePilotHolder(async (session, documentNumber) => {
    try {
      const result = await lambda.send(new InvokeCommand({
        FunctionName: identityFunction,
        InvocationType: 'RequestResponse',
        Payload: Buffer.from(JSON.stringify({ operation: 'pilot-verify', session, documentNumber })),
      }), { abortSignal: AbortSignal.timeout(2800) });
      const payload = JSON.parse(Buffer.from(result.Payload ?? []).toString('utf8'));
      if (result.FunctionError || typeof payload?.authorized !== 'boolean') throw new Error();
      return payload.authorized;
    } catch {
      throw gatewayUnavailable('La sesión académica no se puede comprobar en este momento.');
    }
  });
}
