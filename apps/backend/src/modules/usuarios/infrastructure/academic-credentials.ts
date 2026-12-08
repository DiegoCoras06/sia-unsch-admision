import { createHmac } from 'node:crypto';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';
import type { AcademicCredentials } from '../application/academic-identity.js';

const credential = z.object({
  id: z.uuid(), windowId: z.uuid(), documentHash: z.string().regex(/^[0-9a-f]{64}$/), endsAt: z.number().int(),
});

export function academicCredentials(key: () => Promise<Uint8Array>, origin: string): AcademicCredentials {
  const audience = (kind: 'access' | 'session') => `sia-academic-${kind}`;
  return {
    digest: async (dni) => createHmac('sha256', await key()).update(`sia-academic-dni:${dni}`).digest('hex'),
    seal: async (kind, proof) => new EncryptJWT({ ...proof })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setIssuer(origin).setAudience(audience(kind)).setExpirationTime(Math.ceil(proof.endsAt / 1000))
      .encrypt(await key()),
    open: async (kind, token) => {
      try {
        const { payload } = await jwtDecrypt(token, await key(), {
          issuer: origin, audience: audience(kind), requiredClaims: ['exp'],
          keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'],
        });
        return credential.parse(payload);
      } catch {
        return null;
      }
    },
  };
}
