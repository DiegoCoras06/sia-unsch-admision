import { SYNTHETIC_DNI_PATTERN } from '@sia/contracts';
import { forbidden } from '../http/errors.js';

export type PilotAccess = (documentType: string, documentNumber: string, session: string | undefined) => Promise<void>;

export function requirePilotHolder(check: (session: string, dni: string) => Promise<boolean>): PilotAccess {
  return async (type, dni, session) => {
    if (type !== 'DNI' || !/^\d{8}$/.test(dni) || SYNTHETIC_DNI_PATTERN.test(dni) ||
        !session || !/^[A-Za-z0-9._-]{32,1000}$/.test(session) || !(await check(session, dni))) {
      throw forbidden('Activa una sesión académica válida para tu propio DNI.');
    }
  };
}
