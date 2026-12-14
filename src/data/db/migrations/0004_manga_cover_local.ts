// DAT-10: path of the persistent copy of a library series' cover (files/covers/).
export default /* sql */ `
ALTER TABLE manga ADD COLUMN coverLocal TEXT;
`;
