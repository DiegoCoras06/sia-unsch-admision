#!/usr/bin/env node
import { existsSync } from 'node:fs';
import path from 'node:path';
import { App, PermissionsBoundary } from 'aws-cdk-lib';
import { ApiStack } from '../lib/api-stack.js';
import { WebStack } from '../lib/web-stack.js';
import { WorkerStack } from '../lib/worker-stack.js';

const app = new App();
const environmentName = String(app.node.tryGetContext('environment') ?? 'demo');
const region = String(app.node.tryGetContext('region') ?? process.env['CDK_DEFAULT_REGION'] ?? 'us-east-2');
const frontendAssetPath = path.resolve(import.meta.dirname, '../../apps/frontend/dist/frontend/browser');
const workerAssetPath = path.resolve(import.meta.dirname, '../../apps/backend/dist/worker');
const apiAssetPath = path.resolve(import.meta.dirname, '../../apps/backend/dist/api');

if (!['dev', 'demo', 'pilot'].includes(environmentName)) {
  throw new Error('El contexto environment debe ser dev, demo o pilot (ADR-009).');
}
const pilot = environmentName === 'pilot';
if (pilot && region !== 'us-east-2') throw new Error('El piloto reutiliza la infraestructura existente en us-east-2.');
if (!existsSync(path.join(frontendAssetPath, 'index.html'))) {
  throw new Error('Falta el build Angular. Ejecuta npm run build -w @sia/frontend antes de sintetizar CDK.');
}
if (
  !existsSync(path.join(workerAssetPath, 'lambda-worker.mjs')) ||
  !existsSync(path.join(apiAssetPath, 'lambda-api.mjs'))
) {
  throw new Error('Faltan los paquetes Lambda. Ejecuta npm run build -w @sia/backend antes de sintetizar CDK.');
}

const domainName = app.node.tryGetContext('domainName') as string | undefined;
const certificateArn = app.node.tryGetContext('certificateArn') as string | undefined;
const apiOriginDomainName = app.node.tryGetContext('apiOriginDomainName') as string | undefined;
const apiOriginPath = app.node.tryGetContext('apiOriginPath') as string | undefined;
const env = {
  ...(process.env['CDK_DEFAULT_ACCOUNT'] ? { account: process.env['CDK_DEFAULT_ACCOUNT'] } : {}),
  region,
};
const boundaryName = app.node.tryGetContext('runtimeBoundaryName') as string | undefined;
const stackConfig = {
  env,
  ...(boundaryName ? { permissionsBoundary: PermissionsBoundary.fromName(boundaryName) } : {}),
};
const configSource = String(app.node.tryGetContext('configSource') ?? (pilot ? 'environment' : 'ssm'));
if (configSource !== 'ssm' && configSource !== 'environment' && configSource !== 'lambda') {
  throw new Error('El contexto configSource debe ser ssm, environment o lambda.');
}
const runtime = {
  environmentName,
  configureEnvironmentInLambda: configSource === 'lambda',
  ...(configSource === 'lambda' && environmentName === 'demo' && { documentsKeyPrefix: 'sia-unsch-demo' }),
  ...(pilot && { documentsKeyPrefix: 'sia-unsch-piloto' }),
  ...(configSource === 'ssm' && {
    configParameterPrefix: String(app.node.tryGetContext('configParameterPrefix') ?? `/sia-unsch/${environmentName}`),
    kmsKeyArn: app.node.tryGetContext('configKmsKeyArn') as string | undefined,
  }),
};
const createIsolatedDemoQueues = String(app.node.tryGetContext('createIsolatedDemoQueues')) === 'true';
const enableWorkerProcessing = String(app.node.tryGetContext('enableWorkerProcessing')) === 'true';
const identityAssetPath = path.resolve(import.meta.dirname, '../../apps/backend/dist/identity');
const identityPreview = String(app.node.tryGetContext('enableIdentityPreview')) === 'true';
if (identityPreview && !existsSync(path.join(identityAssetPath, 'lambda-identity.mjs'))) {
  throw new Error('Falta el paquete Lambda de identidad. Ejecuta npm run build -w @sia/backend.');
}
const culqiAssetPath = path.resolve(import.meta.dirname, '../../apps/backend/dist/culqi');
const culqiSandbox = String(app.node.tryGetContext('enableCulqiSandbox')) === 'true';
const sesSandbox = String(app.node.tryGetContext('enableSesSandbox')) === 'true';
const pilotSesActivation = String(app.node.tryGetContext('enablePilotSesActivation')) === 'true';
const sesAssetPath = path.resolve(import.meta.dirname, '../../apps/backend/dist/ses-sandbox');
const openRouterDemo = String(app.node.tryGetContext('enableOpenRouterDemo')) === 'true';
const openRouterAssetPath = path.resolve(import.meta.dirname, '../../apps/backend/dist/openrouter-demo');
if (openRouterDemo && !existsSync(path.join(openRouterAssetPath, 'lambda-openrouter-demo.mjs'))) {
  throw new Error('Falta el paquete Lambda de OpenRouter. Ejecuta npm run build -w @sia/backend.');
}
if (sesSandbox && !existsSync(path.join(sesAssetPath, 'lambda-ses-sandbox.mjs'))) {
  throw new Error('Falta el paquete Lambda de SES sandbox. Ejecuta npm run build -w @sia/backend.');
}
if (culqiSandbox && !existsSync(path.join(culqiAssetPath, 'lambda-culqi.mjs'))) {
  throw new Error('Falta el paquete Lambda de Culqi. Ejecuta npm run build -w @sia/backend.');
}

