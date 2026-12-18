/**
 * TRN-01/02: translates reader pages a few at a time, ahead of the reader, one request at
 * a time. Each request carries the series, the glossary and story summary kept for the
 * series, and the dialogue of the pages before; replies update that memory.
 */
import { imageDimensions, sniffImageMime, toBase64 } from '../files/base64';
import { claudeResizedSize } from './coords';
import { contextText, mergeGlossary, readReply, replySchema, systemPrompt, type SentPage, type TargetLanguage } from './prompt';
import { TranslateError, type PageTranslation, type SeriesMemory, type Translator } from './types';

export interface TranslationStore {
  page(chapterId: number, index: number, lang: string): PageTranslation | null;
  /** Pages of a chapter translated into `lang`, by index. */
  chapter(chapterId: number, lang: string): Map<number, PageTranslation>;
  savePage(chapterId: number, index: number, lang: string, model: string, t: PageTranslation): void;
  memory(mangaId: number, lang: string): SeriesMemory;
  saveMemory(mangaId: number, lang: string, m: SeriesMemory): void;
}

export type PageState =
  | { status: 'none' }
  | { status: 'working' }
  | { status: 'ready'; translation: PageTranslation }
  | { status: 'error'; error: TranslateError };

export interface TranslateJob {
  series: { id: number; title: string; description: string | null };
  chapter: { id: number; name: string };
  pageCount: number;
  /** Bytes of a page's image; null when it can't be translated (scrambled tiles, for example). */
  pageBytes(index: number): Promise<Uint8Array | null>;
}

export interface TranslationSettings {
  target(): TargetLanguage;
  sfx(): boolean;
  /** Identifies the model in stored pages. */
  modelLabel(): string;
  /** The current provider's translator, or null without an API key. */
  translator(): Translator | null;
  addSpend(usd: number): void;
}

/** Pages per request: enough context for the model, small enough to answer quickly. */
const BATCH = 4;
/** Lines of earlier dialogue sent along. */
const PREVIOUS_LINES = 40;
/** Images over this are refused by the API (10 MB base64). */
const MAX_IMAGE_BYTES = 7_000_000;

const keyOf = (chapterId: number, index: number) => `${chapterId}:${index}`;

export class TranslationService {
  private readonly states = new Map<string, PageState>();
  private readonly listeners = new Set<() => void>();
  private queue: { job: TranslateJob; indices: number[] }[] = [];
  private running = false;
  private abort = new AbortController();
  /** A problem that stops all translation until settings change (missing or rejected key). */
  private blocked: TranslateError | null = null;

  constructor(
    private readonly store: TranslationStore,
    private readonly settings: TranslationSettings,
  ) {}

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  /** Why translation is stopped, if it is. */
  problem = (): TranslateError | null => this.blocked;

  state(chapterId: number, index: number): PageState {
    const s = this.states.get(keyOf(chapterId, index));
    if (s) return s;
    const stored = this.store.page(chapterId, index, this.settings.target());
    if (stored) {
      const ready: PageState = { status: 'ready', translation: stored };
      this.states.set(keyOf(chapterId, index), ready);
      return ready;
    }
    return { status: 'none' };
  }

  /** Translates the page at `from` and the next `ahead` pages that aren't done or in progress. */
  request(job: TranslateJob, from: number, ahead = 3): void {
    if (this.blocked) return;
    const indices: number[] = [];
    for (let i = Math.max(0, from); i <= Math.min(job.pageCount - 1, from + ahead); i++) {
      if (this.state(job.chapter.id, i).status === 'none') indices.push(i);
    }
    if (!indices.length) return;
    for (const i of indices) this.states.set(keyOf(job.chapter.id, i), { status: 'working' });
    for (let k = 0; k < indices.length; k += BATCH) this.queue.push({ job, indices: indices.slice(k, k + BATCH) });
    this.emit();
    void this.pump();
  }

  /** Tries failed pages again (and lifts a stop after the key was fixed). */
  retry(job: TranslateJob, from: number): void {
    this.blocked = null;
    for (const [k, s] of this.states) if (s.status === 'error' && k.startsWith(`${job.chapter.id}:`)) this.states.delete(k);
    this.emit();
    this.request(job, from);
  }

