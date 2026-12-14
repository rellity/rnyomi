// PLG-27: the in-app built-in repo of earlier builds moves to the hosted rnyomi plugin repo
// (raw.githubusercontent.com, rellity/ext), so plugins installed from it keep getting updates. Its index is
// fetched on the next refresh. New installs get the repo from PluginManager.addDefaultRepo.
export default /* sql */ `
UPDATE repo SET url = 'https://raw.githubusercontent.com/rellity/ext/main/index.json', name = 'rnyomi', lastFetchedAt = 0, indexJson = NULL, lastError = NULL
  WHERE url = 'https://plugins.rnyomi.invalid/index.json'
    AND NOT EXISTS (SELECT 1 FROM repo WHERE url = 'https://raw.githubusercontent.com/rellity/ext/main/index.json');
DELETE FROM repo WHERE url = 'https://plugins.rnyomi.invalid/index.json';
`;
