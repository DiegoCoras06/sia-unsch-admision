import { randomUUID } from 'node:crypto';
import { SYNTHETIC_DNI_PATTERN, type IdentityResultDto } from '@sia/contracts';

export interface AcademicWindow {
  id: string;
  endsAt: number;
  remaining: number;
}

export interface AcademicWindowStore {
  read(): Promise<{ window: AcademicWindow; version: string }>;
  write(window: AcademicWindow, version?: string): Promise<boolean>;
  claim(id: string): Promise<boolean>;
}

export interface AcademicCredential {
  id: string;
  windowId: string;
  documentHash: string;
  endsAt: number;
}

export interface AcademicCredentials {
  digest(dni: string): Promise<string>;
  seal(kind: 'access' | 'session', credential: AcademicCredential): Promise<string>;
  open(kind: 'access' | 'session', token: string): Promise<AcademicCredential | null>;
}

/** Scope real queries to a verified holder and one shared, time-bounded budget. */
export class AcademicIdentity {
  constructor(
    private readonly store: AcademicWindowStore,
    private readonly credentials: AcademicCredentials,
    private readonly identify: (dni: string) => Promise<IdentityResultDto>,
    private readonly now = Date.now,
  ) {}

  async openWindow(remaining: number, minutes: number): Promise<boolean> {
    const window = { id: randomUUID(), remaining, endsAt: this.now() + minutes * 60_000 };
    if (await this.store.write(window)) return true;
    const current = await this.store.read();
    return current.window.endsAt <= this.now() && this.store.write(window, current.version);
  }

  async closeWindow(): Promise<boolean> {
    const current = await this.store.read();
    return this.store.write({ ...current.window, endsAt: this.now() }, current.version);
  }

  async issue(dni: string, options?: { allowWithoutQuota: boolean }): Promise<string | null> {
    if (!/^\d{8}$/.test(dni) || SYNTHETIC_DNI_PATTERN.test(dni)) return null;
    const { window } = await this.store.read();
    if (window.endsAt <= this.now() || (window.remaining === 0 && !options?.allowWithoutQuota)) return null;
    return this.credentials.seal('access', {
      id: randomUUID(), windowId: window.id, endsAt: window.endsAt,
      documentHash: await this.credentials.digest(dni),
    });
  }

  async redeem(code: string): Promise<string | null> {
    const access = await this.authorized('access', code);
    if (!access || !(await this.store.claim(`academic-access-${access.id}`))) return null;
    return this.credentials.seal('session', access);
  }

  async sessionIsActive(token: string | undefined): Promise<boolean> {
    return Boolean(token && (await this.authorized('session', token)));
  }

  async sessionAuthorizes(token: string, dni: string): Promise<boolean> {
    if (!/^\d{8}$/.test(dni) || SYNTHETIC_DNI_PATTERN.test(dni)) return false;
    const session = await this.authorized('session', token);
    return Boolean(session && session.documentHash === (await this.credentials.digest(dni)));
  }

  async lookup(token: string | undefined, dni: string): Promise<'DENIED' | 'LIMIT' | IdentityResultDto> {
    const session = token && (await this.authorized('session', token));
    if (!session || session.documentHash !== (await this.credentials.digest(dni))) return 'DENIED';
    const prefix = `academic-query-${session.id}`;
    if (!(await this.store.claim(`${prefix}-1`)) && !(await this.store.claim(`${prefix}-2`))) return 'LIMIT';

    for (let attempt = 0; attempt < 3; attempt++) {
      const { window, version } = await this.store.read();
      if (window.id !== session.windowId || window.endsAt <= this.now()) return 'DENIED';
      if (window.remaining === 0) return 'LIMIT';
      if (await this.store.write({ ...window, remaining: window.remaining - 1 }, version)) return this.identify(dni);
    }
    throw new Error('No se pudo reservar una consulta.');
  }

  private async authorized(kind: 'access' | 'session', token: string): Promise<AcademicCredential | null> {
    const proof = await this.credentials.open(kind, token);
    if (!proof || proof.endsAt <= this.now()) return null;
    const { window } = await this.store.read();
    return window.id === proof.windowId && window.endsAt > this.now() ? proof : null;
  }
}
