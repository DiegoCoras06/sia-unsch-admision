import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, it } from 'node:test';
import { App, PermissionsBoundary } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { ApiStack } from '../lib/api-stack.js';

let artifact: string;
before(() => {
  artifact = mkdtempSync(path.join(tmpdir(), 'sia-api-'));
  writeFileSync(path.join(artifact, 'lambda-api.mjs'), 'export const handler = async () => ({});');
  writeFileSync(path.join(artifact, 'lambda-identity.mjs'), 'export const handler = async () => ({});');
  writeFileSync(path.join(artifact, 'lambda-culqi.mjs'), 'export const handler = async () => ({});');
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

it('habilita la vista previa solamente al configurarla, en la misma HTTP API y fuera de la VPC', () => {
  const secretArn = 'arn:aws:secretsmanager:us-east-2:123456789012:secret:sia-unsch/demo/apiperu-preview-ABCDEF';
  const template = Template.fromStack(new ApiStack(new App(), 'ApiPreview', {
    env: { account: '123456789012', region: 'us-east-2' }, environmentName: 'demo', apiAssetPath: artifact,
    configureEnvironmentInLambda: true, publicAccess: true,
    identityPreview: { assetPath: artifact, secretArn, documentsBucket: 'documentos-demo-test' },
  }));
  template.resourceCountIs('AWS::ApiGatewayV2::Api', 1);
  template.resourceCountIs('AWS::S3::Bucket', 0);
  template.resourceCountIs('AWS::EC2::NatGateway', 0);
  template.resourceCountIs('AWS::SecretsManager::Secret', 0);
  template.hasParameter('IdentityPreviewOrigin', { Type: 'String', Default: Match.absent() });
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'POST /api/v1/identity/preview' });
  template.hasResourceProperties('AWS::Lambda::Function', {
    Handler: 'lambda-api.handler', Environment: { Variables: { FRONTEND_ORIGIN: { Ref: 'FrontendOrigin' } } },
  });
  template.hasResourceProperties('AWS::Lambda::Function', {
    FunctionName: 'SiaUnsch-demo-Api-IdentityPreview', Handler: 'lambda-identity.handler', VpcConfig: Match.absent(),
    ReservedConcurrentExecutions: 1,
    Environment: { Variables: { IDENTITY_PREVIEW_ORIGIN: { Ref: 'IdentityPreviewOrigin' }, IDENTITY_PREVIEW_SECRET_ARN: secretArn } },
  });
  const policies = JSON.stringify(template.findResources('AWS::IAM::Policy'));
  assert.match(policies, /secretsmanager:GetSecretValue/);
  assert.match(policies, /sia-unsch-demo\/identity-tickets\/\*/);
  assert.match(policies, /s3:if-none-match/);
  const window = Match.objectLike({
    'Fn::Join': Match.arrayWith([Match.arrayWith([
      ':s3:::documentos-demo-test/sia-unsch-demo/identity-tickets/academic-window.json',
    ])]),
  });
  template.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: { Statement: Match.arrayWith([
      Match.objectLike({ Action: 's3:GetObject', Resource: window }),
      Match.objectLike({ Action: 's3:PutObject', Resource: window, Condition: { Null: { 's3:if-match': 'false' } } }),
    ]) },
  });
});

