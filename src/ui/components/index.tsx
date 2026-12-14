import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text as RNText,
  View,
  type TextProps,
} from 'react-native';

import { useTheme } from '../theme/ThemeContext';
import { minTouch, radius, spacing, typography } from '../theme/tokens';

type Variant = keyof typeof typography;

export function Text({
  variant = 'body',
  muted,
  style,
  ...rest
}: TextProps & { variant?: Variant; muted?: boolean }) {
  const { colors } = useTheme();
  return (
    <RNText
      {...rest}
      style={[typography[variant], { color: muted ? colors.textMuted : colors.text }, style]}
    />
  );
}

export function Screen({ children, scroll }: { children: ReactNode; scroll?: boolean }) {
  const { colors } = useTheme();
  const style = { flex: 1, backgroundColor: colors.background };
  return scroll ? (
    <ScrollView style={style} contentContainerStyle={{ paddingBottom: spacing.xl }}>
      {children}
    </ScrollView>
  ) : (
    <View style={style}>{children}</View>
  );
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  testID,
  icon,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  testID?: string;
  icon?: IconName;
}) {
  const { colors } = useTheme();
  const bg = kind === 'primary' ? colors.primary : kind === 'danger' ? colors.danger : colors.surfaceRaised;
  const fg = kind === 'primary' ? colors.onPrimary : kind === 'danger' ? colors.onDanger : colors.text;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}
    >
      {icon ? <MaterialCommunityIcons name={icon} size={20} color={fg} /> : null}
      <RNText style={[typography.heading, { color: fg }]}>{label}</RNText>
    </Pressable>
  );
}

/** Centred illustration-less empty state with an optional next action (ARC-05). */
export function EmptyState({
  title,
  message,
  action,
  icon,
}: {
  title: string;
  message?: string;
  action?: { label: string; onPress: () => void; disabled?: boolean };
  icon?: IconName;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.empty}>
      {icon ? (
        <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceRaised }]}>
          <MaterialCommunityIcons name={icon} size={36} color={colors.textMuted} />
        </View>
      ) : null}
      <Text variant="heading" style={[styles.center, { fontSize: 18 }]}>
        {title}
      </Text>
      {message ? (
        <Text muted style={[styles.center, { marginTop: spacing.sm }]}>
          {message}
        </Text>
      ) : null}
      {action ? (
        <View style={{ marginTop: spacing.xl }}>
          <Button {...action} />
        </View>
      ) : null}
    </View>
  );
}

export function SectionHeader({ title }: { title: string }) {
  const { colors } = useTheme();
  return (
    <Text variant="caption" style={[styles.sectionHeader, { color: colors.primary }]}>
      {title}
    </Text>
  );
}

export function ListRow({
  title,
  subtitle,
  onPress,
  onLongPress,
  trailing,
  leading,
  disabled,
  testID,
}: {
  title: string;
  subtitle?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  trailing?: ReactNode;
  /** An icon name, or any element (e.g. an avatar), before the text. */
  leading?: IconName | ReactNode;
  disabled?: boolean;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled || (!onPress && !onLongPress)}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: colors.border, opacity: disabled ? 0.5 : 1 },
        pressed && { backgroundColor: colors.surfaceRaised },
      ]}
    >
      {typeof leading === 'string' ? (
        <MaterialCommunityIcons name={leading as IconName} size={24} color={colors.textMuted} style={{ width: 28 }} />
      ) : (
        leading
      )}
      <View style={{ flex: 1 }}>
        <Text>{title}</Text>
        {subtitle ? (
          <Text variant="caption" muted>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </Pressable>
  );
}

export function SwitchRow({
  title,
  subtitle,
  value,
  onValueChange,
  testID,
  leading,
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  testID?: string;
  leading?: IconName;
}) {
  const { colors } = useTheme();
  return (
    <ListRow
      title={title}
      subtitle={subtitle}
      leading={leading}
      onPress={() => onValueChange(!value)}
      trailing={
        <Switch
          testID={testID}
          accessibilityLabel={title}
          value={value}
          onValueChange={onValueChange}
          trackColor={{ true: colors.primary, false: colors.border }}
        />
      }
    />
  );
}

/** Two or more mutually exclusive tabs at the top of a screen. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly { value: T; label: string; badge?: number }[];
  onChange: (v: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="tablist" style={[styles.segmented, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(o.value)}
            style={[styles.segment, { borderBottomColor: selected ? colors.primary : 'transparent' }]}
          >
            <Text variant="heading" style={{ color: selected ? colors.primary : colors.textMuted }}>
              {o.badge ? `${o.label} (${o.badge})` : o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Small rounded label, e.g. "NSFW" or a language code. */
