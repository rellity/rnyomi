import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AppState, StyleSheet, View } from 'react-native';

import type { AppLock, Authenticator } from '../../domain/security/appLock';
import { Button, Text } from '../../ui/components';
import { useTheme } from '../../ui/theme/ThemeContext';
import { spacing } from '../../ui/theme/tokens';
import { useServices, useSetting } from './services';

/**
 * SET-07: covers the app while it is locked and asks for the device's screen
 * lock. Mounted once above the navigator. Turning app.lock on asks first, so it
 * can't be turned on without a screen lock that can turn it off.
 */
export function AppLockGate() {
  const { appLock, auth } = useServices();
  return appLock && auth ? <Gate lock={appLock} auth={auth} /> : null;
}

function Gate({ lock, auth }: { lock: AppLock; auth: Authenticator }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [enabled, setEnabled] = useSetting('app.lock');
  const locked = useSyncExternalStore(lock.subscribe, lock.isLocked);
  const prompting = useRef(false);
  const [failed, setFailed] = useState(false);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    const ok = await auth.authenticate(t('lock.prompt'));
    prompting.current = false;
    if (ok) lock.unlock();
    setFailed(!ok);
  }, [auth, lock, t]);

  // The system prompt (and the PIN screen behind it) moves rnyomi to the background: don't count that.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (prompting.current) return;
      if (s === 'background') lock.background();
      else if (s === 'active') lock.foreground();
    });
    return () => sub.remove();
  }, [lock]);

  // Ask as soon as it locks.
  useEffect(() => {
    if (locked) void unlock();
  }, [locked, unlock]);

  // Turning the lock on must be confirmed with the device's screen lock.
  const was = useRef(enabled);
  useEffect(() => {
    const before = was.current;
    was.current = enabled;
    if (!enabled || before) return;
    void (async () => {
      if (!(await auth.available())) {
        setEnabled(false);
        Alert.alert(t('lock.unavailableTitle'), t('lock.unavailable'));
        return;
      }
      prompting.current = true;
      const ok = await auth.authenticate(t('lock.confirm'));
      prompting.current = false;
      if (!ok) setEnabled(false);
    })();
  }, [enabled, auth, setEnabled, t]);

  if (!locked) return null;
  return (
    <View
      testID="app-lock"
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, padding: spacing.xl }]}
    >
      <MaterialCommunityIcons name="lock-outline" size={56} color={colors.primary} />
      <Text variant="heading">{t('lock.title')}</Text>
      {failed ? (
        <Text muted style={{ textAlign: 'center' }}>
          {t('lock.failed')}
        </Text>
      ) : null}
      <Button testID="app-unlock" label={t('lock.unlock')} onPress={() => void unlock()} />
    </View>
  );
}
