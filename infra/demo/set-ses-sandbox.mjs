import { spawnSync } from 'node:child_process';
import { GetFunctionConfigurationCommand, InvokeCommand, LambdaClient, UpdateFunctionConfigurationCommand } from '@aws-sdk/client-lambda';

const profile = 'sia-unsch-deploy';
const region = 'us-east-2';
const worker = 'SiaUnsch-demo-Worker-EventsWorker240D50A7-as60EgY2Yq3i';
const sample = 'activacion-99900050@example.invalid';
const keys = ['SES_SANDBOX_ENDPOINT', 'SES_SANDBOX_SAMPLE', 'SES_SANDBOX_UNTIL'];

for (const key of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_DEFAULT_PROFILE']) delete process.env[key];
process.env.AWS_PROFILE = profile;
const client = new LambdaClient({ region });
const configuration = () => client.send(new GetFunctionConfigurationCommand({ FunctionName: worker }));

function aws(service, operation, args, query) {
  const result = spawnSync('aws', [service, operation, ...args, '--region', region, '--profile', profile, '--query', query, '--output', 'text'],
    { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw Error('CONSULTA_AWS_NO_VALIDADA');
  return result.stdout.trim();
}

async function update(variables, revision) {
  await client.send(new UpdateFunctionConfigurationCommand({ FunctionName: worker, RevisionId: revision, Environment: { Variables: variables } }));
  for (let poll = 0; poll < 20; poll++) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    const current = await configuration();
    if (current.LastUpdateStatus === 'Failed') throw Error('CONFIGURACION_NO_APLICADA');
    if (current.LastUpdateStatus === 'Successful') return current;
  }
  throw Error('CONFIGURACION_PENDIENTE');
}

try {
  const mode = process.argv[2];
  if (!['enable', 'disable'].includes(mode)) throw Error('USA_ENABLE_O_DISABLE');
  if (aws('sts', 'get-caller-identity', [], 'Account') !== '601068118284') throw Error('CUENTA_NO_VALIDADA');
  const before = await configuration();
  const original = before.Environment?.Variables ?? {};
  const database = new URL(original.DATABASE_URL ?? 'https://invalid.invalid');
  if (database.pathname !== '/sia_unsch_demo' || decodeURIComponent(database.username) !== 'sia_demo_lambda' || !original.DB_SSL_CA ||
    original.APP_ENV !== 'demo' || original.EMAIL_PROVIDER !== 'console' || original.S3_KEY_PREFIX !== 'sia-unsch-demo' ||
    !original.SQS_QUEUE_URL?.endsWith('/sia-unsch-demo-events')) throw Error('WORKER_NO_AISLADO');
  const next = { ...original };
  for (const key of keys) delete next[key];
  if (mode === 'enable') {
    const stack = ['--stack-name', 'SiaUnsch-demo-Api'];
    const host = aws('cloudformation', 'describe-stacks', stack, 'Stacks[0].Outputs[?OutputKey==`CulqiSandboxEndpointHost`].OutputValue');
    const until = aws('cloudformation', 'describe-stacks', stack, 'Stacks[0].Parameters[?ParameterKey==`SesSandboxUntil`].ParameterValue');
    const left = Date.parse(until) - Date.now();
    const mailboxUntil = Date.parse(original.DEMO_MAILBOX_UNTIL ?? '');
    if (!/^vpce-[a-z0-9-]+\.lambda\.us-east-2\.vpce\.amazonaws\.com$/.test(host) || !Number.isFinite(left) ||
      left <= 0 || left > 7 * 86_400_000 || !Number.isFinite(mailboxUntil) || mailboxUntil <= Date.now() || !original.DEMO_MAILBOX_KEY) {
      throw Error('VENTANA_O_ENDPOINT_NO_VALIDADO');
    }
    Object.assign(next, { SES_SANDBOX_ENDPOINT: `https://${host}`, SES_SANDBOX_SAMPLE: sample, SES_SANDBOX_UNTIL: until });
  }
  const applied = await update(next, before.RevisionId);
  try {
    const health = await client.send(new InvokeCommand({ FunctionName: worker, Payload: Buffer.from('{"task":"health.check"}') }));
    const status = JSON.parse(Buffer.from(health.Payload ?? []).toString('utf8'));
    if (health.FunctionError || status.database !== 'sia_unsch_demo' || status.tls !== true) throw Error('WORKER_NO_LISTO');
    console.log(JSON.stringify({ mode, database: status.database, tls: status.tls }));
  } catch (error) {
    await update(original, applied.RevisionId);
    throw error;
  }
} catch (error) {
  console.error(/^[A-Z_]+$/.test(error.message) ? error.message : error.name);
  process.exitCode = 1;
}
