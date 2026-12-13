import { StatusBar } from 'expo-status-bar';
import { useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ServicesProvider, useSetting } from '../features/shared/services';
import { initI18n } from '../i18n';
import { ThemeProvider } from '../ui/theme/ThemeContext';
import { resolveTheme } from '../ui/theme/tokens';
import { boot, type BootResult } from './bootstrap';
import { RootNavigator } from './navigation/RootNavigator';
import { RecoveryScreen } from './RecoveryScreen';

export default function App() {
  const [result, setResult] = useState<BootResult>(() => boot());
  const systemScheme = useColorScheme();

  if (result.status === 'failed') {
    initI18n('system');
    return (
      <SafeAreaProvider>
        <ThemeProvider theme={resolveTheme('system', systemScheme, false)}>
          <RecoveryScreen error={result.error} dbPath={result.dbPath} onRetry={() => setResult(boot())} />
        </ThemeProvider>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <ServicesProvider services={result.services}>
        <ThemedRoot>
          <RootNavigator />
        </ThemedRoot>
      </ServicesProvider>
    </SafeAreaProvider>
  );
}

/** Applies theme and language settings live (SET-02). */
function ThemedRoot({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [pref] = useSetting('app.theme');
  const [pureBlack] = useSetting('app.pureBlackDark');
  const [language] = useSetting('app.language');
  initI18n(language);
  const theme = useMemo(() => resolveTheme(pref, systemScheme, pureBlack), [pref, systemScheme, pureBlack]);
  return (
    <ThemeProvider theme={theme}>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      {children}
    </ThemeProvider>
  );
}
