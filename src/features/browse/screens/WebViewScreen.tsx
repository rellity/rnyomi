import { useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';

import { IconButton, Screen } from '../../../ui/components';
import { ProgressBar } from '../../../ui/components/media';
import type { RootScreenProps } from '../../shared/navigation';
import { useSetting } from '../../shared/services';
import { effectiveUserAgent } from '../../../domain/sources/userAgent';

/**
 * PLG-21: the user completes a site's verification or login here. Cookies set
 * in the WebView live in Android's shared cookie store, which the app's HTTP
 * stack (and therefore plugin requests) also uses. "Done" returns to the
 * previous screen, which retries its action.
 */
export function WebViewScreen({ route, navigation }: RootScreenProps<'WebView'>) {
  const { t } = useTranslation();
  const [progress, setProgress] = useState(0);
  const [userAgent] = useSetting('advanced.userAgent');

  useLayoutEffect(() => {
    navigation.setOptions({
      title: route.params.title ?? route.params.url,
      headerRight: () => <IconButton icon="check" label={t('webview.done')} onPress={() => navigation.goBack()} />,
    });
  }, [navigation, route.params, t]);

  return (
    <Screen>
      {progress < 1 ? <ProgressBar progress={progress} /> : null}
      <View style={{ flex: 1 }}>
        <WebView
          testID="webview"
          source={{ uri: route.params.url }}
          // NFR-19: no JS bridge (no onMessage / injected scripts), no file access, no popups.
          originWhitelist={['https://*', 'http://*']}
          allowFileAccess={false}
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          javaScriptCanOpenWindowsAutomatically={false}
          setSupportMultipleWindows={false}
          mixedContentMode="never"
          // The same User-Agent as plugin and Mihon requests: a cleared challenge is tied to it.
          userAgent={effectiveUserAgent(userAgent)}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          onLoadProgress={(e) => setProgress(e.nativeEvent.progress)}
        />
      </View>
    </Screen>
  );
}
