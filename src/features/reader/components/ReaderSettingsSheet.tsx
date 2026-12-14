import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { readerModes, type ReaderMode } from '../../../domain/settings/registry';
import { ListRow, SectionHeader, Segmented, SwitchRow, Text } from '../../../ui/components';
import { Sheet } from '../../../ui/components/media';
import { spacing } from '../../../ui/theme/tokens';
import { useSetting } from '../../shared/services';

const FILTER_COLORS = { amber: '#FFA00040', blue: '#0050FF30', red: '#FF000040', green: '#00C85030' } as const;
const BLENDS = ['default', 'multiply', 'screen', 'overlay', 'lighten', 'darken'] as const;
const BRIGHTNESS = ['-75', '-50', '-25', '25', '50', '100'] as const;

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
  const [zoomStart, setZoomStart] = useSetting('reader.zoomStart');
  const [bg, setBg] = useSetting('reader.background');
  const [showPage, setShowPage] = useSetting('reader.showPageNumber');
  const [keepOn, setKeepOn] = useSetting('reader.keepScreenOn');
  const [fullscreen, setFullscreen] = useSetting('reader.fullscreen');
  const [skipRead, setSkipRead] = useSetting('reader.skipRead');
  const [skipFiltered, setSkipFiltered] = useSetting('reader.skipFiltered');
  const [padding, setPadding] = useSetting('reader.webtoonSidePadding');
  const [crop, setCrop] = useSetting('reader.cropBorders');
  const [split, setSplit] = useSetting('reader.dualPageSplit');
  const [orientation, setOrientation] = useSetting('reader.orientation');
  const [volume, setVolume] = useSetting('reader.volumeKeys');
  const [volumeInvert, setVolumeInvert] = useSetting('reader.volumeKeysInvert');
  const [grayscale, setGrayscale] = useSetting('reader.grayscale');
  const [invert, setInvert] = useSetting('reader.invert');
  const [brightness, setBrightness] = useSetting('reader.brightness');
  const [filter, setFilter] = useSetting('reader.colorFilter');
  const filterColor = (Object.keys(FILTER_COLORS) as (keyof typeof FILTER_COLORS)[]).find((k) => FILTER_COLORS[k] === filter.rgba) ?? 'amber';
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
        <Text variant="caption">{t('setting.reader.zoomStart')}</Text>
        <Segmented value={zoomStart} onChange={setZoomStart} options={(['auto', 'left', 'right', 'center'] as const).map((v) => ({ value: v, label: t(`option.${v}`) }))} />
        <Text variant="caption">{t('setting.reader.background')}</Text>
        <Segmented value={bg} onChange={setBg} options={(['black', 'gray', 'white', 'auto'] as const).map((v) => ({ value: v, label: t(`option.${v}`) }))} />
        <Text variant="caption">{t('setting.reader.webtoonSidePadding')}</Text>
        <Segmented value={String(padding) as '0'} onChange={(v) => setPadding(Number(v))} options={['0', '5', '10', '15', '20', '25'].map((v) => ({ value: v as '0', label: `${v}%` }))} />
        <Text variant="caption">{t('setting.reader.orientation')}</Text>
        <Segmented value={orientation} onChange={setOrientation} options={(['system', 'portrait', 'landscape', 'locked'] as const).map((v) => ({ value: v, label: t(`option.${v}`) }))} />
      </View>
      <SwitchRow testID="set-crop" title={t('setting.reader.cropBorders')} value={crop} onValueChange={setCrop} />
      <SwitchRow testID="set-split" title={t('setting.reader.dualPageSplit')} value={split === 'auto'} onValueChange={(v) => setSplit(v ? 'auto' : 'off')} />
      <SwitchRow title={t('setting.reader.showPageNumber')} value={showPage} onValueChange={setShowPage} />
      <SwitchRow title={t('setting.reader.fullscreen')} value={fullscreen} onValueChange={setFullscreen} />
      <SwitchRow title={t('setting.reader.keepScreenOn')} value={keepOn} onValueChange={setKeepOn} />

      <SectionHeader title={t('reader.filters')} />
      <SwitchRow testID="set-grayscale" title={t('setting.reader.grayscale')} value={grayscale} onValueChange={setGrayscale} />
      <SwitchRow testID="set-invert" title={t('setting.reader.invert')} value={invert} onValueChange={setInvert} />
      <SwitchRow testID="set-brightness" title={t('setting.reader.brightness')} value={brightness.enabled} onValueChange={(v) => setBrightness({ ...brightness, enabled: v, value: brightness.value || -25 })} />
      {brightness.enabled ? (
        <View style={{ paddingHorizontal: spacing.md, gap: spacing.sm }}>
          <Text variant="caption">{t('reader.brightnessLevel')}</Text>
          <Segmented value={String(brightness.value) as '-25'} onChange={(v) => setBrightness({ enabled: true, value: Number(v) })} options={BRIGHTNESS.map((v) => ({ value: v as '-25', label: v }))} />
        </View>
      ) : null}
      <SwitchRow testID="set-filter" title={t('setting.reader.colorFilter')} value={filter.enabled} onValueChange={(v) => setFilter({ ...filter, enabled: v, rgba: filter.rgba === '#00000000' ? FILTER_COLORS.amber : filter.rgba })} />
      {filter.enabled ? (
        <View style={{ paddingHorizontal: spacing.md, gap: spacing.sm }}>
          <Text variant="caption">{t('reader.filterColor')}</Text>
          <Segmented value={filterColor} onChange={(k) => setFilter({ ...filter, rgba: FILTER_COLORS[k] })} options={(Object.keys(FILTER_COLORS) as (keyof typeof FILTER_COLORS)[]).map((k) => ({ value: k, label: t(`reader.color.${k}`) }))} />
          <Text variant="caption">{t('reader.filterBlend')}</Text>
          <Segmented value={filter.blend} onChange={(b) => setFilter({ ...filter, blend: b })} options={BLENDS.map((b) => ({ value: b, label: t(`option.${b}`) }))} />
        </View>
      ) : null}

      <SectionHeader title={t('reader.controls')} />
      <SwitchRow testID="set-volume" title={t('setting.reader.volumeKeys')} value={volume} onValueChange={setVolume} />
      {volume ? <SwitchRow title={t('setting.reader.volumeKeysInvert')} value={volumeInvert} onValueChange={setVolumeInvert} /> : null}
      <SwitchRow title={t('setting.reader.skipRead')} value={skipRead} onValueChange={setSkipRead} />
      <SwitchRow title={t('setting.reader.skipFiltered')} value={skipFiltered} onValueChange={setSkipFiltered} />
    </Sheet>
  );
}
