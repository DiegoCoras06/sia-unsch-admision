import { z } from 'zod';
import { ACADEMIC_COOKIE } from '../../../shared/http/academic-session.js';
import type { PilotSelfService } from '../application/pilot-self-service.js';
import type { AcademicIdentity } from '../application/academic-identity.js';
import { IDENTITY_PREVIEW_PATH } from './identity-preview-handler.js';

const proof = z.string().regex(/^[A-Za-z0-9._-]{32,1500}$/);
const transactionCookie = '__Secure-sia-pilot-transaction';
const eventShape = z.object({
  rawPath: z.literal(IDENTITY_PREVIEW_PATH),
  headers: z.record(z.string(), z.string()),
  cookies: z.array(z.string()).optional(),
  body: z.string().max(3000),
  isBase64Encoded: z.boolean().optional(),
  requestContext: z.object({ http: z.object({ method: z.literal('POST') }) }),
});
const requestShape = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('pilot-start') }),
  z.strictObject({ operation: z.literal('pilot-academic-redeem'), code: proof }),
  z.strictObject({
    operation: z.literal('pilot-finish'),
    code: z.string().regex(/^[A-Za-z0-9._~+/=-]{1,2048}$/),
    state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  }),
  z.strictObject({ operation: z.literal('academic-status') }),
  z.strictObject({ operation: z.literal('academic-lookup'), documentNumber: z.string().regex(/^\d{8}$/) }),
]);
const transactionCookieValue = (value: string, ttl: number) =>
  `${transactionCookie}=${value}; Path=${IDENTITY_PREVIEW_PATH}; Max-Age=${ttl}; HttpOnly; Secure; SameSite=Strict`;
const sessionCookieValue = (value: string, ttl = 14400) =>
  `${ACADEMIC_COOKIE}=${value}; Path=/api/v1; Max-Age=${ttl}; HttpOnly; Secure; SameSite=Strict`;

const response = (statusCode: number, data: object, cookies?: string[]) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private', 'Referrer-Policy': 'no-referrer' },
  ...(cookies && { cookies }),
  body: JSON.stringify(data),
});
const failure = (status: number, code: string, message: string, cookies?: string[]) =>
  response(status, { error: { code, message } }, cookies);
const denied = () => failure(403, 'PILOT_DENIED', 'Verifica tu identidad para consultar únicamente tu propio DNI.');

type PilotAuthentication = { method: 'oidc'; identity: PilotSelfService } | { method: 'academic'; identity: AcademicIdentity };

export function pilotSelfServiceHandler(access: PilotAuthentication | undefined, origin: string) {
  return async (event: unknown) => {
    const parsed = eventShape.safeParse(event);
    if (!parsed.success || parsed.data.headers.origin !== origin || parsed.data.isBase64Encoded) return denied();
    if (!access) return failure(503, 'PILOT_UNAVAILABLE', 'La verificación de identidad del piloto aún no está disponible.');
    try {
      const request = requestShape.safeParse(JSON.parse(parsed.data.body));
      if (!request.success) return denied();
      const input = request.data;
      const cookies = (parsed.data.cookies ?? [parsed.data.headers.cookie ?? ''])
        .flatMap((value) => value.split(/[;,]/)).map((value) => value.trim());
      const readCookie = (name: string) =>
        proof.safeParse(cookies.find((value) => value.startsWith(`${name}=`))?.slice(name.length + 1)).data;
      if (input.operation === 'pilot-start') {
        if (access.method !== 'oidc') return denied();
        const start = await access.identity.verifier.start();
        return response(200, { data: { url: start.url } }, [transactionCookieValue(start.transaction, 300)]);
      }
      if (input.operation === 'pilot-finish') {
        if (access.method !== 'oidc') return denied();
        const transaction = readCookie(transactionCookie);
        const session = transaction && await access.identity.finish({ code: input.code, state: input.state, transaction });
        return session
          ? response(200, { data: { active: true } }, [transactionCookieValue('', 0), sessionCookieValue(session)])
          : failure(403, 'PILOT_DENIED', 'No se pudo verificar tu identidad. Inicia el acceso de nuevo.',
            [transactionCookieValue('', 0)]);
      }
      if (input.operation === 'pilot-academic-redeem') {
        if (access.method !== 'academic') return denied();
        const session = await access.identity.redeem(input.code);
        return session ? response(200, { data: { active: true, method: access.method } }, [sessionCookieValue(session, 10800)]) : denied();
      }
      const session = readCookie(ACADEMIC_COOKIE);
      if (input.operation === 'academic-status') {
        return response(200, { data: { active: await access.identity.sessionIsActive(session), method: access.method } });
      }
      const result = await access.identity.lookup(session, input.documentNumber);
      if (result === 'DENIED') return denied();
      if (result === 'LIMIT') return failure(429, 'PILOT_LIMIT', 'Se alcanzó el límite de consultas. Puedes completar los datos manualmente.');
      return response(200, { data: result });
    } catch {
      return failure(503, 'PILOT_UNAVAILABLE', 'La verificación no está disponible en este momento.');
    }
  };
}
