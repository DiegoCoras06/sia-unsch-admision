import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';
import type { PreviewInvitations } from '../application/identity-preview.js';

const payload = z.object({ jti: z.uuid(), documentNumber: z.string().regex(/^\d{8}$/) });

export function createPreviewInvitations(
  key: () => Promise<Uint8Array>,
  origin: string,
  claim: PreviewInvitations['claim'],
): PreviewInvitations {
  const ticket = (audience: string, ttl: string) => ({
    issue: async ({ id, documentNumber }: { id: string; documentNumber: string }) => new EncryptJWT({ documentNumber })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setIssuer(origin).setAudience(audience).setJti(id).setIssuedAt().setExpirationTime(ttl)
      .encrypt(await key()),
    open: async (value: string) => {
      try {
        const decoded = await jwtDecrypt(value, await key(), {
          issuer: origin, audience, keyManagementAlgorithms: ['dir'],
          contentEncryptionAlgorithms: ['A256GCM'], requiredClaims: ['iat', 'exp', 'jti'], maxTokenAge: ttl,
        });
        const { jti, documentNumber } = payload.parse(decoded.payload);
        return { id: jti, documentNumber };
      } catch {
        return null;
      }
    },
  });
  const invitation = ticket('sia-dni-preview', '5m');
  const session = ticket('sia-dni-session', '10m');
  return { claim, ...invitation, issueSession: session.issue, openSession: session.open };
}
