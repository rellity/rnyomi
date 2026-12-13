#!/usr/bin/env node
// Fails if any denylisted identifier appears in the repository (NFR-24).
// Usage: node tools/check-denylist.mjs [rootDir]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP_DIRS = new Set(['node_modules', '.git', 'android', 'ios', 'dist', 'coverage', '.expo']);
const ALLOWED_FILES = new Set(['docs/spec/01-clean-room.md', 'tools/cleanroom-denylist.txt']);
const TEXT_EXT = /\.(md|txt|json|js|mjs|cjs|ts|tsx|jsx|kt|java|xml|gradle|yml|yaml|sql|html|css)$/i;

export function loadDenylist(file) {
  return readFileSync(file, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildMatcher(terms) {
  return new RegExp(`(?<![\\w.])(?:${terms.map(escape).join('|')})(?![\\w])`, 'i');
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) yield* walk(full);
    else if (TEXT_EXT.test(name) && !name.endsWith('package-lock.json')) yield full;
  }
}

/** @returns {{file: string, line: number, text: string}[]} */
export function scan(rootDir, terms) {
  const matcher = buildMatcher(terms);
  const hits = [];
  for (const file of walk(rootDir)) {
    const rel = relative(rootDir, file).split(sep).join('/');
    if (ALLOWED_FILES.has(rel)) continue;
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((text, i) => {
        if (matcher.test(text)) hits.push({ file: rel, line: i + 1, text: text.trim() });
      });
  }
  return hits;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? join(fileURLToPath(import.meta.url), '..', '..'));
  const terms = loadDenylist(join(root, 'tools', 'cleanroom-denylist.txt'));
  const hits = scan(root, terms);
  if (hits.length) {
    console.error(`Clean-room denylist: ${hits.length} match(es)`);
    for (const h of hits) console.error(`  ${h.file}:${h.line}: ${h.text}`);
    process.exit(1);
  }
  console.log(`Clean-room denylist: OK (${terms.length} terms)`);
}
