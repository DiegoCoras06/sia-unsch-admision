import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';
import { GetFunctionConfigurationCommand, LambdaClient, UpdateFunctionConfigurationCommand } from '@aws-sdk/client-lambda';

const profile = 'sia-unsch-deploy';
const region = 'us-east-2';
const apiFunction = 'SiaUnsch-demo-Api-ApiFunctionCE271BD4-4GpykyOTjAYr';
const portal = 'https://d1rbkzu153dwg3.cloudfront.net';
const endpointPattern = /^vpce-[a-z0-9-]+\.lambda\.us-east-2\.vpce\.amazonaws\.com$/;

for (const key of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_DEFAULT_PROFILE']) delete process.env[key];
process.env.AWS_PROFILE = profile;
const client = new LambdaClient({ region });
const baseInput = { FunctionName: apiFunction };
const readConfiguration = () => client.send(new GetFunctionConfigurationCommand(baseInput));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function update(variables, revision) {
  await client.send(new UpdateFunctionConfigurationCommand({ ...baseInput, RevisionId: revision, Environment: { Variables: variables } }));
  for (let i = 0; i < 20; i++) {
    await delay(2500);
    const next = await readConfiguration();
    if (next.LastUpdateStatus === 'Failed') throw Error('ACTUALIZACION_NO_APLICADA');
    if (next.LastUpdateStatus === 'Successful') return next;
  }
  throw Error('ACTUALIZACION_PENDIENTE');
}

async function verify(expected) {
  const options = await fetch(`${portal}/api/v1/inscriptions/options`, { signal: AbortSignal.timeout(18_000) });
  const health = await fetch(`${portal}/api/v1/health/ready`, { signal: AbortSignal.timeout(18_000) });
  if (!options.ok || !health.ok) throw Error('API_NO_LISTA');
  const status = await fetch(`${portal}/api/v1/health/live`, { signal: AbortSignal.timeout(18_000) });
  if (!status.ok) throw Error('API_NO_LISTA');
  console.log(JSON.stringify({ payments: expected, options: options.status, ready: health.status }));
}

try {
  const mode = process.argv[2];
  if (!['enable', 'disable'].includes(mode)) throw Error('USA_ENABLE_O_DISABLE');
  const sts = spawnSync('aws', ['sts', 'get-caller-identity', '--profile', profile, '--query', 'Account', '--output', 'text'], { encoding: 'utf8', windowsHide: true });
  if (sts.status !== 0 || sts.stdout.trim() !== '601068118284') throw Error('PERFIL_DEL_PROYECTO_NO_VALIDADO');
  const current = await readConfiguration();
  const previous = current.Environment?.Variables ?? {};
  const database = new URL(previous.DATABASE_URL ?? 'https://invalid.invalid');
  if (database.pathname !== '/sia_unsch_demo' || decodeURIComponent(database.username) !== 'sia_demo_lambda' ||
    !database.hostname.endsWith('.us-east-2.rds.amazonaws.com') || previous.APP_ENV !== 'demo' || previous.DB_MAX_CONNECTIONS !== '1' ||
    !previous.DB_SSL_CA || previous.IDENTITY_PROVIDER !== 'mock' || previous.S3_KEY_PREFIX !== 'sia-unsch-demo') throw Error('AISLAMIENTO_NO_VALIDADO');
  const variables = { ...previous, PAYMENTS_PROVIDER: 'mock' };
  delete variables.CULQI_PUBLIC_KEY;
  delete variables.CULQI_SECRET_KEY;
  delete variables.CULQI_API_URL;
  delete variables.CULQI_SANDBOX_FUNCTION;
  delete variables.CULQI_SANDBOX_ENDPOINT;
  if (mode === 'enable') {
    const local = parseEnv(await readFile(new URL('../../apps/backend/.env.rds', import.meta.url), 'utf8'));
    const endpoint = spawnSync('aws', ['cloudformation', 'describe-stacks', '--stack-name', 'SiaUnsch-demo-Api', '--profile', profile, '--region', region,
      '--query', 'Stacks[0].Outputs[?OutputKey==`CulqiSandboxEndpointHost`].OutputValue', '--output', 'text'], { encoding: 'utf8', windowsHide: true });
    const hostname = endpoint.stdout.trim();
    if (endpoint.status !== 0 || !endpointPattern.test(hostname)) throw Error('ENDPOINT_DE_CULQI_NO_VALIDADO');
    if (!/^pk_test_[A-Za-z0-9]+$/.test(local.CULQI_PUBLIC_KEY ?? '')) throw Error('LLAVE_PUBLICA_TEST_NO_VALIDADA');
    Object.assign(variables, { PAYMENTS_PROVIDER: 'culqi-sandbox', CULQI_PUBLIC_KEY: local.CULQI_PUBLIC_KEY,
      CULQI_SANDBOX_FUNCTION: 'SiaUnsch-demo-Api-CulqiSandbox', CULQI_SANDBOX_ENDPOINT: `https://${hostname}` });
  }
  const applied = await update(variables, current.RevisionId);
  try {
    await verify(variables.PAYMENTS_PROVIDER);
  } catch (error) {
    await update(previous, applied.RevisionId);
    throw error;
  }
} catch (error) {
  const safe = /^[A-Z_]+$/.test(error.message) ? error.message : error.name;
  console.error(safe);
  process.exitCode = 1;
}
