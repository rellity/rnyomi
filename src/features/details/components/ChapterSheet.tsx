import { useTranslation } from 'react-i18next';

import type { ChapterFilter, ChapterSort } from '../../../domain/library/types';
import type { TriState } from '../../../domain/settings/registry';
import { Button, ListRow, SectionHeader, Text } from '../../../ui/components';
import { Sheet } from '../../../ui/components/media';
import { spacing } from '../../../ui/theme/tokens';

const next = (v: TriState | undefined): TriState => (v === 'include' ? 'exclude' : v === 'exclude' ? 'ignore' : 'include');
const mark = (v: TriState | undefined) => (v === 'include' ? '✓' : v === 'exclude' ? '✕' : '○');

/** Per-series chapter sort and filter (DET-01). */
export function ChapterSheet({
  visible,
  sort,
  filter,
  onChange,
  onSetDefault,
  onClose,
}: {
  visible: boolean;
  sort: ChapterSort;
  filter: ChapterFilter;
  onChange: (sort: ChapterSort, filter: ChapterFilter) => void;
  onSetDefault: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('details.chapterSheet')}>
      <SectionHeader title={t('details.filter')} />
      {(['unread', 'downloaded', 'bookmarked'] as const).map((k) => (
        <ListRow
          key={k}
          testID={`chapter-filter-${k}`}
          title={t(`details.filter.${k}`)}
          trailing={<Text>{mark(filter[k])}</Text>}
          onPress={() => onChange(sort, { ...filter, [k]: next(filter[k]) })}
        />
      ))}
      <SectionHeader title={t('details.sort')} />
      {(['source', 'number', 'date'] as const).map((by) => (
        <ListRow
          key={by}
          testID={`chapter-sort-${by}`}
          title={t(`details.sort.${by}`)}
          trailing={<Text>{sort.by === by ? (sort.desc ? '↓' : '↑') : ''}</Text>}
          onPress={() => onChange({ by, desc: sort.by === by ? !sort.desc : false }, filter)}
        />
      ))}
      <Button kind="secondary" label={t('details.setDefault')} onPress={onSetDefault} />
      <Text variant="caption" muted style={{ padding: spacing.lg }}>
        {t('details.setDefaultHint')}
      </Text>
    </Sheet>
  );
}
