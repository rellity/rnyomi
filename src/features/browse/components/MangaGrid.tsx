import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, useWindowDimensions, View } from 'react-native';

import type { MangaRef } from '../../../domain/sources/types';
import { ErrorRow } from '../../../ui/components';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { spacing } from '../../../ui/theme/tokens';
import { SourceCoverCard } from '../../shared/covers';
import { describeError } from '../../shared/errors';

/** Catalogue grid with infinite scroll and an in-library badge (BRW-03/04). */
export function MangaGrid({
  sourceId,
  items,
  inLibrary,
  onPress,
  onLongPress,
  onEndReached,
  loadingMore,
  pageError,
  onRetryPage,
  header,
}: {
  sourceId: string;
  items: MangaRef[];
  inLibrary: Set<string>;
  onPress: (m: MangaRef) => void;
  onLongPress: (m: MangaRef) => void;
  onEndReached: () => void;
  loadingMore: boolean;
  pageError: unknown;
  onRetryPage: () => void;
  header?: React.ReactElement;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  // Three across on phones (Mihon-like density), more on tablets.
  const columns = Math.max(3, Math.floor(width / 140));
  const cell = Math.floor((width - spacing.sm * 2) / columns);
  return (
    <FlatList
      data={items}
      key={columns}
      numColumns={columns}
      keyExtractor={(m) => m.url}
      contentContainerStyle={{ padding: spacing.sm }}
      ListHeaderComponent={header}
      onEndReached={onEndReached}
      // BRW-03: within two screen heights of the end.
      onEndReachedThreshold={2}
      renderItem={({ item }) => {
        const owned = inLibrary.has(item.url);
        return (
          <SourceCoverCard
            sourceId={sourceId}
            testID={`manga-${item.url}`}
            width={cell}
            title={item.title}
            coverUrl={item.coverUrl ?? null}
            dimmed={owned}
            badges={owned ? [{ label: t('catalogue.inLibrary') }] : undefined}
            onPress={() => onPress(item)}
            onLongPress={() => onLongPress(item)}
          />
        );
      }}
      ListFooterComponent={
        <View style={{ minHeight: 64, justifyContent: 'center' }}>
          {loadingMore ? <ActivityIndicator color={colors.primary} /> : null}
          {pageError ? <ErrorRow message={describeError(t, pageError).message} actions={[{ label: t('common.retry'), onPress: onRetryPage }]} /> : null}
        </View>
      }
    />
  );
}
