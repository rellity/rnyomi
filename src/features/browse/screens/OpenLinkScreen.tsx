import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, TextInput, View } from 'react-native';

import { resolveLink } from '../../../domain/sources/resolveLink';
import { Button, Screen, Text } from '../../../ui/components';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { minTouch, radius, spacing, typography } from '../../../ui/theme/tokens';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices } from '../../shared/services';

/** Opens a shared or pasted series link in the source that recognises it (ARC-06). */
export function OpenLinkScreen({ route, navigation }: RootScreenProps<'OpenLink'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { sources, series } = useServices();
  const [url, setUrl] = useState(route.params?.url ?? '');
  const initial = route.params?.url;
  const [busy, setBusy] = useState(!!initial);
  const [notFound, setNotFound] = useState(false);

  const finish = useCallback(
    (hit: Awaited<ReturnType<typeof resolveLink>>) => {
      setBusy(false);
      if (!hit) {
        setNotFound(true);
        return;
      }
      const mangaId = series.open(hit.sourceId, { url: hit.match.manga.url, title: hit.match.manga.url });
      navigation.replace('SeriesDetails', { mangaId });
    },
    [series, navigation],
  );

  const go = (target: string) => {
    setBusy(true);
    setNotFound(false);
    void resolveLink(sources, target).then(finish);
  };

  useEffect(() => {
    if (initial) void resolveLink(sources, initial).then(finish);
  }, [initial, sources, finish]);

  return (
    <Screen>
      <View style={{ padding: spacing.lg, gap: spacing.md }}>
        <TextInput
          testID="link-url"
          accessibilityLabel={t('openLink.label')}
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder="https://"
          placeholderTextColor={colors.textMuted}
          style={[typography.body, { color: colors.text, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, minHeight: minTouch, paddingHorizontal: spacing.md }]}
        />
        {busy ? <ActivityIndicator color={colors.primary} /> : null}
        {notFound ? (
          <Text accessibilityRole="alert" style={{ color: colors.danger }}>
            {t('openLink.notFound')}
          </Text>
        ) : null}
        <Button label={t('openLink.open')} disabled={busy || !url.trim()} onPress={() => go(url)} />
      </View>
    </Screen>
  );
}
