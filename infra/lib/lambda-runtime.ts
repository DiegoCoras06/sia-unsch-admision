import { CfnParameter, Stack } from 'aws-cdk-lib';
import { ManagedPolicy, PolicyStatement } from 'aws-cdk-lib/aws-iam';
import type { CfnFunction, Function } from 'aws-cdk-lib/aws-lambda';
import { Bucket } from 'aws-cdk-lib/aws-s3';

export interface LambdaRuntimeConfig {
  readonly configParameterPrefix?: string;
  readonly kmsKeyArn?: string;
  readonly configureEnvironmentInLambda?: boolean;
  readonly documentsKeyPrefix?: string;
}

export const pilotQueues = {
  main: 'sia-unsch-piloto-events',
  deadLetter: 'sia-unsch-piloto-events-dlq',
} as const;
export const identityPreviewFunctionName = 'SiaUnsch-demo-Api-IdentityPreview';
export const pilotRuntimeRoles = { api: 'SiaUnsch-pilot-ApiRuntime', worker: 'SiaUnsch-pilot-WorkerRuntime' } as const;

export function lambdaEnvironment(stack: Stack, name: string, config: LambdaRuntimeConfig) {
  const bucketName = new CfnParameter(stack, 'DocumentsBucketName', {
    type: 'String',
    description: 'Nombre del bucket privado existente para documentos de admisión.',
    allowedPattern: '[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]',
  });
  const environment = {
    NODE_ENV: 'production',
    APP_ENV: name,
    DB_MAX_CONNECTIONS: '1',
    DB_SSL_CA: '/var/task/certs/global-bundle.pem',
    APP_ASSETS_DIR: '/var/task/assets',
    FILE_STORAGE: 's3',
    S3_BUCKET: bucketName.valueAsString,
    S3_REGION: stack.region,
    ...(config.documentsKeyPrefix && { S3_KEY_PREFIX: config.documentsKeyPrefix }),
    EMAIL_PROVIDER: 'console',
    IDENTITY_PROVIDER: 'mock',
    PAYMENTS_PROVIDER: 'mock',
    LOG_LEVEL: 'info',
  };
  if (name === 'pilot') {
    if (config.configParameterPrefix || config.configureEnvironmentInLambda || config.documentsKeyPrefix !== 'sia-unsch-piloto') {
      throw new Error('El piloto requiere Secrets Manager y un prefijo de documentos dedicado.');
    }
    const secret = (key: string) => `{{resolve:secretsmanager:sia-unsch/piloto/runtime:SecretString:${key}}}`;
    const sqsEndpoint = new CfnParameter(stack, 'PilotSqsEndpointUrl', {
      type: 'String',
      allowedPattern: 'https://vpce-[a-z0-9-]+\\.sqs\\.us-east-2\\.vpce\\.amazonaws\\.com',
    });
    const lambdaEndpoint = new CfnParameter(stack, 'PilotLambdaEndpointUrl', {
      type: 'String',
      allowedPattern: 'https://vpce-[a-z0-9-]+\\.lambda\\.us-east-2\\.vpce\\.amazonaws\\.com',
    });
    return {
      ...environment,
      DATABASE_URL: secret('databaseUrl'),
      JWT_SECRET: secret('jwtSecret'),
      IDENTITY_TOKEN_SECRET: secret('identityTokenSecret'),
      HMAC_SECRET: secret('hmacSecret'),
      SQS_QUEUE_URL: `https://sqs.${stack.region}.${stack.urlSuffix}/${stack.account}/${pilotQueues.main}`,
      SQS_ENDPOINT_URL: sqsEndpoint.valueAsString,
      PILOT_IDENTITY_ENDPOINT: lambdaEndpoint.valueAsString,
      OUTBOX_DISPATCH_MODE: 'worker',
      LOG_LEVEL: 'warn',
    };
  }
  if (config.configParameterPrefix !== undefined) {
    return { ...environment, CONFIG_PARAMETER_PREFIX: config.configParameterPrefix };
  }
  if (config.configureEnvironmentInLambda) return environment;

  const sensitiveParameter = (id: string, description: string, optional = false) =>
    new CfnParameter(stack, id, {
      type: 'String',
      noEcho: true,
      ...(optional ? { default: '' } : {}),
      description,
    }).valueAsString;
  return {
    ...environment,
    DATABASE_URL: sensitiveParameter('DatabaseUrl', 'URL PostgreSQL del usuario de aplicación para la demo.'),
    JWT_SECRET: sensitiveParameter('JwtSecret', 'Secreto de firma de sesiones, al menos 32 caracteres.'),
    IDENTITY_TOKEN_SECRET: sensitiveParameter(
      'IdentityTokenSecret',
      'Secreto de tokens de identidad, al menos 32 caracteres.',
    ),
    HMAC_SECRET: sensitiveParameter('HmacSecret', 'Secreto HMAC, al menos 32 caracteres.'),
    STAFF_SECRET_KEY: sensitiveParameter('StaffSecretKey', 'Clave opcional del segundo factor del personal.', true),
  };
}

export function connectLambda(stack: Stack, fn: Function, config: LambdaRuntimeConfig, documentsBucketName: string) {
  const prefix = config.configParameterPrefix;
  if (prefix !== undefined && !/^\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(prefix)) {
    throw new Error('configParameterPrefix debe ser una ruta SSM sin / final.');
  }

  const subnets = new CfnParameter(stack, 'LambdaSubnetIds', {
    type: 'List<AWS::EC2::Subnet::Id>',
    description: 'Subredes privadas existentes con acceso a RDS y a los servicios AWS requeridos.',
  });
  const groups = new CfnParameter(stack, 'LambdaSecurityGroupIds', {
    type: 'List<AWS::EC2::SecurityGroup::Id>',
    description: 'Grupos de seguridad dedicados de Lambda, autorizados por el grupo de RDS.',
  });
  // Los IDs se resuelven al desplegar. Así la síntesis y CI no consultan la cuenta AWS.
  (fn.node.defaultChild as CfnFunction).vpcConfig = {
    subnetIds: subnets.valueAsList,
    securityGroupIds: groups.valueAsList,
  };
  fn.role!.addManagedPolicy(ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaVPCAccessExecutionRole'));

  if (prefix !== undefined) {
    fn.addToRolePolicy(
      new PolicyStatement({
        actions: ['ssm:GetParametersByPath'],
        resources: [prefix, `${prefix}/*`].map((path) =>
          stack.formatArn({ service: 'ssm', resource: `parameter${path}` }),
        ),
      }),
    );
    if (config.kmsKeyArn) {
      fn.addToRolePolicy(new PolicyStatement({ actions: ['kms:Decrypt'], resources: [config.kmsKeyArn] }));
    }
  }
  const bucket = Bucket.fromBucketName(stack, 'ExistingDocumentsBucket', documentsBucketName);
  if (config.documentsKeyPrefix) {
    fn.addToRolePolicy(
      new PolicyStatement({
        actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'],
        resources: [bucket.arnForObjects(`${config.documentsKeyPrefix}/*`)],
      }),
    );
  } else {
    bucket.grantReadWrite(fn);
  }
}
