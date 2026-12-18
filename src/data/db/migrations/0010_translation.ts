// TRN: AI page translation. Translated pages are kept per chapter page and target language;
// each series keeps a glossary and story summary per language; manga.translate turns it on.
export default /* sql */ `
ALTER TABLE manga ADD COLUMN translate INTEGER NOT NULL DEFAULT 0;
CREATE TABLE translation_page (
  chapterId INTEGER NOT NULL REFERENCES chapter (id) ON DELETE CASCADE,
  pageIndex INTEGER NOT NULL,
  lang TEXT NOT NULL,
  model TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  regions TEXT NOT NULL,
  createdAt INTEGER NOT NULL,
  PRIMARY KEY (chapterId, pageIndex, lang)
);
CREATE TABLE translation_memory (
  mangaId INTEGER NOT NULL REFERENCES manga (id) ON DELETE CASCADE,
  lang TEXT NOT NULL,
  glossary TEXT NOT NULL DEFAULT '[]',
  summary TEXT NOT NULL DEFAULT '',
  updatedAt INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (mangaId, lang)
);
`;