  /** Settings changed (provider, key, language): drop cached states and lift a stop. */
  reset(): void {
    this.cancel();
    this.states.clear();
    this.blocked = null;
    this.emit();
  }

  /** Stops queued and running work (the reader closed). */
  cancel(): void {
    this.abort.abort();
    this.abort = new AbortController();
    for (const { job, indices } of this.queue) for (const i of indices) this.states.delete(keyOf(job.chapter.id, i));
    this.queue = [];
    for (const [k, s] of this.states) if (s.status === 'working') this.states.delete(k);
    this.emit();
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length && !this.blocked) {
        const batch = this.queue.shift()!;
        const signal = this.abort.signal;
        try {
          await this.translate(batch.job, batch.indices, signal);
        } catch (e) {
          if (signal.aborted) continue;
          const err = e instanceof TranslateError ? e : new TranslateError('network', e instanceof Error ? e.message : String(e));
          if (err.reason === 'no_key' || err.reason === 'auth') {
            this.blocked = err;
            for (const q of [batch, ...this.queue]) for (const i of q.indices) this.states.delete(keyOf(q.job.chapter.id, i));
            this.queue = [];
          } else {
            for (const i of batch.indices) this.states.set(keyOf(batch.job.chapter.id, i), { status: 'error', error: err });
          }
          this.emit();
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async translate(job: TranslateJob, indices: number[], signal: AbortSignal): Promise<void> {
    const translator = this.settings.translator();
    if (!translator) throw new TranslateError('no_key', 'No API key for the translation provider');
    const lang = this.settings.target();
    const sent: SentPage[] = [];
    const images: { label: string; base64: string; mime: string }[] = [];
    for (const index of indices) {
      const bytes = await job.pageBytes(index);
      const mime = bytes && sniffImageMime(bytes);
      const size = bytes && imageDimensions(bytes);
      if (!bytes || !size || !mime || !['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(mime)) {
        this.states.set(keyOf(job.chapter.id, index), { status: 'error', error: new TranslateError('unsupported', 'This page image can’t be translated') });
        continue;
      }
      if (bytes.length > MAX_IMAGE_BYTES) {
        this.states.set(keyOf(job.chapter.id, index), { status: 'error', error: new TranslateError('too_large', 'This page image is too large to send') });
        continue;
      }
      const seen = translator.coords === 'claude' ? claudeResizedSize(size.width, size.height) : size;
      const number = sent.length + 1;
      sent.push({ number, index, seen, size });
      images.push({ label: `Page ${number}: ${seen.width}×${seen.height} px`, base64: toBase64(bytes), mime });
    }
    this.emit();
    if (!sent.length) return;
    if (signal.aborted) return;

    const memory = this.store.memory(job.series.id, lang);
    const done = this.store.chapter(job.chapter.id, lang);
    const previous = [...done.entries()]
      .filter(([i]) => i < sent[0]!.index)
      .sort(([a], [b]) => a - b)
      .flatMap(([, t]) => t.regions.map((r) => ({ original: r.original, translation: r.translation })))
      .slice(-PREVIOUS_LINES);
    const { json, costUsd } = await translator.translate(
      {
        system: systemPrompt(lang, this.settings.sfx()),
        context: contextText({ title: job.series.title, description: job.series.description, chapter: job.chapter.name, memory, previous }),
        pages: images,
        schema: replySchema,
      },
      signal,
    );
    if (costUsd) this.settings.addSpend(costUsd);
    if (signal.aborted) return;
    const reply = readReply(json, sent);
    const model = this.settings.modelLabel();
    for (const [index, t] of reply.pages) {
      this.store.savePage(job.chapter.id, index, lang, model, t);
      this.states.set(keyOf(job.chapter.id, index), { status: 'ready', translation: t });
    }
    this.store.saveMemory(job.series.id, lang, {
      glossary: mergeGlossary(memory.glossary, reply.glossary),
      summary: reply.summary ?? memory.summary,
    });
    this.emit();
  }

  private emit(): void {
    this.listeners.forEach((l) => l());
  }
}
