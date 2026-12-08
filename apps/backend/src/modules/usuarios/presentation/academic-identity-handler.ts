import { z } from 'zod';
import { ACADEMIC_COOKIE } from '../../../shared/http/academic-session.js';
import type { AcademicIdentity } from '../application/academic-identity.js';
import { IDENTITY_PREVIEW_PATH } from './identity-preview-handler.js';

const dni = z.string().regex(/^\d{8}$/);
const code = z.string().min(32).max(1000).regex(/^[A-Za-z0-9._-]+$/);
const cookie = ACADEMIC_COOKIE;
const operatorRequest = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('academic-open'), limit: z.number().int().min(1).max(100), minutes: z.number().int().min(1).max(180) }),
  z.strictObject({ operation: z.literal('academic-close') }),
  z.strictObject({ operation: z.literal('academic-issue'), documentNumber: dni, consent: z.literal(true) }),
]);
const request = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('academic-status') }),
  z.strictObject({ operation: z.literal('academic-redeem'), code }),
  z.strictObject({ operation: z.literal('academic-lookup'), documentNumber: dni }),
]);
const http = z.object({
  rawPath: z.literal(IDENTITY_PREVIEW_PATH), headers: z.record(z.string(), z.string()).optional(),
  cookies: z.array(z.string()).optional(), body: z.string().max(1400), isBase64Encoded: z.boolean().optional(),
  requestContext: z.object({ http: z.object({ method: z.literal('POST') }) }),
});

const response = (statusCode: number, value: object, session?: { token: string; path: string }) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private', 'Referrer-Policy': 'no-referrer' },
  ...(session && { cookies: [`${cookie}=${session.token}; Path=${session.path}; Secure; HttpOnly; SameSite=Strict`] }),
  body: JSON.stringify(value),
});
const denied = () => response(403, { error: { code: 'ACADEMIC_DENIED', message: 'El acceso académico no está activo o no autoriza este DNI.' } });

export function academicIdentityHandler(
  academic: AcademicIdentity,
  origin: string,
  sessionPath: string = IDENTITY_PREVIEW_PATH,
) {
  return async (event: unknown) => {
    // Only a direct IAM invocation has this shape. The HTTP payload is always a string body.
    const operator = operatorRequest.safeParse(event);
    if (operator.success) {
      try {
        const input = operator.data;
        if (input.operation === 'academic-open') return { ok: await academic.openWindow(input.limit, input.minutes) };
        if (input.operation === 'academic-close') return { ok: await academic.closeWindow() };
        const accessCode = await academic.issue(input.documentNumber);
        return accessCode ? { accessCode } : { error: 'ACADEMIC_DENIED' };
      } catch {
        return { error: 'ACADEMIC_UNAVAILABLE' };
      }
    }

    const parsed = http.safeParse(event);
    if (!parsed.success || parsed.data.headers?.['origin'] !== origin || parsed.data.isBase64Encoded) return denied();
    try {
      const { data } = parsed;
      const input = request.safeParse(JSON.parse(data.body));
      if (!input.success) return denied();
      const body = input.data;
      const cookies = data.cookies ?? [data.headers?.['cookie'] ?? ''];
      const token = cookies.flatMap((value) => value.split(/[;,]/)).map((value) => value.trim())
        .find((value) => value.startsWith(`${cookie}=`))?.slice(cookie.length + 1);
      const session = code.safeParse(token).data;
      if (body.operation === 'academic-status') return response(200, { data: { active: await academic.sessionIsActive(session) } });
      if (body.operation === 'academic-redeem') {
        const issued = await academic.redeem(body.code);
        return issued ? response(200, { data: { active: true } }, { token: issued, path: sessionPath }) : denied();
      }
      const result = await academic.lookup(session, body.documentNumber);
      if (result === 'DENIED') return denied();
      if (result === 'LIMIT') return response(429, { error: { code: 'ACADEMIC_LIMIT', message: 'Se alcanzó el límite de consultas. Puedes escribir los datos manualmente.' } });
      return response(200, { data: result });
    } catch {
      return response(503, { error: { code: 'ACADEMIC_UNAVAILABLE', message: 'La consulta no está disponible. Puedes escribir los datos manualmente.' } });
    }
  };
}
