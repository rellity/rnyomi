/** Cover grid cell, chips, search bar, bottom sheet, snackbar and banner. */
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, type ImageURISource, Modal, Pressable, ScrollView, StyleSheet, Text as RNText, TextInput, View } from 'react-native';

import { useTheme } from '../theme/ThemeContext';
import { minTouch, radius, spacing, typography } from '../theme/tokens';
import { Text } from './index';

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
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" style={{ flex: 1, backgroundColor: '#0008' }} onPress={onClose} />
      <View style={{ maxHeight: '75%', backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg }}>
        <Text variant="heading" style={{ padding: spacing.lg }}>
          {title}
        </Text>
        <ScrollView contentContainerStyle={{ paddingBottom: spacing.xl }}>{children}</ScrollView>
      </View>
    </Modal>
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
