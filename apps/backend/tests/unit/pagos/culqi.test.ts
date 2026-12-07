import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { CulqiGateway, parseCulqiCharge } from '../../../src/modules/pagos/infrastructure/culqi-gateway.js';
import { CulqiSandboxLambda, sandboxCharge } from '../../../src/modules/pagos/infrastructure/culqi-sandbox-lambda.js';
import type { LambdaClient } from '@aws-sdk/client-lambda';

// Llaves inventadas solo para la prueba.
const gw = new CulqiGateway({ publicKey: 'pk_test_prueba', secretKey: 'sk_test_prueba' });
const req = {
  transactionId: 'T2026000001',
  orderNumber: '2700001701',
  applicantCode: '27000017',
  amountCents: 25000,
  email: 'p@example.com',
  token: 'ype_test_abc',
  description: 'Admisión',
};

const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

describe('Culqi: cargo con token de tarjeta o de Yape (ADR-024)', () => {
  it('un cargo exitoso se normaliza como aprobado con medio YAPE y número de operación', () => {
    const r = parseCulqiCharge(
      201,
      {
        object: 'charge',
        id: 'chr_test_1',
        amount: 25000,
        currency_code: 'PEN',
        reference_code: 'REF123',
        authorization_code: 'AUT9',
        outcome: { type: 'venta_exitosa', code: 'AUT0000', user_message: 'Su compra ha sido exitosa.' },
      },
      req,
    );
    expect(r).toMatchObject({
      transactionId: 'T2026000001',
      approved: true,
      inconclusive: false,
      amount: '250.00',
      currency: 'PEN',
      payMethod: 'YAPE',
      operationNumber: 'REF123',
      authorizationCode: 'AUT9',
      orderNumber: '2700001701',
    });
  });

  it('un rechazo de Culqi guarda el mensaje para el postulante', () => {
    const r = parseCulqiCharge(
      402,
      { object: 'error', type: 'card_error', decline_code: 'insufficient_funds', user_message: 'Saldo insuficiente.' },
      req,
    );
    expect(r).toMatchObject({
      approved: false,
      inconclusive: false,
      code: 'insufficient_funds',
      message: 'Saldo insuficiente.',
    });
  });

  it('un error 5xx no dice si se cobró: queda sin resultado', () => {
    expect(parseCulqiCharge(503, {}, req)).toMatchObject({ approved: false, inconclusive: true });
    expect(parseCulqiCharge(429, {}, req)).toMatchObject({ approved: false, inconclusive: true });
    expect(parseCulqiCharge(201, { source: { card_number: '4111111111111111' } }, { ...req, token: 'tkn_test_example' }).cardMasked).toBeNull();
  });

  it('invoca la función sandbox una vez y rechaza tokens live o una respuesta de otra orden', async () => {
    const send = jest.fn<(command: { input: { Payload: Uint8Array } }) => Promise<{ Payload: Uint8Array }>>();
    const gateway = new CulqiSandboxLambda('pk_test_prueba', 'SiaUnsch-demo-Api-CulqiSandbox', 'https://vpce-test.lambda.us-east-2.vpce.amazonaws.com', { send } as unknown as Pick<LambdaClient, 'send'>);
    const normalized = parseCulqiCharge(503, {}, req);
    send.mockResolvedValueOnce({ Payload: Buffer.from(JSON.stringify(normalized)) });
    await expect(gateway.charge(req)).resolves.toMatchObject({ inconclusive: true });
    expect(JSON.parse(Buffer.from(send.mock.calls[0]![0].input.Payload).toString())).toEqual({ operation: 'charge', request: { ...req, email: 'review@culqi.com' } });
    expect(gateway.acceptsToken('tkn_live_prueba')).toBe(false);
    expect(sandboxCharge.safeParse({ ...req, email: 'review@culqi.com', token: 'tkn_live_prueba' }).success).toBe(false);
    await expect(gateway.charge({ ...req, token: 'tkn_live_prueba' })).rejects.toMatchObject({ status: 502 });
    expect(send).toHaveBeenCalledTimes(1);
    send.mockResolvedValueOnce({ Payload: Buffer.from(JSON.stringify({ ...normalized, orderNumber: 'otra' })) });
    await expect(gateway.charge(req)).rejects.toMatchObject({ status: 502 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('envía el cargo con la llave secreta, en céntimos y con el token', async () => {
    const fetchMock = jest
      .fn<(url: string, init: { headers: Record<string, string>; body: string }) => Promise<Response>>()
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            object: 'charge',
            id: 'chr_test_2',
            amount: 25000,
            currency_code: 'PEN',
            outcome: { type: 'venta_exitosa' },
          }),
          { status: 201 },
        ),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const r = await gw.charge(req);
    expect(r.approved).toBe(true);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.culqi.com/v2/charges');
    expect(init.headers.Authorization).toBe('Bearer sk_test_prueba');
    expect(JSON.parse(init.body)).toMatchObject({
      amount: 25000,
      currency_code: 'PEN',
      source_id: 'ype_test_abc',
      email: 'p@example.com',
      metadata: { transactionId: 'T2026000001' },
    });
    expect(gw.environment).toBe('sandbox');
  });

  it('sin conexión con Culqi responde 502 con un mensaje claro', async () => {
    globalThis.fetch = jest
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('fetch failed')) as unknown as typeof fetch;
    await expect(gw.charge(req)).rejects.toMatchObject({ status: 502 });
  });

  it('un cargo con tarjeta guarda el medio CARD y la tarjeta enmascarada con su marca', () => {
    const r = parseCulqiCharge(
      201,
      {
        object: 'charge',
        id: 'chr_test_3',
        amount: 25000,
        currency_code: 'PEN',
        reference_code: 'REF7',
        outcome: { type: 'venta_exitosa', code: 'AUT0000', user_message: 'Su compra ha sido exitosa.' },
        source: { card_number: '411111******1111', iin: { card_brand: 'Visa' } },
      },
      { ...req, token: 'tkn_test_abc' },
    );
    expect(r).toMatchObject({ approved: true, payMethod: 'CARD', cardMasked: 'Visa 411111******1111' });
  });

  it('solo acepta tokens de Culqi de tarjeta o de Yape', () => {
    expect(gw.acceptsToken('tkn_test_abc123')).toBe(true);
    expect(gw.acceptsToken('ype_live_XYZ9')).toBe(true);
    expect(gw.acceptsToken('token-invalido')).toBe(false);
  });
});
