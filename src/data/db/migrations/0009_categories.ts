// LIB-14: user-defined library categories. A series can be in several; none means "Default".
export default /* sql */ `
CREATE TABLE category (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  sort TEXT
);
CREATE UNIQUE INDEX category_name ON category (name COLLATE NOCASE);
CREATE TABLE manga_category (
  mangaId INTEGER NOT NULL REFERENCES manga (id) ON DELETE CASCADE,
  categoryId INTEGER NOT NULL REFERENCES category (id) ON DELETE CASCADE,
  PRIMARY KEY (mangaId, categoryId)
);
CREATE INDEX manga_category_category ON manga_category (categoryId);
`;