it('configura Culqi en un endpoint privado de una zona y preserva la Lambda principal', () => {
  const secretArn = 'arn:aws:secretsmanager:us-east-2:123456789012:secret:sia-unsch/demo/culqi-sandbox-ABCDEF';
  const base = { env: { account: '123456789012', region: 'us-east-2' }, environmentName: 'demo', apiAssetPath: artifact,
    configureEnvironmentInLambda: true, publicAccess: true };
  const standard = Template.fromStack(new ApiStack(new App(), 'ApiNoCulqi', base));
  const prepared = Template.fromStack(new ApiStack(new App(), 'ApiCulqi', { ...base, culqiSandbox: {
    assetPath: artifact, secretArn, vpcId: 'vpc-0123456789abcdef0', subnetId: 'subnet-0123456789abcdef0', apiSecurityGroupId: 'sg-0123456789abcdef0',
  } }));
  const api = (template: Template) => Object.values(template.findResources('AWS::Lambda::Function', { Properties: { Handler: 'lambda-api.handler' } })).map((resource) => resource.Properties);
  assert.deepEqual(api(prepared), api(standard));
  standard.resourceCountIs('AWS::EC2::VPCEndpoint', 0);
  prepared.resourceCountIs('AWS::EC2::VPCEndpoint', 1);
  prepared.resourceCountIs('AWS::ApiGatewayV2::Route', 1);
  prepared.resourceCountIs('AWS::EC2::NatGateway', 0);
  prepared.hasResourceProperties('AWS::EC2::VPCEndpoint', {
    ServiceName: 'com.amazonaws.us-east-2.lambda', SubnetIds: ['subnet-0123456789abcdef0'], PrivateDnsEnabled: false,
    PolicyDocument: { Statement: [{ Action: 'lambda:InvokeFunction', Condition: { ArnEquals: { 'aws:PrincipalArn': Match.anyValue() } } }] },
  });
  prepared.hasResourceProperties('AWS::Lambda::Function', {
    Handler: 'lambda-culqi.handler', VpcConfig: Match.absent(), Environment: { Variables: { CULQI_SANDBOX_SECRET_ARN: secretArn } },
  });
});

it('prepara la API del piloto con secretos dedicados y reutiliza las funciones existentes', () => {
  const template = Template.fromStack(new ApiStack(new App(), 'PilotApi', {
    env: { account: '123456789012', region: 'us-east-2' },
    environmentName: 'pilot', apiAssetPath: artifact, documentsKeyPrefix: 'sia-unsch-piloto',
    publicAccess: true, pilotCulqiSandbox: true,
  }));
  template.resourceCountIs('AWS::Lambda::Function', 1);
  template.resourceCountIs('AWS::EC2::VPCEndpoint', 0);
  template.resourceCountIs('AWS::RDS::DBInstance', 0);
  template.resourceCountIs('AWS::SecretsManager::Secret', 0);
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'POST /api/v1/identity/preview' });
  template.hasResourceProperties('AWS::IAM::Role', { RoleName: 'SiaUnsch-pilot-ApiRuntime' });
  template.hasResourceProperties('AWS::Lambda::Function', {
    ReservedConcurrentExecutions: 3,
    Environment: { Variables: { APP_ENV: 'pilot', S3_KEY_PREFIX: 'sia-unsch-piloto', PAYMENTS_PROVIDER: 'culqi-sandbox' } },
  });
  const config = JSON.stringify(template.toJSON());
  assert.match(config, /resolve:secretsmanager/);
  assert.match(config, /SiaUnsch-demo-Api-IdentityPreview/);
  assert.match(config, /aws:SourceVpce/);
  assert.doesNotMatch(config, /sia-unsch-demo-events/);
});

it('habilita el acceso temporal del piloto con dominio propio y escritura condicional en su prefijo privado', () => {
  const template = Template.fromStack(new ApiStack(new App(), 'IdentityForPilot', {
    env: { account: '123456789012', region: 'us-east-2' },
    environmentName: 'demo', apiAssetPath: artifact, publicAccess: true,
    permissionsBoundary: PermissionsBoundary.fromName('SIAUNSCHRuntimeBoundary'),
    identityPreview: {
      assetPath: artifact,
      secretArn: 'arn:aws:secretsmanager:us-east-2:123456789012:secret:sia-unsch/demo/apiperu-preview-ABCDEF',
      documentsBucket: 'documentos-demo-test',
      pilotOrigin: 'https://admision-piloto.example.org',
      pilotAcademic: true,
    },
  }));
  template.hasResourceProperties('AWS::Lambda::Function', {
    FunctionName: 'SiaUnsch-demo-Api-IdentityPreview',
    Environment: { Variables: { IDENTITY_PILOT_ACCESS_MODE: 'academic', IDENTITY_PILOT_ORIGIN: 'https://admision-piloto.example.org' } },
  });
  const roles = Object.values(template.findResources('AWS::IAM::Role'));
  assert.equal(roles.length, 2);
  for (const { Properties } of roles) {
    const expected = Properties.RoleName === 'SiaUnsch-demo-Api-IdentityPreviewRole'
      ? /:policy\/SIAUNSCHIdentityPreviewBoundary"/ : /:policy\/SIAUNSCHRuntimeBoundary"/;
    assert.match(JSON.stringify(Properties.PermissionsBoundary), expected);
  }
  const policies = JSON.stringify(template.findResources('AWS::IAM::Policy'));
  assert.match(policies, /sia-unsch-piloto\/identity-access\/academic-window\.json/);
  assert.match(policies, /sia-unsch-demo\/identity-tickets\/academic-window\.json/);
  assert.match(policies, /s3:if-match/);
  assert.match(policies, /s3:if-none-match/);
});

