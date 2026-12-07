import { spawnSync } from 'node:child_process';
import { GetFunctionConfigurationCommand, LambdaClient, UpdateFunctionConfigurationCommand } from '@aws-sdk/client-lambda';

const profile = 'sia-unsch-deploy';
const region = 'us-east-2';
const FunctionName = 'SiaUnsch-demo-Api-ApiFunctionCE271BD4-4GpykyOTjAYr';
const portal = 'https://d1rbkzu153dwg3.cloudfront.net';
const stack = 'SiaUnsch-demo-Api';

function aws(service, operation, args, query) {
  const result = spawnSync('aws', [service, operation, ...args, '--region', region, '--profile', profile, '--query', query, '--output', 'text'],
    { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error('CONSULTA_AWS_NO_VALIDADA');
  return result.stdout.trim();
}

for (const name of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_DEFAULT_PROFILE']) delete process.env[name];
process.env.AWS_PROFILE = profile;
const client = new LambdaClient({ region });
const configuration = () => client.send(new GetFunctionConfigurationCommand({ FunctionName }));

async function update(Variables, RevisionId) {
  await client.send(new UpdateFunctionConfigurationCommand({ FunctionName, RevisionId, Environment: { Variables } }));
  for (let i = 0; i < 20; i++) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    const current = await configuration();
    if (current.LastUpdateStatus === 'Successful' && current.State === 'Active') return current;
    if (current.LastUpdateStatus === 'Failed') throw new Error('ACTUALIZACION_NO_APLICADA');
  }
  throw new Error('ACTUALIZACION_PENDIENTE');
}

async function verify(expected) {
  let last;
  for (let attempt = 0; attempt < 5; attempt++) {
    const [ready, suggestions] = await Promise.all(['/health/ready', '/assistant/suggestions'].map(path =>
      fetch(`${portal}/api/v1${path}`, { signal: AbortSignal.timeout(12_000) }).catch(() => undefined)));
    const body = suggestions?.ok ? await suggestions.json().catch(() => null) : null;
    last = { readiness: ready?.status, suggestions: suggestions?.status, aiEnabled: body?.data?.aiEnabled };
    if (ready?.ok && suggestions?.ok && last.aiEnabled === expected) return last;
    await new Promise(resolve => setTimeout(resolve, 2500));
  }
  console.error(JSON.stringify(last));
  throw new Error('API_NO_LISTA');
}

try {
  const mode = process.argv[2];
  if (!['enable', 'disable'].includes(mode)) throw new Error('USA_ENABLE_O_DISABLE');
  if (aws('sts', 'get-caller-identity', [], 'Account') !== '601068118284') throw new Error('PERFIL_AWS_NO_VALIDADO');
  const before = await configuration();
  const original = before.Environment?.Variables ?? {};
  const database = new URL(original.DATABASE_URL ?? 'https://invalid.invalid');
  if (database.pathname !== '/sia_unsch_demo' || decodeURIComponent(database.username) !== 'sia_demo_lambda' ||
    !original.DB_SSL_CA || original.DB_MAX_CONNECTIONS !== '1' || original.APP_ENV !== 'demo' ||
    original.S3_KEY_PREFIX !== 'sia-unsch-demo' || original.OPENROUTER_API_KEY) throw new Error('API_NO_AISLADA');

  const next = { ...original };
  delete next.OPENROUTER_DEMO_UNTIL;
  if (mode === 'enable') {
    const args = ['--stack-name', stack];
    const endpoint = aws('cloudformation', 'describe-stacks', args, 'Stacks[0].Outputs[?OutputKey==`CulqiSandboxEndpointHost`].OutputValue');
    const until = aws('cloudformation', 'describe-stacks', args, 'Stacks[0].Parameters[?ParameterKey==`OpenRouterDemoUntil`].ParameterValue');
    const remaining = Date.parse(until) - Date.now();
    if (!/^vpce-[a-z0-9-]+\.lambda\.us-east-2\.vpce\.amazonaws\.com$/.test(endpoint) ||
      original.CULQI_SANDBOX_ENDPOINT !== `https://${endpoint}` || !(remaining > 0 && remaining <= 7 * 86_400_000)) {
      throw new Error('VENTANA_O_ENDPOINT_NO_VALIDADO');
    }
    next.OPENROUTER_DEMO_UNTIL = until;
  }

  const applied = await update(next, before.RevisionId);
  try {
    const status = await verify(mode === 'enable');
    console.log(JSON.stringify({ mode, ...status }));
  } catch (error) {
    await update(original, applied.RevisionId);
    throw error;
  }
} catch (error) {
  console.error(/^[A-Z_]+$/.test(error.message) ? error.message : error.name);
  process.exitCode = 1;
}
