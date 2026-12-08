import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import { CreateSecretCommand, PutSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const profile = 'sia-unsch-deploy';
const region = 'us-east-2';
const secretName = 'sia-unsch/demo/apiperu-preview';
const functionName = 'SiaUnsch-demo-Api-IdentityPreview';
const expectedAccount = '601068118284';
const portal = 'https://d1rbkzu153dwg3.cloudfront.net';

function credentialsProfile() {
  const env = { ...process.env, AWS_PROFILE: profile };
  for (const key of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_DEFAULT_PROFILE']) delete env[key];
  const sts = spawnSync('aws', ['sts', 'get-caller-identity', '--profile', profile, '--query', 'Account', '--output', 'text', '--no-cli-pager'],
    { env, encoding: 'utf8', windowsHide: true });
  if (sts.status !== 0 || sts.stdout.trim() !== expectedAccount) throw new Error('PERFIL_DEL_PROYECTO_NO_VALIDADO');
  process.env.AWS_PROFILE = profile;
  for (const key of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_DEFAULT_PROFILE']) delete process.env[key];
}

export function readPreflight() {
  const script = `$p=Join-Path (Get-Location) 'apps/backend/.env.aws-apiperu-preflight.dpapi'; ` +
    `$s=ConvertTo-SecureString ([IO.File]::ReadAllText($p).Trim()); $b=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); ` +
    `try{[Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($b))}finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b);$s.Dispose()}`;
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true });
  if (run.status !== 0 || !run.stdout) throw new Error('FALTA_VALIDACION_DPAPI');
  const fields = JSON.parse(run.stdout);
  const verified = Date.parse(fields.verifiedAt);
  if (!Number.isFinite(verified) || verified < Date.now() - 86400_000 || !/^\S{8,}$/.test(fields.token) || !/^\d{8}$/.test(fields.dni)) {
    throw new Error('VALIDACION_DPAPI_EXPIRADA_O_INVALIDA');
  }
  return fields;
}

export async function prepareSecret() {
  const { token } = readPreflight();
  credentialsProfile();
  const secrets = new SecretsManagerClient({ region });
  const value = JSON.stringify({ apiPeruToken: token, invitationKey: randomBytes(32).toString('hex') });
  try {
    const result = await secrets.send(new CreateSecretCommand({
      Name: secretName, Description: 'Consulta de identidad autorizada de la demo SIA-UNSCH', SecretString: value,
      Tags: [{ Key: 'Project', Value: 'sia-unsch-admision' }, { Key: 'Environment', Value: 'demo' }],
    }));
    return { secretArn: result.ARN, status: 'CREATED' };
  } catch (error) {
    if (error.name !== 'ResourceExistsException') throw error;
    const result = await secrets.send(new PutSecretValueCommand({ SecretId: secretName, SecretString: value }));
    return { secretArn: result.ARN, status: 'UPDATED' };
  }
}

export async function issueInvitation(documentNumber) {
  credentialsProfile();
  const lambda = new LambdaClient({ region });
  const result = await lambda.send(new InvokeCommand({
    FunctionName: functionName, InvocationType: 'RequestResponse',
    Payload: Buffer.from(JSON.stringify({ operation: 'issue-invitation', documentNumber, consent: true })),
  }));
  const payload = JSON.parse(Buffer.from(result.Payload ?? '').toString('utf8'));
  if (result.FunctionError || typeof payload.invitation !== 'string') throw new Error('INVITACION_NO_EMITIDA');
  return payload.invitation;
}

async function previewUrl(dni) {
  const invitation = await issueInvitation(dni);
  return `${portal}/inscripcion#dni-demo=${encodeURIComponent(invitation)}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === 'prepare-secret') {
      console.log(JSON.stringify(await prepareSecret()));
    } else if (process.argv[2] === 'open-preview') {
      const { dni } = readPreflight();
      const url = await previewUrl(dni);
      const browser = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        '$uri = [Console]::In.ReadToEnd(); Start-Process -FilePath $uri -ErrorAction Stop'],
        { input: url, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
      if (browser.status !== 0) throw new Error('NO_SE_PUDO_ABRIR_EL_NAVEGADOR');
      console.log('VISTA_PREVIA_ABIERTA');
    } else if (process.argv[2] === 'issue-link') {
      if (process.stdin.isTTY || process.stdout.isTTY) throw new Error('USA_EL_SCRIPT_OPEN_APIPERU_DEMO');
      const dni = readFileSync(0, 'utf8').trim();
      if (!/^\d{8}$/.test(dni)) throw new Error('DNI_INVALIDO');
      process.stdout.write(await previewUrl(dni));
    } else throw new Error('OPERACION_NO_RECONOCIDA');
  } catch (error) {
    const safe = /^[A-Z_]+$/.test(error.message) ? error.message : error.name;
    console.error(safe);
    process.exitCode = 1;
  }
}
