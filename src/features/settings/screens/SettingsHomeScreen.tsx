import { useTranslation } from 'react-i18next';

import { settingSections, type SettingSection } from '../../../domain/settings/registry';
import { type IconName, ListRow, Screen } from '../../../ui/components';
import type { RootScreenProps } from '../../shared/navigation';

const ICONS: Record<SettingSection, IconName> = {
  general: 'tune-variant',
  library: 'bookshelf',
  browse: 'compass-outline',
  details: 'book-information-variant',
  reader: 'book-open-page-variant-outline',
  downloads: 'download-outline',
  local: 'folder-outline',
  translate: 'translate',
  advanced: 'code-braces',
};

export function SettingsHomeScreen({ navigation }: RootScreenProps<'Settings'>) {
  const { t } = useTranslation();
  return (
    <Screen scroll>
      {settingSections.map((section) => (
        <ListRow
          key={section}
          testID={`settings-section-${section}`}
          leading={ICONS[section]}
          title={t(`settings.section.${section}`)}
          onPress={() => navigation.navigate('SettingsSection', { section })}
        />
      ))}
      <ListRow
        testID="settings-logs"
        leading="text-box-search-outline"
        title={t('logs.title')}
        subtitle={t('logs.subtitle')}
        onPress={() => navigation.navigate('Logs')}
      />
    </Screen>
  );
}
