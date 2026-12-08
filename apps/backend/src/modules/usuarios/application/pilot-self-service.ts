import { SYNTHETIC_DNI_PATTERN, type IdentityResultDto } from '@sia/contracts';

export interface HolderVerifier {
  start(): Promise<{ url: string; transaction: string }>;
  finish(input: { code: string; state: string; transaction: string }): Promise<{ dni: string } | null>;
}

export interface PilotHolderSessions {
  digest(dni: string): Promise<string>;
  issue(documentHash: string): Promise<string>;
  open(token: string): Promise<{ documentHash: string } | null>;
}

export class PilotSelfService {
  constructor(
    readonly verifier: HolderVerifier,
    private readonly sessions: PilotHolderSessions,
    private readonly reserve: (documentHash: string) => Promise<boolean>,
    private readonly identify: (dni: string) => Promise<IdentityResultDto>,
  ) {}

  async finish(input: { code: string; state: string; transaction: string }) {
    const holder = await this.verifier.finish(input);
    if (!holder || !/^\d{8}$/.test(holder.dni) || SYNTHETIC_DNI_PATTERN.test(holder.dni)) return null;
    return this.sessions.issue(await this.sessions.digest(holder.dni));
  }

  async sessionIsActive(token: string | undefined) {
    return Boolean(token && await this.sessions.open(token));
  }

  async sessionAuthorizes(token: string | undefined, dni: string) {
    const session = token && await this.sessions.open(token);
    return Boolean(session && session.documentHash === await this.sessions.digest(dni));
  }

  async lookup(token: string | undefined, dni: string): Promise<'DENIED' | 'LIMIT' | IdentityResultDto> {
    if (!await this.sessionAuthorizes(token, dni)) return 'DENIED';
    if (!await this.reserve(await this.sessions.digest(dni))) return 'LIMIT';
    return this.identify(dni);
  }
}
