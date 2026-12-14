// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

/**
 * ARC-01 layer rules (docs/spec/02-architecture.md §2):
 *   features → domain ← data;  app composes everything;  ui is leaf UI.
 */
const layerZones = [
  {
    target: './src/domain',
    from: ['./src/data', './src/features', './src/ui', './src/app', './src/i18n'],
    message: 'domain/ is pure TypeScript and must not depend on other layers (ARC-01).',
  },
  {
    target: './src/features',
    from: ['./src/data', './src/app'],
    message: 'features/ must reach data through domain interfaces provided by the app (ARC-01).',
  },
  {
    target: './src/data',
    from: ['./src/features', './src/ui', './src/app', './src/i18n'],
    message: 'data/ must not depend on UI layers (ARC-01).',
  },
  {
    target: './src/ui',
    from: ['./src/data', './src/features', './src/app', './src/domain'],
    message: 'ui/ is the design system and must stay free of app logic (ARC-01).',
  },
];

const testHelpersOnlyInTests = { group: ['**/testing/*'], message: 'Test helpers are for tests only.' };

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'android/*', 'coverage/*', 'node_modules/*'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'import/no-restricted-paths': ['error', { zones: layerZones }],
    },
  },
  {
    // The Node SQLite test adapter must never reach the app bundle.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/__tests__/**', 'src/**/testing/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [testHelpersOnlyInTests] }],
    },
  },
  {
    // Listed after the block above: flat config replaces (not merges) rule options,
    // so domain/ repeats the test-helper pattern alongside its own.
    files: ['src/domain/**/*.{ts,tsx}'],
    ignores: ['src/**/__tests__/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            testHelpersOnlyInTests,
            {
              group: ['react', 'react-*', 'react/*', 'expo', 'expo-*', '@expo/*', '@react-navigation/*', 'drizzle-orm', 'drizzle-orm/*'],
              message: 'domain/ must not import React, React Native, Expo or storage libraries (ARC-01).',
            },
          ],
        },
      ],
    },
  },
  {
    // Plugin bundles run inside the QuickJS sandbox, where `host` is the only API.
    files: ['test-fixtures/plugins/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { host: 'readonly', globalThis: 'readonly' } },
  },
  {
    files: ['jest.setup.js'],
    languageOptions: { globals: { jest: 'readonly', require: 'readonly' } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
]);
