import * as Clipboard from 'expo-clipboard';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { i18n } from '../../i18n';
import { Button, Text } from '../../ui/components';
import { useTheme } from '../../ui/theme/ThemeContext';
import { radius, spacing } from '../../ui/theme/tokens';

interface Props {
  /** Route name, for the log. */
  name: string;
  onBack?: () => void;
  children: ReactNode;
}

interface State {
  error: Error | null;
  stack: string;
}

export function describeScreenError(name: string, error: Error, stack: string): string {
  return `Screen: ${name}\n${error.name}: ${error.message}\n${error.stack ?? ''}${stack ? `\nComponent stack:${stack}` : ''}`;
}

/**
 * Keeps a JS error inside one screen from closing the app (SET-04): the screen shows the
 * error with Back / Try again, and the details go to the device log.
 */
export class ScreenErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, stack: '' };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    const e = error instanceof Error ? error : new Error(String(error));
    const stack = info.componentStack ?? '';
    this.setState({ stack });
    console.error(`Screen crashed: ${describeScreenError(this.props.name, e, stack)}`);
  }

  override render() {
    const { error, stack } = this.state;
    if (!error) return this.props.children;
    return (
      <ErrorPanel
        details={describeScreenError(this.props.name, error, stack)}
        message={`${error.name}: ${error.message}`}
        onBack={this.props.onBack}
        onRetry={() => this.setState({ error: null, stack: '' })}
      />
    );
  }
}

function ErrorPanel({ message, details, onBack, onRetry }: { message: string; details: string; onBack?: () => void; onRetry: () => void }) {
  const { colors } = useTheme();
  const t = i18n.t.bind(i18n);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}>
      <Text variant="title">{t('screenError.title')}</Text>
      <Text>{t('screenError.message')}</Text>
      <View style={{ backgroundColor: colors.surfaceRaised, borderRadius: radius.md, padding: spacing.md }}>
        <Text testID="screen-error" variant="caption" selectable style={{ fontFamily: 'monospace' }}>
          {message}
        </Text>
      </View>
      {onBack ? <Button label={t('screenError.back')} onPress={onBack} /> : null}
      <Button kind="secondary" label={t('screenError.retry')} onPress={onRetry} />
      <Button kind="secondary" label={t('screenError.copy')} onPress={() => void Clipboard.setStringAsync(details)} />
    </ScrollView>
  );
}
