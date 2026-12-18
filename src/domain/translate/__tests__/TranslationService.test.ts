import { TranslationService, type TranslateJob, type TranslationStore } from '../TranslationService';
import { TranslateError, type PageTranslation, type SeriesMemory, type TranslateInput, type Translator } from '../types';

/** A 1000×1500 PNG header (enough for the size and type checks). */
function png(): Uint8Array {
  const b = new Uint8Array(32);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  b.set([0, 0, 0x03, 0xe8], 16);
  b.set([0, 0, 0x05, 0xdc], 20);
  return b;
}

class MemStore implements TranslationStore {
  pages = new Map<string, PageTranslation>();
  mem = new Map<string, SeriesMemory>();
  page(c: number, i: number, l: string) {
    return this.pages.get(`${c}:${i}:${l}`) ?? null;
  }
  chapter(c: number, l: string) {
    const out = new Map<number, PageTranslation>();
    for (const [k, v] of this.pages) {
      const [cc, i, ll] = k.split(':');
      if (Number(cc) === c && ll === l) out.set(Number(i), v);
    }
    return out;
  }
  savePage(c: number, i: number, l: string, _m: string, t: PageTranslation) {
    this.pages.set(`${c}:${i}:${l}`, t);
  }
  memory(m: number, l: string) {
    return this.mem.get(`${m}:${l}`) ?? { glossary: [], summary: '' };
  }
  saveMemory(m: number, l: string, v: SeriesMemory) {
    this.mem.set(`${m}:${l}`, v);
  }
}

/** Replies with one region per page, saying which page it was; records each input. */
function fakeTranslator(fail?: () => TranslateError | null): Translator & { inputs: TranslateInput[] } {
  const inputs: TranslateInput[] = [];
  return {
    coords: 'original',
    inputs,
    async translate(input) {
      inputs.push(input);
      const e = fail?.();
      if (e) throw e;
      return {
        json: {
          pages: input.pages.map((_, n) => ({ page: n + 1, regions: [{ x: 10, y: 10, width: 100, height: 40, kind: 'speech', original: `o${inputs.length}-${n}`, translation: `t${inputs.length}-${n}` }] })),
          glossary: [{ source: `name${inputs.length}`, target: `Name${inputs.length}`, note: '' }],
          summary: `summary ${inputs.length}`,
        },
        costUsd: 0.01,
      };
    },
  };
}