new ApiStack(app, `SiaUnsch-${environmentName}-Api`, {
  ...stackConfig,
  ...runtime,
  apiAssetPath,
  publicAccess: pilot || String(app.node.tryGetContext('enablePublicApi')) === 'true',
  demoWorkerEnabled: createIsolatedDemoQueues && enableWorkerProcessing,
  pilotCulqiSandbox: pilot && String(app.node.tryGetContext('enablePilotCulqiSandbox')) === 'true',
  ...(identityPreview && { identityPreview: {
    assetPath: identityAssetPath,
    secretArn: String(app.node.tryGetContext('identityPreviewSecretArn') ?? ''),
    documentsBucket: String(app.node.tryGetContext('identityPreviewBucket') ?? ''),
    ...(app.node.tryGetContext('identityPilotOrigin') && { pilotOrigin: String(app.node.tryGetContext('identityPilotOrigin')) }),
    ...(app.node.tryGetContext('identityPilotOidcConfig') && { pilotOidcConfig: String(app.node.tryGetContext('identityPilotOidcConfig')) }),
    ...(String(app.node.tryGetContext('identityPilotAcademic')) === 'true' && { pilotAcademic: true }),
  } }),
  ...(culqiSandbox && { culqiSandbox: {
    assetPath: culqiAssetPath,
    secretArn: String(app.node.tryGetContext('culqiSandboxSecretArn') ?? ''),
    vpcId: String(app.node.tryGetContext('culqiVpcId') ?? ''),
    subnetId: String(app.node.tryGetContext('culqiEndpointSubnetId') ?? ''),
    apiSecurityGroupId: String(app.node.tryGetContext('culqiApiSecurityGroupId') ?? ''),
  } }),
  ...(sesSandbox && { sesSandbox: { assetPath: sesAssetPath, workerRoleArn: String(app.node.tryGetContext('sesWorkerRoleArn') ?? ''), pilotActivation: pilotSesActivation } }),
  ...(openRouterDemo && { openRouterDemo: {
    assetPath: openRouterAssetPath, secretArn: String(app.node.tryGetContext('openRouterDemoSecretArn') ?? ''),
  } }),
});

new WebStack(app, `SiaUnsch-${environmentName}-Web`, {
  ...stackConfig,
  description: 'Portal Angular privado en S3, distribuido por CloudFront con API Gateway como segundo origen.',
  environmentName,
  frontendAssetPath,
  ...(apiOriginDomainName ? { apiOriginDomainName } : {}),
  ...(apiOriginPath ? { apiOriginPath } : {}),
  ...(domainName ? { domainName } : {}),
  ...(certificateArn ? { certificateArn } : {}),
});

new WorkerStack(app, `SiaUnsch-${environmentName}-Worker`, {
  ...stackConfig,
  ...runtime,
  description: 'Procesador Lambda de tareas y eventos de SIA-UNSCH.',
  workerAssetPath,
  queueName: String(app.node.tryGetContext('eventsQueueName') ?? 'sia-unsch-events'),
  deadLetterQueueName: String(app.node.tryGetContext('eventsDlqName') ?? 'sia-unsch-events-dlq'),
  createIsolatedDemoQueues,
  enableProcessing: enableWorkerProcessing,
  enableDemoMaintenance: String(app.node.tryGetContext('enableDemoMaintenance')) === 'true',
  pilotSesActivation: pilot && pilotSesActivation,
  ...(sesSandbox && { sesSandboxEndpointId: String(app.node.tryGetContext('sesSandboxEndpointId') ?? '') }),
});
