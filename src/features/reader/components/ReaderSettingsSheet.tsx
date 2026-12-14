import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { readerModes, type ReaderMode } from '../../../domain/settings/registry';
import { IconButton, SwitchRow, Text, TextButton, type IconName } from '../../../ui/components';
import { ChoiceChips, Sheet, SheetSection } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { radius, spacing } from '../../../ui/theme/tokens';
import { useSetting } from '../../shared/services';

const FILTER_COLORS = { amber: '#FFA00040', blue: '#0050FF30', red: '#FF000040', green: '#00C85030' } as const;
const BLENDS = ['default', 'multiply', 'screen', 'overlay', 'lighten', 'darken'] as const;
const BRIGHTNESS = ['-75', '-50', '-25', '25', '50', '100'] as const;

const MODE_ICONS: Record<ReaderMode, IconName> = {
  paged_rtl: 'arrow-left-bold-box-outline',
  paged_ltr: 'arrow-right-bold-box-outline',
  paged_vertical: 'arrow-down-bold-box-outline',
  webtoon: 'view-day-outline',
  webtoon_gaps: 'view-agenda-outline',
};

/** Reading mode as a row of icon tiles; the chosen one is filled. */
function ModeTiles({ mode, onMode }: { mode: ReaderMode; onMode: (m: ReaderMode) => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: spacing.sm, padding: spacing.md }}>
      {readerModes.map((m) => {
        const selected = m === mode;
        return (
          <Pressable
            key={m}
            testID={`mode-${m}`}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected }}
            accessibilityLabel={t(`option.${m}`)}
            onPress={() => onMode(m)}
            style={[
              styles.tile,
              { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary : 'transparent' },
            ]}
          >
            <MaterialCommunityIcons name={MODE_ICONS[m]} size={24} color={selected ? colors.onPrimary : colors.textMuted} />
            <Text variant="caption" numberOfLines={2} style={{ textAlign: 'center', color: selected ? colors.onPrimary : colors.text, fontWeight: selected ? '600' : '400' }}>
              {t(`option.${m}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A labelled − value + row (RDR-21 stitch settings). */
function Stepper({
  testID,
  title,
  hint,
  value,
  shown,
  active,
  lessLabel,
  moreLabel,
  onLess,
  onMore,
  canLess,
  canMore,
}: {
  testID: string;
  title: string;
  hint: string;
  value: number;
  shown: string;
  active: boolean;
  lessLabel: string;
  moreLabel: string;
  onLess: () => void;
  onMore: () => void;
  canLess: boolean;
  canMore: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingVertical: spacing.sm }}>
      <View style={{ flex: 1 }}>
        <Text>{title}</Text>
        <Text variant="caption" style={{ color: colors.textMuted }}>
          {hint}
        </Text>
      </View>
      <IconButton testID={`${testID}-dec`} icon="minus" label={lessLabel} disabled={!canLess} onPress={onLess} />
      <Text
        testID={`${testID}-value`}
        accessibilityValue={{ now: value }}
        style={{ minWidth: 36, textAlign: 'center', fontWeight: '600', color: active ? colors.primary : colors.textMuted }}
      >
        {shown}
      </Text>
      <IconButton testID={`${testID}-inc`} icon="plus" label={moreLabel} disabled={!canMore} onPress={onMore} />
    </View>
  );
}

/** RDR-21: stitch every N pages into one (0 or 1 is off), after an offset of single pages; saved per series. */
function StitchSettings({ value, onChange }: { value: { pages: number; offset: number }; onChange: (v: { pages: number; offset: number }) => void }) {
  const { t } = useTranslation();
  const stitch = value.pages;
  const offset = value.offset;
  const setStitch = (pages: number) => onChange({ pages, offset });
  const setOffset = (o: number) => onChange({ pages: stitch, offset: o });
  const on = stitch >= 2;
  return (
    <>
      <Stepper
        testID="stitch"
        title={t('reader.stitch')}
        hint={t('reader.stitchHint')}
        value={on ? stitch : 0}
        shown={on ? String(stitch) : t('reader.stitchOff')}
        active={on}
        lessLabel={t('reader.stitchLess')}
        moreLabel={t('reader.stitchMore')}
        canLess={on}
        canMore={stitch < 50}
        onLess={() => setStitch(stitch <= 2 ? 0 : stitch - 1)}
        onMore={() => setStitch(on ? stitch + 1 : 2)}
      />
      {on ? (
        <Stepper
          testID="stitch-offset"
          title={t('reader.stitchOffset')}
          hint={t('reader.stitchOffsetHint')}
          value={offset}
          shown={String(offset)}
          active={offset > 0}
          lessLabel={t('reader.stitchOffsetLess')}
          moreLabel={t('reader.stitchOffsetMore')}
          canLess={offset > 0}
          canMore={offset < 50}
          onLess={() => setOffset(offset - 1)}
          onMore={() => setOffset(offset + 1)}
        />
      ) : null}
    </>
  );
}

/** Reader sheet: mode (saved per series, RDR-01) and live display settings (RDR-06). */
export function ReaderSettingsSheet({
  visible,
  onClose,
  mode,
  overridden,
  onMode,
  stitch,
  onStitch,
}: {
  visible: boolean;
  onClose: () => void;
  mode: ReaderMode;
  overridden: boolean;
  onMode: (m: ReaderMode | null) => void;
  /** RDR-21: this series' page stitching. */
  stitch: { pages: number; offset: number };
  onStitch: (v: { pages: number; offset: number }) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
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
  const webtoon = mode === 'webtoon' || mode === 'webtoon_gaps';
  const divider = <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: spacing.lg }} />;
  return (
    <Sheet visible={visible} onClose={onClose} title={t('reader.settings')}>
      <SheetSection title={t('reader.mode')}>
        <ModeTiles mode={mode} onMode={onMode} />
        {overridden ? (
          <View style={{ alignItems: 'flex-end', paddingHorizontal: spacing.xs, paddingBottom: spacing.xs }}>
            <TextButton testID="mode-reset" label={t('reader.resetMode')} onPress={() => onMode(null)} />
          </View>
        ) : null}
      </SheetSection>

      <SheetSection title={t('reader.display')}>
        <ChoiceChips
          testID="scale"
          label={t('setting.reader.scaleType')}
          value={scale}
          onChange={setScale}
          options={(['fit_screen', 'fit_width', 'fit_height', 'original', 'smart_fit'] as const).map((v) => ({ value: v, label: t(`option.${v}`) }))}
        />
        {divider}
        <ChoiceChips
          testID="zoom-start"
          label={t('setting.reader.zoomStart')}
          value={zoomStart}
          onChange={setZoomStart}
          options={(['auto', 'left', 'right', 'center'] as const).map((v) => ({ value: v, label: t(`option.${v}`) }))}
        />
        {divider}
        <ChoiceChips
          testID="background"
          label={t('setting.reader.background')}
          value={bg}
          onChange={setBg}
          options={(['black', 'gray', 'white', 'auto'] as const).map((v) => ({ value: v, label: t(`option.${v}`) }))}
        />
        {webtoon ? (
          <>
            {divider}
            <ChoiceChips
              testID="side-padding"
              label={t('setting.reader.webtoonSidePadding')}
              value={String(padding) as '0'}
              onChange={(v) => setPadding(Number(v))}
              options={['0', '5', '10', '15', '20', '25'].map((v) => ({ value: v as '0', label: `${v}%` }))}
            />
          </>
        ) : null}
        {divider}
        <ChoiceChips
          testID="orientation"
          label={t('setting.reader.orientation')}
          value={orientation}
          onChange={setOrientation}
          options={(['system', 'portrait', 'landscape', 'locked'] as const).map((v) => ({ value: v, label: t(`option.${v}`) }))}
        />
        {divider}
        <StitchSettings value={stitch} onChange={onStitch} />
      </SheetSection>

      <SheetSection>
        <SwitchRow testID="set-crop" title={t('setting.reader.cropBorders')} value={crop} onValueChange={setCrop} />
        <SwitchRow testID="set-split" title={t('setting.reader.dualPageSplit')} value={split === 'auto'} onValueChange={(v) => setSplit(v ? 'auto' : 'off')} />
        <SwitchRow title={t('setting.reader.showPageNumber')} value={showPage} onValueChange={setShowPage} />
        <SwitchRow title={t('setting.reader.fullscreen')} value={fullscreen} onValueChange={setFullscreen} />
        <SwitchRow title={t('setting.reader.keepScreenOn')} value={keepOn} onValueChange={setKeepOn} />
      </SheetSection>

      <SheetSection title={t('reader.filters')}>
        <SwitchRow testID="set-grayscale" title={t('setting.reader.grayscale')} value={grayscale} onValueChange={setGrayscale} />
        <SwitchRow testID="set-invert" title={t('setting.reader.invert')} value={invert} onValueChange={setInvert} />
        <SwitchRow
          testID="set-brightness"
          title={t('setting.reader.brightness')}
          value={brightness.enabled}
          onValueChange={(v) => setBrightness({ ...brightness, enabled: v, value: brightness.value || -25 })}
        />
        {brightness.enabled ? (
          <ChoiceChips
            testID="brightness"
            label={t('reader.brightnessLevel')}
            value={String(brightness.value) as '-25'}
            onChange={(v) => setBrightness({ enabled: true, value: Number(v) })}
            options={BRIGHTNESS.map((v) => ({ value: v as '-25', label: Number(v) > 0 ? `+${v}` : v }))}
          />
        ) : null}
        <SwitchRow
          testID="set-filter"
          title={t('setting.reader.colorFilter')}
          value={filter.enabled}
          onValueChange={(v) => setFilter({ ...filter, enabled: v, rgba: filter.rgba === '#00000000' ? FILTER_COLORS.amber : filter.rgba })}
        />
        {filter.enabled ? (
          <>
            <ChoiceChips
              testID="filter-color"
              label={t('reader.filterColor')}
              value={filterColor}
              onChange={(k) => setFilter({ ...filter, rgba: FILTER_COLORS[k] })}
              options={(Object.keys(FILTER_COLORS) as (keyof typeof FILTER_COLORS)[]).map((k) => ({ value: k, label: t(`reader.color.${k}`) }))}
            />
            <ChoiceChips
              testID="filter-blend"
              label={t('reader.filterBlend')}
              value={filter.blend}
              onChange={(b) => setFilter({ ...filter, blend: b })}
              options={BLENDS.map((b) => ({ value: b, label: t(`option.${b}`) }))}
            />
          </>
        ) : null}
      </SheetSection>

      <SheetSection title={t('reader.controls')}>
        <SwitchRow testID="set-volume" title={t('setting.reader.volumeKeys')} value={volume} onValueChange={setVolume} />
        {volume ? <SwitchRow title={t('setting.reader.volumeKeysInvert')} value={volumeInvert} onValueChange={setVolumeInvert} /> : null}
        <SwitchRow title={t('setting.reader.skipRead')} value={skipRead} onValueChange={setSkipRead} />
        <SwitchRow title={t('setting.reader.skipFiltered')} value={skipFiltered} onValueChange={setSkipFiltered} />
      </SheetSection>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    minHeight: 76,
    borderWidth: 1,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: 2,
    paddingVertical: spacing.sm,
  },
});
