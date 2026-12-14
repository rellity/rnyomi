/** Cover grid cell, chips, search bar, bottom sheet, snackbar and banner. */
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, type ImageURISource, Modal, Pressable, ScrollView, StyleSheet, Text as RNText, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme/ThemeContext';
import { minTouch, radius, spacing, typography } from '../theme/tokens';
import { Avatar, IconButton, Text } from './index';

export function CoverCard({
  title,
  coverUrl,
  image,
  badges,
  dimmed,
  selected,
  onPress,
  onLongPress,
  width,
  testID,
  action,
}: {
  title: string;
  coverUrl: string | null;
  /** The image to load in place of `coverUrl` (e.g. with the source's headers); null while it is resolved. */
  image?: ImageURISource | null;
  badges?: { label: string; tone?: 'primary' | 'accent' | 'muted' }[];
  dimmed?: boolean;
  selected?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  width: number;
  testID?: string;
  /** Small button over the bottom-right corner (e.g. continue reading). */
  action?: { label: string; onPress: () => void; testID?: string };
}) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);
  const height = Math.round(width * 1.45);
  const src = image !== undefined ? image : coverUrl ? { uri: coverUrl } : null;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={[title, ...(badges ?? []).map((b) => b.label)].join(', ')}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      onLongPress={onLongPress}
      style={{ width, padding: spacing.xs, opacity: dimmed ? 0.6 : 1 }}
    >
      <View style={{ width: width - spacing.xs * 2, height, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surfaceRaised }}>
        {src && !failed ? (
          <Image source={src} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(true)} />
        ) : (
          <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
            <MaterialCommunityIcons name="book-open-blank-variant" size={32} color={colors.textMuted} />
          </View>
        )}
        {badges?.length ? (
          <View style={{ position: 'absolute', top: spacing.xs, start: spacing.xs, flexDirection: 'row', gap: 2 }}>
            {badges.map((b) => (
              <View
                key={b.label}
                style={{
                  backgroundColor: b.tone === 'accent' ? colors.accent : b.tone === 'muted' ? colors.surface : colors.primary,
                  borderRadius: radius.sm,
                  paddingHorizontal: 4,
                }}
              >
                <RNText style={[typography.caption, { color: b.tone === 'muted' ? colors.text : colors.onPrimary, fontWeight: '600' }]}>{b.label}</RNText>
              </View>
            ))}
          </View>
        ) : null}
        {selected ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.primary, opacity: 0.35 }]} />
        ) : null}
        {action ? (
          <Pressable
            testID={action.testID}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            hitSlop={8}
            onPress={action.onPress}
            style={{ position: 'absolute', end: spacing.xs, bottom: spacing.xs, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}
          >
            <MaterialCommunityIcons name="play" size={20} color={colors.onPrimary} />
          </Pressable>
        ) : null}
      </View>
      <Text variant="caption" numberOfLines={2} style={{ marginTop: spacing.xs }}>
        {title}
      </Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, dot, testID }: { label: string; selected?: boolean; onPress: () => void; dot?: boolean; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={{
        minHeight: 36,
        paddingHorizontal: spacing.md,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? colors.surfaceRaised : 'transparent',
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
      }}
    >
      <Text style={{ color: selected ? colors.primary : colors.text }}>{label}</Text>
      {dot ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.accent }} /> : null}
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return (
    // flexGrow 0: a horizontal ScrollView in a column otherwise takes the free height (e.g. while
    // the grid below is still loading) and stretches the chips with it.
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, flexShrink: 0 }}
      contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, alignItems: 'center' }}
    >
      {children}
    </ScrollView>
  );
}

