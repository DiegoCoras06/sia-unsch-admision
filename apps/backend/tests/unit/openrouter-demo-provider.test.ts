import { describe, expect, it, jest } from '@jest/globals';
import { InvokeCommand, type LambdaClient } from '@aws-sdk/client-lambda';
import { DEMO_ASSISTANT_QUESTIONS } from '../../src/modules/asistente/domain/assistant-rules.js';
import type { LlmMessage } from '../../src/modules/asistente/domain/ports.js';
import { OpenRouterDemoProvider } from '../../src/modules/asistente/infrastructure/openrouter-demo-provider.js';

const question: LlmMessage = { role: 'user', content: DEMO_ASSISTANT_QUESTIONS[0].text };
const facts: LlmMessage = {
  role: 'tool', name: 'consultar_tasas', tool_call_id: 'tasas',
  content: JSON.stringify({
    tasas: [{ concepto: 'Colegio estatal', monto: 'S/ 250.00', referencia: 'campo que no se envía' }],
    _fuente: 'Prospecto', applicantId: 'dato que no se envía',
  }),
};
const reply = { content: 'El monto es S/ 250.', usage: { tokensIn: 15, tokensOut: 7, costUsd: 0.00001 }, model: 'demo/model' };

describe('Transporte de OpenRouter para la demo', () => {
  function setup(count: number) {
    const hit = jest.fn<(key: string, windowSeconds: number) => Promise<number>>().mockResolvedValue(count);
    const send = jest.fn<(command: InvokeCommand) => Promise<unknown>>()
      .mockResolvedValue({ Payload: Buffer.from(JSON.stringify(reply)) });
    const provider = new OpenRouterDemoProvider('https://endpoint.example', { hit }, {
      send: send as LambdaClient['send'],
    });
    return { provider, hit, send };
  }

  it('resuelve la herramienta en el monolito y envía solo los campos públicos', async () => {
    const { provider, send, hit } = setup(1);
    await expect(provider.complete({ messages: [question] })).resolves.toMatchObject({
      toolCalls: [{ function: { name: 'consultar_tasas', arguments: '{}' } }],
    });
    expect(send).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();

    await expect(provider.complete({
      messages: [question, { role: 'assistant', content: 'Historial privado' }, facts],
    })).resolves.toEqual({ ...reply, toolCalls: [] });
    expect(hit).toHaveBeenCalledWith('assistant-demo-openrouter', 86_400);
    const [command] = send.mock.calls[0]!;
    expect(command.input.FunctionName).toBe('SiaUnsch-demo-Api-OpenRouter');
    const payload = command.input.Payload;
    if (!Buffer.isBuffer(payload)) throw new Error('Se esperaba una carga binaria.');
    expect(JSON.parse(payload.toString('utf8'))).toEqual({
      id: 'tasas', facts: { tasas: [{ concepto: 'Colegio estatal', monto: 'S/ 250.00' }], _fuente: 'Prospecto' },
    });
  });

  it('evita invocar AWS cuando se agotó el límite o la pregunta no es pública', async () => {
    const { provider, send } = setup(21);
    await expect(provider.complete({ messages: [question, facts] })).rejects.toThrow('OPENROUTER_DEMO_QUOTA_EXHAUSTED');
    await expect(provider.complete({
      messages: [{ role: 'user', content: '¿Cómo va mi inscripción?' }],
    })).rejects.toThrow('OPENROUTER_DEMO_QUESTION_NOT_ALLOWED');
    expect(send).not.toHaveBeenCalled();
  });
});
