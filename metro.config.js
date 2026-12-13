// Metro configuration. See docs/spec/02-architecture.md (plugin runtime).
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The pure-JS QuickJS build (@jitl/quickjs-asmjs-mjs-release-sync) does
// `await import("module")` only when it detects Node.js. Hermes never takes
// that branch, but Metro resolves every import statically, so point the Node
// built-in at an empty module for that package only.
const emptyModule = path.join(__dirname, 'tools/metro/empty-module.js');
const nodeOnly = new Set(['module']);
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (nodeOnly.has(moduleName) && context.originModulePath.includes(`${path.sep}@jitl${path.sep}quickjs-`)) {
    return { type: 'sourceFile', filePath: emptyModule };
  }
  return (upstream ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
