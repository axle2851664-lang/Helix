/**
 * Checks that every workspace package is linked into node_modules.
 *
 * TypeScript resolves `@hx/link` and its siblings through symlinks that
 * `npm install` creates. Those links go stale when a branch adds or removes a
 * package, and the failure that follows is a wall of "Cannot find module"
 * errors naming source files — nothing in it mentions node_modules, so it
 * reads as broken code rather than an install that needs rerunning. This
 * turns it into one line that says what to do.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** Every workspace package on disk, by the name other packages import it as. */
export function packagesOnDisk(dir = root) {
  const { workspaces = [] } = read(join(dir, 'package.json'));
  const names = [];
  for (const pattern of workspaces) {
    const [base] = pattern.split('/*');
    if (!existsSync(join(dir, base))) continue;
    for (const entry of readdirSync(join(dir, base))) {
      const manifest = join(dir, base, entry, 'package.json');
      if (existsSync(manifest)) names.push(read(manifest).name);
    }
  }
  return names;
}

export const missingLinks = (names, dir = root) =>
  names.filter((name) => !existsSync(join(dir, 'node_modules', name)));

const missing = missingLinks(packagesOnDisk());
if (missing.length > 0) {
  console.error(
    `\n  ${missing.length} workspace package${missing.length === 1 ? ' is' : 's are'} not linked into node_modules:\n` +
      missing.map((name) => `    ${name}`).join('\n') +
      '\n\n  Run  npm install  and try again.' +
      '\n  (This usually happens after switching branches.)\n',
  );
  process.exit(1);
}
