import { useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';

import {
  keysInSection,
  settingsRegistry,
  type SettingKey,
  type SettingValue,
} from '../../../domain/settings/registry';
import { humanize } from '../../../i18n';
import { Button, ListRow, Screen, SwitchRow, Text } from '../../../ui/components';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { minTouch, radius, spacing } from '../../../ui/theme/tokens';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices, useSetting } from '../../shared/services';

/** Renders every registry entry of one section with a control matched to its type. */
export function SettingsSectionScreen({ route, navigation }: RootScreenProps<'SettingsSection'>) {
  const { section } = route.params;
  const { t } = useTranslation();
  const { settings } = useServices();
  const sectionTitle = t(`settings.section.${section}`);

  useLayoutEffect(() => {
    navigation.setOptions({ title: sectionTitle });
  }, [navigation, sectionTitle]);

  const confirmReset = () =>
    Alert.alert(t('settings.reset.confirmTitle', { section: sectionTitle }), t('settings.reset.confirmMessage'), [
      { text: t('settings.cancel'), style: 'cancel' },
      { text: t('settings.reset.confirm'), style: 'destructive', onPress: () => settings.resetSection(section) },
    ]);

  return (
    <Screen scroll>
      {keysInSection(section).map((key) => (
        <SettingRow key={key} settingKey={key} />
      ))}
      <View style={{ padding: spacing.lg }}>
        <Button kind="secondary" label={t('settings.reset')} onPress={confirmReset} />
      </View>
    </Screen>
  );
}

function SettingRow({ settingKey }: { settingKey: SettingKey }) {
  const { t } = useTranslation();
  const [value, setValue] = useSetting(settingKey);
  const control = settingsRegistry[settingKey].control;
  const title = t(`setting.${settingKey}`, { defaultValue: humanize(settingKey) });
  const optionLabel = (o: string | number) => t(`option.${o}`, { defaultValue: humanize(o) });
  // The registry guarantees the value type matches the control type.
  const set = setValue as (v: SettingValue<SettingKey>) => void;

  switch (control.type) {
    case 'switch':
      return <SwitchRow testID={`setting-${settingKey}`} title={title} value={value as boolean} onValueChange={set} />;
    case 'choice':
      return (
        <ChoiceRow
          testID={`setting-${settingKey}`}
          title={title}
          options={control.options}
          value={value as string | number}
          label={optionLabel}
          onChange={set}
        />
      );
    case 'stepper':
      return (
        <StepperRow
          testID={`setting-${settingKey}`}
          title={title}
          value={value as number}
          min={control.min}
          max={control.max}
          step={control.step}
          onChange={set}
        />
      );
    case 'text':
      return <TextRow testID={`setting-${settingKey}`} title={title} value={value as string} onChange={set} />;
    case 'json':
      return <ListRow title={title} subtitle={t('settings.jsonHint')} disabled />;
  }
}

function ChoiceRow({
  title,
  options,
  value,
  label,
  onChange,
  testID,
}: {
  title: string;
  options: readonly (string | number)[];
  value: string | number;
  label: (o: string | number) => string;
  onChange: (v: string | number) => void;
  testID: string;
}) {
  const [open, setOpen] = useState(false);
  const { colors } = useTheme();
  return (
    <>
      <ListRow testID={testID} title={title} subtitle={label(value)} onPress={() => setOpen(true)} />
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
            <Text variant="heading" style={{ padding: spacing.lg }}>
              {title}
            </Text>
            {options.map((o) => (
              <Pressable
                key={String(o)}
                testID={`${testID}-option-${o}`}
                accessibilityRole="radio"
                accessibilityState={{ checked: o === value }}
                onPress={() => {
                  onChange(o);
                  setOpen(false);
                }}
                style={styles.option}
              >
                <Text style={{ color: o === value ? colors.primary : colors.text }}>
                  {o === value ? '● ' : '○ '}
                  {label(o)}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

function StepperRow({
  title,
  value,
  min,
  max,
  step,
  onChange,
  testID,
}: {
  title: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  testID: string;
}) {
  const { t } = useTranslation();
  return (
    <ListRow
      title={title}
      trailing={
        <View style={styles.stepper}>
          <StepButton
            testID={`${testID}-dec`}
            label="−"
            a11y={t('settings.decrease', { title })}
            disabled={value <= min}
            onPress={() => onChange(Math.max(min, value - step))}
          />
          <Text testID={`${testID}-value`} style={styles.stepValue}>
            {value}
          </Text>
          <StepButton
            testID={`${testID}-inc`}
            label="+"
            a11y={t('settings.increase', { title })}
            disabled={value >= max}
            onPress={() => onChange(Math.min(max, value + step))}
          />
        </View>
      }
    />
  );
}

function StepButton(props: { label: string; a11y: string; disabled: boolean; onPress: () => void; testID: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={props.a11y}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={[styles.stepButton, { backgroundColor: colors.surfaceRaised, opacity: props.disabled ? 0.4 : 1 }]}
    >
      <Text variant="heading">{props.label}</Text>
    </Pressable>
  );
}

function TextRow({
  title,
  value,
  onChange,
  testID,
}: {
  title: string;
  value: string;
  onChange: (v: string) => void;
  testID: string;
}) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState(value);
  return (
    <View style={{ padding: spacing.lg, gap: spacing.sm }}>
      <Text>{title}</Text>
      <TextInput
        testID={testID}
        accessibilityLabel={title}
        value={draft}
        onChangeText={setDraft}
        onEndEditing={() => onChange(draft)}
        autoCapitalize="none"
        autoCorrect={false}
        style={[styles.input, { color: colors.text, borderColor: colors.border }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: spacing.xl },
  sheet: { borderRadius: radius.lg, paddingBottom: spacing.sm, maxHeight: '80%' },
  option: { minHeight: minTouch, justifyContent: 'center', paddingHorizontal: spacing.lg },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepButton: {
    width: minTouch,
    height: minTouch,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: { minWidth: 32, textAlign: 'center' },
  input: { minHeight: minTouch, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md },
});
