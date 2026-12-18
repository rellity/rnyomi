/** TRN-02: the prompt, the reply schema, and reading the reply. */
import { toPageBox } from './coords';
import { regionKinds, TranslateError, type GlossaryEntry, type PageTranslation, type RegionKind, type SeriesMemory } from './types';

export const targetLanguages = ['en', 'fil', 'es', 'pt', 'fr', 'de', 'it', 'id', 'vi', 'th', 'ru', 'ja', 'ko', 'zh'] as const;
export type TargetLanguage = (typeof targetLanguages)[number];

const LANGUAGE_NAMES: Record<TargetLanguage, string> = {
  en: 'English', fil: 'Filipino', es: 'Spanish', pt: 'Portuguese', fr: 'French', de: 'German', it: 'Italian',
  id: 'Indonesian', vi: 'Vietnamese', th: 'Thai', ru: 'Russian', ja: 'Japanese', ko: 'Korean', zh: 'Chinese',
};
export const languageName = (l: TargetLanguage) => LANGUAGE_NAMES[l];

/** Stable instructions (cached by providers that cache). */
export function systemPrompt(target: TargetLanguage, sfx: boolean): string {
  const lang = LANGUAGE_NAMES[target];
  return [
    'You translate comics (manga, manhwa, manhua and webcomics) for a reading app. The reader sees each original page with your translations drawn over the original text, so the boxes and the wording both matter.',
    '',
    'For every page image you are given:',
    `- Find every piece of readable text: speech bubbles, thought bubbles, narration boxes, signs and captions${sfx ? ', and sound effects' : ''}.${sfx ? '' : ' Leave out sound effects.'}`,
    '- Give each one a box that covers the original text or the inside of its bubble: x, y, width and height in pixels of the image as you see it, with the origin at the top-left corner. Each page states its size in pixels.',
    `- Copy the original text exactly as written, then translate it into ${lang}. Write natural, idiomatic ${lang} that fits the speaker, the scene and the story so far, as an official localization would, and keep each line short enough to fit its bubble.`,
    '- List the regions of a page in reading order (right to left for Japanese manga, left to right otherwise).',
    '- Use the glossary for names and recurring terms. In `glossary`, return only names and terms that are new or that these pages show to be wrong, with the original as `source`.',
    '- In `summary`, return the story so far, updated with these pages, in at most 150 words.',
    'A page with no text gets an empty list of regions. Number pages as they are labelled.',
  ].join('\n');
}

export interface PromptContext {
  title: string;
  description: string | null;
  chapter: string;
  memory: SeriesMemory;
  /** Recent lines of this chapter, oldest first. */
  previous: { original: string; translation: string }[];
}

export function contextText(c: PromptContext): string {
  const parts = [`Series: ${c.title}`];
  if (c.description) parts.push(`About the series: ${c.description.slice(0, 1500)}`);
  parts.push(`Chapter: ${c.chapter}`);
  if (c.memory.glossary.length) {
    parts.push(`Glossary:\n${c.memory.glossary.map((g) => `- ${g.source} → ${g.target}${g.note ? ` (${g.note})` : ''}`).join('\n')}`);
  }
  if (c.memory.summary) parts.push(`Story so far: ${c.memory.summary}`);
  if (c.previous.length) parts.push(`Earlier dialogue in this chapter, oldest first:\n${c.previous.map((p) => `- ${p.original} → ${p.translation}`).join('\n')}`);
  parts.push('Translate the pages that follow.');
  return parts.join('\n\n');
}

const str = { type: 'string' };
const num = { type: 'number' };
export const replySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['pages', 'glossary', 'summary'],
  properties: {
    pages: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['page', 'regions'],
        properties: {
          page: { type: 'integer' },
          regions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['x', 'y', 'width', 'height', 'kind', 'original', 'translation'],
              properties: { x: num, y: num, width: num, height: num, kind: { type: 'string', enum: [...regionKinds] }, original: str, translation: str },
            },
          },
        },
      },
    },
    glossary: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['source', 'target', 'note'], properties: { source: str, target: str, note: str } },
    },
    summary: str,
  },
} as const;

/** The reply shape in words, for providers without schema-constrained output. */
export const replyShapeText =
  'Reply with only a JSON object, no other text: {"pages":[{"page":<number>,"regions":[{"x":<px>,"y":<px>,"width":<px>,"height":<px>,"kind":"speech|thought|narration|sign|sfx","original":"...","translation":"..."}]}],"glossary":[{"source":"...","target":"...","note":"..."}],"summary":"..."}';

/** Finds the JSON object in a reply that may wrap it in text or a code fence. */
export function extractJson(text: string): unknown {
  const t = text.trim();
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(t.slice(start, end + 1));
      } catch {
        // fall through
      }
    }
    throw new TranslateError('parse', 'The model did not reply with JSON');
  }
}

export interface SentPage {
  /** The label number the model was given. */
  number: number;
  index: number;
  /** Size the model saw the image at (its boxes are in this space). */
  seen: { width: number; height: number };
  /** The page's own size. */
  size: { width: number; height: number };
}

/** Turns a reply into page translations (boxes scaled to each page) plus memory updates. */
export function readReply(json: unknown, sent: SentPage[]): { pages: Map<number, PageTranslation>; glossary: GlossaryEntry[]; summary: string | null } {
  const o = (json ?? {}) as Record<string, unknown>;
  if (!Array.isArray(o.pages)) throw new TranslateError('parse', 'The reply has no pages');
  const pages = new Map<number, PageTranslation>();
  for (const p of o.pages as Record<string, unknown>[]) {
    const s = sent.find((x) => x.number === Number(p?.page));
    if (!s) continue;
    const regions = (Array.isArray(p.regions) ? (p.regions as Record<string, unknown>[]) : [])
      .map((r) => {
        const box = { x: Number(r.x), y: Number(r.y), width: Number(r.width), height: Number(r.height) };
        if (![box.x, box.y, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) return null;
        const translation = typeof r.translation === 'string' ? r.translation.trim() : '';
        if (!translation) return null;
        const kind: RegionKind = (regionKinds as readonly string[]).includes(r.kind as string) ? (r.kind as RegionKind) : 'speech';
        return { box: toPageBox(box, s.seen, s.size), kind, original: typeof r.original === 'string' ? r.original : '', translation };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null && r.box.width > 0 && r.box.height > 0);
    pages.set(s.index, { width: s.size.width, height: s.size.height, regions });
  }
  // Pages the model skipped have no text it could see.
  for (const s of sent) if (!pages.has(s.index)) pages.set(s.index, { width: s.size.width, height: s.size.height, regions: [] });
  const glossary = (Array.isArray(o.glossary) ? (o.glossary as Record<string, unknown>[]) : [])
    .filter((g) => typeof g?.source === 'string' && typeof g.target === 'string' && g.source.trim() && g.target.trim())
    .map((g) => ({ source: String(g.source).trim(), target: String(g.target).trim(), note: typeof g.note === 'string' ? g.note.trim() : '' }));
  const summary = typeof o.summary === 'string' && o.summary.trim() ? o.summary.trim() : null;
  return { pages, glossary, summary };
}

/** Adds new glossary entries and replaces corrected ones (same source); keeps at most `max`. */
export function mergeGlossary(old: GlossaryEntry[], added: GlossaryEntry[], max = 200): GlossaryEntry[] {
  const byKey = new Map(old.map((g) => [g.source, g]));
  for (const g of added) byKey.set(g.source, g);
  return [...byKey.values()].slice(-max);
}
