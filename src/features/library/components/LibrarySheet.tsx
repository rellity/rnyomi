import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { LibraryFilterKey, LibrarySort, LibrarySortField } from '../../../domain/library/types';
import { libraryFilterKeys, librarySortFields, type TriState } from '../../../domain/settings/registry';
import { ListRow, Segmented, SwitchRow, Text } from '../../../ui/components';
import { Sheet } from '../../../ui/components/media';
import { spacing } from '../../../ui/theme/tokens';
import { useSetting } from '../../shared/services';

const next = (v: TriState): TriState => (v === 'ignore' ? 'include' : v === 'include' ? 'exclude' : 'ignore');
const mark = (v: TriState) => (v === 'include' ? '✓' : v === 'exclude' ? '✕' : '○');

/** Filter / Sort / Display (library.md). Every choice is a persisted setting (LIB-01). */
export function LibrarySheet({
  visible,
  onClose,
  sources,
  sourceFilter,
  onSourceFilter,
  sort,
  onSort,
  sortScope,
  onEditCategories,
}: {
  visible: boolean;
  onClose: () => void;
  sources: { id: string; name: string }[];
  /** Source multi-select (LIB-03, OR within the list). Empty = all. */
  sourceFilter: string[];
  onSourceFilter: (ids: string[]) => void;
  /** The sort shown: a category's own (LIB-14) or library.sort. */
  sort: LibrarySort;
  onSort: (sort: LibrarySort) => void;
  /** Names the category whose sort is edited; absent for the library sort. */
  sortScope?: string;
  onEditCategories: () => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'filter' | 'sort' | 'display'>('filter');
  const [filter, setFilter] = useSetting('library.filter');
  const [mode, setMode] = useSetting('library.displayMode');
  const [badges, setBadges] = useSetting('library.badges');
  const [cont, setCont] = useSetting('library.continueButton');
  const [showCount, setShowCount] = useSetting('library.showCount');

  return (
    <Sheet visible={visible} onClose={onClose} title={t('library.sheet')}>
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'filter', label: t('library.tab.filter') },
          { value: 'sort', label: t('library.tab.sort') },
          { value: 'display', label: t('library.tab.display') },
        ]}
      />
      {tab === 'filter'
        ? libraryFilterKeys.map((k: LibraryFilterKey) => (
            <ListRow key={k} testID={`lib-filter-${k}`} title={t(`library.filter.${k}`)} trailing={<Text>{mark(filter[k])}</Text>} onPress={() => setFilter({ ...filter, [k]: next(filter[k]) })} />
          ))
        : null}
      {tab === 'filter' && sources.length > 1
        ? sources.map((src) => {
            const on = sourceFilter.includes(src.id);
            return (
              <SwitchRow
                key={src.id}
                title={src.name}
                value={on}
                onValueChange={(v) => onSourceFilter(v ? [...sourceFilter, src.id] : sourceFilter.filter((x) => x !== src.id))}
              />
            );
          })
        : null}
      {tab === 'sort' && sortScope ? (
        <Text variant="caption" muted style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm }}>
          {t('categories.sortFor', { name: sortScope })}
        </Text>
      ) : null}
      {tab === 'sort'
        ? librarySortFields.map((by: LibrarySortField) => (
            <ListRow
              key={by}
              testID={`lib-sort-${by}`}
              title={t(`library.sort.${by}`)}
              trailing={<Text>{sort.by === by ? (sort.desc ? '↓' : '↑') : ''}</Text>}
              onPress={() => onSort({ by, desc: sort.by === by ? !sort.desc : false })}
            />
          ))
        : null}
      {tab === 'display' ? (
        <>
          {(['compact', 'comfortable', 'cover', 'list'] as const).map((m) => (
            <ListRow key={m} title={t(`library.display.${m}`)} trailing={<Text>{mode === m ? '●' : '○'}</Text>} onPress={() => setMode(m)} />
          ))}
          <SwitchRow title={t('library.badge.unread')} value={badges.unread} onValueChange={(v) => setBadges({ ...badges, unread: v })} />
          <SwitchRow title={t('library.badge.downloaded')} value={badges.downloaded} onValueChange={(v) => setBadges({ ...badges, downloaded: v })} />
          <SwitchRow title={t('library.badge.lang')} value={badges.lang} onValueChange={(v) => setBadges({ ...badges, lang: v })} />
          <SwitchRow title={t('library.continue')} value={cont} onValueChange={setCont} />
          <SwitchRow title={t('library.showCount')} value={showCount} onValueChange={setShowCount} />
          <ListRow testID="lib-edit-categories" leading="label-multiple-outline" title={t('categories.edit')} onPress={onEditCategories} />
        </>
      ) : null}
    </Sheet>
  );
}
