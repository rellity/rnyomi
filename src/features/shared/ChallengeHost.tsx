import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import type { ChallengeHostPort } from '../../domain/sources/challenge';
import { useServices } from './services';

/**
 * PLG-21: the hidden WebView in which JS plugin requests clear anti-bot
 * challenges automatically. Mounted once at the app root; it renders nothing
 * until a request needs solving. Same restrictions as the visible WebView
 * (NFR-19): no JS bridge, no file access, no popups.
 */
export function ChallengeHost() {
  const { challenges } = useServices();
  return challenges ? <Host port={challenges} /> : null;
}

function Host({ port }: { port: ChallengeHostPort }) {
  useEffect(() => port.attach(), [port]);
  const subscribe = useCallback((cb: () => void) => port.subscribe(cb), [port]);
  const job = useSyncExternalStore(subscribe, () => port.current());
  if (!job) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      // Full size so the page lays out like a real browser, but invisible and untouchable.
      style={[StyleSheet.absoluteFill, { opacity: 0 }]}
    >
      <WebView
        key={job.id}
        testID="challenge-webview"
        source={{ uri: job.url }}
        userAgent={job.userAgent}
        originWhitelist={['https://*', 'http://*']}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows={false}
        mixedContentMode="never"
        thirdPartyCookiesEnabled
        onLoadEnd={() => port.pageLoaded(job.id)}
      />
    </View>
  );
}
