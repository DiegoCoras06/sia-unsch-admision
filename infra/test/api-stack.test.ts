import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, it } from 'node:test';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { ApiStack } from '../lib/api-stack.js';

let artifact: string;
before(() => {
  artifact = mkdtempSync(path.join(tmpdir(), 'sia-api-'));
  writeFileSync(path.join(artifact, 'lambda-api.mjs'), 'export const handler = async () => ({});');
  writeFileSync(path.join(artifact, 'lambda-identity.mjs'), 'export const handler = async () => ({});');
});
after(() => rmSync(artifact, { recursive: true, force: true }));

it('expone Express por HTTP API y se conecta a los recursos existentes', () => {
  const template = Template.fromStack(
    new ApiStack(new App(), 'ApiTest', {
      env: { account: '123456789012', region: 'us-east-2' },
      environmentName: 'demo',
      apiAssetPath: artifact,
      configParameterPrefix: '/sia-unsch/demo',
    }),
  );
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
    RouteKey: 'ANY /api/{proxy+}',
    AuthorizationType: 'AWS_IAM',
  });
  template.hasResourceProperties('AWS::ApiGatewayV2::Integration', {
    IntegrationType: 'AWS_PROXY',
    PayloadFormatVersion: '2.0',
  });
  template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
    StageName: '$default',
    DefaultRouteSettings: { ThrottlingRateLimit: 10, ThrottlingBurstLimit: 20 },
  });
  template.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 7 });
  template.resourceCountIs('AWS::Lambda::Function', 1);
  template.hasResourceProperties('AWS::Lambda::Function', {
    Handler: 'lambda-api.handler',
    Runtime: 'nodejs22.x',
    Architectures: ['arm64'],
    MemorySize: 1024,
    Timeout: 28,
    ReservedConcurrentExecutions: 5,
    VpcConfig: { SubnetIds: { Ref: 'LambdaSubnetIds' }, SecurityGroupIds: { Ref: 'LambdaSecurityGroupIds' } },
    Environment: {
      Variables: {
        CONFIG_PARAMETER_PREFIX: '/sia-unsch/demo',
        DB_MAX_CONNECTIONS: '1',
        FILE_STORAGE: 's3',
        S3_BUCKET: { Ref: 'DocumentsBucketName' },
      },
    },
  });
  for (const resource of ['AWS::EC2::VPC', 'AWS::RDS::DBInstance', 'AWS::S3::Bucket', 'AWS::SQS::Queue']) {
    template.resourceCountIs(resource, 0);
  }
  const policies = JSON.stringify(template.findResources('AWS::IAM::Policy'));
  assert.match(policies, /ssm:GetParametersByPath/);
  assert.match(policies, /parameter\/sia-unsch\/demo\/\*/);
  assert.doesNotMatch(policies, /sqs:/);
});