export function Tag({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'accent' | 'danger' }) {
  const { colors } = useTheme();
  const color = tone === 'accent' ? colors.accent : tone === 'danger' ? colors.danger : colors.textMuted;
  return (
    <View style={[styles.tag, { borderColor: color }]}>
      <RNText style={[typography.caption, { color }]}>{label}</RNText>
    </View>
  );
}

/** Inline error with optional actions; used for per-section failures. */
export function ErrorRow({ message, actions }: { message: string; actions?: { label: string; onPress: () => void }[] }) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="alert" style={[styles.errorRow, { backgroundColor: colors.surfaceRaised }]}>
      <Text style={{ flex: 1, color: colors.danger }}>{message}</Text>
      {actions?.map((a) => (
        <Pressable key={a.label} accessibilityRole="button" onPress={a.onPress} style={styles.textButton}>
          <Text variant="heading" style={{ color: colors.primary }}>
            {a.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Low-emphasis button for row trailing actions. */
export function TextButton({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.textButton, { opacity: disabled ? 0.5 : 1 }]}
    >
      <Text variant="heading" style={{ color: colors.primary }}>
        {label}
      </Text>
    </Pressable>
  );
}

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

const AVATAR_HUES = [262, 200, 160, 24, 330, 290, 45, 215, 350, 130];

/** Round initial for things without a picture (sources). The colour is stable per name. */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const { dark } = useTheme();
  let n = 0;
  for (const ch of name) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  const h = AVATAR_HUES[n % AVATAR_HUES.length]!;
  const letter = (name.trim()[0] ?? '?').toUpperCase();
  return (
    <View
      accessible={false}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: `hsl(${h}, 50%, ${dark ? 28 : 88}%)` }}
    >
      <RNText style={{ fontSize: size * 0.42, fontWeight: '700', color: `hsl(${h}, 70%, ${dark ? 86 : 30}%)` }}>{letter}</RNText>
    </View>
  );
}

/**
 * Icon-only button for headers and rows. `label` is read by screen readers (NFR-14) and
 * shown as a tooltip on long press where the platform has one.
 */
export function IconButton({
  icon,
  label,
  onPress,
  disabled,
  active,
  tone = 'default',
  size = 24,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Draws the icon in the primary colour, e.g. a filter that is on. */
  active?: boolean;
  tone?: 'default' | 'onMedia';
  size?: number;
  testID?: string;
}) {
  const { colors } = useTheme();
  const color = tone === 'onMedia' ? '#FFFFFF' : active ? colors.primary : colors.text;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!active }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.iconButton,
        { opacity: disabled ? 0.4 : 1 },
        pressed && { backgroundColor: tone === 'onMedia' ? '#FFFFFF22' : colors.surfaceRaised },
      ]}
    >
      <MaterialCommunityIcons name={icon} size={size} color={color} />
    </Pressable>
  );
}

/** Icon over a short caption; a row of these sits under a series header. */
export function ActionTile({ icon, label, onPress, active, testID }: { icon: IconName; label: string; onPress: () => void; active?: boolean; testID?: string }) {
  const { colors } = useTheme();
  const color = active ? colors.primary : colors.textMuted;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={({ pressed }) => [styles.actionTile, pressed && { backgroundColor: colors.surfaceRaised }]}
    >
      <MaterialCommunityIcons name={icon} size={24} color={color} />
      <RNText numberOfLines={1} style={[typography.caption, { color, fontWeight: '600' }]}>
        {label}
      </RNText>
    </Pressable>
  );
}

/** Row of header IconButtons. */
export function HeaderActions({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', marginEnd: -spacing.sm }}>{children}</View>;
}

const styles = StyleSheet.create({
  actionTile: { flex: 1, minHeight: 64, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: spacing.xs },
  iconButton: { width: minTouch, height: minTouch, borderRadius: minTouch / 2, alignItems: 'center', justifyContent: 'center' },
  segmented: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  segment: { flex: 1, minHeight: minTouch, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2 },
  tag: { borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing.xs },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, marginHorizontal: spacing.lg, marginVertical: spacing.sm, borderRadius: radius.md },
  textButton: { minHeight: minTouch, minWidth: minTouch, paddingHorizontal: spacing.md, alignItems: 'center', justifyContent: 'center' },
  button: {
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: minTouch,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.lg },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl },
  center: { textAlign: 'center' },
  sectionHeader: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.sm,
    fontWeight: '600',
  },
  row: {
    minHeight: minTouch + 8,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
