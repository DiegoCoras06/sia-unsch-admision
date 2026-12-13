import { ArnFormat, AspectPriority, Aspects, CfnOutput, CfnParameter, Duration, Stack, Tags, type StackProps } from 'aws-cdk-lib';
import { CfnStage, HttpApi, HttpMethod, PayloadFormatVersion } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpIamAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { CfnRole, PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { connectLambda, identityPreviewFunctionName, lambdaEnvironment, pilotRuntimeRoles, type LambdaRuntimeConfig } from './lambda-runtime.js';
import { addCulqiSandbox, type CulqiSandboxProps } from './culqi-sandbox.js';
import { addSesSandbox } from './ses-sandbox.js';
import { addOpenRouterDemo } from './openrouter-demo.js';

export interface ApiStackProps extends StackProps, LambdaRuntimeConfig {
  readonly environmentName: string;
  readonly apiAssetPath: string;
  readonly publicAccess?: boolean;
  readonly demoWorkerEnabled?: boolean;
  readonly pilotCulqiSandbox?: boolean;
  readonly identityPreview?: {
    assetPath: string;
    secretArn: string;
    documentsBucket: string;
    pilotOrigin?: string;
    pilotOidcConfig?: string;
    pilotAcademic?: boolean;
  };
  readonly culqiSandbox?: CulqiSandboxProps;
  readonly sesSandbox?: { assetPath: string; workerRoleArn: string; pilotActivation?: boolean };
  readonly openRouterDemo?: { assetPath: string; secretArn: string };
}

export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    Tags.of(this).add('Project', 'sia-unsch-admision');
    Tags.of(this).add('Environment', props.environmentName);
    const pilot = props.environmentName === 'pilot';
    if (pilot && (!props.publicAccess || props.identityPreview || props.culqiSandbox || props.sesSandbox || props.openRouterDemo)) {
      throw new Error('El piloto reutiliza las integraciones externas existentes y requiere su propia API HTTP.');
    }

    const frontendOrigin = new CfnParameter(this, 'FrontendOrigin', {
      type: 'String',
      default: 'https://placeholder.invalid',
      allowedPattern: 'https://[A-Za-z0-9.-]+',
      description: 'Origen HTTPS del portal. Usa el dominio de CloudFront cuando esté disponible.',
    });
    const environment = lambdaEnvironment(this, props.environmentName, props);
    const pilotRole = pilot ? new Role(this, 'PilotApiRuntime', {
      roleName: pilotRuntimeRoles.api,
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
    }) : undefined;
    const apiFunction = new Function(this, 'ApiFunction', {
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      code: Code.fromAsset(props.apiAssetPath),
      handler: 'lambda-api.handler',
      memorySize: 1024,
      timeout: Duration.seconds(28),
      reservedConcurrentExecutions: props.demoWorkerEnabled || pilot ? 3 : 5,
      ...(pilotRole && { role: pilotRole }),
      logGroup: new LogGroup(this, 'ApiLogs', {
        retention: props.environmentName === 'demo' || pilot ? RetentionDays.ONE_WEEK : RetentionDays.TWO_WEEKS,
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
        functionArn: addSesSandbox(this, props.sesSandbox.assetPath, props.sesSandbox.pilotActivation).functionArn,
        workerRoleArn: props.sesSandbox.workerRoleArn,
      };
      const openRouter = props.openRouterDemo && addOpenRouterDemo(this, props.openRouterDemo);
      addCulqiSandbox(this, apiFunction, props.culqiSandbox, ses, openRouter?.functionArn);
    }

    const api = new HttpApi(this, 'HttpApi', {
      createDefaultStage: true,
      ...(pilot && { apiName: 'SiaUnsch-pilot-Api' }),
    });
    if (props.environmentName === 'demo' || pilot) {
      const defaultStage = api.defaultStage!.node.defaultChild as CfnStage;
      // CloudFormation skipped the failed stage during recovery. Keep the replacement's logical ID stable.
      if (!pilot) defaultStage.overrideLogicalId('DemoDefaultStage');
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
    if (pilot) {
      const identityArn = this.formatArn({
        service: 'lambda',
        resource: 'function',
        resourceName: identityPreviewFunctionName,
        arnFormat: ArnFormat.COLON_RESOURCE_NAME,
      });
      const endpointId = new CfnParameter(this, 'PilotLambdaEndpointId', { type: 'String', allowedPattern: 'vpce-[a-f0-9]+' });
      const functions = [identityArn];
      if (props.pilotCulqiSandbox) {
        const culqiSandboxFunction = 'SiaUnsch-demo-Api-CulqiSandbox';
        functions.push(this.formatArn({ service: 'lambda', resource: 'function', resourceName: culqiSandboxFunction,
          arnFormat: ArnFormat.COLON_RESOURCE_NAME }));
        const culqiKey = new CfnParameter(this, 'PilotCulqiTestPublicKey', { type: 'String', allowedPattern: 'pk_test_[A-Za-z0-9]+' });
        const endpointUrl = this.node.findChild('PilotLambdaEndpointUrl') as CfnParameter;
        apiFunction.addEnvironment('PAYMENTS_PROVIDER', 'culqi-sandbox');
        apiFunction.addEnvironment('CULQI_PUBLIC_KEY', culqiKey.valueAsString);
        apiFunction.addEnvironment('CULQI_SANDBOX_FUNCTION', culqiSandboxFunction);
        apiFunction.addEnvironment('CULQI_SANDBOX_ENDPOINT', endpointUrl.valueAsString);
      }
      apiFunction.addToRolePolicy(new PolicyStatement({
        actions: ['lambda:InvokeFunction'],
        resources: functions,
        conditions: { StringEquals: { 'aws:SourceVpce': endpointId.valueAsString } },
      }));
      const identity = Function.fromFunctionAttributes(this, 'ExistingIdentityPreview', { functionArn: identityArn, sameEnvironment: true });
      api.addRoutes({
        path: '/api/v1/identity/preview',
        methods: [HttpMethod.POST],
        integration: new HttpLambdaIntegration('PilotIdentityPreview', identity, { payloadFormatVersion: PayloadFormatVersion.VERSION_2_0 }),
      });
    }
    new CfnOutput(this, 'ApiUrl', { value: api.url! });
    new CfnOutput(this, 'ApiFunctionName', { value: apiFunction.functionName });
  }

  private addIdentityPreview(api: HttpApi, frontendOrigin: string, config: NonNullable<ApiStackProps['identityPreview']>) {
    const base = identityPreviewFunctionName;
    if (!/^arn:aws:secretsmanager:[a-z0-9-]+:\d{12}:secret:sia-unsch\/demo\/apiperu-preview-[A-Za-z0-9]{6}$/.test(config.secretArn) ||
      !/^[a-z0-9][a-z0-9.-]{2,62}$/.test(config.documentsBucket)) throw new Error('Configura el ARN completo del secreto dedicado y el bucket privado.');
    if (config.pilotOrigin && !/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(config.pilotOrigin)) {
      throw new Error('Configura el origen HTTPS exacto del piloto, sin puerto, ruta ni comodines.');
    }
    if ((config.pilotOidcConfig || config.pilotAcademic) && !config.pilotOrigin) {
      throw new Error('La identidad del piloto requiere su origen HTTPS explícito.');
    }
    if (config.pilotOidcConfig && config.pilotAcademic) throw new Error('Selecciona un solo modo de identidad del piloto.');
    if (config.pilotOidcConfig) {
      const allowedFields = new Set([
        'issuer', 'authorizationUrl', 'tokenUrl', 'jwksUrl', 'clientId', 'requiredAcr', 'documentClaim', 'scope', 'quota',
      ]);
      let publicConfig: unknown;
      try {
        publicConfig = JSON.parse(config.pilotOidcConfig);
      } catch {
        throw new Error('La metadata pública OIDC debe ser un objeto JSON válido.');
      }
      if (!publicConfig || typeof publicConfig !== 'object' || Array.isArray(publicConfig) ||
          Object.entries(publicConfig).some(([key, value]) =>
            !allowedFields.has(key) || (key === 'quota' ? typeof value !== 'number' : typeof value !== 'string')
          )) throw new Error('La configuración OIDC en CDK admite únicamente la metadata pública del proveedor.');
    }
    const role = new Role(this, 'IdentityPreviewRole', {
      roleName: `${base}Role`, assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
    });
    if (config.pilotAcademic) {
      const identityBoundary = this.formatArn({ service: 'iam', region: '', resource: 'policy',
        resourceName: 'SIAUNSCHIdentityPreviewBoundary' });
      const roleResource = role.node.defaultChild as CfnRole;
      // Override the stack's default boundary only after its IAM aspect has run on this role.
      Aspects.of(role).add({
        visit(node) {
          if (node === roleResource) roleResource.addPropertyOverride('PermissionsBoundary', identityBoundary);
        },
      }, { priority: AspectPriority.DEFAULT + 1 });
    }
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
    if (config.pilotOidcConfig) {
      const quota = `arn:${this.partition}:s3:::${config.documentsBucket}/sia-unsch-piloto/identity-access/quota.json`;
      role.addToPolicy(new PolicyStatement({ actions: ['s3:GetObject'], resources: [quota] }));
      role.addToPolicy(new PolicyStatement({
        actions: ['s3:PutObject'], resources: [quota], conditions: { Null: { 's3:if-match': 'false' } },
      }));
      role.addToPolicy(new PolicyStatement({
        actions: ['s3:PutObject'], resources: [quota], conditions: { StringEquals: { 's3:if-none-match': '*' } },
      }));
    }
    if (config.pilotAcademic) {
      const prefix = `arn:${this.partition}:s3:::${config.documentsBucket}/sia-unsch-piloto/identity-access/`;
      const window = `${prefix}academic-window.json`;
      role.addToPolicy(new PolicyStatement({ actions: ['s3:GetObject'], resources: [window] }));
      role.addToPolicy(new PolicyStatement({
        actions: ['s3:PutObject'], resources: [window], conditions: { Null: { 's3:if-match': 'false' } },
      }));
      role.addToPolicy(new PolicyStatement({
        actions: ['s3:PutObject'],
        resources: [window, `${prefix}academic-access-*`, `${prefix}academic-query-*`],
        conditions: { StringEquals: { 's3:if-none-match': '*' } },
      }));
    }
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
        ...(config.pilotOrigin && { IDENTITY_PILOT_ORIGIN: config.pilotOrigin }),
        ...(config.pilotOidcConfig && { IDENTITY_PILOT_OIDC_CONFIG: config.pilotOidcConfig }),
        ...(config.pilotAcademic && { IDENTITY_PILOT_ACCESS_MODE: 'academic' }),
      },
    });
    api.addRoutes({
      path: '/api/v1/identity/preview', methods: [HttpMethod.POST],
      integration: new HttpLambdaIntegration('IdentityPreview', preview, { payloadFormatVersion: PayloadFormatVersion.VERSION_2_0 }),
    });
  }
}
