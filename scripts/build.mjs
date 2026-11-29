import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

await build({
  entryPoints: ['src/auth.js'],
  outfile: 'assets/auth.js',
  bundle: true,
  minify: true,
  sourcemap: false,
  target: ['es2022'],
  format: 'esm',
  legalComments: 'eof',
});

// Supabase appends its authorization path to the existing Site URL, which ends
// in /confirmed/. Keep that Site URL and all existing confirmation links intact.
await mkdir('confirmed/oauth/consent', { recursive: true });
const consent = await readFile('oauth/consent/index.html', 'utf8');
await writeFile('confirmed/oauth/consent/index.html', consent.replaceAll('../../', '../../../'));
