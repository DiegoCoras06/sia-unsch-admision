import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import type { RateLimiter } from '../../../shared/rate-limit/rate-limiter.js';
import { DEMO_ASSISTANT_QUESTIONS } from '../domain/assistant-rules.js';
import type { LlmMessage, LlmProvider, LlmResponse } from '../domain/ports.js';
import {
  demoAssistantReply,
  demoAssistantRequest,
  OPENROUTER_DEMO_CALLS_PER_DAY,
  OPENROUTER_DEMO_FUNCTION,
  OPENROUTER_DEMO_MODEL,
} from './openrouter-demo-protocol.js';

export class OpenRouterDemoProvider implements LlmProvider {
  readonly mode = 'ia' as const;

  constructor(
    endpoint: string,
    private readonly limiter: Pick<RateLimiter, 'hit'>,
    private readonly client: Pick<LambdaClient, 'send'> = new LambdaClient({ endpoint, maxAttempts: 1 }),
  ) {}

  async complete(request: { messages: LlmMessage[] }): Promise<LlmResponse> {
    const question = request.messages.find((message) => message.role === 'user')?.content;
    const selected = DEMO_ASSISTANT_QUESTIONS.find(({ text }) => text === question);
    if (!selected) throw new Error('OPENROUTER_DEMO_QUESTION_NOT_ALLOWED');
    const facts = request.messages.find((message) => message.role === 'tool' && message.name === selected.tool);
    if (!facts) {
      // El monolito consulta la fuente pública antes de invocar al proveedor externo.
      return {
        content: null,
        toolCalls: [{
          id: selected.id,
          type: 'function',
          function: { name: selected.tool, arguments: JSON.stringify(selected.args) },
        }],
        usage: { tokensIn: 0, tokensOut: 0, costUsd: 0 },
        model: OPENROUTER_DEMO_MODEL,
      };
    }

    if (facts.role !== 'tool') throw new Error('OPENROUTER_DEMO_INVALID_FACTS');
    const safe = demoAssistantRequest.parse({ id: selected.id, facts: JSON.parse(facts.content) });
    if (await this.limiter.hit('assistant-demo-openrouter', 86_400) > OPENROUTER_DEMO_CALLS_PER_DAY) {
      throw new Error('OPENROUTER_DEMO_QUOTA_EXHAUSTED');
    }
    const response = await this.client.send(new InvokeCommand({
      FunctionName: OPENROUTER_DEMO_FUNCTION,
      Payload: Buffer.from(JSON.stringify(safe)),
    }), { abortSignal: AbortSignal.timeout(16_000) });
    if (response.FunctionError || !response.Payload) throw new Error('OPENROUTER_DEMO_UNAVAILABLE');
    const reply = demoAssistantReply.parse(JSON.parse(Buffer.from(response.Payload).toString('utf8')));
    return { ...reply, toolCalls: [] };
  }
}
