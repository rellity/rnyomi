import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Linking, TextInput, View } from 'react-native';

import { providers } from '../../../domain/translate/providers';
import { TranslateError } from '../../../domain/translate/types';
import { Button, ListRow, Text, TextButton } from '../../../ui/components';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { minTouch, radius, spacing, typography } from '../../../ui/theme/tokens';
import { useServices, useSetting } from '../../shared/services';

/**
 * TRN-05: the current provider's API key. It goes to the device's secure store and is
 * never shown again; *Check key* makes a free request to the provider.
 */
export function TranslationKeyPanel() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { translation } = useServices();
  const [provider] = useSetting('translate.provider');
  const [spent] = useSetting('translate.spentUsd');
  const [draft, setDraft] = useState('');
  const [, setTick] = useState(0);
  const [check, setCheck] = useState<{ status: 'idle' | 'checking' | 'ok' } | { status: 'failed'; message: string }>({ status: 'idle' });
  if (!translation) return null;
  const feature = translation.feature;
  const preset = providers[provider];
  const saved = feature.hasKey(provider);

  const save = () => {
    feature.setKey(provider, draft);
    setDraft('');
    setCheck({ status: 'idle' });
    setTick((n) => n + 1);
  };
  const remove = () => {
    feature.setKey(provider, null);
    setCheck({ status: 'idle' });
    setTick((n) => n + 1);
  };
  const test = async () => {
    setCheck({ status: 'checking' });
    try {
      await feature.checkKey(provider);
      setCheck({ status: 'ok' });
    } catch (e) {
      setCheck({ status: 'failed', message: e instanceof TranslateError ? t(`translate.error.${e.reason}`, { defaultValue: e.message }) : String(e) });
    }
  };

  return (
    <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Text variant="heading">{t('translate.key.title', { provider: preset.name })}</Text>
      <Text testID="translate-key-state" variant="caption" muted>
        {saved ? t('translate.key.saved') : t('translate.key.none')}
      </Text>
      <TextInput
        testID="translate-key-input"
        accessibilityLabel={t('translate.key.title', { provider: preset.name })}
        value={draft}
        onChangeText={setDraft}
        placeholder={saved ? t('translate.key.replace') : t('translate.key.placeholder')}
        placeholderTextColor={colors.textMuted}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        style={[typography.body, { color: colors.text, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, minHeight: minTouch, paddingHorizontal: spacing.md }]}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' }}>
        <Button testID="translate-key-save" label={t('translate.key.save')} onPress={save} disabled={!draft.trim()} />
        {saved ? <TextButton testID="translate-key-check" label={t('translate.key.check')} onPress={() => void test()} /> : null}
        {saved ? <TextButton testID="translate-key-remove" label={t('translate.key.remove')} onPress={remove} /> : null}
        {check.status === 'checking' ? <ActivityIndicator color={colors.primary} /> : null}
      </View>
      {check.status === 'ok' ? (
        <Text testID="translate-key-ok" style={{ color: colors.primary }}>
          {t('translate.key.ok')}
        </Text>
      ) : check.status === 'failed' ? (
        <Text testID="translate-key-failed" style={{ color: colors.danger }}>
          {check.message}
        </Text>
      ) : null}
      {preset.keyUrl ? <ListRow leading="open-in-new" title={t('translate.key.get')} subtitle={preset.keyUrl.replace('https://', '')} onPress={() => void Linking.openURL(preset.keyUrl)} /> : null}
      <Text variant="caption" muted>
        {preset.kind === 'anthropic' ? t('translate.key.claudeNote') : t('translate.key.openaiNote', { url: preset.baseUrl || t('translate.key.customUrl') })}
      </Text>
      {spent > 0 ? (
        <Text testID="translate-spent" variant="caption" muted>
          {t('translate.spent', { amount: spent < 0.01 ? '<0.01' : spent.toFixed(2) })}
        </Text>
      ) : null}
    </View>
  );
}
