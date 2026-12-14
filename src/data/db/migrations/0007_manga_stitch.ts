// RDR-21: page stitching is set per series (pages per stitched page, and single pages before it).
export default /* sql */ `
ALTER TABLE manga ADD COLUMN stitchPages INTEGER NOT NULL DEFAULT 0;
ALTER TABLE manga ADD COLUMN stitchOffset INTEGER NOT NULL DEFAULT 0;
`;
