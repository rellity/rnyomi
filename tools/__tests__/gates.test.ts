/**
 * @jest-environment node
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repoRoot = join(__dirname, '..', '..');
// Built at runtime so the repo's own trace scan does not read these fixtures as tags.
const tag = (id: string) => `// @${'req'} ${id}\n`;
const node = (script: string, ...args: string[]) =>
  spawnSync(process.execPath, [join(repoRoot, 'tools', script), ...args], { encoding: 'utf8', cwd: repoRoot });

describe('@req NFR-09 APK size gate', () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'rnyomi-apk-'))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('passes under the limit and fails over it', () => {
    const apk = join(dir, 'app.apk');
    writeFileSync(apk, Buffer.alloc(2 * 1024 * 1024));
    expect(node('check-apk-size.mjs', apk, '3').status).toBe(0);
    const over = node('check-apk-size.mjs', apk, '1');
    expect(over.status).toBe(1);
    expect(over.stderr).toMatch(/FAIL/);
  });

  it('fails when an explicit APK path is missing', () => {
    expect(node('check-apk-size.mjs', join(dir, 'missing.apk')).status).toBe(1);
  });
});

describe('@req NFR-23 coverage and traceability gates', () => {
  it('CI runs the coverage gate, and jest enforces the spec floor for domain/ and data/', () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    expect(pkg.scripts.ci).toContain('test:coverage');
    expect(pkg.scripts.ci).toContain('check:trace');
    expect(pkg.scripts['test:coverage']).toContain('--coverage');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const cfg = require(join(repoRoot, 'jest.config.js'));
    for (const dirKey of ['./src/domain/', './src/data/']) {
      expect(cfg.coverageThreshold[dirKey].statements).toBeGreaterThanOrEqual(80);
      expect(cfg.coverageThreshold[dirKey].lines).toBeGreaterThanOrEqual(80);
    }
  });

  describe('trace-ids', () => {
    let root: string;
    const spec = (levels: string) => {
      writeFileSync(join(root, 'docs', 'spec', '05.md'), '- **LIB-01** a\n- **LIB-02** b\n');
      writeFileSync(
        join(root, 'docs', 'spec', '08-acceptance.md'),
        `| ID | Criterion | Levels |\n|---|---|---|\n| LIB-01 | a | U |\n| LIB-02 | b | ${levels} |\n`,
      );
    };
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'rnyomi-trace-'));
      mkdirSync(join(root, 'docs', 'spec'), { recursive: true });
      mkdirSync(join(root, 'src'));
      mkdirSync(join(root, 'tools'));
      writeFileSync(join(root, 'src', 'a.test.ts'), tag('LIB-01'));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('fails when a unit/integration-level ID has no tagged test', () => {
      spec('U, I');
      const r = node('trace-ids.mjs', root);
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/without a tagged test: LIB-02/);
    });

    it('reports, but allows, untagged device/manual-only IDs', () => {
      spec('E, M');
      const r = node('trace-ids.mjs', root);
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/LIB-02 \[E, M\]/);
    });

    it('fails on tags for unknown IDs', () => {
      spec('E');
      writeFileSync(join(root, 'src', 'b.test.ts'), tag('LIB-99'));
      expect(node('trace-ids.mjs', root).status).toBe(1);
    });
  });
});
