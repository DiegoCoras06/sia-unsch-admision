import path from 'node:path';
import { ArnFormat, CfnOutput, CfnParameter, Duration, Fn, Stack, Tags, type StackProps } from 'aws-cdk-lib';
import { CfnSecurityGroup, CfnVPCEndpoint } from 'aws-cdk-lib/aws-ec2';
import { Rule, RuleTargetInput, Schedule } from 'aws-cdk-lib/aws-events';
import { LambdaFunction } from 'aws-cdk-lib/aws-events-targets';
import { PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Queue, QueueEncryption, RedrivePermission } from 'aws-cdk-lib/aws-sqs';
import type { Construct } from 'constructs';
import { connectLambda, lambdaEnvironment, pilotQueues, pilotRuntimeRoles, type LambdaRuntimeConfig } from './lambda-runtime.js';

export interface WorkerStackProps extends StackProps, LambdaRuntimeConfig {
  readonly environmentName: string;
  readonly workerAssetPath: string;
  readonly queueName: string;
  readonly deadLetterQueueName: string;
  readonly enableProcessing?: boolean;
  readonly enableDemoMaintenance?: boolean;
  readonly createIsolatedDemoQueues?: boolean;
  readonly sesSandboxEndpointId?: string;
  readonly pilotSesActivation?: boolean;
}

/** Worker SQS. Puede crear colas exclusivas de la demo sin modificar las colas importadas. */
export class WorkerStack extends Stack {
  readonly worker: Function;

