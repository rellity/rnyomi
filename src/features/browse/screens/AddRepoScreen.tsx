import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Screen, Text } from '../../../ui/components';
import { spacing } from '../../../ui/theme/tokens';
import type { RootScreenProps } from '../../shared/navigation';

/** Deep-link target placeholder (rnyomi://add-repo?url=…). Real flow in M1 (PLG-02). */
export function AddRepoScreen({ route }: RootScreenProps<'AddRepo'>) {
  const { t } = useTranslation();
  return (
    <Screen>
      <View style={{ padding: spacing.lg, gap: spacing.sm }}>
        <Text muted>{t('addRepo.placeholder')}</Text>
        <Text selectable>{route.params?.url ?? '—'}</Text>
      </View>
    </Screen>
  );
}
