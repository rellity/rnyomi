// HIS-05: reading time per series and overall, kept apart from history so that
// removing or clearing history does not erase them. Backfilled from history.
export default /* sql */ `
ALTER TABLE manga ADD COLUMN readDurationMs INTEGER NOT NULL DEFAULT 0;
UPDATE manga SET readDurationMs = (
  SELECT COALESCE(SUM(h.readDurationMs), 0) FROM history h JOIN chapter c ON c.id = h.chapterId WHERE c.mangaId = manga.id
);
CREATE TABLE read_total (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ms INTEGER NOT NULL DEFAULT 0
);
INSERT INTO read_total (id, ms) SELECT 1, COALESCE(SUM(readDurationMs), 0) FROM history;
`;
