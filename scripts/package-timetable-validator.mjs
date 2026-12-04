// Build an explicit first-party deployment artifact; no dependencies, config, or credentials.
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.argv.length !== 3) throw Error('Usage: node scripts/package-timetable-validator.mjs <new output directory>');
const out = resolve(process.argv[2]);
const root = fileURLToPath(new URL('../', import.meta.url));
const base = 'src/features/academic';
const files = [
  'scripts/run-timetable-validator.mjs',
  base + '/server/timetable-engine-handler.ts',
  ...['contract', 'index', 'operating', 'preset', 'validate'].map(name => base + '/timetable-validation-engine/' + name + '.ts'),
];
await mkdir(out);
for (const path of files) {
  const dest = resolve(out, path);
  await mkdir(dirname(dest), { recursive: true });
  await copyFile(resolve(root, path), dest);
}
