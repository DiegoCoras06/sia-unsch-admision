import { execFileSync } from 'node:child_process';
import { cp, readFile, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build, type BuildOptions } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const outdir = path.join(root, 'dist');

await rm(outdir, { recursive: true, force: true });

const common = {
  bundle: true,
  external: ['argon2', 'swagger-ui-dist', 'pdfkit'],
  platform: 'node',
  target: 'node22',
  format: 'esm',
  minify: false,
  logLevel: 'info',
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
} satisfies BuildOptions;

// Módulos externos que necesitan sus propios recursos o binarios al ejecutarse.
const runtimePackages = ['argon2', 'swagger-ui-dist', 'pdfkit'];

for (const target of ['api', 'worker']) {
  const targetDir = path.join(outdir, target);
  const outfile = path.join(targetDir, `lambda-${target}.mjs`);
  await build({
    ...common,
    entryPoints: [path.join(root, 'src', `lambda-${target}.ts`)],
    outfile,
  });
  execFileSync(process.execPath, ['--check', outfile], { stdio: 'inherit' });

  for (const folder of ['assets', 'certs']) {
    await cp(path.join(root, folder), path.join(targetDir, folder), { recursive: true });
  }
  if (target === 'api') await cp(path.join(root, 'swagger', 'openapi.json'), path.join(targetDir, 'openapi.json'));
  await copyRuntimeDependencies(runtimePackages, targetDir);
}

for (const target of ['identity', 'culqi', 'ses-sandbox', 'openrouter-demo']) {
  const outfile = path.join(outdir, target, `lambda-${target}.mjs`);
  await build({
    ...common,
    entryPoints: [path.join(root, 'src', `lambda-${target}.ts`)],
    outfile,
  });
  execFileSync(process.execPath, ['--check', outfile], { stdio: 'inherit' });
}

async function copyRuntimeDependencies(packages: string[], targetDir: string): Promise<void> {
  const visit = async (name: string, from: string, destination: string, ancestors: string[]): Promise<void> => {
    // Algunos paquetes de la cadena solo exponen un binario CLI. Busca en los mismos node_modules que Node.
    const lookup = createRequire(path.join(from, 'package.json')).resolve.paths(name) ?? [];
    for (const directory of lookup) {
      const source = await realpath(path.join(directory, name)).catch(() => undefined);
      if (!source) continue;
      if (ancestors.includes(source)) return;

      const installDir = path.join(destination, 'node_modules', name);
      await cp(source, installDir, {
        recursive: true,
        filter: (file) => path.basename(file) !== 'node_modules',
      });
      const manifest = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8')) as {
        dependencies?: Record<string, string>;
      };
      for (const dependency of Object.keys(manifest.dependencies ?? {})) {
        await visit(dependency, source, installDir, [...ancestors, source]);
      }
      return;
    }
    throw new Error(`No se encontró la dependencia Lambda ${name} desde ${from}`);
  };
  for (const name of packages) await visit(name, root, targetDir, []);
}
