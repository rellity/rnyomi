import { useEffect, useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, TextInput, View } from 'react-native';

import type { PreferenceDef } from '../../../domain/sources/types';
import { EmptyState, ErrorRow, ListRow, Screen, SwitchRow } from '../../../ui/components';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { minTouch, radius, spacing, typography } from '../../../ui/theme/tokens';
import { describeError, type UserError } from '../../shared/errors';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices } from '../../shared/services';

/** Renders a source's getPreferences() (PLG-13). Changes recreate the source. */
export function SourceSettingsScreen({ route, navigation }: RootScreenProps<'SourceSettings'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { plugins } = useServices();
  const { sourceId, title } = route.params;
  const [defs, setDefs] = useState<PreferenceDef[] | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>(() => plugins.getPreferenceValues(sourceId));
  const [error, setError] = useState<UserError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    navigation.setOptions({ title });
  }, [navigation, title]);

  useEffect(() => {
    let live = true;
    plugins
      .getPreferences(sourceId)
      .then((d) => live && setDefs(d))
      .catch((e: unknown) => live && setError(describeError(t, e, title)));
    return () => {
      live = false;
    };
  }, [plugins, sourceId, title, t, attempt]);

  const set = (key: string, value: unknown) => {
    plugins.setPreference(sourceId, key, value);
    setValues((v) => ({ ...v, [key]: value }));
  };

  if (error) {
    return (
      <Screen>
        <ErrorRow message={error.message} actions={[
            {
              label: t('common.retry'),
              onPress: () => {
                setError(null);
                setAttempt((n) => n + 1);
              },
            },
          ]} />
      </Screen>
    );
  }
  if (!defs) {
    return (
      <Screen>
        <ActivityIndicator style={{ margin: spacing.xl }} color={colors.primary} />
      </Screen>
    );
  }
  if (defs.length === 0) {
    return (
      <Screen>
        <EmptyState title={t('sourceSettings.none')} />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      {defs.map((d) => {
        const value = values[d.key] ?? d.default;
        switch (d.type) {
          case 'switch':
            return <SwitchRow key={d.key} testID={`pref-${d.key}`} title={d.title} subtitle={d.summary} value={value === true} onValueChange={(v) => set(d.key, v)} />;
          case 'list':
            return (
              <ListRow
                key={d.key}
                title={d.title}
                subtitle={d.options.find((o) => o.value === value)?.label ?? String(value)}
                onPress={() =>
                  Alert.alert(d.title, undefined, [
                    ...d.options.map((o) => ({ text: o.label, onPress: () => set(d.key, o.value) })),
                    { text: t('common.cancel'), style: 'cancel' as const },
                  ])
                }
              />
            );
          case 'text':
            return (
              <View key={d.key} style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.xs }}>
                <ListRow title={d.title} />
                <TextInput
                  accessibilityLabel={d.title}
                  defaultValue={String(value ?? '')}
                  secureTextEntry={d.secret}
                  autoCapitalize="none"
                  onEndEditing={(e) => set(d.key, e.nativeEvent.text)}
                  style={[typography.body, { color: colors.text, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, minHeight: minTouch, paddingHorizontal: spacing.md }]}
                />
              </View>
            );
        }
      })}
    </Screen>
  );
}
