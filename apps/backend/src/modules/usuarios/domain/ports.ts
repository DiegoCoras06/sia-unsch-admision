export type DocumentType = 'DNI' | 'CE' | 'PASAPORTE';

export type IdentityLookupResult =
  | {
      kind: 'MATCHED';
      firstNames: string;
      paternalSurname: string;
      maternalSurname: string;
      birthDate: string;
      fullName?: string;
      checkDigit?: string;
    }
  | { kind: 'NOT_MATCHED' }
  | { kind: 'EXPIRED' }
  | { kind: 'UNAVAILABLE' };

/** Puerto del proveedor de identidad (ADR-007). */
export interface IdentityProvider {
  readonly simulated: boolean;
  readonly name: 'MOCK' | 'RENIEC';
  /** Sin `checkDigit` no se exige el dígito verificador (inscripción pública, ADR-015). */
  lookupDni(dni: string, checkDigit?: string): Promise<IdentityLookupResult>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
}
