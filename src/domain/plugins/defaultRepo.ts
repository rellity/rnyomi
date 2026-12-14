/**
 * The rnyomi plugin repo (PLG-27): JS plugins in github.com/rellity/ext, whose built index.json
 * and bundles/ are read raw from its main branch. Added once on first run (PluginManager
 * addDefaultRepo); plugin fixes ship by pushing there, without an app release.
 */
export const DEFAULT_REPO_URL = 'https://raw.githubusercontent.com/rellity/ext/main/index.json';
