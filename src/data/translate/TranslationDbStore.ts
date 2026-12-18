import type { TranslationStore } from '../../domain/translate/TranslationService';
import type { GlossaryEntry, PageTranslation, Region, SeriesMemory } from '../../domain/translate/types';
import type { Database } from '../db/driver';

const parse = <T>(s: string, fallback: T): T => {
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

/** TRN-01/02 storage: translated pages and per-series memory in SQLite. */
export class TranslationDbStore implements TranslationStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {}

  page(chapterId: number, index: number, lang: string): PageTranslation | null {
    const r = this.db.get<{ width: number; height: number; regions: string }>(
      'SELECT width, height, regions FROM translation_page WHERE chapterId = ? AND pageIndex = ? AND lang = ?',
      [chapterId, index, lang],
    );
    return r ? { width: r.width, height: r.height, regions: parse<Region[]>(r.regions, []) } : null;
  }

  chapter(chapterId: number, lang: string): Map<number, PageTranslation> {
    const rows = this.db.all<{ pageIndex: number; width: number; height: number; regions: string }>(
      'SELECT pageIndex, width, height, regions FROM translation_page WHERE chapterId = ? AND lang = ? ORDER BY pageIndex',
      [chapterId, lang],
    );
    return new Map(rows.map((r) => [r.pageIndex, { width: r.width, height: r.height, regions: parse<Region[]>(r.regions, []) }]));
  }

  savePage(chapterId: number, index: number, lang: string, model: string, t: PageTranslation): void {
    this.db.run(
      `INSERT INTO translation_page (chapterId, pageIndex, lang, model, width, height, regions, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(chapterId, pageIndex, lang) DO UPDATE SET model = excluded.model, width = excluded.width, height = excluded.height,
         regions = excluded.regions, createdAt = excluded.createdAt`,
      [chapterId, index, lang, model, t.width, t.height, JSON.stringify(t.regions), this.now()],
    );
  }

  memory(mangaId: number, lang: string): SeriesMemory {
    const r = this.db.get<{ glossary: string; summary: string }>('SELECT glossary, summary FROM translation_memory WHERE mangaId = ? AND lang = ?', [mangaId, lang]);
    return r ? { glossary: parse<GlossaryEntry[]>(r.glossary, []), summary: r.summary } : { glossary: [], summary: '' };
  }

  saveMemory(mangaId: number, lang: string, m: SeriesMemory): void {
    this.db.run(
      `INSERT INTO translation_memory (mangaId, lang, glossary, summary, updatedAt) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(mangaId, lang) DO UPDATE SET glossary = excluded.glossary, summary = excluded.summary, updatedAt = excluded.updatedAt`,
      [mangaId, lang, JSON.stringify(m.glossary), m.summary, this.now()],
    );
  }

  enabled(mangaId: number): boolean {
    return !!this.db.get<{ translate: number }>('SELECT translate FROM manga WHERE id = ?', [mangaId])?.translate;
  }

  setEnabled(mangaId: number, on: boolean): void {
    this.db.run('UPDATE manga SET translate = ? WHERE id = ?', [on ? 1 : 0, mangaId]);
  }

  /** Forgets a series' translations and memory (start over). */
  clearSeries(mangaId: number): void {
    this.db.run('DELETE FROM translation_page WHERE chapterId IN (SELECT id FROM chapter WHERE mangaId = ?)', [mangaId]);
    this.db.run('DELETE FROM translation_memory WHERE mangaId = ?', [mangaId]);
  }
}
