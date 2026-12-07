import { randomUUID } from 'node:crypto';
import { SYNTHETIC_DNI_PATTERN, type IdentityResultDto } from '@sia/contracts';
import type { IdentityProvider } from '../domain/ports.js';

interface Invitation { id: string; documentNumber: string }
export interface PreviewInvitations {
  issue(invitation: Invitation): Promise<string>;
  open(ticket: string): Promise<Invitation | null>;
  claim(id: string): Promise<boolean>;
}

export type PreviewLookup = { status: 'DENIED' } | { status: 'AVAILABLE'; data: IdentityResultDto };
const validDni = (dni: string) => /^\d{8}$/.test(dni) && !SYNTHETIC_DNI_PATTERN.test(dni);

/** La autorización de una consulta se concede fuera del formulario y vale una sola vez. */
export class IdentityPreview {
  constructor(
    private readonly invitations: PreviewInvitations,
    private readonly provider: () => Promise<Pick<IdentityProvider, 'lookupDni'>>,
  ) {}

  issue(documentNumber: string, authorized: boolean): Promise<string | null> {
    if (!authorized || !validDni(documentNumber)) return Promise.resolve(null);
    return this.invitations.issue({ id: randomUUID(), documentNumber });
  }

  async lookup(ticket: string, documentNumber: string, authorized: boolean): Promise<PreviewLookup> {
    if (!authorized || !validDni(documentNumber)) return { status: 'DENIED' };
    const invitation = await this.invitations.open(ticket);
    // Consumir también el intento por DNI equivocado para evitar probar números con la misma invitación.
    if (!invitation || !(await this.invitations.claim(invitation.id)) || invitation.documentNumber !== documentNumber) {
      return { status: 'DENIED' };
    }
    const empty = {
      simulated: false, found: false, alreadyRegistered: false,
      firstNames: null, paternalSurname: null, maternalSurname: null, birthDate: null,
    };
    try {
      const result = await (await this.provider()).lookupDni(documentNumber);
      if (result.kind !== 'MATCHED') {
        return { status: 'AVAILABLE', data: { ...empty, ...(result.kind === 'UNAVAILABLE' && { unavailable: true }) } };
      }
      return { status: 'AVAILABLE', data: {
        ...empty,
        found: true,
        firstNames: result.firstNames,
        paternalSurname: result.paternalSurname,
        maternalSurname: result.maternalSurname,
        ...(result.fullName && { fullName: result.fullName }),
        ...(result.checkDigit && { checkDigit: result.checkDigit }),
      } };
    } catch {
      return { status: 'AVAILABLE', data: { ...empty, unavailable: true } };
    }
  }
}
