import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, TextInput, View } from 'react-native';

import { DEFAULT_REPO_URL } from '../../../domain/plugins/defaultRepo';
import { Button, ListRow, Screen, SwitchRow, Text } from '../../../ui/components';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { minTouch, radius, spacing, typography } from '../../../ui/theme/tokens';
import { describeError, type UserError } from '../../shared/errors';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices, useSetting } from '../../shared/services';

/**
 * Add a repo by URL; also the target of rnyomi://add-repo?url=… (PLG-02).
 * The third-party code warning must be accepted once before the first add.
 */
export function AddRepoScreen({ route, navigation }: RootScreenProps<'AddRepo'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { plugins } = useServices();
  const [accepted, setAccepted] = useSetting('browse.repoWarningAccepted');
  const [tick, setTick] = useState(false);
  const [url, setUrl] = useState(route.params?.url ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UserError | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await plugins.addRepo(url.trim());
      navigation.goBack();
    } catch (e) {
      setError(describeError(t, e));
    } finally {
      setBusy(false);
    }
  };

  if (!accepted) {
    return (
      <Screen scroll>
        <View style={{ padding: spacing.lg, gap: spacing.md }}>
          <Text variant="title">{t('addRepo.warning.title')}</Text>
          <Text>{t('addRepo.warning.body')}</Text>
        </View>
        <SwitchRow testID="warning-ack" title={t('addRepo.warning.ack')} value={tick} onValueChange={setTick} />
        <View style={{ padding: spacing.lg }}>
          <Button label={t('addRepo.warning.continue')} disabled={!tick} onPress={() => setAccepted(true)} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }} keyboardShouldPersistTaps="handled">
        <Text muted>{t('addRepo.hint')}</Text>
        <TextInput
          testID="repo-url"
          accessibilityLabel={t('addRepo.urlLabel')}
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder="https://"
          placeholderTextColor={colors.textMuted}
          onSubmitEditing={submit}
          style={[
            typography.body,
            { color: colors.text, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, minHeight: minTouch, paddingHorizontal: spacing.md },
          ]}
        />
        <ListRow
          testID="repo-default"
          leading="puzzle-outline"
          title={t('addRepo.default.title')}
          subtitle={t('addRepo.default.subtitle')}
          onPress={() => setUrl(DEFAULT_REPO_URL)}
        />
        {error ? (
          <View accessibilityRole="alert" style={{ gap: spacing.xs }}>
            <Text style={{ color: colors.danger }}>{error.message}</Text>
            {error.detail ? (
              <Text variant="caption" muted selectable>
                {error.detail}
              </Text>
            ) : null}
          </View>
        ) : null}
        <Button label={busy ? t('addRepo.adding') : t('addRepo.add')} disabled={busy || url.trim() === ''} onPress={submit} />
      </ScrollView>
    </Screen>
  );
}
