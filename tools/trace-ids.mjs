#!/usr/bin/env node
// Requirement traceability (docs/spec/08-acceptance.md §Traceability).
//  - FAILS if an ID defined in the spec (**XXX-NN**) is missing from 08, or vice versa.
//  - FAILS if an ID whose acceptance levels include U or I has no test tagged `@req XXX-NN`.
//  - REPORTS the untagged IDs (device, E2E, manual and perf levels) with their levels.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] ?? join(fileURLToPath(import.meta.url), '..', '..'));
const specDir = join(root, 'docs', 'spec');
const ID = /\b(?:DAT|PLG|ARC|LIB|BRW|DET|RDR|DL|HIS|LOC|SET|NFR|MHN|TRN)-\d{2}\b/g;

function* walk(dir, filter) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full, filter);
    else if (filter(name)) yield full;
  }
}

const defined = new Set();
for (const file of walk(specDir, (n) => n.endsWith('.md') && n !== '08-acceptance.md')) {
  for (const m of readFileSync(file, 'utf8').matchAll(/\*\*([A-Z]{2,3}-\d{2})\*\*/g)) defined.add(m[1]);
}

const acceptance = new Map(); // id -> levels column
for (const line of readFileSync(join(specDir, '08-acceptance.md'), 'utf8').split('\n')) {
  const m = line.match(/^\| ([A-Z]{2,3}-\d{2}) \|.*\| ([^|]*) \|\s*$/);
  if (m) acceptance.set(m[1], m[2].trim());
}

const tested = new Set();
for (const file of walk(join(root, 'src'), (n) => /\.test\.(ts|tsx)$/.test(n))) {
  for (const m of readFileSync(file, 'utf8').matchAll(/@req\s+((?:[A-Z]{2,3}-\d{2}[ ,]*)+)/g)) {
    for (const id of m[1].match(ID) ?? []) tested.add(id);
  }
}
for (const file of walk(join(root, 'tools'), (n) => /\.test\.(ts|tsx|mjs)$/.test(n))) {
  for (const id of readFileSync(file, 'utf8').match(/@req\s+[A-Z]{2,3}-\d{2}/g) ?? []) tested.add(id.slice(5).trim());
}

const missingFromAcceptance = [...defined].filter((id) => !acceptance.has(id));
const undefinedInAcceptance = [...acceptance.keys()].filter((id) => !defined.has(id));
const unknownTags = [...tested].filter((id) => !defined.has(id));
const automatable = (levels) => /\b[UI]\b/.test(levels);
const untagged = [...acceptance].filter(([id]) => !tested.has(id));
const untaggedAutomatable = untagged.filter(([, levels]) => automatable(levels)).map(([id]) => id);

console.log(`Requirements: ${defined.size} defined, ${tested.size} with tagged tests.`);
console.log(`Tagged: ${[...tested].sort().join(', ') || '(none)'}`);
const manual = untagged.filter(([, levels]) => !automatable(levels));
if (manual.length) console.log(`Not automated here (device/E2E/manual/perf): ${manual.map(([id, l]) => `${id} [${l}]`).join(', ')}`);

let failed = false;
const report = (label, ids) => {
  if (ids.length) {
    failed = true;
    console.error(`${label}: ${ids.sort().join(', ')}`);
  }
};
report('Defined in spec but missing from 08-acceptance.md', missingFromAcceptance);
report('Listed in 08-acceptance.md but never defined', undefinedInAcceptance);
report('Tests tag unknown requirement IDs', unknownTags);
report('Unit/integration-level IDs without a tagged test', untaggedAutomatable);
process.exit(failed ? 1 : 0);
