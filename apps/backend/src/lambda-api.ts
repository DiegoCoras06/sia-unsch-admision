// Punto de entrada en AWS Lambda detrás de API Gateway (ADR-004, ADR-009).
import { configure } from '@codegenie/serverless-express';
import { createApplication } from './app.js';
import { loadAwsParameters } from './shared/config/aws-parameters.js';
import { loadEnv } from './shared/config/env.js';

const prefix = process.env['CONFIG_PARAMETER_PREFIX'];
const region = process.env['AWS_REGION'] ?? 'us-east-2';
const parameters = prefix ? await loadAwsParameters(prefix, region) : {};
const application = createApplication(loadEnv({ ...process.env, ...parameters }));

export const handler = configure({
  app: application.app,
  binarySettings: {
    contentTypes: ['image/*', 'application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  },
});
