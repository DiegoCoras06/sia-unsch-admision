import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import { z } from 'zod';
import { gatewayUnavailable } from '../../../shared/http/errors.js';
import type { ChargeRequest, PaymentGateway } from '../domain/ports.js';

const sandboxToken = /^(tkn|ype)_test_[A-Za-z0-9]{1,100}$/;
const sandboxEmail = 'review@culqi.com';
export const sandboxCredentials = z.strictObject({
  publicKey: z.string().regex(/^pk_test_[A-Za-z0-9]+$/), secretKey: z.string().regex(/^sk_test_[A-Za-z0-9]+$/),
});
export const sandboxCharge = z.strictObject({
  transactionId: z.string().min(1).max(80), orderNumber: z.string().min(1).max(80), applicantCode: z.string().min(1).max(40),
  amountCents: z.number().int().min(300).max(999_900), email: z.literal(sandboxEmail),
  token: z.string().regex(sandboxToken), description: z.string().min(5).max(160),
});
const optionalText = z.string().nullable();
const reply = z.object({
  transactionId: z.string(), approved: z.boolean(), inconclusive: z.boolean(), code: z.string(), message: z.string(),
  orderNumber: optionalText, amount: optionalText, currency: optionalText, payMethod: z.enum(['CARD', 'YAPE']),
  authorizationCode: optionalText, operationNumber: optionalText, referenceNumber: optionalText, cardMasked: optionalText,
});

export class CulqiSandboxLambda implements PaymentGateway {
  readonly provider = 'culqi' as const;
  readonly environment = 'sandbox' as const;

  constructor(
    readonly publicKey: string,
    private readonly functionName: string,
    endpoint: string,
    private readonly client: Pick<LambdaClient, 'send'> = new LambdaClient({ maxAttempts: 1, endpoint }),
  ) {}

  acceptsToken(token: string) { return sandboxToken.test(token); }

  async charge(request: ChargeRequest) {
    try {
      const response = await this.client.send(new InvokeCommand({
        FunctionName: this.functionName, InvocationType: 'RequestResponse',
        Payload: Buffer.from(JSON.stringify({ operation: 'charge', request: sandboxCharge.parse({ ...request, email: sandboxEmail }) })),
      }), { abortSignal: AbortSignal.timeout(16_000) });
      if (response.FunctionError || !response.Payload) throw Error('Respuesta incompleta');
      const result = reply.parse(JSON.parse(Buffer.from(response.Payload).toString('utf8')));
      if (result.transactionId !== request.transactionId || result.orderNumber !== request.orderNumber) throw Error('Orden distinta');
      if (result.approved && !result.referenceNumber?.startsWith('chr_test_')) throw Error('Cargo fuera de sandbox');
      return result;
    } catch {
      throw gatewayUnavailable('Culqi no confirmó el resultado. Tesorería debe revisar este intento antes de iniciar otro.');
    }
  }
}
