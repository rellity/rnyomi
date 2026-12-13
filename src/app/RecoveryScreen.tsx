import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MigrationError } from '../data/db/migrate';
import { Button, Text } from '../ui/components';
import { useTheme } from '../ui/theme/ThemeContext';
import { radius, spacing } from '../ui/theme/tokens';
import { exportDatabase } from './exportDatabase';

export function describeError(error: unknown): string {
  if (error instanceof MigrationError) {
    const cause = error.cause instanceof Error ? `\nCause: ${error.cause.message}` : '';
    return `${error.message}\nFrom schema v${error.fromVersion}${cause}`;
  }
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/**
 * Shown instead of the app when the database cannot be opened or migrated
 * (DAT-08). It never modifies or deletes the database.
 */
export function RecoveryScreen({
  error,
  dbPath,
  onRetry,
}: {
  error: unknown;
  dbPath: string | null;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [status, setStatus] = useState<string | null>(null);
  const details = describeError(error);

  const onExport = async () => {
    if (!dbPath) return;
    try {
      const name = await exportDatabase(dbPath);
      if (name) setStatus(t('recovery.exported', { name }));
    } catch (e) {
      setStatus(t('recovery.exportFailed', { message: e instanceof Error ? e.message : String(e) }));
    }
  };

  const onReport = async () => {
    await Clipboard.setStringAsync(`rnyomi database error\n${details}`);
    setStatus(t('recovery.copied'));
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}>
        <Text variant="title">{t('recovery.title')}</Text>
        <Text>{t('recovery.message')}</Text>
        <Text variant="caption" muted>
          {t('recovery.details')}
        </Text>
        <View style={{ backgroundColor: colors.surfaceRaised, borderRadius: radius.md, padding: spacing.md }}>
          <Text variant="caption" selectable testID="recovery-details">
            {details}
          </Text>
        </View>
        <Button label={t('recovery.export')} onPress={onExport} disabled={!dbPath} />
        <Button kind="secondary" label={t('recovery.report')} onPress={onReport} />
        <Button kind="secondary" label={t('recovery.retry')} onPress={onRetry} />
        {status ? <Text muted>{status}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
