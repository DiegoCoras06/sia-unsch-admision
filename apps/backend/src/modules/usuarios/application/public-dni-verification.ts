import { SYNTHETIC_DNI_PATTERN, type VerifiedIdentityLookupDto } from '@sia/contracts';
import type { IdentityProvider } from '../domain/ports.js';

export { SYNTHETIC_DNI_PATTERN };

export interface IdentityChallenge {
  documentNumber: string;
  state: string;
  nonce: string;
  verifier: string;
}

export interface CitizenIdentityVerifier {
  authorizationUrl(challenge: IdentityChallenge): string;
  verifiedDni(code: string, challenge: IdentityChallenge): Promise<string | null>;
}

export class PublicDniVerification {
  constructor(
    private readonly deps: {
      citizen: CitizenIdentityVerifier;
      captcha: (token: string) => Promise<boolean>;
      limit: (phase: 'start' | 'lookup', source: string) => Promise<boolean>;
      provider: () => Promise<Pick<IdentityProvider, 'lookupDni'>>;
    },
  ) {}

  async start(challenge: IdentityChallenge, token: string, source: string): Promise<string | null> {
    if (SYNTHETIC_DNI_PATTERN.test(challenge.documentNumber)) return null;
    if (!(await this.deps.captcha(token)) || !(await this.deps.limit('start', source))) return null;
    return this.deps.citizen.authorizationUrl(challenge);
  }

  async complete(
    code: string,
    challenge: IdentityChallenge,
    source: string,
  ): Promise<VerifiedIdentityLookupDto | null> {
    if (SYNTHETIC_DNI_PATTERN.test(challenge.documentNumber)) return null;
    const verifiedDni = await this.deps.citizen.verifiedDni(code, challenge);
    if (!verifiedDni || verifiedDni !== challenge.documentNumber) return null;
    const documentNumber = verifiedDni;
    if (!(await this.deps.limit('lookup', source))) return { status: 'UNAVAILABLE', documentNumber };
    try {
      const result = await (await this.deps.provider()).lookupDni(documentNumber);
      if (result.kind === 'NOT_MATCHED') return { status: 'NOT_MATCHED', documentNumber };
      if (result.kind === 'MATCHED') {
        return {
          status: 'MATCHED',
          documentNumber,
          firstNames: result.firstNames,
          paternalSurname: result.paternalSurname,
          maternalSurname: result.maternalSurname,
          ...(result.fullName && { fullName: result.fullName }),
          ...(result.checkDigit && { checkDigit: result.checkDigit }),
        };
      }
    } catch {
      // No se registran errores de terceros que puedan contener datos de la solicitud.
    }
    return { status: 'UNAVAILABLE', documentNumber };
  }
}
