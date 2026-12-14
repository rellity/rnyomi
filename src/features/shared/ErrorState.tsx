import { useNavigation } from '@react-navigation/native';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { View } from 'react-native';

import { Button, Text, TextButton } from '../../ui/components';
import { useTheme } from '../../ui/theme/ThemeContext';
import { radius, spacing } from '../../ui/theme/tokens';
import { describeError } from './errors';

/**
 * Full-screen error (ARC-05): localised message (PLG-25), Retry, contextual
 * WebView action, offline hint for NETWORK, and plugin text under "Details".
 */
export function ErrorState({ error, sourceName, onRetry, webUrl }: { error: unknown; sourceName?: string; onRetry?: () => void; webUrl?: string | null }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const navigation = useNavigation();
  const [details, setDetails] = useState(false);
  const e = describeError(t, error, sourceName);
  const url = (error as { url?: string } | null)?.url ?? webUrl ?? null;
  const offline = (error as { code?: string } | null)?.code === 'NETWORK';
  // PLG-21: coming back from the WebView retries, so a solved challenge needs no extra tap.
  const openedWebView = useRef(false);
  useEffect(
    () =>
      navigation.addListener('focus', () => {
        if (!openedWebView.current) return;
        openedWebView.current = false;
        onRetry?.();
      }),
    [navigation, onRetry],
  );
  const openWebView = (to: string) => {
    openedWebView.current = true;
    navigation.navigate('WebView', { url: to, title: sourceName });
  };
  return (
    <View accessibilityRole="alert" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised }}>
        <MaterialCommunityIcons name={offline ? 'wifi-off' : 'alert-circle-outline'} size={36} color={colors.textMuted} />
      </View>
      <Text variant="heading" style={{ textAlign: 'center', fontSize: 18 }}>
        {e.message}
      </Text>
      {offline ? (
        <Text muted style={{ textAlign: 'center' }}>
          {t('error.offlineHint')}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm, marginTop: spacing.sm }}>
        {onRetry ? <Button label={t('common.retry')} onPress={onRetry} /> : null}
        {e.action === 'webview' && url ? (
          <Button kind="secondary" label={t('common.openInWebView')} onPress={() => openWebView(url)} />
        ) : null}
      </View>
      {e.detail ? (
        details ? (
          <View style={{ alignSelf: 'stretch', maxHeight: 220, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
            <Text variant="caption" muted selectable style={{ fontFamily: 'monospace' }}>
              {e.detail}
            </Text>
          </View>
        ) : (
          <TextButton label={t('common.details')} onPress={() => setDetails(true)} />
        )
      ) : null}
    </View>
  );
}
