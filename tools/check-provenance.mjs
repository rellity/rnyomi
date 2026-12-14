#!/usr/bin/env node
// Fails if a file copied from another project lacks its attribution header (NFR-24).
// Vendored code lives under the roots listed in VENDORED_ROOTS. Every source file
// there must name its upstream project and licence in its first lines, and NOTICE
// must list that upstream.
// Usage: node tools/check-provenance.mjs [rootDir]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VENDORED_ROOTS = ['eu', 'tachiyomi', 'mihon'].map((p) => `modules/rnyomi-mihon/android/src/main/java/${p}`);
const SOURCE_EXT = /\.(kt|java)$/;
export const HEADER = /^\/\/ Vendored from ([\w./-]+) \((Apache-2\.0|MIT)\)/m;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (SOURCE_EXT.test(name)) yield full;
  }
}

/** @returns {{file: string, problem: string}[]} */
export function scan(rootDir) {
  const notice = existsSync(join(rootDir, 'NOTICE')) ? readFileSync(join(rootDir, 'NOTICE'), 'utf8') : '';
  const problems = [];
  for (const sub of VENDORED_ROOTS) {
    const dir = join(rootDir, sub);
    if (!existsSync(dir)) continue;
    for (const file of walk(dir)) {
      const rel = relative(rootDir, file).split(sep).join('/');
      const head = readFileSync(file, 'utf8').split('\n').slice(0, 5).join('\n');
      const m = HEADER.exec(head);
      if (!m) problems.push({ file: rel, problem: 'missing "// Vendored from <upstream> (<licence>)" header' });
      else if (!notice.includes(m[1])) problems.push({ file: rel, problem: `upstream ${m[1]} is not listed in NOTICE` });
    }
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? join(fileURLToPath(import.meta.url), '..', '..'));
  const problems = scan(root);
  if (problems.length) {
    console.error(`Provenance: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  ${p.file}: ${p.problem}`);
    process.exit(1);
  }
  console.log('Provenance: OK');
}
