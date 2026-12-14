// Records when a series was last opened from browse, search or a link, so
// catalogue-only rows can be garbage-collected after 7 days (DAT-04).
export default /* sql */ `
ALTER TABLE manga ADD COLUMN lastOpenedAt INTEGER NOT NULL DEFAULT 0;
`;
