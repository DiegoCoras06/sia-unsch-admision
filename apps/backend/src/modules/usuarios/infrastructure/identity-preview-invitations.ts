import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';
import type { PreviewInvitations } from '../application/identity-preview.js';

const payload = z.object({ jti: z.uuid(), documentNumber: z.string().regex(/^\d{8}$/) });

export function createPreviewInvitations(
  key: () => Promise<Uint8Array>,
  origin: string,
  claim: PreviewInvitations['claim'],
): PreviewInvitations {
  return {
    claim,
    issue: async ({ id, documentNumber }) => new EncryptJWT({ documentNumber })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setIssuer(origin).setAudience('sia-dni-preview').setJti(id).setIssuedAt().setExpirationTime('5m')
      .encrypt(await key()),
    open: async (ticket) => {
      try {
        const decoded = await jwtDecrypt(ticket, await key(), {
          issuer: origin, audience: 'sia-dni-preview', keyManagementAlgorithms: ['dir'],
          contentEncryptionAlgorithms: ['A256GCM'], requiredClaims: ['iat', 'exp', 'jti'], maxTokenAge: '5m',
        });
        const { jti, documentNumber } = payload.parse(decoded.payload);
        return { id: jti, documentNumber };
      } catch {
        return null;
      }
    },
  };
}
