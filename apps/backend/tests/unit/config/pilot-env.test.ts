import { describe, expect, it } from '@jest/globals';
import { loadEnv } from '../../../src/shared/config/env.js';

const pilot = {
  APP_ENV: 'pilot',
  DATABASE_URL: 'postgresql://sia_pilot_lambda:fixture@admision-unsch-db.example.us-east-2.rds.amazonaws.com/sia_unsch_piloto',
  JWT_SECRET: 'fixture-secret-that-is-at-least-32-characters',
  HMAC_SECRET: 'fixture-secret-that-is-at-least-32-characters',
  IDENTITY_TOKEN_SECRET: 'fixture-secret-that-is-at-least-32-characters',
  FRONTEND_ORIGIN: 'https://pilot.example.invalid',
  DB_SSL_CA: '/certs/rds.pem',
  FILE_STORAGE: 's3',
  S3_BUCKET: 'private-documents-example',
  S3_KEY_PREFIX: 'sia-unsch-piloto',
  EMAIL_PROVIDER: 'console',
  PILOT_IDENTITY_ENDPOINT: 'https://vpce-abc.lambda.us-east-2.vpce.amazonaws.com',
  SQS_QUEUE_URL: 'https://sqs.us-east-2.amazonaws.com/123456789012/sia-unsch-piloto-events',
  SQS_ENDPOINT_URL: 'https://vpce-abc-def.sqs.us-east-2.vpce.amazonaws.com',
  OUTBOX_DISPATCH_MODE: 'worker',
};

describe('Configuración aislada del piloto', () => {
  it('establece HTTPS para las cookies y limita el pool de PostgreSQL', () => {
    expect(loadEnv(pilot)).toMatchObject({ APP_ENV: 'pilot', cookieSecure: true, dbMaxConnections: 1 });
  });

  it.each([
    ['APP_ENV', 'demo', /DATABASE_URL/],
    ['DATABASE_URL', pilot.DATABASE_URL.replace('sia_unsch_piloto', 'sia_unsch_demo'), /DATABASE_URL/],
    ['DB_MAX_CONNECTIONS', '5', /DB_SSL_CA/],
    ['DB_SSL_CA', '', /DB_SSL_CA/],
    ['S3_KEY_PREFIX', 'sia-unsch-demo', /S3_KEY_PREFIX/],
    ['SQS_QUEUE_URL', pilot.SQS_QUEUE_URL.replace('piloto', 'demo'), /SQS_QUEUE_URL/],
    ['PILOT_IDENTITY_ENDPOINT', '', /PILOT_IDENTITY_ENDPOINT/],
    ['APIPERU_TOKEN', 'fixture-key-never-sent', /PILOT_IDENTITY_ENDPOINT/],
    ['PAYMENTS_PROVIDER', 'culqi', /PAYMENTS_PROVIDER/],
    ['OPENROUTER_API_KEY', 'fixture-key-never-sent', /OPENROUTER_API_KEY/],
  ])('rechaza una configuración insegura para %s', (key, value, error) => {
    expect(() => loadEnv({ ...pilot, [key]: value })).toThrow(error);
  });
});
