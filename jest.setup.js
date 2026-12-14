// Native modules with no JS fallback are mocked for every test.
jest.mock('react-native-webview', () => {
  const { View } = require('react-native');
  return { WebView: View, default: View };
});

// Gesture handler + Reanimated under Jest run on the web worklets runtime, which
// has no UI runtime to bind gesture callbacks to; skip that install step.
jest.mock('react-native-worklets', () => ({
  ...jest.requireActual('react-native-worklets'),
  getUIRuntimeHolder: () => ({}),
}));
