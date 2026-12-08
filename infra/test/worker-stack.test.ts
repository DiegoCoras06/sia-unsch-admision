import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { WorkerStack } from '../lib/worker-stack.js';

let artifact: string;
before(() => {
  artifact = mkdtempSync(path.join(tmpdir(), 'sia-worker-'));
  writeFileSync(path.join(artifact, 'lambda-worker.mjs'), 'export const handler = async () => ({});');
});
after(() => rmSync(artifact, { recursive: true, force: true }));

const synth = (enableProcessing = false, createIsolatedDemoQueues = false, enableDemoMaintenance = false) =>
  Template.fromStack(
    new WorkerStack(new App(), 'WorkerTest', {
      env: { account: '123456789012', region: 'us-east-2' },
      environmentName: 'demo',
      workerAssetPath: artifact,
      queueName: 'sia-unsch-events',
      deadLetterQueueName: 'sia-unsch-events-dlq',
      configParameterPrefix: '/sia-unsch/demo',
      enableProcessing,
      createIsolatedDemoQueues,
      enableDemoMaintenance,
    }),
  );

describe('WorkerStack SQS', () => {
  it('configura el envío de activación desde el Worker del piloto sin crear otro endpoint', () => {
    const template = Template.fromStack(new WorkerStack(new App(), 'PilotWorkerSes', {
      env: { account: '123456789012', region: 'us-east-2' },
      environmentName: 'pilot', workerAssetPath: artifact, queueName: 'events', deadLetterQueueName: 'events-dlq',
      documentsKeyPrefix: 'sia-unsch-piloto', enableProcessing: true, pilotSesActivation: true,
    }));
    template.resourceCountIs('AWS::Lambda::Function', 1);
    template.resourceCountIs('AWS::EC2::VPCEndpoint', 0);
    template.hasParameter('PilotSesRecipient', { NoEcho: true });
    template.hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: { PILOT_SES_RECIPIENT: { Ref: 'PilotSesRecipient' } } },
    });
    const policy = JSON.stringify(template.findResources('AWS::IAM::Policy'));
    assert.match(policy, /SiaUnsch-demo-Api-SesSandbox/);
    assert.match(policy, /aws:SourceVpce/);
    assert.doesNotMatch(policy, /ses:SendEmail/);
  });

  it('crea solo las colas exclusivas del piloto y reutiliza el endpoint existente', () => {
    const template = Template.fromStack(new WorkerStack(new App(), 'PilotWorker', {
      env: { account: '123456789012', region: 'us-east-2' },
      environmentName: 'pilot',
      workerAssetPath: artifact,
      queueName: 'sia-unsch-demo-events',
      deadLetterQueueName: 'sia-unsch-demo-events-dlq',
      documentsKeyPrefix: 'sia-unsch-piloto',
    }));
    template.resourceCountIs('AWS::EC2::VPCEndpoint', 0);
    template.hasResourceProperties('AWS::IAM::Role', { RoleName: 'SiaUnsch-pilot-WorkerRuntime' });
    template.resourceCountIs('AWS::SQS::Queue', 2);
    template.hasResourceProperties('AWS::SQS::Queue', { QueueName: 'sia-unsch-piloto-events', VisibilityTimeout: 180 });
    template.hasResourceProperties('AWS::SQS::Queue', { QueueName: 'sia-unsch-piloto-events-dlq' });
    template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      Enabled: false, FunctionResponseTypes: ['ReportBatchItemFailures'],
    });
    assert.doesNotMatch(JSON.stringify(template.toJSON()), /sia-unsch-demo-events/);
  });
  it('importa las colas existentes y nunca crea otra cola', () => {
    const template = synth();
    template.resourceCountIs('AWS::SQS::Queue', 0);
    assert.match(JSON.stringify(template.toJSON()), /sia-unsch-events/);
    assert.match(JSON.stringify(template.toJSON()), /sia-unsch-events-dlq/);
  });

  it('activa fallos parciales, concurrencia controlada y timeout compatible con visibilidad 180 s', () => {
    const template = synth();
    template.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'nodejs22.x',
      Timeout: 30,
      MemorySize: 1024,
      ReservedConcurrentExecutions: 2,
      Environment: { Variables: { EMAIL_PROVIDER: 'console', DB_MAX_CONNECTIONS: '1', FILE_STORAGE: 's3' } },
      VpcConfig: { SubnetIds: { Ref: 'LambdaSubnetIds' }, SecurityGroupIds: { Ref: 'LambdaSecurityGroupIds' } },
    });
    template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      BatchSize: 10,
      Enabled: false,
      FunctionResponseTypes: ['ReportBatchItemFailures'],
      ScalingConfig: { MaximumConcurrency: 2 },
    });
  });

  it('limita IAM a consumir la cola principal y leer el prefijo SSM', () => {
    const serialized = JSON.stringify(synth().findResources('AWS::IAM::Policy'));
    assert.match(serialized, /sqs:ReceiveMessage/);
    assert.match(serialized, /sqs:SendMessage/);
    assert.match(serialized, /ssm:GetParametersByPath/);
    assert.doesNotMatch(serialized, /sqs:\*/);
    assert.doesNotMatch(serialized, /Resource":"\*"/);
  });

  it('solo activa SQS y las dos tareas programadas con la opción de procesamiento', () => {
    const initial = synth();
    initial.resourcePropertiesCountIs('AWS::Events::Rule', { State: 'DISABLED' }, 2);
    const enabled = synth(true, true);
    enabled.hasResourceProperties('AWS::Lambda::EventSourceMapping', { Enabled: true });
    enabled.resourcePropertiesCountIs(
      'AWS::Events::Rule',
      { State: 'ENABLED', ScheduleExpression: 'rate(1 minute)' },
      2,
    );
    enabled.resourcePropertiesCountIs('AWS::Events::Rule', { State: 'DISABLED', ScheduleExpression: 'rate(1 day)' }, 2);
    for (const task of ['outbox.dispatch', 'notifications.tick']) {
      assert.match(JSON.stringify(enabled.findResources('AWS::Events::Rule')), new RegExp(task));
    }
  });

  it('rechaza habilitar la demo con las colas de otros entornos', () => {
    assert.throws(() => synth(true), /requiere colas exclusivas/);
  });

  it('activa la retención y la purga solo por una opción separada en la demo aislada', () => {
    assert.throws(() => synth(false, true, true), /requieren el procesador activo/);
    synth(true, true, true).resourcePropertiesCountIs(
      'AWS::Events::Rule',
      { State: 'ENABLED', ScheduleExpression: 'rate(1 day)' },
      2,
    );
  });

  it('aísla SQS, restringe su DLQ y usa DNS privado explícito sin alterar el DNS de la VPC', () => {
    const template = synth(false, true);
    template.resourceCountIs('AWS::SQS::Queue', 2);
    template.hasResourceProperties('AWS::SQS::Queue', {
      QueueName: 'sia-unsch-demo-events',
      SqsManagedSseEnabled: true,
      VisibilityTimeout: 180,
      RedrivePolicy: { maxReceiveCount: 5 },
    });
    template.hasResourceProperties('AWS::SQS::Queue', {
      QueueName: 'sia-unsch-demo-events-dlq',
      RedriveAllowPolicy: { redrivePermission: 'byQueue' },
    });
    template.hasResourceProperties('AWS::EC2::VPCEndpoint', { VpcEndpointType: 'Interface', PrivateDnsEnabled: false });
    template.resourcePropertiesCountIs('AWS::Events::Rule', { State: 'DISABLED' }, 4);
    template.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 7 });
    assert.doesNotMatch(JSON.stringify(template.toJSON()), /sia-unsch-events(?:-dlq)?"/);
    assert.match(JSON.stringify(template.toJSON()), /SQS_ENDPOINT_URL/);
  });
});
