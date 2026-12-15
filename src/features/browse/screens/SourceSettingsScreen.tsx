import { useEffect, useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, ScrollView, TextInput, View } from 'react-native';

import { isMihonPluginId } from '../../../domain/plugins/mihonIndex';
import type { PreferenceDef } from '../../../domain/sources/types';
import { EmptyState, ErrorRow, ListRow, Screen, SwitchRow, Text } from '../../../ui/components';
import { Sheet, Snackbar, type SnackbarMessage } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { minTouch, radius, spacing, typography } from '../../../ui/theme/tokens';
import { describeError, type UserError } from '../../shared/errors';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices } from '../../shared/services';

/** Renders a source's getPreferences() (PLG-13). Changes recreate the source. */
export function SourceSettingsScreen({ route, navigation }: RootScreenProps<'SourceSettings'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { plugins, sources } = useServices();
  const [multi, setMulti] = useState<Extract<PreferenceDef, { type: 'multi' }> | null>(null);
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);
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
      .then((d) => {
        if (!live) return;
        setDefs(d);
        // Mihon extensions report their values with their definitions.
        setValues(plugins.getPreferenceValues(sourceId));
      })
      .catch((e: unknown) => live && setError(describeError(t, e, title)));
    return () => {
      live = false;
    };
  }, [plugins, sourceId, title, t, attempt]);

  const set = (key: string, value: unknown) => {
    const saved = plugins.setPreference(sourceId, key, value);
    setValues((v) => ({ ...v, [key]: value }));
    // An extension may refuse a value: show what it kept.
    if (saved) {
      saved.then(
        () => setValues(plugins.getPreferenceValues(sourceId)),
        (e: unknown) => {
          setValues(plugins.getPreferenceValues(sourceId));
          setSnack({ text: describeError(t, e, title).message });
        },
      );
    }
  };
  const mihon = isMihonPluginId(sources.info(sourceId)?.pluginId ?? null);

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

  const multiValue = multi ? ((values[multi.key] as string[] | undefined) ?? multi.default) : [];

  return (
    <Screen>
      <ScrollView>
      {mihon ? (
        <Text variant="caption" muted style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
          {t('sourceSettings.restartHint')}
        </Text>
      ) : null}
      {defs.map((d) => {
        const value = values[d.key] ?? d.default;
        switch (d.type) {
          case 'switch':
            return <SwitchRow key={d.key} testID={`pref-${d.key}`} title={d.title} subtitle={d.summary} value={value === true} onValueChange={(v) => set(d.key, v)} />;
          case 'list':
            return (
              <ListRow
                key={d.key}
                testID={`pref-${d.key}`}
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
          case 'multi': {
            const chosen = Array.isArray(value) ? (value as string[]) : [];
            const labels = d.options.filter((o) => chosen.includes(o.value)).map((o) => o.label);
            return (
              <ListRow
                key={d.key}
                testID={`pref-${d.key}`}
                title={d.title}
                subtitle={labels.length ? labels.join(', ') : (d.summary ?? t('sourceSettings.noneSelected'))}
                onPress={() => setMulti(d)}
              />
            );
          }
          case 'text':
            return (
              <View key={d.key} style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.xs }}>
                <ListRow title={d.title} subtitle={d.summary} />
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
      </ScrollView>
      <Sheet visible={!!multi} onClose={() => setMulti(null)} title={multi?.title ?? ''}>
        {multi?.options.map((o) => (
          <SwitchRow
            key={o.value}
            testID={`pref-${multi.key}-${o.value}`}
            title={o.label}
            value={multiValue.includes(o.value)}
            onValueChange={(on) => set(multi.key, on ? [...multiValue, o.value] : multiValue.filter((x) => x !== o.value))}
          />
        ))}
      </Sheet>
      <Snackbar message={snack} onHide={() => setSnack(null)} />
    </Screen>
  );
}
