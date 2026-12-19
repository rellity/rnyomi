/** @type {import('jest').Config} */
const esmPackages = [
  '(jest-)?react-native',
  '@react-native(-community)?',
  'expo(nent)?',
  '@expo(nent)?/.*',
  '@expo-google-fonts/.*',
  'react-navigation',
  '@react-navigation/.*',
  'react-native-svg',
  'react-native-reanimated',
  'react-native-worklets',
  'react-native-gesture-handler',
  '@shopify/flash-list',
  // ESM-only libraries used by the plugin host
  '@jitl/.*',
  'quickjs-emscripten-core',
  'htmlparser2',
  'domhandler',
  'domutils',
  'dom-serializer',
  'entities',
  'css-select',
  'css-what',
  'nth-check',
  'boolbase',
  'domelementtype',
  '@noble/.*',
];

const preset = require('jest-expo/jest-preset');
const jsTransform = preset.transform['\\.[jt]sx?$'];

module.exports = {
  preset: 'jest-expo',
  setupFiles: [...(preset.setupFiles ?? []), 'react-native-gesture-handler/jestSetup.js', '@shopify/flash-list/jestSetup', '<rootDir>/jest.setup.js'],
  // The asm.js QuickJS build ships as .mjs only; run it through the same Babel transform.
  transform: { ...preset.transform, '\\.mjs$': jsTransform },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'node'],
  roots: ['<rootDir>/src', '<rootDir>/tools'],
  // Reanimated/worklets: resolve their web (JS-only) implementations under Jest.
  resolver: 'react-native-reanimated/jest/resolver',
  testPathIgnorePatterns: ['/node_modules/', '/android/'],
  transformIgnorePatterns: [`node_modules/(?!(${esmPackages.join('|')}))`],
  // NFR-23: coverage floors, enforced by `npm run test:coverage` (part of `npm run ci`).
  // domain/ and data/ carry the spec's 80 % bar; device-only adapters (expo*) keep data/ below 85.
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/__tests__/**', '!src/**/testing/**', '!src/**/*.d.ts'],
  coverageThreshold: {
    // 'global' here means everything outside the paths below (app/, features/, ui/).
    global: { statements: 65, branches: 60, functions: 50, lines: 68 },
    './src/domain/': { statements: 85, branches: 75, functions: 85, lines: 90 },
    './src/data/': { statements: 80, branches: 68, functions: 75, lines: 83 },
  },
};
