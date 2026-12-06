import { CfnOutput, CfnParameter, Duration, Stack, Tags, type StackProps } from 'aws-cdk-lib';
import { CfnStage, HttpApi, HttpMethod, PayloadFormatVersion } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpIamAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Architecture, Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { connectLambda, lambdaEnvironment, type LambdaRuntimeConfig } from './lambda-runtime.js';

export interface ApiStackProps extends StackProps, LambdaRuntimeConfig {
  readonly environmentName: string;
  readonly apiAssetPath: string;
  readonly publicAccess?: boolean;
  readonly demoWorkerEnabled?: boolean;
}

export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    Tags.of(this).add('Project', 'sia-unsch-admision');
    Tags.of(this).add('Environment', props.environmentName);

    const frontendOrigin = new CfnParameter(this, 'FrontendOrigin', {
      type: 'String',
      default: 'https://placeholder.invalid',
      allowedPattern: 'https://[A-Za-z0-9.-]+',
      description: 'Origen HTTPS del portal. Usa el dominio de CloudFront cuando esté disponible.',
    });
    const environment = lambdaEnvironment(this, props.environmentName, props);
    const apiFunction = new Function(this, 'ApiFunction', {
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      code: Code.fromAsset(props.apiAssetPath),
      handler: 'lambda-api.handler',
      memorySize: 1024,
      timeout: Duration.seconds(28),
      reservedConcurrentExecutions: props.demoWorkerEnabled ? 3 : 5,
      logGroup: new LogGroup(this, 'ApiLogs', {
        retention: props.environmentName === 'demo' ? RetentionDays.ONE_WEEK : RetentionDays.TWO_WEEKS,
      }),
      environment: {
        ...environment,
        FRONTEND_ORIGIN: frontendOrigin.valueAsString,
        // La demo configura las variables fuera de CloudFormation para conservar los secretos de Lambda.
        ...(props.demoWorkerEnabled && !props.configureEnvironmentInLambda && { OUTBOX_DISPATCH_MODE: 'worker' }),
      },
    });
    connectLambda(this, apiFunction, props, environment.S3_BUCKET);

    const api = new HttpApi(this, 'HttpApi', { createDefaultStage: true });
    if (props.environmentName === 'demo') {
      const defaultStage = api.defaultStage!.node.defaultChild as CfnStage;
      // CloudFormation skipped the failed stage during recovery. Keep the replacement's logical ID stable.
      defaultStage.overrideLogicalId('DemoDefaultStage');
      defaultStage.defaultRouteSettings = {
        throttlingRateLimit: 10,
        throttlingBurstLimit: 20,
      };
    }
    api.addRoutes({
      path: '/api/{proxy+}',
      methods: [HttpMethod.ANY],
      integration: new HttpLambdaIntegration('Express', apiFunction, {
        payloadFormatVersion: PayloadFormatVersion.VERSION_2_0,
      }),
      ...(props.publicAccess ? {} : { authorizer: new HttpIamAuthorizer() }),
    });
    new CfnOutput(this, 'ApiUrl', { value: api.url! });
    new CfnOutput(this, 'ApiFunctionName', { value: apiFunction.functionName });
  }
}
