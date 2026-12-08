import { CfnOutput, CfnParameter, Duration, Stack, Tags, type StackProps } from 'aws-cdk-lib';
import { CfnStage, HttpApi, HttpMethod, PayloadFormatVersion } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpIamAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { connectLambda, lambdaEnvironment, type LambdaRuntimeConfig } from './lambda-runtime.js';
import { addCulqiSandbox, type CulqiSandboxProps } from './culqi-sandbox.js';
import { addSesSandbox } from './ses-sandbox.js';
import { addOpenRouterDemo } from './openrouter-demo.js';

export interface ApiStackProps extends StackProps, LambdaRuntimeConfig {
  readonly environmentName: string;
  readonly apiAssetPath: string;
  readonly publicAccess?: boolean;
  readonly demoWorkerEnabled?: boolean;
  readonly identityPreview?: { assetPath: string; secretArn: string; documentsBucket: string };
  readonly culqiSandbox?: CulqiSandboxProps;
  readonly sesSandbox?: { assetPath: string; workerRoleArn: string };
  readonly openRouterDemo?: { assetPath: string; secretArn: string };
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
    if (props.sesSandbox && !props.culqiSandbox) throw Error('SES sandbox requiere el endpoint Lambda existente de Culqi.');
    if (props.openRouterDemo && !props.culqiSandbox) throw Error('OpenRouter requiere el endpoint Lambda existente de Culqi.');
    if (props.culqiSandbox) {
      if (props.environmentName !== 'demo' || !props.configureEnvironmentInLambda) throw Error('Culqi sandbox requiere la demo configurada en Lambda.');
      const ses = props.sesSandbox && {
        functionArn: addSesSandbox(this, props.sesSandbox.assetPath).functionArn,
        workerRoleArn: props.sesSandbox.workerRoleArn,
      };
      const openRouter = props.openRouterDemo && addOpenRouterDemo(this, props.openRouterDemo);
      addCulqiSandbox(this, apiFunction, props.culqiSandbox, ses, openRouter?.functionArn);
    }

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
    if (props.identityPreview) {
      if (props.environmentName !== 'demo' || !props.publicAccess) throw new Error('La vista previa requiere la API pública de la demo.');
      const identityPreviewOrigin = new CfnParameter(this, 'IdentityPreviewOrigin', {
        type: 'String',
        allowedPattern: 'https://[a-z0-9-]+\\.cloudfront\\.net',
        description: 'Dominio HTTPS de CloudFront autorizado para la vista previa de identidad.',
      });
      this.addIdentityPreview(api, identityPreviewOrigin.valueAsString, props.identityPreview);
    }
    new CfnOutput(this, 'ApiUrl', { value: api.url! });
    new CfnOutput(this, 'ApiFunctionName', { value: apiFunction.functionName });
  }

  private addIdentityPreview(api: HttpApi, frontendOrigin: string, config: NonNullable<ApiStackProps['identityPreview']>) {
    const base = 'SiaUnsch-demo-Api-IdentityPreview';
    if (!/^arn:aws:secretsmanager:[a-z0-9-]+:\d{12}:secret:sia-unsch\/demo\/apiperu-preview-[A-Za-z0-9]{6}$/.test(config.secretArn) ||
      !/^[a-z0-9][a-z0-9.-]{2,62}$/.test(config.documentsBucket)) throw new Error('Configura el ARN completo del secreto dedicado y el bucket privado.');
    const role = new Role(this, 'IdentityPreviewRole', {
      roleName: `${base}Role`, assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
    });
    const logGroup = new LogGroup(this, 'IdentityPreviewLogs', {
      logGroupName: `${base}Logs`, retention: RetentionDays.ONE_WEEK,
    });
    logGroup.grantWrite(role);
    role.addToPolicy(new PolicyStatement({ actions: ['secretsmanager:GetSecretValue'], resources: [config.secretArn] }));
    role.addToPolicy(new PolicyStatement({
      actions: ['s3:PutObject'],
      resources: [`arn:${this.partition}:s3:::${config.documentsBucket}/sia-unsch-demo/identity-tickets/*`],
      conditions: { StringEquals: { 's3:if-none-match': '*' } },
    }));
    const academicWindow = `arn:${this.partition}:s3:::${config.documentsBucket}/sia-unsch-demo/identity-tickets/academic-window.json`;
    role.addToPolicy(new PolicyStatement({ actions: ['s3:GetObject'], resources: [academicWindow] }));
    role.addToPolicy(new PolicyStatement({
      actions: ['s3:PutObject'], resources: [academicWindow], conditions: { Null: { 's3:if-match': 'false' } },
    }));
    const preview = new Function(this, 'IdentityPreviewFunction', {
      functionName: base,
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      code: Code.fromAsset(config.assetPath),
      handler: 'lambda-identity.handler',
      memorySize: 256,
      timeout: Duration.seconds(12),
      reservedConcurrentExecutions: 1,
      role, logGroup,
      environment: {
        IDENTITY_PREVIEW_ORIGIN: frontendOrigin,
        IDENTITY_PREVIEW_BUCKET: config.documentsBucket,
        IDENTITY_BUCKET_OWNER: this.account,
        IDENTITY_PREVIEW_SECRET_ARN: config.secretArn,
      },
    });
    api.addRoutes({
      path: '/api/v1/identity/preview', methods: [HttpMethod.POST],
      integration: new HttpLambdaIntegration('IdentityPreview', preview, { payloadFormatVersion: PayloadFormatVersion.VERSION_2_0 }),
    });
  }
}
