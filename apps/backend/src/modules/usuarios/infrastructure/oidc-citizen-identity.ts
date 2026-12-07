import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { CitizenIdentityVerifier, IdentityChallenge } from '../application/public-dni-verification.js';

export class OidcCitizenIdentity implements CitizenIdentityVerifier {
  private readonly keys;

  constructor(
    private readonly cfg: {
      issuer: string;
      authorization: URL;
      tokens: URL;
      jwks: URL;
      clientId: string;
      secret: () => Promise<string>;
      callback: string;
      dniClaim: string;
      acr: string;
      scope: string;
    },
  ) {
    this.keys = createRemoteJWKSet(cfg.jwks, { timeoutDuration: 3500 });
  }

  authorizationUrl(challenge: IdentityChallenge): string {
    const url = new URL(this.cfg.authorization);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: this.cfg.clientId,
      redirect_uri: this.cfg.callback,
      scope: this.cfg.scope,
      state: challenge.state,
      nonce: challenge.nonce,
      code_challenge: createHash('sha256').update(challenge.verifier).digest('base64url'),
      code_challenge_method: 'S256',
      acr_values: this.cfg.acr,
      max_age: '300',
    }).toString();
    return url.toString();
  }

  async verifiedDni(code: string, challenge: IdentityChallenge): Promise<string | null> {
    const response = await fetch(this.cfg.tokens, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.cfg.callback,
        client_id: this.cfg.clientId,
        client_secret: await this.cfg.secret(),
        code_verifier: challenge.verifier,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) return null;
    const { id_token: idToken } = (await response.json()) as { id_token?: string };
    if (!idToken || idToken.length > 16_384) return null;

    const { payload } = await jwtVerify(idToken, this.keys, {
      issuer: this.cfg.issuer,
      audience: this.cfg.clientId,
      algorithms: ['RS256', 'ES256'],
      requiredClaims: ['exp', 'iat', 'sub', 'nonce', 'auth_time', 'acr'],
      maxTokenAge: '5m',
      clockTolerance: 10,
    });
    const now = Math.floor(Date.now() / 1000);
    if (
      payload.nonce !== challenge.nonce ||
      payload['acr'] !== this.cfg.acr ||
      (payload['azp'] !== undefined && payload['azp'] !== this.cfg.clientId) ||
      (Array.isArray(payload.aud) && payload.aud.length > 1 && payload['azp'] !== this.cfg.clientId) ||
      typeof payload['auth_time'] !== 'number' ||
      payload['auth_time'] < now - 310 ||
      payload['auth_time'] > now + 10
    )
      return null;
    const dni = payload[this.cfg.dniClaim];
    return typeof dni === 'string' && /^\d{8}$/.test(dni) ? dni : null;
  }
}
