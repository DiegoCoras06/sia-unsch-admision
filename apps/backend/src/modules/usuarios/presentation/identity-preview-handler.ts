import { z } from 'zod';
import type { IdentityPreview } from '../application/identity-preview.js';

export const IDENTITY_PREVIEW_PATH = '/api/v1/identity/preview';
const dni = z.string().regex(/^\d{8}$/);
const issue = z.strictObject({ operation: z.literal('issue-invitation'), documentNumber: dni, consent: z.literal(true) });
const proof = z.string().min(32).max(1000);
const lookup = z.strictObject({ documentNumber: dni, invitation: proof, consent: z.literal(true), startSession: z.literal(true).optional() });
const sessionLookup = z.strictObject({ documentNumber: dni, session: proof, consent: z.literal(true) });
const query = z.union([lookup, sessionLookup]);
const httpEvent = z.object({
  rawPath: z.string(), headers: z.record(z.string(), z.string()).optional(), isBase64Encoded: z.boolean().optional(),
  body: z.string().max(1400).optional(), requestContext: z.object({ http: z.object({ method: z.string() }) }),
});

const respond = (statusCode: number, data: object) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private', 'Referrer-Policy': 'no-referrer' },
  body: JSON.stringify(data),
});
const denied = () => respond(403, { error: { code: 'PREVIEW_DENIED', message: 'La invitación expiró, ya se usó o no autoriza esa consulta.' } });

export function identityPreviewHandler(preview: IdentityPreview, origin: string) {
  return async (event: unknown) => {
    // El cuerpo de API Gateway es una cadena. El evento privado llega directamente mediante lambda:InvokeFunction.
    const operator = issue.safeParse(event);
    if (operator.success) {
      try {
        const invitation = await preview.issue(operator.data.documentNumber, operator.data.consent);
        return invitation ? { invitation } : { error: 'PREVIEW_DENIED' };
      } catch {
        return { error: 'PREVIEW_UNAVAILABLE' };
      }
    }
    const parsed = httpEvent.safeParse(event);
    if (!parsed.success) return denied();
    const { data } = parsed;
    if (data.rawPath !== IDENTITY_PREVIEW_PATH || data.requestContext.http.method !== 'POST' ||
      data.headers?.['origin'] !== origin || data.isBase64Encoded || !data.body) return denied();
    try {
      const input = query.safeParse(JSON.parse(data.body));
      if (!input.success) return denied();
      const request = input.data;
      const result = 'session' in request
        ? await preview.lookupInSession(request.session, request.documentNumber, request.consent)
        : request.startSession
          ? await preview.startSession(request.invitation, request.documentNumber, request.consent)
          : await preview.lookup(request.invitation, request.documentNumber, request.consent);
      return result.status === 'DENIED' ? denied() : respond(200, { data: result.data });
    } catch {
      return respond(503, { error: { code: 'PREVIEW_UNAVAILABLE', message: 'La consulta no está disponible. Puedes escribir los datos manualmente.' } });
    }
  };
}
