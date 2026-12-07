import { CfnOutput, Duration, Fn, Stack } from 'aws-cdk-lib';
import { CfnSecurityGroup, CfnVPCEndpoint } from 'aws-cdk-lib/aws-ec2';
import { PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';

export interface CulqiSandboxProps {
  readonly assetPath: string;
  readonly secretArn: string;
  readonly vpcId: string;
  readonly subnetId: string;
  readonly apiSecurityGroupId: string;
}

export function addCulqiSandbox(
  stack: Stack,
  api: Function,
  props: CulqiSandboxProps,
  ses?: { functionArn: string; workerRoleArn: string },
  openRouterArn?: string,
) {
  const name = 'SiaUnsch-demo-Api-CulqiSandbox';
  if (!/^arn:aws:secretsmanager:us-east-2:\d{12}:secret:sia-unsch\/demo\/culqi-sandbox-[A-Za-z0-9]{6}$/.test(props.secretArn) ||
    !/^vpc-[a-f0-9]+$/.test(props.vpcId) || !/^subnet-[a-f0-9]+$/.test(props.subnetId) || !/^sg-[a-f0-9]+$/.test(props.apiSecurityGroupId)) {
    throw Error('Configura el secreto dedicado y la red privada de Culqi sandbox.');
  }
  if (ses && !/^arn:aws:iam::\d{12}:role\/SiaUnsch-demo-Worker-EventsWorkerServiceRole[\w-]+$/.test(ses.workerRoleArn)) {
    throw Error('SES sandbox requiere el rol de ejecución del Worker de la demo.');
  }
  const role = new Role(stack, 'CulqiSandboxRole', { roleName: `${name}Role`, assumedBy: new ServicePrincipal('lambda.amazonaws.com') });
  const logGroup = new LogGroup(stack, 'CulqiSandboxLogs', { logGroupName: `${name}Logs`, retention: RetentionDays.ONE_WEEK });
  logGroup.grantWrite(role);
  role.addToPolicy(new PolicyStatement({ actions: ['secretsmanager:GetSecretValue'], resources: [props.secretArn] }));
  const provider = new Function(stack, 'CulqiSandboxFunction', {
    functionName: name, runtime: Runtime.NODEJS_22_X, architecture: Architecture.ARM_64,
    code: Code.fromAsset(props.assetPath), handler: 'lambda-culqi.handler', role, logGroup,
    memorySize: 256, timeout: Duration.seconds(13), reservedConcurrentExecutions: 1,
    environment: { CULQI_SANDBOX_SECRET_ARN: props.secretArn },
  });
  const tags = [{ key: 'SIAUNSCHService', value: 'demo-culqi' }];
  const group = new CfnSecurityGroup(stack, 'CulqiSandboxEndpointGroup', {
    vpcId: props.vpcId, groupDescription: 'Solo la Lambda principal de la demo puede invocar Culqi sandbox por HTTPS', tags,
    securityGroupIngress: [{ ipProtocol: 'tcp', fromPort: 443, toPort: 443, sourceSecurityGroupId: props.apiSecurityGroupId }],
  });
  const endpoint = new CfnVPCEndpoint(stack, 'CulqiSandboxEndpoint', {
    vpcId: props.vpcId, vpcEndpointType: 'Interface', serviceName: `com.amazonaws.${stack.region}.lambda`,
    subnetIds: [props.subnetId], securityGroupIds: [group.attrGroupId], privateDnsEnabled: false, tags,
    policyDocument: {
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Principal: '*', Action: 'lambda:InvokeFunction', Resource: provider.functionArn,
        Condition: { ArnEquals: { 'aws:PrincipalArn': api.role!.roleArn } } },
      ...(ses ? [{ Effect: 'Allow', Principal: '*', Action: 'lambda:InvokeFunction', Resource: ses.functionArn,
        Condition: { ArnEquals: { 'aws:PrincipalArn': ses.workerRoleArn } } }] : []),
      ...(openRouterArn ? [{ Effect: 'Allow', Principal: '*', Action: 'lambda:InvokeFunction', Resource: openRouterArn,
        Condition: { ArnEquals: { 'aws:PrincipalArn': api.role!.roleArn } } }] : [])],
    },
  });
  api.addToRolePolicy(new PolicyStatement({ actions: ['lambda:InvokeFunction'], resources: [provider.functionArn],
    conditions: { StringEquals: { 'aws:SourceVpce': endpoint.ref } } }));
  if (openRouterArn) api.addToRolePolicy(new PolicyStatement({
    actions: ['lambda:InvokeFunction'], resources: [openRouterArn],
    conditions: { StringEquals: { 'aws:SourceVpce': endpoint.ref } },
  }));
  new CfnOutput(stack, 'CulqiSandboxEndpointHost', { value: Fn.select(1, Fn.split(':', Fn.select(0, endpoint.attrDnsEntries))) });
}
