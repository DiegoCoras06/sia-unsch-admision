import { CfnOutput, CfnParameter, Duration, Stack, Tags, Token, type StackProps } from 'aws-cdk-lib';
import { CfnRoute, CfnStage, HttpApi, HttpMethod, PayloadFormatVersion } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpIamAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Architecture, Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { connectLambda, lambdaEnvironment, type LambdaRuntimeConfig } from './lambda-runtime.js';

export interface ApiStackProps extends StackProps, LambdaRuntimeConfig {
  readonly environmentName: string;
  readonly apiAssetPath: string;
  readonly publicAccess?: boolean;
  readonly demoWorkerEnabled?: boolean;
  readonly publicIdentity?: {
    assetPath: string;
    secretArn: string;
    settings: {
      issuer: string;
      authorizeUrl: string;
      tokenUrl: string;
      jwksUrl: string;
      clientId: string;
      dniClaim: string;
      requiredAcr: string;
      captchaSiteKey: string;
      scope?: string;
    };
  };
}

const LOOKUP_PATH = '/api/v1/identity/verification';
const QUOTA_PATH = '/api/v1/internal/identity/quota';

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
    if (props.publicIdentity) {
      if (!props.publicAccess) throw new Error('La verificación requiere la ruta HTTPS del portal.');
      this.configurePublicIdentity(
        api,
        apiFunction,
        props.environmentName,
        frontendOrigin.valueAsString,
        props.publicIdentity,
      );
    }
    new CfnOutput(this, 'ApiUrl', { value: api.url! });
    new CfnOutput(this, 'ApiFunctionName', { value: apiFunction.functionName });
  }

  private configurePublicIdentity(
    api: HttpApi,
    apiFunction: Function,
    environmentName: string,
    frontendOrigin: string,
    config: NonNullable<ApiStackProps['publicIdentity']>,
  ) {
    const secret =
      /^arn:aws:secretsmanager:([a-z0-9-]+):(\d{12}):secret:sia-unsch\/identity\/apiperu-[A-Za-z0-9]{6}$/.exec(
        config.secretArn,
      );
    if (!secret || secret[1] !== this.region || (!Token.isUnresolved(this.account) && secret[2] !== this.account)) {
      throw new Error('Indica el ARN completo del secreto sia-unsch/identity/apiperu de esta cuenta y región.');
    }
    const { settings } = config;
    if (
      ![settings.issuer, settings.authorizeUrl, settings.tokenUrl, settings.jwksUrl].every((url) =>
        url.startsWith('https://'),
      ) ||
      !settings.clientId ||
      !settings.dniClaim ||
      !settings.requiredAcr ||
      !settings.captchaSiteKey
    ) {
      throw new Error(
        'Configura el proveedor OIDC HTTPS, la evidencia de DNI verificado y la clave pública de CAPTCHA.',
      );
    }
    const logs = new LogGroup(this, 'IdentityLookupLogs', { retention: RetentionDays.ONE_WEEK });
    const role = new Role(this, 'IdentityLookupRole', {
      roleName: `SiaUnsch-${environmentName}-IdentityLookupRole`,
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
    });
    logs.grantWrite(role);
    role.addToPolicy(
      new PolicyStatement({
        actions: ['secretsmanager:GetSecretValue'],
        resources: [config.secretArn],
      }),
    );
    role.addToPolicy(
      new PolicyStatement({
        actions: ['execute-api:Invoke'],
        resources: [api.arnForExecuteApi('POST', QUOTA_PATH, '$default')],
      }),
    );
    const lookup = new Function(this, 'IdentityLookupFunction', {
      functionName: `SiaUnsch-${environmentName}-IdentityLookup`,
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      code: Code.fromAsset(config.assetPath),
      handler: 'lambda-identity.handler',
      memorySize: 256,
      timeout: Duration.seconds(21),
      reservedConcurrentExecutions: 1,
      logGroup: logs,
      role,
      environment: {
        IDENTITY_PUBLIC_ENABLED: 'true',
        IDENTITY_SECRET_ARN: config.secretArn,
        IDENTITY_API_ID: api.apiId,
        IDENTITY_ENVIRONMENT: environmentName,
        IDENTITY_FRONTEND_ORIGIN: frontendOrigin,
        IDENTITY_ISSUER: settings.issuer,
        IDENTITY_AUTHORIZE_URL: settings.authorizeUrl,
        IDENTITY_TOKEN_URL: settings.tokenUrl,
        IDENTITY_JWKS_URL: settings.jwksUrl,
        IDENTITY_CLIENT_ID: settings.clientId,
        IDENTITY_DNI_CLAIM: settings.dniClaim,
        IDENTITY_REQUIRED_ACR: settings.requiredAcr,
        IDENTITY_CAPTCHA_SITE_KEY: settings.captchaSiteKey,
        ...(settings.scope && { IDENTITY_SCOPE: settings.scope }),
      },
    });
    api.addRoutes({
      path: QUOTA_PATH,
      methods: [HttpMethod.POST],
      integration: new HttpLambdaIntegration('IdentityLookupQuota', apiFunction),
      authorizer: new HttpIamAuthorizer(),
    });
    const integration = new HttpLambdaIntegration('PublicIdentityLookup', lookup);
    const lookupRoutes = [
      ...api.addRoutes({ path: LOOKUP_PATH, methods: [HttpMethod.GET, HttpMethod.POST], integration }),
      ...api.addRoutes({ path: `${LOOKUP_PATH}/callback`, methods: [HttpMethod.GET], integration }),
      ...api.addRoutes({ path: `${LOOKUP_PATH}/result`, methods: [HttpMethod.POST], integration }),
    ];
    const stage = api.defaultStage!.node.defaultChild as CfnStage;
    for (const route of lookupRoutes) stage.addResourceDependency(route.node.defaultChild as CfnRoute);
    stage.addPropertyOverride('RouteSettings', {
      [`POST ${LOOKUP_PATH}`]: { ThrottlingRateLimit: 1, ThrottlingBurstLimit: 2 },
      [`GET ${LOOKUP_PATH}/callback`]: { ThrottlingRateLimit: 1, ThrottlingBurstLimit: 2 },
    });
  }
}