function setup(translator: Translator | null, pageCount = 10, bytes: (i: number) => Uint8Array | null = () => png()) {
  const store = new MemStore();
  let spent = 0;
  const svc = new TranslationService(store, {
    target: () => 'en',
    sfx: () => false,
    modelLabel: () => 'test',
    translator: () => translator,
    addSpend: (usd) => (spent += usd),
  });
  const job: TranslateJob = {
    series: { id: 7, title: 'Neko', description: 'cats' },
    chapter: { id: 3, name: 'Chapter 1' },
    pageCount,
    pageBytes: async (i) => bytes(i),
  };
  return { svc, store, job, spent: () => spent };
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('@req TRN-02 @req TRN-06 translation queue', () => {
  it('translates the page and the next three in one request, then reuses them', async () => {
    const tr = fakeTranslator();
    const { svc, store, job, spent } = setup(tr);
    svc.request(job, 0);
    expect(svc.state(3, 0).status).toBe('working');
    await settle();
    expect(tr.inputs).toHaveLength(1);
    expect(tr.inputs[0]!.pages.map((p) => p.label)).toEqual(['Page 1: 1000×1500 px', 'Page 2: 1000×1500 px', 'Page 3: 1000×1500 px', 'Page 4: 1000×1500 px']);
    expect(tr.inputs[0]!.context).toContain('Series: Neko');
    expect(svc.state(3, 2)).toMatchObject({ status: 'ready', translation: { width: 1000, height: 1500, regions: [{ translation: 't1-2' }] } });
    expect(store.memory(7, 'en')).toEqual({ glossary: [{ source: 'name1', target: 'Name1', note: '' }], summary: 'summary 1' });
    expect(spent()).toBeCloseTo(0.01);
    // Already done: nothing new.
    svc.request(job, 1);
    await settle();
    expect(tr.inputs).toHaveLength(2); // page 4 (index 4) was not done yet
    expect(tr.inputs[1]!.pages).toHaveLength(1);
    // The next request carries the glossary, the summary and the earlier dialogue.
    expect(tr.inputs[1]!.context).toContain('name1 → Name1');
    expect(tr.inputs[1]!.context).toContain('Story so far: summary 1');
    expect(tr.inputs[1]!.context).toContain('o1-3 → t1-3');
    // A fresh service reads stored pages.
    const again = new TranslationService(store, { target: () => 'en', sfx: () => false, modelLabel: () => 't', translator: () => tr, addSpend: () => undefined });
    expect(again.state(3, 0).status).toBe('ready');
  });

  it('without a key, stops and reports it; retry resumes once a key exists', async () => {
    let translator: Translator | null = null;
    const store = new MemStore();
    const svc = new TranslationService(store, { target: () => 'en', sfx: () => false, modelLabel: () => 't', translator: () => translator, addSpend: () => undefined });
    const job: TranslateJob = { series: { id: 1, title: 'x', description: null }, chapter: { id: 1, name: 'c' }, pageCount: 2, pageBytes: async () => png() };
    svc.request(job, 0);
    await settle();
    expect(svc.problem()?.reason).toBe('no_key');
    expect(svc.state(1, 0).status).toBe('none');
    svc.request(job, 0); // stopped: ignored
    translator = fakeTranslator();
    svc.retry(job, 0);
    await settle();
    expect(svc.problem()).toBeNull();
    expect(svc.state(1, 1).status).toBe('ready');
  });

  it('a failed request marks its pages; retry tries them again', async () => {
    let fail = true;
    const tr = fakeTranslator(() => (fail ? new TranslateError('rate', 'slow down') : null));
    const { svc, job } = setup(tr, 2);
    svc.request(job, 0);
    await settle();
    expect(svc.state(3, 0)).toMatchObject({ status: 'error', error: { reason: 'rate' } });
    svc.request(job, 0); // failed pages wait for retry
    await settle();
    expect(tr.inputs).toHaveLength(1);
    fail = false;
    svc.retry(job, 0);
    await settle();
    expect(svc.state(3, 0).status).toBe('ready');
  });

  it('a rejected key stops everything queued', async () => {
    const tr = fakeTranslator(() => new TranslateError('auth', 'HTTP 401'));
    const { svc, job } = setup(tr, 10);
    svc.request(job, 0, 7); // two requests
    await settle();
    expect(tr.inputs).toHaveLength(1);
    expect(svc.problem()?.reason).toBe('auth');
    expect(svc.state(3, 5).status).toBe('none');
  });

  it('pages that can’t be read are marked and left out of the request', async () => {
    const tr = fakeTranslator();
    const { svc, job } = setup(tr, 3, (i) => (i === 1 ? new Uint8Array([1, 2, 3]) : png()));
    svc.request(job, 0);
    await settle();
    expect(svc.state(3, 1)).toMatchObject({ status: 'error', error: { reason: 'unsupported' } });
    expect(tr.inputs[0]!.pages).toHaveLength(2);
    expect(svc.state(3, 2).status).toBe('ready');
  });

  it('Claude providers label pages with the size Claude reads them at', async () => {
    const tr = { ...fakeTranslator(), coords: 'claude' as const };
    const big = new Uint8Array(32);
    big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    big.set([0, 0, 0x0f, 0x00], 16); // 3840
    big.set([0, 0, 0x08, 0x70], 20); // 2160
    const { svc, job } = setup(tr, 1, () => big);
    svc.request(job, 0);
    await settle();
    expect(tr.inputs[0]!.pages[0]!.label).toBe('Page 1: 2576×1449 px');
    // Boxes come back scaled to the page: 10 px at 2576 wide → 3840 wide.
    const s = svc.state(3, 0);
    expect(s.status === 'ready' && s.translation.regions[0]!.box.x).toBeCloseTo((10 * 3840) / 2576);
  });

  it('cancel drops queued work', async () => {
    const tr = fakeTranslator();
    const { svc, job } = setup(tr, 10);
    svc.request(job, 0, 7);
    svc.cancel();
    await settle();
    expect(svc.state(3, 6).status).toBe('none');
  });
});
