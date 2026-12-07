import { z } from 'zod';

export const OPENROUTER_DEMO_FUNCTION = 'SiaUnsch-demo-Api-OpenRouter';
export const OPENROUTER_DEMO_MODEL = 'anthropic/claude-haiku-5.5';
export const OPENROUTER_DEMO_CALLS_PER_DAY = 20;

const label = z.string().min(1).max(160);
const source = z.string().max(200).nullable();

export const demoAssistantRequest = z.discriminatedUnion('id', [
  z.strictObject({
    id: z.literal('tasas'),
    facts: z.object({
      tasas: z.array(z.object({ concepto: label, monto: z.string().regex(/^S\/ \d+(?:\.\d{1,2})?$/) })).max(50),
      _fuente: source,
    }),
  }),
  z.strictObject({
    id: z.literal('cronograma'),
    facts: z.object({
      convocatoria: label,
      etapas: z.array(z.object({ etapa: label, desde: label, hasta: label, estado: label })).max(30),
      _fuente: source,
    }),
  }),
  z.strictObject({
    id: z.literal('vacantes'),
    facts: z.object({
      programas: z.array(z.object({
        programa: label,
        vacantesOrdinario: z.number().int().nonnegative(),
        vacantesTotales: z.number().int().nonnegative(),
      })).max(5),
      _fuente: source,
    }),
  }),
]);

export const demoAssistantReply = z.strictObject({
  content: z.string().min(1).max(2500),
  usage: z.strictObject({
    tokensIn: z.number().int().nonnegative(),
    tokensOut: z.number().int().nonnegative(),
    costUsd: z.number().nonnegative(),
  }),
  model: z.string().min(1).max(120),
});
