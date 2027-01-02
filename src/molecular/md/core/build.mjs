// node src/molecular/md/core/build.mjs  - after any change to src/lib.rs. Needs Rust, and its wasm32-unknown-unknown target.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const out = join(tmpdir(), 'victor-md-core');
execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '--target-dir', out], { cwd: here, stdio: 'inherit', env: { ...process.env, RUSTFLAGS: '-C target-feature=+simd128' } });
const made = readFileSync(join(out, 'wasm32-unknown-unknown/release/victor_md.wasm'));
const from = createHash('sha256').update(readFileSync(join(here, 'src/lib.rs'), 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 16);
writeFileSync(join(here, 'made.ts'), `// Made by build.mjs from src/lib.rs. Not to be edited.\nexport const FROM = '${from}';\nexport const CODE =\n  '${made.toString('base64')}';\n`);
console.log(`${made.length} bytes, from ${from}`);
