import { randomUUID } from 'node:crypto';
import { SYNTHETIC_DNI_PATTERN, type IdentityResultDto } from '@sia/contracts';
import type { IdentityProvider } from '../domain/ports.js';

interface Invitation { id: string; documentNumber: string }
export interface PreviewInvitations {
  issue(invitation: Invitation): Promise<string>;
  open(ticket: string): Promise<Invitation | null>;
  issueSession(invitation: Invitation): Promise<string>;
  openSession(ticket: string): Promise<Invitation | null>;
  claim(id: string): Promise<boolean>;
}

type PreviewLookup = { status: 'DENIED' } | { status: 'AVAILABLE'; data: IdentityResultDto & { session?: string } };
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
    if (!(await this.consumeInvitation(ticket, documentNumber, authorized))) return { status: 'DENIED' };
    return { status: 'AVAILABLE', data: await this.readIdentity(documentNumber) };
  }

  async startSession(ticket: string, documentNumber: string, authorized: boolean): Promise<PreviewLookup> {
    if (!(await this.consumeInvitation(ticket, documentNumber, authorized))) return { status: 'DENIED' };
    const session = await this.invitations.issueSession({ id: randomUUID(), documentNumber });
    return { status: 'AVAILABLE', data: { ...await this.readIdentity(documentNumber), session } };
  }

  async lookupInSession(ticket: string, documentNumber: string, authorized: boolean): Promise<PreviewLookup> {
    if (!authorized || !validDni(documentNumber)) return { status: 'DENIED' };
    const session = await this.invitations.openSession(ticket);
    // One additional provider call, including when the first call was unavailable.
    if (session?.documentNumber !== documentNumber || !(await this.invitations.claim(`session-${session.id}`))) {
      return { status: 'DENIED' };
    }
    return { status: 'AVAILABLE', data: await this.readIdentity(documentNumber) };
  }

  private async consumeInvitation(ticket: string, documentNumber: string, authorized: boolean): Promise<boolean> {
    if (!authorized || !validDni(documentNumber)) return false;
    const invitation = await this.invitations.open(ticket);
    // Consumir también el intento por DNI equivocado para evitar probar números con la misma invitación.
    return Boolean(invitation && (await this.invitations.claim(invitation.id)) && invitation.documentNumber === documentNumber);
  }

  private async readIdentity(documentNumber: string): Promise<IdentityResultDto> {
    return lookupPreviewIdentity(this.provider, documentNumber);
  }
}

export async function lookupPreviewIdentity(
  provider: () => Promise<Pick<IdentityProvider, 'lookupDni'>>,
  documentNumber: string,
): Promise<IdentityResultDto> {
    const empty = {
      simulated: false, found: false, alreadyRegistered: false,
      firstNames: null, paternalSurname: null, maternalSurname: null, birthDate: null,
    };
    try {
      const result = await (await provider()).lookupDni(documentNumber);
      if (result.kind !== 'MATCHED') {
        return { ...empty, ...(result.kind === 'UNAVAILABLE' && { unavailable: true }) };
      }
      return {
        ...empty,
        found: true,
        firstNames: result.firstNames,
        paternalSurname: result.paternalSurname,
        maternalSurname: result.maternalSurname,
        ...(result.fullName && { fullName: result.fullName }),
        ...(result.checkDigit && { checkDigit: result.checkDigit }),
      };
    } catch {
      return { ...empty, unavailable: true };
    }
}
