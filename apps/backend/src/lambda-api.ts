// Punto de entrada en AWS Lambda detrás de API Gateway (ADR-004, ADR-009).
import { configure, getCurrentInvoke } from '@codegenie/serverless-express';
import { createApplication } from './app.js';
import { IDENTITY_QUOTA_PATH } from './modules/usuarios/index.js';
import { loadAwsParameters } from './shared/config/aws-parameters.js';
import { loadEnv } from './shared/config/env.js';

const prefix = process.env['CONFIG_PARAMETER_PREFIX'];
const region = process.env['AWS_REGION'] ?? 'us-east-2';
const parameters = prefix ? await loadAwsParameters(prefix, region) : {};
const env = loadEnv({ ...process.env, ...parameters });
const isIdentityQuotaRequest = () => {
  const event = getCurrentInvoke().event;
  const account: unknown = event?.requestContext?.accountId;
  const caller: unknown = event?.requestContext?.authorizer?.iam?.userArn;
  return (
    event?.routeKey === `POST /api/v1${IDENTITY_QUOTA_PATH}` &&
    typeof account === 'string' &&
    /^\d{12}$/.test(account) &&
    typeof caller === 'string' &&
    caller.startsWith(`arn:aws:sts::${account}:assumed-role/SiaUnsch-${env.APP_ENV}-IdentityLookupRole/`)
  );
};
export const handler = configure({
  app: createApplication(env, { isIdentityQuotaRequest }).app,
  binarySettings: {
    contentTypes: ['image/*', 'application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  },
});
