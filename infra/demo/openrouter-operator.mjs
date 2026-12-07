import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { CreateSecretCommand, PutSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const account = '601068118284';
const region = 'us-east-2';
const profile = 'sia-unsch-deploy';
const name = 'sia-unsch/demo/openrouter';

try {
  const operation = process.argv[2];
  if (!['verify', 'prepare-secret'].includes(operation)) throw new Error('USA_VERIFY_O_PREPARE_SECRET');
  const apiKey = readFileSync(0, 'utf8').trim();
  if (!/^sk-or-v1-[a-f0-9]+$/.test(apiKey)) throw new Error('FORMATO_DE_LLAVE_INVALIDO');

  const response = await fetch('https://openrouter.ai/api/v1/key', {
    headers: { Authorization: `Bearer ${apiKey}` }, redirect: 'error', signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error('LLAVE_NO_VERIFICADA');
  const { data } = await response.json();
  const lifetime = Date.parse(data?.expires_at ?? '') - Date.now();
  if (typeof data?.limit !== 'number' || data.limit <= 0 || data.limit > 0.5 ||
    data.limit_reset != null || !(data.limit_remaining > 0) || !(lifetime > 0 && lifetime <= 7 * 86_400_000)) {
    throw new Error('REQUIERE_LIMITE_SIN_REINICIO_Y_VENCIMIENTO');
  }
  console.log(JSON.stringify({ verified: true, limitUsd: data.limit, expiresAt: data.expires_at }));

  if (operation === 'prepare-secret') {
    for (const key of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_DEFAULT_PROFILE']) delete process.env[key];
    process.env.AWS_PROFILE = profile;
    const sts = spawnSync('aws', ['sts', 'get-caller-identity', '--profile', profile, '--query', 'Account', '--output', 'text'],
      { encoding: 'utf8', windowsHide: true });
    if (sts.status !== 0 || sts.stdout.trim() !== account) throw new Error('PERFIL_AWS_NO_VALIDADO');
    const client = new SecretsManagerClient({ region });
    const SecretString = JSON.stringify({ apiKey });
    let saved;
    try {
      saved = await client.send(new CreateSecretCommand({ Name: name, SecretString, Tags: [
        { Key: 'Project', Value: 'sia-unsch-admision' }, { Key: 'Environment', Value: 'demo' },
      ] }));
    } catch (error) {
      if (error.name !== 'ResourceExistsException') throw error;
      saved = await client.send(new PutSecretValueCommand({ SecretId: name, SecretString }));
    }
    console.log(JSON.stringify({ secretArn: saved.ARN }));
  }
} catch (error) {
  console.error(/^[A-Z_]+$/.test(error.message) ? error.message : error.name);
  process.exitCode = 1;
}
