import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { readerModes, type ReaderMode } from '../../../domain/settings/registry';
import { ListRow, SectionHeader, Segmented, SwitchRow, Text } from '../../../ui/components';
import { Sheet } from '../../../ui/components/media';
import { spacing } from '../../../ui/theme/tokens';
import { useSetting } from '../../shared/services';

/** Reader sheet: mode (saved per series, RDR-01) and live display settings (RDR-06). */
export function ReaderSettingsSheet({
  visible,
  onClose,
  mode,
  overridden,
  onMode,
}: {
  visible: boolean;
  onClose: () => void;
  mode: ReaderMode;
  overridden: boolean;
  onMode: (m: ReaderMode | null) => void;
}) {
  const { t } = useTranslation();
  const [scale, setScale] = useSetting('reader.scaleType');
  const [bg, setBg] = useSetting('reader.background');
  const [showPage, setShowPage] = useSetting('reader.showPageNumber');
  const [keepOn, setKeepOn] = useSetting('reader.keepScreenOn');
  const [fullscreen, setFullscreen] = useSetting('reader.fullscreen');
  const [skipRead, setSkipRead] = useSetting('reader.skipRead');
  const [skipFiltered, setSkipFiltered] = useSetting('reader.skipFiltered');
  const [padding, setPadding] = useSetting('reader.webtoonSidePadding');
  return (
    <Sheet visible={visible} onClose={onClose} title={t('reader.settings')}>
      <SectionHeader title={t('reader.mode')} />
      {readerModes.map((m) => (
        <ListRow
          key={m}
          testID={`mode-${m}`}
          title={t(`option.${m}`)}
          onPress={() => onMode(m)}
          trailing={m === mode ? <Text accessibilityLabel="selected">✓</Text> : undefined}
        />
      ))}
      {overridden ? <ListRow testID="mode-reset" title={t('reader.resetMode')} onPress={() => onMode(null)} /> : null}
      <SectionHeader title={t('reader.display')} />
      <View style={{ padding: spacing.md, gap: spacing.md }}>
        <Text variant="caption">{t('setting.reader.scaleType')}</Text>
        <Segmented value={scale} onChange={setScale} options={(['fit_screen', 'fit_width', 'fit_height', 'original', 'smart_fit'] as const).map((v) => ({ value: v, label: t(`option.${v}`) }))} />
        <Text variant="caption">{t('setting.reader.background')}</Text>
        <Segmented value={bg} onChange={setBg} options={(['black', 'gray', 'white', 'auto'] as const).map((v) => ({ value: v, label: t(`option.${v}`) }))} />
        <Text variant="caption">{t('setting.reader.webtoonSidePadding')}</Text>
        <Segmented value={String(padding) as '0'} onChange={(v) => setPadding(Number(v))} options={['0', '5', '10', '15', '20', '25'].map((v) => ({ value: v as '0', label: `${v}%` }))} />
      </View>
      <SwitchRow title={t('setting.reader.showPageNumber')} value={showPage} onValueChange={setShowPage} />
      <SwitchRow title={t('setting.reader.fullscreen')} value={fullscreen} onValueChange={setFullscreen} />
      <SwitchRow title={t('setting.reader.keepScreenOn')} value={keepOn} onValueChange={setKeepOn} />
      <SwitchRow title={t('setting.reader.skipRead')} value={skipRead} onValueChange={setSkipRead} />
      <SwitchRow title={t('setting.reader.skipFiltered')} value={skipFiltered} onValueChange={setSkipFiltered} />
    </Sheet>
  );
}
