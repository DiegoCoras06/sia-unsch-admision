import { CfnParameter, Stack } from 'aws-cdk-lib';
import { ManagedPolicy, PolicyStatement } from 'aws-cdk-lib/aws-iam';
import type { CfnFunction, Function } from 'aws-cdk-lib/aws-lambda';
import { Bucket } from 'aws-cdk-lib/aws-s3';

export interface LambdaRuntimeConfig {
  readonly configParameterPrefix: string;
  readonly kmsKeyArn?: string;
}

export function lambdaEnvironment(stack: Stack, name: string, config: LambdaRuntimeConfig) {
  const bucketName = new CfnParameter(stack, 'DocumentsBucketName', {
    type: 'String',
    description: 'Nombre del bucket privado existente para documentos de admisión.',
    allowedPattern: '[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]',
  });
  return {
    NODE_ENV: 'production',
    APP_ENV: name,
    CONFIG_PARAMETER_PREFIX: config.configParameterPrefix,
    DB_MAX_CONNECTIONS: '1',
    DB_SSL_CA: '/var/task/certs/global-bundle.pem',
    APP_ASSETS_DIR: '/var/task/assets',
    FILE_STORAGE: 's3',
    S3_BUCKET: bucketName.valueAsString,
    S3_REGION: stack.region,
    EMAIL_PROVIDER: 'console',
    IDENTITY_PROVIDER: 'mock',
    PAYMENTS_PROVIDER: 'mock',
    LOG_LEVEL: 'info',
  };
}

export function connectLambda(stack: Stack, fn: Function, config: LambdaRuntimeConfig, documentsBucketName: string) {
  const prefix = config.configParameterPrefix;
  if (!/^\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(prefix)) {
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
  const bucket = Bucket.fromBucketName(stack, 'ExistingDocumentsBucket', documentsBucketName);
  bucket.grantReadWrite(fn);
}
