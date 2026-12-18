/** AI page translation (docs/spec/05-features/translate.md, TRN). */
import type { Box } from './coords';

export const regionKinds = ['speech', 'thought', 'narration', 'sign', 'sfx'] as const;
export type RegionKind = (typeof regionKinds)[number];

/** One piece of text on a page, with its box in the page's own pixels. */
export interface Region {
  box: Box;
  kind: RegionKind;
  original: string;
  translation: string;
}

export interface PageTranslation {
  /** The page image's pixel size, which `Region.box` refers to. */
  width: number;
  height: number;
  regions: Region[];
}

export interface GlossaryEntry {
  source: string;
  target: string;
  note: string;
}

/** What the model keeps per series and target language, so names and tone stay consistent. */
export interface SeriesMemory {
  glossary: GlossaryEntry[];
  summary: string;
}

export type TranslateFailure = 'no_key' | 'auth' | 'rate' | 'refused' | 'network' | 'server' | 'parse' | 'unsupported' | 'too_large' | 'bad_request';

export class TranslateError extends Error {
  constructor(
    readonly reason: TranslateFailure,
    message: string,
  ) {
    super(message);
    this.name = 'TranslateError';
  }
}

/** One request to a model: prompt text plus labelled page images. */
export interface TranslateInput {
  system: string;
  context: string;
  pages: { label: string; base64: string; mime: string }[];
  /** JSON schema of the reply (providers that support it constrain the output with it). */
  schema: object;
}

/** A model provider's transport: sends a request, returns the parsed JSON reply. */
export interface Translator {
  /**
   * 'claude': boxes are in the size Claude resized each page to (coords.ts).
   * 'original': boxes are in the page's own size as stated in its label.
   */
  readonly coords: 'claude' | 'original';
  translate(input: TranslateInput, signal?: AbortSignal): Promise<{ json: unknown; costUsd: number | null }>;
}
