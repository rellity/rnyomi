/**
 * @jest-environment node
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repoRoot = join(__dirname, '..', '..');
const script = join(repoRoot, 'tools', 'check-denylist.mjs');
const denylistFile = join(repoRoot, 'tools', 'cleanroom-denylist.txt');
const terms = readFileSync(denylistFile, 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));

const run = (root: string) => spawnSync(process.execPath, [script, root], { encoding: 'utf8' });

describe('@req NFR-24 clean-room denylist check', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'rnyomi-deny-'));
    mkdirSync(join(root, 'tools'));
    mkdirSync(join(root, 'src'));
    mkdirSync(join(root, 'docs', 'spec'), { recursive: true });
    cpSync(denylistFile, join(root, 'tools', 'cleanroom-denylist.txt'));
    writeFileSync(join(root, 'src', 'ok.ts'), 'export const isManga = true; // substring, not a whole word\n');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('passes on a clean tree', () => {
    const r = run(root);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });

  it.each(terms)('fails when "%s" is injected into source', (term) => {
    writeFileSync(join(root, 'src', 'bad.ts'), `// adapted from ${term} code\n`);
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('src/bad.ts:1');
  });

  it('allows the provenance note in 01-clean-room.md', () => {
    writeFileSync(join(root, 'docs', 'spec', '01-clean-room.md'), `Inspired by ${terms[0]}.\n`);
    expect(run(root).status).toBe(0);
  });

  it('the real repository is clean', () => {
    const r = run(repoRoot);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });
});
