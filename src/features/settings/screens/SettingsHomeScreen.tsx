import { useTranslation } from 'react-i18next';

import { settingSections } from '../../../domain/settings/registry';
import { ListRow, Screen } from '../../../ui/components';
import type { RootScreenProps } from '../../shared/navigation';

export function SettingsHomeScreen({ navigation }: RootScreenProps<'Settings'>) {
  const { t } = useTranslation();
  return (
    <Screen scroll>
      {settingSections.map((section) => (
        <ListRow
          key={section}
          testID={`settings-section-${section}`}
          title={t(`settings.section.${section}`)}
          onPress={() => navigation.navigate('SettingsSection', { section })}
        />
      ))}
      <ListRow
        testID="settings-logs"
        title={t('logs.title')}
        subtitle={t('logs.subtitle')}
        onPress={() => navigation.navigate('Logs')}
      />
    </Screen>
  );
}
