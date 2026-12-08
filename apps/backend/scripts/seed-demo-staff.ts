import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import { z } from 'zod';
import { STAFF_ROLES } from '../src/modules/seguridad/domain/permissions.js';
import { passwordIssues } from '../src/modules/usuarios/domain/account-rules.js';
import { Argon2Hasher } from '../src/modules/usuarios/infrastructure/argon2-hasher.js';
import { createPrismaClient } from '../src/shared/db/prisma.js';

const pilot = process.argv[2] === '--pilot';
if (process.argv.length > 2 && (!pilot || process.argv.length !== 3)) throw new Error('Argumentos de entorno inválidos.');
const target = pilot ? 'sia_unsch_piloto' : 'sia_unsch_demo';
const label = pilot ? 'Piloto' : 'Demo';
let database: URL;
try {
  const url = pilot ? parse(readFileSync('.env.rds')).DATABASE_URL : process.env['DATABASE_URL'];
  database = new URL(url ?? '');
} catch {
  throw new Error('Falta una URL PostgreSQL válida para la base lógica de la demo.');
}
const caFile = process.env['DB_SSL_CA'];
const dbUser = decodeURIComponent(database.username);
if (
  !database.hostname.startsWith('admision-unsch-db.') ||
  !database.hostname.endsWith('.us-east-2.rds.amazonaws.com') ||
  (!pilot && (database.pathname !== '/sia_unsch_demo' || dbUser !== 'sia_demo_lambda')) ||
  (pilot && dbUser === 'sia_demo_lambda') ||
  !caFile
) {
  throw new Error('Esta semilla requiere el RDS previsto, credenciales del entorno elegido y la CA.');
}
database.pathname = `/${target}`;
if (pilot) database.search = '';

// El operador proporciona las contraseñas por stdin desde su almacén cifrado. Nunca por argumentos.
let input: unknown;
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  throw new Error('Se esperaba un objeto JSON en la entrada protegida.');
}
const credentials = z.record(z.string(), z.string().min(10).max(128)).safeParse(input);
if (!credentials.success || Object.keys(credentials.data).length !== STAFF_ROLES.length) {
  throw new Error('Se requiere una contraseña de prueba para cada rol de personal.');
}
const hasher = new Argon2Hasher();
const accounts = await Promise.all(
  STAFF_ROLES.map(async (role) => {
    const email = `${role.code.toLowerCase().replaceAll('_', '-')}@personal.${pilot ? 'piloto.' : ''}sia-unsch.example.invalid`;
    const password = credentials.data[role.code];
    if (!password || passwordIssues(password, { email }).length) {
      throw new Error(`La contraseña sintética no cumple los requisitos para ${role.code}.`);
    }
    return { code: role.code, fullName: `${label} ${role.name}`, email, passwordHash: await hasher.hash(password) };
  }),
);

const prisma = createPrismaClient(database.toString(), 1, caFile, pilot);
let phase = 'verificar destino e identidad TLS';
try {
  const [session] = await prisma.$queryRaw<{ database: string; user: string; tls: boolean }[]>`
    SELECT current_database() AS database, current_user AS "user",
      COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false) AS tls`;
  if (session?.database !== target || session.user !== dbUser || !session.tls) {
    throw new Error('La sesión actual no corresponde a la base lógica elegida sobre TLS.');
  }

  phase = 'crear cuentas y asignar roles';
  const created = await prisma.$transaction(async (tx) => {
    let total = 0;
    for (const account of accounts) {
      const role = await tx.role.findUniqueOrThrow({ where: { code: account.code } });
      const existing = await tx.user.findUnique({ where: { email: account.email }, include: { staff: true } });
      if (existing) {
        const assignments = await tx.userRole.findMany({ where: { userId: existing.id } });
        if (
          !existing.staff ||
          existing.type !== 'STAFF' ||
          assignments.length !== 1 ||
          assignments[0]?.roleId !== role.id
        ) {
          throw new Error(`La cuenta sintética existente tiene una configuración inesperada para ${account.code}.`);
        }
        continue;
      }
      const user = await tx.user.create({
        data: {
          email: account.email,
          passwordHash: account.passwordHash,
          type: 'STAFF',
          status: 'ACTIVE',
          staff: { create: { fullName: account.fullName, ...(pilot && { mustChangePassword: true }) } },
        },
      });
      await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });
      total += 1;
    }
    return total;
  }, pilot ? { maxWait: 10_000, timeout: 30_000 } : undefined);
  console.log(JSON.stringify({ ...(pilot && { database: target }), created, unchanged: accounts.length - created }));
} catch (error) {
  const diagnostic = error as { code?: string; cause?: { code?: string } };
  const raw = diagnostic.code ?? diagnostic.cause?.code;
  const code = typeof raw === 'string' && /^[A-Z0-9_]{2,40}$/.test(raw) ? ` (${raw})` : '';
  throw new Error(`No se aplicó la semilla al ${phase}${code}. Verifica el acceso desde este equipo.`);
} finally {
  await prisma.$disconnect();
}
