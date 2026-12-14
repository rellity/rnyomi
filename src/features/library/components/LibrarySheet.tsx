import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { LibraryFilterKey, LibrarySortField } from '../../../domain/library/types';
import { libraryFilterKeys, librarySortFields, type TriState } from '../../../domain/settings/registry';
import { ListRow, Segmented, SwitchRow, Text } from '../../../ui/components';
import { Sheet } from '../../../ui/components/media';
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
}: {
  visible: boolean;
  onClose: () => void;
  sources: { id: string; name: string }[];
  /** Source multi-select (LIB-03, OR within the list). Empty = all. */
  sourceFilter: string[];
  onSourceFilter: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'filter' | 'sort' | 'display'>('filter');
  const [filter, setFilter] = useSetting('library.filter');
  const [sort, setSort] = useSetting('library.sort');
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
      {tab === 'sort'
        ? librarySortFields.map((by: LibrarySortField) => (
            <ListRow
              key={by}
              testID={`lib-sort-${by}`}
              title={t(`library.sort.${by}`)}
              trailing={<Text>{sort.by === by ? (sort.desc ? '↓' : '↑') : ''}</Text>}
              onPress={() => setSort({ by, desc: sort.by === by ? !sort.desc : false })}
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
        </>
      ) : null}
    </Sheet>
  );
}
