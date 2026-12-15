// LIB-12: the updates feed lists library chapters newest-fetched first.
export default /* sql */ `
CREATE INDEX IF NOT EXISTS chapter_date_fetched ON chapter (dateFetched);
`;