it('reutiliza el endpoint de Culqi para SES y OpenRouter con permisos independientes', () => {
  const workerRole = 'arn:aws:iam::123456789012:role/SiaUnsch-demo-Worker-EventsWorkerServiceRole1234';
  const openRouterSecret = 'arn:aws:secretsmanager:us-east-2:123456789012:secret:sia-unsch/demo/openrouter-ABCDEF';
  const template = Template.fromStack(new ApiStack(new App(), 'ApiSharedEndpoint', {
    env: { account: '123456789012', region: 'us-east-2' }, environmentName: 'demo', apiAssetPath: artifact,
    configureEnvironmentInLambda: true, publicAccess: true,
    culqiSandbox: { assetPath: artifact, secretArn: 'arn:aws:secretsmanager:us-east-2:123456789012:secret:sia-unsch/demo/culqi-sandbox-ABCDEF',
      vpcId: 'vpc-0123456789abcdef0', subnetId: 'subnet-0123456789abcdef0', apiSecurityGroupId: 'sg-0123456789abcdef0' },
    sesSandbox: { assetPath: artifact, workerRoleArn: workerRole },
    openRouterDemo: { assetPath: artifact, secretArn: openRouterSecret },
  }));
  template.hasParameter('SesSandboxSender', { NoEcho: true, Default: Match.absent() });
  template.resourceCountIs('AWS::EC2::VPCEndpoint', 1);
  template.resourceCountIs('AWS::ApiGatewayV2::Route', 1);
  template.resourceCountIs('AWS::SecretsManager::Secret', 0);
  template.hasResourceProperties('AWS::EC2::VPCEndpoint', {
    PolicyDocument: { Statement: [
      { Action: 'lambda:InvokeFunction', Condition: { ArnEquals: { 'aws:PrincipalArn': Match.anyValue() } } },
      { Action: 'lambda:InvokeFunction', Condition: { ArnEquals: { 'aws:PrincipalArn': workerRole } } },
      { Action: 'lambda:InvokeFunction', Condition: { ArnEquals: { 'aws:PrincipalArn': Match.anyValue() } } },
    ] },
  });
  template.hasResourceProperties('AWS::Lambda::Function', {
    Handler: 'lambda-ses-sandbox.handler', VpcConfig: Match.absent(),
    Environment: { Variables: { SES_SANDBOX_FROM: { Ref: 'SesSandboxSender' } } },
  });
  const policies = JSON.stringify(template.findResources('AWS::IAM::Policy'));
  assert.match(policies, /ses:SendEmail/);
  assert.match(policies, /success@simulator\.amazonses\.com/);
  template.hasResourceProperties('AWS::Lambda::Function', {
    Handler: 'lambda-openrouter-demo.handler', VpcConfig: Match.absent(), ReservedConcurrentExecutions: 1,
    Environment: { Variables: { OPENROUTER_DEMO_SECRET_ARN: openRouterSecret } },
  });
  assert.ok(policies.includes(openRouterSecret));
  template.hasResource('AWS::Logs::LogGroup', {
    DeletionPolicy: 'RetainExceptOnCreate',
    Properties: { LogGroupName: 'SiaUnsch-demo-Api-OpenRouterLogs', RetentionInDays: 7 },
  });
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
