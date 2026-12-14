import { useTranslation } from 'react-i18next';
import { Pressable, TextInput, View } from 'react-native';

import type { FilterState } from '../../../domain/sources/filters';
import type { Filter, FilterValue, SortValue, TriStateValue } from '../../../domain/sources/types';
import { Button, ListRow, SectionHeader, SwitchRow, Text } from '../../../ui/components';
import { Sheet } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { minTouch, radius, spacing, typography } from '../../../ui/theme/tokens';

const nextTri = (v: TriStateValue): TriStateValue => (v === 'ignore' ? 'include' : v === 'include' ? 'exclude' : 'ignore');
const triMark = (v: TriStateValue) => (v === 'include' ? '✓' : v === 'exclude' ? '✕' : '○');

/** Renders every filter type a plugin can declare (PLG-12). */
export function FilterSheet({
  visible,
  filters,
  state,
  onChange,
  onApply,
  onReset,
  onClose,
}: {
  visible: boolean;
  filters: Filter[];
  state: FilterState;
  onChange: (key: string, value: FilterValue['value']) => void;
  onApply: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('catalogue.filters')}>
      {filters.map((f, i) => {
        switch (f.type) {
          case 'header':
            return <SectionHeader key={`h${i}`} title={f.name} />;
          case 'separator':
            return <View key={`s${i}`} style={{ height: 1, backgroundColor: colors.border, marginVertical: spacing.sm }} />;
          case 'text':
            return (
              <View key={f.key} style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
                <Text variant="caption" muted>
                  {f.name}
                </Text>
                <TextInput
                  testID={`filter-${f.key}`}
                  accessibilityLabel={f.name}
                  value={String(state[f.key] ?? '')}
                  placeholder={f.placeholder}
                  placeholderTextColor={colors.textMuted}
                  onChangeText={(v) => onChange(f.key, v)}
                  style={[typography.body, { color: colors.text, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, minHeight: minTouch, paddingHorizontal: spacing.md }]}
                />
              </View>
            );
          case 'checkbox':
            return <SwitchRow key={f.key} testID={`filter-${f.key}`} title={f.name} value={state[f.key] === true} onValueChange={(v) => onChange(f.key, v)} />;
          case 'tristate': {
            const v = (state[f.key] as TriStateValue | undefined) ?? 'ignore';
            return <ListRow key={f.key} testID={`filter-${f.key}`} title={f.name} trailing={<Text>{triMark(v)}</Text>} onPress={() => onChange(f.key, nextTri(v))} />;
          }
          case 'select':
            return (
              <View key={f.key}>
                <SectionHeader title={f.name} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg }}>
                  {f.options.map((o) => (
                    <Option key={o.value} testID={`filter-${f.key}-${o.value}`} label={o.label} selected={state[f.key] === o.value} onPress={() => onChange(f.key, o.value)} />
                  ))}
                </View>
              </View>
            );
          case 'sort': {
            const v = state[f.key] as SortValue | undefined;
            return (
              <View key={f.key}>
                <SectionHeader title={f.name} />
                {f.options.map((o) => (
                  <ListRow
                    key={o.value}
                    testID={`filter-${f.key}-${o.value}`}
                    title={o.label}
                    trailing={<Text>{v?.value === o.value ? (v.ascending ? '↑' : '↓') : ''}</Text>}
                    onPress={() => onChange(f.key, { value: o.value, ascending: v?.value === o.value ? !v.ascending : true })}
                  />
                ))}
              </View>
            );
          }
          case 'group': {
            const values = (state[f.key] as FilterValue[] | undefined) ?? [];
            const valueOf = (k: string) => values.find((x) => x.key === k)?.value;
            const set = (k: string, v: boolean | TriStateValue) =>
              onChange(f.key, f.children.map((c) => ({ key: c.key, value: c.key === k ? v : (valueOf(c.key) ?? (c.type === 'checkbox' ? false : 'ignore')) })) as FilterValue[]);
            return (
              <View key={f.key}>
                <SectionHeader title={f.name} />
                {f.children.map((c) =>
                  c.type === 'checkbox' ? (
                    <SwitchRow key={c.key} testID={`filter-${f.key}-${c.key}`} title={c.name} value={valueOf(c.key) === true} onValueChange={(v) => set(c.key, v)} />
                  ) : (
                    <ListRow
                      key={c.key}
                      testID={`filter-${f.key}-${c.key}`}
                      title={c.name}
                      trailing={<Text>{triMark((valueOf(c.key) as TriStateValue) ?? 'ignore')}</Text>}
                      onPress={() => set(c.key, nextTri((valueOf(c.key) as TriStateValue) ?? 'ignore'))}
                    />
                  ),
                )}
              </View>
            );
          }
        }
      })}
      <View style={{ flexDirection: 'row', gap: spacing.md, padding: spacing.lg, justifyContent: 'flex-end' }}>
        <Button kind="secondary" label={t('catalogue.reset')} onPress={onReset} />
        <Button label={t('catalogue.apply')} onPress={onApply} />
      </View>
    </Sheet>
  );
}

function Option({ label, selected, onPress, testID }: { label: string; selected: boolean; onPress: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={{ minHeight: 40, paddingHorizontal: spacing.md, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}
    >
      <Text style={{ color: selected ? colors.primary : colors.text }}>{label}</Text>
    </Pressable>
  );
}
