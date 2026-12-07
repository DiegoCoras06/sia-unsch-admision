import { CfnParameter, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';

export function addOpenRouterDemo(stack: Stack, props: { assetPath: string; secretArn: string }) {
  if (!/^arn:aws:secretsmanager:us-east-2:\d{12}:secret:sia-unsch\/demo\/openrouter-[A-Za-z0-9]{6}$/.test(props.secretArn)) {
    throw new Error('Configura el secreto dedicado de OpenRouter en Ohio.');
  }
  const name = 'SiaUnsch-demo-Api-OpenRouter';
  const until = new CfnParameter(stack, 'OpenRouterDemoUntil', {
    type: 'String', allowedPattern: '[0-9TZ:+.-]+', description: 'Fin de la activación de OpenRouter en la demo.',
  }).valueAsString;
  const role = new Role(stack, 'OpenRouterDemoRole', {
    roleName: `${name}Role`, assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
  });
  const logGroup = new LogGroup(stack, 'OpenRouterDemoLogs', {
    logGroupName: `${name}Logs`, retention: RetentionDays.ONE_WEEK,
    removalPolicy: RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE,
  });
  logGroup.grantWrite(role);
  role.addToPolicy(new PolicyStatement({ actions: ['secretsmanager:GetSecretValue'], resources: [props.secretArn] }));
  return new Function(stack, 'OpenRouterDemoFunction', {
    functionName: name, runtime: Runtime.NODEJS_22_X, architecture: Architecture.ARM_64,
    code: Code.fromAsset(props.assetPath), handler: 'lambda-openrouter-demo.handler', role, logGroup,
    memorySize: 256, timeout: Duration.seconds(15), reservedConcurrentExecutions: 1,
    environment: { OPENROUTER_DEMO_SECRET_ARN: props.secretArn, OPENROUTER_DEMO_UNTIL: until },
  });
}
