import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';
import { CreateSecretCommand, PutSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const name = 'sia-unsch/demo/culqi-sandbox';
const profile = 'sia-unsch-deploy';
const region = 'us-east-2';
const account = '601068118284';

try {
  const operation = process.argv[2] ?? 'verify';
  if (!['verify', 'prepare-secret'].includes(operation)) throw Error('OPERACION_NO_RECONOCIDA');
  const local = parseEnv(await readFile(new URL('../../apps/backend/.env.rds', import.meta.url), 'utf8'));
  const publicKey = local.CULQI_PUBLIC_KEY?.trim();
  const secretKey = local.CULQI_SECRET_KEY?.trim();
  if (!/^pk_test_[A-Za-z0-9]+$/.test(publicKey ?? '') || !/^sk_test_[A-Za-z0-9]+$/.test(secretKey ?? '')) {
    throw Error('SE_REQUIEREN_LLAVES_CULQI_TEST');
  }
  const r = await fetch('https://api.culqi.com/v2/charges?limit=1', {
    headers: { Authorization: `Bearer ${secretKey}`, Accept: 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(12000),
  });
  await r.body?.cancel();
  console.log(JSON.stringify({ culqiSandbox: r.status }));
  if (!r.ok) throw Error('CULQI_SANDBOX_NO_VERIFICADO');
  if (operation === 'prepare-secret') {
    for (const key of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_DEFAULT_PROFILE']) delete process.env[key];
    process.env.AWS_PROFILE = profile;
    const sts = spawnSync('aws', ['sts', 'get-caller-identity', '--profile', profile, '--query', 'Account', '--output', 'text'], { encoding: 'utf8', windowsHide: true });
    if (sts.status !== 0 || sts.stdout.trim() !== account) throw Error('PERFIL_DEL_PROYECTO_NO_VALIDADO');
    const client = new SecretsManagerClient({ region });
    const SecretString = JSON.stringify({ publicKey, secretKey });
    let saved;
    try {
      saved = await client.send(new CreateSecretCommand({ Name: name, SecretString, Tags: [
        { Key: 'Project', Value: 'sia-unsch-admision' }, { Key: 'Environment', Value: 'demo' },
      ] }));
    } catch (error) {
      if (error.name !== 'ResourceExistsException') throw error;
      saved = await client.send(new PutSecretValueCommand({ SecretId: name, SecretString }));
    }
    console.log(JSON.stringify({ arn: saved.ARN }));
  }
} catch (error) {
  const safe = /^[A-Z_]+$/.test(error.message) ? error.message : error.name;
  console.error(safe);
  process.exitCode = 1;
}
