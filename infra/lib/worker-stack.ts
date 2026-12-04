import path from 'node:path';
import { CfnOutput, Duration, Stack, Tags, type StackProps } from 'aws-cdk-lib';
import { Rule, RuleTargetInput, Schedule } from 'aws-cdk-lib/aws-events';
import { LambdaFunction } from 'aws-cdk-lib/aws-events-targets';
import { Architecture, Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { Queue } from 'aws-cdk-lib/aws-sqs';
import type { Construct } from 'constructs';
import { connectLambda, lambdaEnvironment, type LambdaRuntimeConfig } from './lambda-runtime.js';

export interface WorkerStackProps extends StackProps, LambdaRuntimeConfig {
  readonly environmentName: string;
  readonly workerAssetPath: string;
  readonly queueName: string;
  readonly deadLetterQueueName: string;
  readonly enableProcessing?: boolean;
}

/** Worker SQS. Importa las colas existentes: esta pila nunca crea ni modifica una cola. */
export class WorkerStack extends Stack {
  readonly worker: Function;

  constructor(scope: Construct, id: string, props: WorkerStackProps) {
    super(scope, id, props);

    Tags.of(this).add('Project', 'sia-unsch-admision');
    Tags.of(this).add('Environment', props.environmentName);
    Tags.of(this).add('ManagedBy', 'aws-cdk');

    const queueArn = this.formatArn({ service: 'sqs', resource: props.queueName });
    const dlqArn = this.formatArn({ service: 'sqs', resource: props.deadLetterQueueName });
    const queue = Queue.fromQueueArn(this, 'ExistingEventsQueue', queueArn);
    const deadLetterQueue = Queue.fromQueueArn(this, 'ExistingEventsDlq', dlqArn);
    const environment = lambdaEnvironment(this, props.environmentName, props);

    this.worker = new Function(this, 'EventsWorker', {
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      code: Code.fromAsset(props.workerAssetPath),
      handler: 'lambda-worker.handler',
      description: 'Procesa efectos secundarios de la outbox de SIA-UNSCH desde Amazon SQS.',
      timeout: Duration.seconds(30),
      memorySize: 1024,
      reservedConcurrentExecutions: 2,
      environment: {
        ...environment,
        SQS_QUEUE_URL: queue.queueUrl,
        SQS_REGION: this.region,
        FRONTEND_ORIGIN: 'https://placeholder.invalid',
      },
    });
    connectLambda(this, this.worker, props, environment.S3_BUCKET);
    queue.grantSendMessages(this.worker);

    this.worker.addEventSource(
      new SqsEventSource(queue, {
        batchSize: 10,
        maxConcurrency: 2,
        reportBatchItemFailures: true,
        enabled: props.enableProcessing ?? false,
      }),
    );

    for (const [id, task] of [
      ['PublishOutbox', 'outbox.dispatch'],
      ['NotifyAndPublishResults', 'notifications.tick'],
    ] as const) {
      new Rule(this, id, {
        enabled: props.enableProcessing ?? false,
        schedule: Schedule.rate(Duration.minutes(1)),
        targets: [new LambdaFunction(this.worker, { event: RuleTargetInput.fromObject({ task }) })],
      });
    }

    new CfnOutput(this, 'ImportedQueueName', { value: queue.queueName });
    new CfnOutput(this, 'ImportedDeadLetterQueueName', { value: deadLetterQueue.queueName });
    new CfnOutput(this, 'WorkerFunctionName', { value: this.worker.functionName });
    new CfnOutput(this, 'WorkerArtifact', { value: path.basename(props.workerAssetPath) });
  }
}
