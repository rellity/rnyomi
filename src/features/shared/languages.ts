/** Names for source language codes ("en", "pt-BR", "multi"); the code itself when unknown. */
const FALLBACK: Record<string, string> = {
  en: 'English', es: 'Spanish', 'es-419': 'Spanish (Latin America)', pt: 'Portuguese', 'pt-br': 'Portuguese (Brazil)',
  fr: 'French', de: 'German', it: 'Italian', ru: 'Russian', pl: 'Polish', tr: 'Turkish', id: 'Indonesian',
  vi: 'Vietnamese', th: 'Thai', ar: 'Arabic', ja: 'Japanese', ko: 'Korean', zh: 'Chinese', 'zh-hans': 'Chinese (Simplified)',
  'zh-hant': 'Chinese (Traditional)', uk: 'Ukrainian', fil: 'Filipino', tl: 'Tagalog', ms: 'Malay', hi: 'Hindi',
};

export function languageName(code: string, uiLanguage = 'en'): string {
  const c = code.trim();
  if (!c || c === 'all' || c === 'multi') return 'Multiple languages';
  try {
    const Names = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: 'language' }) => { of(c: string): string | undefined } }).DisplayNames;
    const name = Names ? new Names([uiLanguage], { type: 'language' }).of(c) : undefined;
    if (name && name.toLowerCase() !== c.toLowerCase()) return name[0]!.toUpperCase() + name.slice(1);
  } catch {
    // Unknown code or no Intl.DisplayNames (Hermes): use the table.
  }
  return FALLBACK[c.toLowerCase()] ?? c;
}
