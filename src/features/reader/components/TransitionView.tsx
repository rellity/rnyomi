import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Chapter } from '../../../domain/library/types';
import { transitionInfo } from '../../../domain/reader/rules';
import type { SourceError } from '../../../domain/sources/errors';
import { Button, Text } from '../../../ui/components';
import { spacing } from '../../../ui/theme/tokens';

const label = (c: Chapter) => c.name;

/** RDR-14 transition page between chapters. */
export function TransitionView({
  dir,
  from,
  to,
  width,
  height,
  nextError,
  onGo,
  onRetry,
}: {
  dir: 1 | -1;
  from: Chapter;
  to: Chapter | null;
  width: number;
  height: number;
  nextError?: SourceError | null;
  onGo: () => void;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  const info = transitionInfo(from, to, dir);
  const fg = { color: '#eee', textAlign: 'center' as const };
  return (
    <View testID={dir === 1 ? 'transition-next' : 'transition-prev'} style={{ width, height, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md }}>
      <Text style={fg}>{dir === 1 ? t('reader.finished', { name: label(from) }) : t('reader.current', { name: label(from) })}</Text>
      {to ? (
        <>
          <Text variant="heading" style={fg}>
            {dir === 1 ? t('reader.nextChapter', { name: label(to) }) : t('reader.prevChapter', { name: label(to) })}
          </Text>
          {info.gap > 0 ? <Text style={{ ...fg, color: '#f5b041' }}>{t('reader.gap', { count: info.gap })}</Text> : null}
          <Text style={{ ...fg, color: '#aaa' }}>{to.downloaded ? t('reader.downloaded') : t('reader.notDownloaded')}</Text>
          {nextError ? (
            <>
              <Text style={{ ...fg, color: '#ec7063' }}>{t('reader.nextFailed')}</Text>
              {onRetry ? <Button testID="transition-retry" kind="secondary" label={t('common.retry')} onPress={onRetry} /> : null}
            </>
          ) : null}
          <Button testID={dir === 1 ? 'transition-go-next' : 'transition-go-prev'} label={dir === 1 ? t('reader.readNext') : t('reader.readPrev')} onPress={onGo} />
        </>
      ) : (
        <Text variant="heading" style={fg}>
          {dir === 1 ? t('reader.noNext') : t('reader.noPrev')}
        </Text>
      )}
    </View>
  );
}
