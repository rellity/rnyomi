import { useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, Text } from '../../ui/components';
import { spacing } from '../../ui/theme/tokens';
import { describeError } from './errors';

/**
 * Full-screen error (ARC-05): localised message (PLG-25), Retry, contextual
 * WebView action, offline hint for NETWORK, and plugin text under "Details".
 */
export function ErrorState({ error, sourceName, onRetry, webUrl }: { error: unknown; sourceName?: string; onRetry?: () => void; webUrl?: string | null }) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const [details, setDetails] = useState(false);
  const e = describeError(t, error, sourceName);
  const url = (error as { url?: string } | null)?.url ?? webUrl ?? null;
  const offline = (error as { code?: string } | null)?.code === 'NETWORK';
  return (
    <View accessibilityRole="alert" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl, gap: spacing.md }}>
      <Text variant="title" style={{ textAlign: 'center' }}>
        {e.message}
      </Text>
      {offline ? (
        <Text muted style={{ textAlign: 'center' }}>
          {t('error.offlineHint')}
        </Text>
      ) : null}
      {onRetry ? <Button label={t('common.retry')} onPress={onRetry} /> : null}
      {e.action === 'webview' && url ? (
        <Button kind="secondary" label={t('common.openInWebView')} onPress={() => navigation.navigate('WebView', { url, title: sourceName })} />
      ) : null}
      {e.detail ? (
        details ? (
          <Text variant="caption" muted selectable>
            {e.detail}
          </Text>
        ) : (
          <Button kind="secondary" label={t('common.details')} onPress={() => setDetails(true)} />
        )
      ) : null}
    </View>
  );
}
