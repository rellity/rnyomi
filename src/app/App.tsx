import { StatusBar } from 'expo-status-bar';
import { useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { UpdateOnStartup } from '../features/more/components/UpdateOnStartup';
import { AppLockGate } from '../features/shared/AppLockGate';
import { ChallengeHost } from '../features/shared/ChallengeHost';
import { SecureScreen } from '../features/shared/SecureScreen';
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
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ServicesProvider services={result.services}>
          <SecureScreen />
          <ThemedRoot>
            <RootNavigator />
            <UpdateOnStartup />
            <ChallengeHost />
            <AppLockGate />
          </ThemedRoot>
        </ServicesProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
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