  constructor(scope: Construct, id: string, props: WorkerStackProps) {
    super(scope, id, props);

    Tags.of(this).add('Project', 'sia-unsch-admision');
    Tags.of(this).add('Environment', props.environmentName);
    Tags.of(this).add('ManagedBy', 'aws-cdk');

    const isolated = props.createIsolatedDemoQueues ?? false;
    const pilot = props.environmentName === 'pilot';
    const dedicated = isolated || pilot;
    if (isolated && props.environmentName !== 'demo') throw new Error('Las colas aisladas son exclusivas de la demo.');
    if (props.environmentName === 'demo' && props.enableProcessing && !isolated)
      throw new Error('La demo requiere colas exclusivas antes de activar el procesamiento.');
    if (props.enableDemoMaintenance && (!isolated || !props.enableProcessing))
      throw new Error('Las tareas de mantenimiento requieren el procesador activo en la demo aislada.');
    if (props.pilotSesActivation && (!pilot || !props.enableProcessing))
      throw new Error('La activación SES requiere el Worker activo del piloto.');

    const queueName = pilot ? pilotQueues.main : isolated ? 'sia-unsch-demo-events' : props.queueName;
    const dlqName = pilot ? pilotQueues.deadLetter : isolated ? 'sia-unsch-demo-events-dlq' : props.deadLetterQueueName;
    const queueArn = this.formatArn({ service: 'sqs', resource: queueName });
    const dlqArn = this.formatArn({ service: 'sqs', resource: dlqName });
    const queueReference = Queue.fromQueueArn(this, 'EventsQueueReference', queueArn);
    const deadLetterQueue = dedicated
      ? new Queue(this, pilot ? 'PilotEventsDlq' : 'DemoEventsDlq', {
          queueName: dlqName,
          encryption: QueueEncryption.SQS_MANAGED,
          retentionPeriod: Duration.days(14),
          redriveAllowPolicy: { redrivePermission: RedrivePermission.BY_QUEUE, sourceQueues: [queueReference] },
        })
      : Queue.fromQueueArn(this, 'ExistingEventsDlq', dlqArn);
    const queue = dedicated
      ? new Queue(this, pilot ? 'PilotEvents' : 'DemoEvents', {
          queueName,
          encryption: QueueEncryption.SQS_MANAGED,
          visibilityTimeout: Duration.seconds(180),
          deadLetterQueue: { queue: deadLetterQueue, maxReceiveCount: 5 },
        })
      : queueReference;
    const environment = lambdaEnvironment(this, props.environmentName, props);
    const frontendOrigin = dedicated
      ? new CfnParameter(this, 'WorkerFrontendOrigin', { type: 'String', allowedPattern: 'https://[A-Za-z0-9.-]+' })
      : undefined;
    const pilotRole = pilot ? new Role(this, 'PilotWorkerRuntime', {
      roleName: pilotRuntimeRoles.worker,
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
    }) : undefined;

    this.worker = new Function(this, 'EventsWorker', {
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      code: Code.fromAsset(props.workerAssetPath),
      handler: 'lambda-worker.handler',
      description: 'Procesa efectos secundarios de la outbox de SIA-UNSCH desde Amazon SQS.',
      timeout: Duration.seconds(30),
      memorySize: 1024,
      reservedConcurrentExecutions: 2,
      ...(pilotRole && { role: pilotRole }),
      ...(dedicated && { logGroup: new LogGroup(this, pilot ? 'PilotWorkerLogs' : 'DemoWorkerLogs', { retention: RetentionDays.ONE_WEEK }) }),
      environment: {
        ...environment,
        SQS_QUEUE_URL: queue.queueUrl,
        SQS_REGION: this.region,
        FRONTEND_ORIGIN: frontendOrigin?.valueAsString ?? 'https://placeholder.invalid',
      },
    });
    connectLambda(this, this.worker, props, environment.S3_BUCKET);
    queue.grantSendMessages(this.worker);
    if (props.pilotSesActivation) {
      const recipient = new CfnParameter(this, 'PilotSesRecipient', {
        type: 'String', noEcho: true, allowedPattern: '[^@\\s]+@[^@\\s]+',
      });
      const endpoint = new CfnParameter(this, 'PilotSesEndpointId', { type: 'String', allowedPattern: 'vpce-[a-f0-9]+' });
      this.worker.addEnvironment('PILOT_SES_RECIPIENT', recipient.valueAsString);
      this.worker.addToRolePolicy(new PolicyStatement({
        actions: ['lambda:InvokeFunction'],
        resources: [this.formatArn({ service: 'lambda', resource: 'function', resourceName: 'SiaUnsch-demo-Api-SesSandbox', arnFormat: ArnFormat.COLON_RESOURCE_NAME })],
        conditions: { StringEquals: { 'aws:SourceVpce': endpoint.valueAsString } },
      }));
    }
    if (props.sesSandboxEndpointId) {
      if (!isolated || !props.enableProcessing || !/^vpce-[a-f0-9]+$/.test(props.sesSandboxEndpointId)) {
        throw Error('SES sandbox requiere el Worker activo en la demo y el endpoint Lambda existente.');
      }
      this.worker.addToRolePolicy(new PolicyStatement({
        actions: ['lambda:InvokeFunction'],
        resources: [this.formatArn({ service: 'lambda', resource: 'function', resourceName: 'SiaUnsch-demo-Api-SesSandbox', arnFormat: ArnFormat.COLON_RESOURCE_NAME })],
        conditions: { StringEquals: { 'aws:SourceVpce': props.sesSandboxEndpointId } },
      }));
    }

    if (isolated) {
      const vpc = new CfnParameter(this, 'DemoVpcId', { type: 'AWS::EC2::VPC::Id' });
      const endpointSubnet = new CfnParameter(this, 'SqsEndpointSubnetId', { type: 'AWS::EC2::Subnet::Id' });
      const workerGroup = new CfnParameter(this, 'SqsClientSecurityGroupId', { type: 'AWS::EC2::SecurityGroup::Id' });
      const endpointGroup = new CfnSecurityGroup(this, 'SqsEndpointSecurityGroup', {
        vpcId: vpc.valueAsString,
        groupDescription: 'HTTPS de Lambda hacia el endpoint SQS de la demo',
        securityGroupIngress: [
          { ipProtocol: 'tcp', fromPort: 443, toPort: 443, sourceSecurityGroupId: workerGroup.valueAsString },
        ],
      });
      Tags.of(endpointGroup).add('SIAUNSCHService', 'demo-sqs');
      const endpoint = new CfnVPCEndpoint(this, 'DemoSqsEndpoint', {
        vpcId: vpc.valueAsString,
        serviceName: `com.amazonaws.${this.region}.sqs`,
        vpcEndpointType: 'Interface',
        privateDnsEnabled: false,
        subnetIds: [endpointSubnet.valueAsString],
        securityGroupIds: [endpointGroup.attrGroupId],
        policyDocument: {
          Version: '2012-10-17',
          Statement: [
            {
              Effect: 'Allow',
              Principal: '*',
              Action: 'sqs:SendMessage',
              Resource: queue.queueArn,
              Condition: { ArnEquals: { 'aws:PrincipalArn': this.worker.role!.roleArn } },
            },
          ],
        },
      });
      Tags.of(endpoint).add('SIAUNSCHService', 'demo-sqs');
      const endpointName = Fn.select(1, Fn.split(':', Fn.select(0, endpoint.attrDnsEntries)));
      this.worker.addEnvironment('SQS_ENDPOINT_URL', Fn.join('', ['https://', endpointName]));
      new CfnOutput(this, 'DemoSqsEndpointId', { value: endpoint.ref });
    }

    this.worker.addEventSource(
      new SqsEventSource(queue, {
        batchSize: 10,
        maxConcurrency: 2,
        reportBatchItemFailures: true,
        enabled: props.enableProcessing ?? false,
      }),
    );

    const schedules = [
      { id: 'PublishOutbox', task: 'outbox.dispatch', period: Duration.minutes(1), enabled: props.enableProcessing },
      { id: 'NotifyAndPublishResults', task: 'notifications.tick', period: Duration.minutes(1), enabled: props.enableProcessing },
      ...(isolated
        ? [
            { id: 'PurgeRateLimits', task: 'rate-limit.purge', period: Duration.days(1), enabled: props.enableDemoMaintenance },
            { id: 'ApplyRetention', task: 'retention.apply', period: Duration.days(1), enabled: props.enableDemoMaintenance },
          ]
        : []),
    ];
    for (const { id, task, period, enabled } of schedules) {
      new Rule(this, id, {
        enabled: enabled ?? false,
        schedule: Schedule.rate(period),
        targets: [new LambdaFunction(this.worker, { event: RuleTargetInput.fromObject({ task }) })],
      });
    }

    new CfnOutput(this, 'ImportedQueueName', { value: queue.queueName });
    new CfnOutput(this, 'ImportedDeadLetterQueueName', { value: deadLetterQueue.queueName });
    new CfnOutput(this, 'WorkerFunctionName', { value: this.worker.functionName });
    new CfnOutput(this, 'WorkerArtifact', { value: path.basename(props.workerAssetPath) });
  }
}