/** Search input with a clear button; `onSubmit` fires on the keyboard action. */
export function SearchBar({
  value,
  onChangeText,
  onSubmit,
  placeholder,
  autoFocus,
  testID,
}: {
  value: string;
  onChangeText: (v: string) => void;
  onSubmit?: () => void;
  placeholder: string;
  autoFocus?: boolean;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: spacing.lg, marginTop: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, paddingHorizontal: spacing.md }}>
      <MaterialCommunityIcons name="magnify" size={20} color={colors.textMuted} />
      <TextInput
        testID={testID}
        accessibilityLabel={placeholder}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        returnKeyType="search"
        autoFocus={autoFocus}
        autoCorrect={false}
        style={[typography.body, { flex: 1, minHeight: 44, color: colors.text, paddingHorizontal: spacing.sm }]}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear" onPress={() => onChangeText('')} style={{ minWidth: minTouch, minHeight: minTouch, alignItems: 'center', justifyContent: 'center' }}>
          <MaterialCommunityIcons name="close" size={20} color={colors.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const { colors } = useTheme();
  // The sheet's window also draws edge to edge: its surface runs under the navigation bar, its content stays above it.
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" style={{ flex: 1, backgroundColor: '#0009' }} onPress={onClose} />
      <View style={{ maxHeight: '80%', paddingBottom: insets.bottom, backgroundColor: colors.surface, borderTopLeftRadius: radius.lg + 8, borderTopRightRadius: radius.lg + 8 }}>
        <View style={{ alignItems: 'center', paddingTop: spacing.sm }}>
          <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: colors.border }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingStart: spacing.lg, paddingEnd: spacing.xs }}>
          <Text variant="heading" style={{ flex: 1, paddingVertical: spacing.md }}>
            {title}
          </Text>
          <IconButton icon="close" label="Close" onPress={onClose} />
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: spacing.xl }}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

/** A source's or plugin's icon; the letter avatar when it has none or it fails to load. */
export function SourceIcon({ uri, name, size = 40 }: { uri: string | null | undefined; name: string; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!uri || failed === uri) return <Avatar name={name} size={size} />;
  return (
    <Image
      testID="source-icon"
      accessible={false}
      source={{ uri }}
      onError={() => setFailed(uri)}
      style={{ width: size, height: size, borderRadius: size * 0.22 }}
    />
  );
}

/** A titled, rounded group inside a sheet: a section caption above a raised card. */
export function SheetSection({ title, children }: { title?: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md }}>
      {title ? (
        <RNText style={[typography.caption, { color: colors.primary, fontWeight: '600', paddingBottom: spacing.sm, paddingStart: spacing.xs }]}>{title}</RNText>
      ) : null}
      <View style={{ backgroundColor: colors.surfaceRaised, borderRadius: radius.lg, overflow: 'hidden' }}>{children}</View>
    </View>
  );
}

/**
 * One-of-several choice as wrapping pills, so long labels never squeeze or break mid-word.
 * The chosen pill is filled and ticked.
 */
export function ChoiceChips<T extends string>({
  label,
  value,
  options,
  onChange,
  testID,
}: {
  label?: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <View testID={testID} accessibilityRole="radiogroup" accessibilityLabel={label} style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm }}>
      {label ? <RNText style={[typography.body, { color: colors.text }]}>{label}</RNText> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={o.value}
              testID={testID ? `${testID}-${o.value}` : undefined}
              accessibilityRole="radio"
              accessibilityState={{ selected, checked: selected }}
              onPress={() => onChange(o.value)}
              style={{
                minHeight: 36,
                paddingHorizontal: spacing.md,
                borderRadius: radius.pill,
                borderWidth: 1,
                borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? colors.primary : 'transparent',
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.xs,
              }}
            >
              {selected ? <MaterialCommunityIcons name="check" size={16} color={colors.onPrimary} /> : null}
              <RNText style={[typography.body, { color: selected ? colors.onPrimary : colors.text, fontWeight: selected ? '600' : '400' }]}>{o.label}</RNText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export interface SnackbarMessage {
  text: string;
  action?: { label: string; onPress: () => void };
}

/** Transient message at the bottom of the screen; hides after 4 s. */
export function Snackbar({ message, onHide }: { message: SnackbarMessage | null; onHide: () => void }) {
  const { colors } = useTheme();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!message) return;
    timer.current = setTimeout(onHide, 4000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [message, onHide]);
  if (!message) return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ position: 'absolute', start: spacing.lg, end: spacing.lg, bottom: spacing.lg, borderRadius: radius.md, backgroundColor: colors.text, flexDirection: 'row', alignItems: 'center', paddingStart: spacing.lg }}>
      <RNText style={[typography.body, { color: colors.background, flex: 1, paddingVertical: spacing.md }]}>{message.text}</RNText>
      {message.action ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            message.action!.onPress();
            onHide();
          }}
          style={{ minHeight: minTouch, paddingHorizontal: spacing.lg, justifyContent: 'center' }}
        >
          <RNText style={[typography.heading, { color: colors.primary }]}>{message.action.label}</RNText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Full-width progress strip (indeterminate when `progress` is null). */
export function ProgressBar({ progress }: { progress: number | null }) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="progressbar" style={{ height: 3, backgroundColor: colors.surfaceRaised }}>
      <View style={{ height: 3, width: `${Math.round((progress ?? 0.3) * 100)}%`, backgroundColor: colors.primary }} />
    </View>
  );
}
