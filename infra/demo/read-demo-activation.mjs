import { spawnSync } from 'node:child_process';
import { createDecipheriv, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';

export async function readDemoActivation(email, key) {
  const recipient = email.trim().toLowerCase();
  if (!/^activacion-\d{8}@example\.invalid$/.test(recipient) || !/^[0-9a-f]{64}$/i.test(key)) {
    throw new Error('Usa una dirección sintética de activación y la clave local del buzón.');
  }
  const session = spawnSync(
    'aws',
    [
      'sts', 'assume-role', '--role-arn', 'arn:aws:iam::601068118284:role/cdk-hnb659fds-lookup-role-601068118284-us-east-2',
      '--role-session-name', 'sia-buzon-demo', '--profile', 'sia-unsch-deploy', '--query', 'Credentials', '--output', 'json',
      '--no-cli-pager',
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  if (session.status !== 0) throw new Error('No se pudo iniciar una sesión de lectura con sia-unsch-deploy.');
  const { AccessKeyId, SecretAccessKey, SessionToken } = JSON.parse(session.stdout);
  const s3 = new S3Client({
    region: 'us-east-2',
    credentials: { accessKeyId: AccessKeyId, secretAccessKey: SecretAccessKey, sessionToken: SessionToken },
  });
  const recipientKey = createHash('sha256').update(recipient).digest('hex');
  const output = await s3.send(new GetObjectCommand({
    Bucket: 'admision-unsch-documentos-2027',
    Key: `sia-unsch-demo/buzon-demo/${recipientKey}.bin`,
  }));
  const content = Buffer.from(await output.Body.transformToByteArray());
  if (content.length < 29) throw new Error('El contenido del buzón no es válido.');
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), content.subarray(0, 12));
  decipher.setAAD(Buffer.from(recipientKey));
  decipher.setAuthTag(content.subarray(12, 28));
  const message = JSON.parse(Buffer.concat([decipher.update(content.subarray(28)), decipher.final()]).toString('utf8'));
  const expires = Date.parse(message.expiresAt);
  if (!/^\d{6}$/.test(message.code) || !Number.isFinite(expires) || expires <= Date.now()) {
    throw new Error('El código del buzón venció. Solicita uno nuevo en el portal.');
  }
  return message.code;
}

if (fileURLToPath(import.meta.url) === path.resolve(process.argv[1] ?? '')) {
  try {
    const code = await readDemoActivation(process.argv[2] ?? '', readFileSync(0, 'utf8').trim());
    process.stdout.write(code);
  } catch (error) {
    if (error.name === 'NoSuchKey') process.stderr.write('El código todavía no está disponible. Vuelve a consultar en un minuto.\n');
    else process.stderr.write('No se pudo leer un código vigente del buzón privado.\n');
    process.exitCode = 1;
  }
}
