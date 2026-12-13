// Caches each repo's last good index so the plugin list works offline and across restarts.
export default /* sql */ `
ALTER TABLE repo ADD COLUMN indexJson TEXT CHECK (indexJson IS NULL OR json_valid(indexJson));
`;
