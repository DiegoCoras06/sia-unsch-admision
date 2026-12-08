import { CfnParameter, Duration, Stack } from 'aws-cdk-lib';
import { PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';

export function addSesSandbox(stack: Stack, assetPath: string, pilotActivation = false) {
  const name = 'SiaUnsch-demo-Api-SesSandbox';
  const sender = new CfnParameter(stack, 'SesSandboxSender', {
    type: 'String', noEcho: true, allowedPattern: '[^@\\s]+@[^@\\s]+',
    description: 'Remitente verificado en SES Ohio.',
  }).valueAsString;
  const until = new CfnParameter(stack, 'SesSandboxUntil', {
    type: 'String', allowedPattern: '[0-9TZ:+.-]+', description: 'Fin de la ventana de pruebas.',
  }).valueAsString;
  const pilotRecipient = pilotActivation ? new CfnParameter(stack, 'PilotSesRecipient', {
    type: 'String', noEcho: true, allowedPattern: '[^@\\s]+@[^@\\s]+',
  }).valueAsString : undefined;
  const pilotUntil = pilotActivation ? new CfnParameter(stack, 'PilotSesUntil', {
    type: 'String', allowedPattern: '[0-9TZ:+.-]+',
  }).valueAsString : undefined;
  const role = new Role(stack, 'SesSandboxRole', { roleName: `${name}Role`, assumedBy: new ServicePrincipal('lambda.amazonaws.com') });
  const logs = new LogGroup(stack, 'SesSandboxLogs', { logGroupName: `${name}Logs`, retention: RetentionDays.ONE_WEEK });
  logs.grantWrite(role);
  role.addToPolicy(new PolicyStatement({
    actions: ['ses:SendEmail'], resources: [stack.formatArn({ service: 'ses', resource: `identity/${sender}` })],
    conditions: {
      StringEquals: { 'ses:FromAddress': sender },
      'ForAllValues:StringEquals': { 'ses:Recipients': pilotRecipient ? ['success@simulator.amazonses.com', pilotRecipient] : 'success@simulator.amazonses.com' },
    },
  }));
  return new Function(stack, 'SesSandboxFunction', {
    functionName: name, runtime: Runtime.NODEJS_22_X, architecture: Architecture.ARM_64,
    code: Code.fromAsset(assetPath), handler: 'lambda-ses-sandbox.handler', role, logGroup: logs,
    memorySize: 128, timeout: Duration.seconds(5), reservedConcurrentExecutions: 1,
    environment: {
      SES_SANDBOX_FROM: sender, SES_SANDBOX_UNTIL: until,
      ...(pilotRecipient && pilotUntil && {
        PILOT_SES_RECIPIENT: pilotRecipient, PILOT_SES_UNTIL: pilotUntil,
        PILOT_SES_SIGNING_KEY: '{{resolve:secretsmanager:sia-unsch/piloto/runtime:SecretString:hmacSecret}}',
      }),
    },
  });
}
