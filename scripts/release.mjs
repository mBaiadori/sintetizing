import { execSync } from 'node:child_process';
import console from 'node:console';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pkgPath = path.join(rootDir, 'package.json');

const bumpType = process.argv[2];
if (bumpType !== 'patch' && bumpType !== 'minor' && bumpType !== 'major') {
  console.error('Uso: node scripts/release.mjs <patch|minor|major>');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
const parts = String(pkg.version).split('.').map(Number);
if (parts.length !== 3 || parts.some((n) => Number.isNaN(n) || n < 0)) {
  console.error(`Versão inválida em package.json: ${pkg.version}`);
  process.exit(1);
}

let [major, minor, patch] = parts;
if (bumpType === 'major') {
  major += 1;
  minor = 0;
  patch = 0;
} else if (bumpType === 'minor') {
  minor += 1;
  patch = 0;
} else {
  patch += 1;
}

const nextVersion = `${major}.${minor}.${patch}`;
pkg.version = nextVersion;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf-8');

execSync('git add package.json', { cwd: rootDir, stdio: 'inherit' });
execSync(`git commit -m "chore(release): v${nextVersion}"`, { cwd: rootDir, stdio: 'inherit' });
execSync(`git tag -a "v${nextVersion}" -m "Release v${nextVersion}"`, {
  cwd: rootDir,
  stdio: 'inherit',
});

console.log(`\nRelease v${nextVersion} criada com sucesso!`);
console.log('Para enviar ao remoto: git push --follow-tags');
