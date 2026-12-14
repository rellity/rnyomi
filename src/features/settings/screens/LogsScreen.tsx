import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, ScrollView, Share, View } from 'react-native';

import type { DeviceLogs } from '../../../domain/logs/types';
import { useServices } from '../../shared/services';
import { Button, EmptyState, Segmented, Text } from '../../../ui/components';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { radius, spacing } from '../../../ui/theme/tokens';

type Tab = keyof DeviceLogs;

/** Lines rendered on screen; copy and share always take the whole log. */
export const MAX_SHOWN_LINES = 400;
/** Android's share sheet fails on very large texts. */
const MAX_SHARE_CHARS = 200_000;

export function lastLines(text: string, max: number): { text: string; truncated: boolean } {
  const lines = text.trimEnd().split('\n');
  return lines.length > max ? { text: lines.slice(-max).join('\n'), truncated: true } : { text: text.trimEnd(), truncated: false };
}

export function logReport(logs: DeviceLogs, t: (k: string) => string): string {
  return [
    `rnyomi logs`,
    `== ${t('logs.crash')} ==\n${logs.crash.trim() || '-'}`,
    `== ${t('logs.app')} ==\n${logs.app.trim() || '-'}`,
    `== ${t('logs.system')} ==\n${logs.system.trim() || '-'}`,
  ].join('\n\n');
}

/** Settings → Logs (SET-04): the last crash, rnyomi's own log and Android's log for rnyomi. */
export function LogsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const service = useServices().logs;
  const [logs, setLogs] = useState<DeviceLogs | null>(null);
  const [tab, setTab] = useState<Tab>('crash');
  const [status, setStatus] = useState<string | null>(null);

  // Bumped to read the logs again (refresh, after clearing).
  const [generation, setGeneration] = useState(0);
  const reload = () => {
    setLogs(null);
    setGeneration((g) => g + 1);
  };

  useEffect(() => {
    if (!service) return;
    let alive = true;
    service
      .read()
      .catch((e: unknown): DeviceLogs => ({ crash: '', app: '', system: String(e) }))
      .then((l) => {
        if (!alive) return;
        setLogs(l);
        setTab((cur) => (cur === 'crash' && !l.crash.trim() ? (l.app.trim() ? 'app' : 'system') : cur));
      });
    return () => {
      alive = false;
    };
  }, [service, generation]);

  if (!service) return <EmptyState title={t('logs.unavailable')} />;

  const shown = logs ? lastLines(logs[tab], MAX_SHOWN_LINES) : null;
  const report = logs ? logReport(logs, t) : '';

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'crash', label: t('logs.crash') },
          { value: 'app', label: t('logs.app') },
          { value: 'system', label: t('logs.system') },
        ]}
      />
      <View style={{ flexDirection: 'row', gap: spacing.sm, padding: spacing.md, flexWrap: 'wrap' }}>
        <Button
          testID="logs-copy"
          label={t('logs.copy')}
          disabled={!logs}
          onPress={() => {
            void Clipboard.setStringAsync(report).then(() => setStatus(t('logs.copied')));
          }}
        />
        <Button
          kind="secondary"
          testID="logs-share"
          label={t('logs.share')}
          disabled={!logs}
          onPress={() => void Share.share({ message: report.length > MAX_SHARE_CHARS ? report.slice(-MAX_SHARE_CHARS) : report })}
        />
        <Button kind="secondary" testID="logs-refresh" label={t('logs.refresh')} onPress={reload} />
        <Button
          kind="danger"
          testID="logs-clear"
          label={t('logs.clear')}
          onPress={() => {
            void service.clear().then(() => {
              setStatus(t('logs.cleared'));
              reload();
            });
          }}
        />
      </View>
      {status ? (
        <Text muted style={{ paddingHorizontal: spacing.md }}>
          {status}
        </Text>
      ) : null}
      {!shown ? (
        <View style={{ padding: spacing.xl, alignItems: 'center', gap: spacing.sm }}>
          <ActivityIndicator color={colors.primary} />
          <Text muted>{t('logs.loading')}</Text>
        </View>
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}>
          {shown.truncated ? <Text muted>{t('logs.truncated', { count: MAX_SHOWN_LINES })}</Text> : null}
          <View style={{ backgroundColor: colors.surfaceRaised, borderRadius: radius.md, padding: spacing.md }}>
            <Text testID="logs-text" variant="caption" selectable style={{ fontFamily: 'monospace' }}>
              {shown.text || t('logs.empty')}
            </Text>
          </View>
        </ScrollView>
      )}
    </View>
  );
}