it('activa explícitamente un Lambda aislado que solo puede leer un secreto y usar la ruta IAM interna', () => {
  const secret = 'arn:aws:secretsmanager:us-east-2:123456789012:secret:sia-unsch/identity/apiperu-Jx682q';
  const template = Template.fromStack(
    new ApiStack(new App(), 'ApiIdentity', {
      env: { account: '123456789012', region: 'us-east-2' },
      environmentName: 'demo',
      apiAssetPath: artifact,
      publicAccess: true,
      publicIdentity: {
        assetPath: artifact,
        secretArn: secret,
        settings: {
          issuer: 'https://identity.example.invalid',
          authorizeUrl: 'https://identity.example.invalid/authorize',
          tokenUrl: 'https://identity.example.invalid/token',
          jwksUrl: 'https://identity.example.invalid/jwks',
          clientId: 'sia-pruebas',
          dniClaim: 'verified_dni',
          requiredAcr: 'verified-dni',
          captchaSiteKey: 'public-test-key',
        },
      },
    }),
  );
  template.hasResourceProperties('AWS::Lambda::Function', {
    FunctionName: 'SiaUnsch-demo-IdentityLookup',
    Handler: 'lambda-identity.handler',
    VpcConfig: Match.absent(),
    ReservedConcurrentExecutions: 1,
    Environment: { Variables: { IDENTITY_PUBLIC_ENABLED: 'true', IDENTITY_SECRET_ARN: secret } },
  });
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
    RouteKey: 'POST /api/v1/internal/identity/quota',
    AuthorizationType: 'AWS_IAM',
  });
  template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
    RouteSettings: {
      'POST /api/v1/identity/verification': { ThrottlingRateLimit: 1, ThrottlingBurstLimit: 2 },
    },
  });
  const policies = JSON.stringify(template.findResources('AWS::IAM::Policy'));
  assert.match(policies, /secretsmanager:GetSecretValue/);
  assert.ok(policies.includes(secret));
  assert.match(policies, /\$default\/POST\/api\/v1\/internal\/identity\/quota/);
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
    RouteKey: 'GET /api/v1/identity/verification/callback',
  });
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'POST /api/v1/identity/verification/result' });
  template.resourceCountIs('AWS::SecretsManager::Secret', 0);
  template.resourceCountIs('AWS::EC2::NatGateway', 0);
});

it('configura los secretos de la demo en Lambda mediante parámetros enmascarados y sin permisos SSM', () => {
  const template = Template.fromStack(
    new ApiStack(new App(), 'ApiDemo', {
      env: { account: '123456789012', region: 'us-east-2' },
      environmentName: 'demo',
      apiAssetPath: artifact,
    }),
  );
  const parameters = {
    DATABASE_URL: 'DatabaseUrl',
    JWT_SECRET: 'JwtSecret',
    IDENTITY_TOKEN_SECRET: 'IdentityTokenSecret',
    HMAC_SECRET: 'HmacSecret',
    STAFF_SECRET_KEY: 'StaffSecretKey',
  };
  for (const id of Object.values(parameters)) {
    template.hasParameter(id, { Type: 'String', NoEcho: true });
  }
  template.hasResourceProperties('AWS::Lambda::Function', {
    Environment: {
      Variables: {
        CONFIG_PARAMETER_PREFIX: Match.absent(),
        ...Object.fromEntries(Object.entries(parameters).map(([name, id]) => [name, { Ref: id }])),
      },
    },
  });
  assert.doesNotMatch(JSON.stringify(template.findResources('AWS::IAM::Policy')), /ssm:/);
});

it('acepta cargar secretos en Lambda sin declararlos en la plantilla de la demo', () => {
  const template = Template.fromStack(
    new ApiStack(new App(), 'ApiManualConfig', {
      env: { account: '123456789012', region: 'us-east-2' },
      environmentName: 'demo',
      apiAssetPath: artifact,
      configureEnvironmentInLambda: true,
      demoWorkerEnabled: true,
      documentsKeyPrefix: 'sia-unsch-demo',
    }),
  );
  assert.doesNotMatch(
    JSON.stringify(template.toJSON()),
    /DatabaseUrl|JwtSecret|IdentityTokenSecret|HmacSecret|StaffSecretKey/,
  );
  template.hasResourceProperties('AWS::Lambda::Function', {
    ReservedConcurrentExecutions: 3,
    Environment: {
      Variables: {
        CONFIG_PARAMETER_PREFIX: Match.absent(),
        DATABASE_URL: Match.absent(),
        OUTBOX_DISPATCH_MODE: Match.absent(),
        S3_KEY_PREFIX: 'sia-unsch-demo',
      },
    },
  });
  template.resourceCountIs('AWS::Lambda::Version', 0);
  template.resourceCountIs('AWS::Lambda::Alias', 0);
  const policies = JSON.stringify(template.findResources('AWS::IAM::Policy'));
  assert.match(policies, /\/sia-unsch-demo\/\*/);
  assert.doesNotMatch(policies, /s3:ListBucket/);
});
