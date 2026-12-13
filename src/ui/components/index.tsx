import type { ReactNode } from 'react';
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
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const bg = kind === 'primary' ? colors.primary : kind === 'danger' ? colors.danger : colors.surfaceRaised;
  const fg = kind === 'primary' ? colors.onPrimary : kind === 'danger' ? colors.onDanger : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}
    >
      <RNText style={[typography.heading, { color: fg }]}>{label}</RNText>
    </Pressable>
  );
}

/** Centred illustration-less empty state with an optional next action (ARC-05). */
export function EmptyState({
  title,
  message,
  action,
}: {
  title: string;
  message?: string;
  action?: { label: string; onPress: () => void; disabled?: boolean };
}) {
  return (
    <View style={styles.empty}>
      <Text variant="title" style={styles.center}>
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
  trailing,
  disabled,
  testID,
}: {
  title: string;
  subtitle?: string;
  onPress?: () => void;
  trailing?: ReactNode;
  disabled?: boolean;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: colors.border, opacity: disabled ? 0.5 : 1 },
        pressed && { backgroundColor: colors.surfaceRaised },
      ]}
    >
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
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <ListRow
      title={title}
      subtitle={subtitle}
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

const styles = StyleSheet.create({
  button: {
    minHeight: minTouch,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
