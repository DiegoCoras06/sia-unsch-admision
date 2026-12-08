import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import pg from 'pg';
import { CreateSecretCommand, DescribeSecretCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const account = '601068118284';
const profile = 'sia-unsch-deploy';
const region = 'us-east-2';
const database = 'sia_unsch_piloto';
const role = 'sia_pilot_lambda';
const secretName = 'sia-unsch/piloto/runtime';
const local = (path) => new URL(path, import.meta.url);
const credential = () => randomBytes(32).toString('hex');
let phase = 'preflight';

function scramVerifier(password) {
  const salt = randomBytes(16);
  const iterations = 4096;
  const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const mac = (label) => createHmac('sha256', salted).update(label).digest();
  const stored = createHash('sha256').update(mac('Client Key')).digest('base64');
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${stored}:${mac('Server Key').toString('base64')}`;
}

async function withDatabase(options, name, run) {
  const client = new pg.Client({ ...options, database: name, application_name: 'sia_piloto_dba' });
  try {
    await client.connect();
    const proof = await client.query('SELECT current_database() AS database, ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()');
    assert.deepEqual(proof.rows, [{ database: name, ssl: true }]);
    return await run(client);
  } finally {
    await client.end().catch(() => {});
  }
}

async function main() {
  if (process.argv[2] !== '--apply') throw new Error('Se requiere autorización antes de activar el rol y crear el secreto.');
  const env = parse(readFileSync(local('../../apps/backend/.env.rds')));
  const source = new URL(env.DATABASE_URL);
  assert.ok(/^admision-unsch-db\.[a-z0-9]+\.us-east-2\.rds\.amazonaws\.com$/.test(source.hostname));
  assert.equal(Number(source.port || 5432), 5432);
  assert.ok(source.username && source.password);
  const options = {
    host: source.hostname, port: 5432, user: decodeURIComponent(source.username),
    password: decodeURIComponent(source.password), connectionTimeoutMillis: 12000,
    ssl: { ca: readFileSync(local('../../apps/backend/certs/global-bundle.pem'), 'utf8'),
      rejectUnauthorized: true, servername: source.hostname },
  };
  const audit = readFileSync(local('postgresql/03-audit-existing.sql'), 'utf8').replace(/^\\set[^\r\n]*\r?\n/gm, '');
  for (const name of ['postgres', 'sia_unsch_demo']) await withDatabase(options, name, (client) => client.query(audit));
  await withDatabase(options, database, async (client) => {
    const state = await client.query(`SELECT rolcanlogin AS login, rolconnlimit AS max_connections,
      rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit AS elevated,
      EXISTS(SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid) AS membership,
      has_database_privilege(rolname, current_database(), 'CONNECT') AS connect FROM pg_roles WHERE rolname = $1`, [role]);
    assert.deepEqual(state.rows, [{ login: false, max_connections: 5, elevated: false, membership: false, connect: true }]);
    const migration = await client.query('SELECT count(*)::int AS total FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL');
    assert.equal(migration.rows[0].total, 21);
  });

  phase = 'verificar cuenta AWS';
  process.env.AWS_PROFILE = profile;
  for (const name of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_DEFAULT_PROFILE']) delete process.env[name];
  const awsAccount = execFileSync('aws', ['sts','get-caller-identity','--profile',profile,'--query','Account','--output','text','--no-cli-pager'],
    { encoding: 'utf8', stdio: ['ignore','pipe','pipe'], timeout: 25_000 }).trim();
  assert.equal(awsAccount, account);
  const secrets = new SecretsManagerClient({ region, maxAttempts: 2 });
  phase = 'verificar secreto exclusivo';
  try {
    await secrets.send(new DescribeSecretCommand({ SecretId: secretName }));
    throw new Error('Ya existe un secreto para el piloto. Requiere conciliación antes de escribir.');
  } catch (error) {
    if (error.name !== 'ResourceNotFoundException') throw error;
  }

  const password = credential();
  const runtimeUrl = new URL(`postgresql://${role}:${password}@${source.hostname}:${options.port}/${database}`);
  phase = 'guardar credenciales';
  const secret = await secrets.send(new CreateSecretCommand({
    Name: secretName,
    Description: 'Credenciales exclusivas de la API y del Worker del piloto académico de SIA-UNSCH',
    SecretString: JSON.stringify({
      databaseUrl: runtimeUrl.toString(), jwtSecret: credential(), identityTokenSecret: credential(), hmacSecret: credential(),
    }),
  }));
  assert.ok(secret.ARN?.startsWith(`arn:aws:secretsmanager:${region}:${account}:secret:${secretName}-`));
  let enabled = false;
  try {
    phase = 'habilitar y verificar el rol piloto';
    await withDatabase(options, database, async (client) => {
      await client.query(`ALTER ROLE sia_pilot_lambda PASSWORD '${scramVerifier(password)}'`);
      enabled = true;
      await client.query('ALTER ROLE sia_pilot_lambda LOGIN');
    });
    await withDatabase({ ...options, user: role, password }, database, async (client) => {
      const { rows } = await client.query("SELECT current_user = 'sia_pilot_lambda' AS expected_role, has_schema_privilege(current_user,'inscripciones','USAGE') AS usage");
      assert.deepEqual(rows, [{ expected_role: true, usage: true }]);
    });
  } catch (error) {
    if (enabled) await withDatabase(options, database, (client) => client.query('ALTER ROLE sia_pilot_lambda NOLOGIN'));
    throw error;
  }
  console.log(JSON.stringify({ secret: secretName, role, database, tls: true, connectionLimit: 5 }));
}

main().catch((error) => {
  const category = error.code ?? error.name;
  console.error(JSON.stringify({ phase, category, result: 'interrumpido' }));
  process.exitCode = 1;
});
