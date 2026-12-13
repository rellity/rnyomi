/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  roots: ['<rootDir>/src', '<rootDir>/tools'],
  testPathIgnorePatterns: ['/node_modules/', '/android/'],
};
