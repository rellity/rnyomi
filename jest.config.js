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
  setupFiles: [...(preset.setupFiles ?? []), '<rootDir>/jest.setup.js'],
  // The asm.js QuickJS build ships as .mjs only; run it through the same Babel transform.
  transform: { ...preset.transform, '\\.mjs$': jsTransform },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'node'],
  roots: ['<rootDir>/src', '<rootDir>/tools'],
  testPathIgnorePatterns: ['/node_modules/', '/android/'],
  transformIgnorePatterns: [`node_modules/(?!(${esmPackages.join('|')}))`],
};
