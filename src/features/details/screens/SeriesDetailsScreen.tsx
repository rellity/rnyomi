import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Screen, Text } from '../../../ui/components';
import { spacing } from '../../../ui/theme/tokens';
import type { RootScreenProps } from '../../shared/navigation';

/** Deep-link target placeholder (rnyomi://series?source=…&url=…). Real screen in M2. */
export function SeriesDetailsScreen({ route }: RootScreenProps<'SeriesDetails'>) {
  const { t } = useTranslation();
  return (
    <Screen>
      <View style={{ padding: spacing.lg, gap: spacing.sm }}>
        <Text muted>{t('details.placeholder')}</Text>
        <Text selectable>source: {route.params.source}</Text>
        <Text selectable>url: {route.params.url}</Text>
      </View>
    </Screen>
  );
}
