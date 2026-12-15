import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, ListRow, SwitchRow, Text, TextButton } from '../../ui/components';
import { Sheet } from '../../ui/components/media';
import { spacing } from '../../ui/theme/tokens';
import { useServices } from './services';

/**
 * LIB-14: picks the categories of one or more series. A category starts checked
 * when every given series is in it. Saving replaces their categories.
 */
export function CategoryPicker({
  mangaIds,
  onClose,
  onEdit,
}: {
  /** Series to edit; the sheet is shown while this is non-empty. */
  mangaIds: number[];
  onClose: () => void;
  /** Opens the category manager. */
  onEdit: () => void;
}) {
  const { t } = useTranslation();
  const { library } = useServices();
  const visible = mangaIds.length > 0;
  const categories = useMemo(() => (visible ? library.categories() : []), [library, visible]);
  const key = mangaIds.join(',');
  const initial = useMemo(() => {
    if (!key) return new Set<number>();
    const sets = key.split(',').map((id) => new Set(library.seriesCategories(Number(id))));
    return new Set(categories.map((c) => c.id).filter((id) => sets.every((s) => s.has(id))));
  }, [library, key, categories]);
  const [checked, setChecked] = useState<{ key: string; ids: Set<number> }>({ key: '', ids: new Set() });
  // Reset the choice when another set of series is shown.
  const ids = checked.key === key ? checked.ids : initial;
  const toggle = (id: number, on: boolean) => {
    const next = new Set(ids);
    if (on) next.add(id);
    else next.delete(id);
    setChecked({ key, ids: next });
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={t('categories.pickTitle', { count: mangaIds.length })}>
      {categories.length === 0 ? (
        <Text muted style={{ padding: spacing.lg }}>
          {t('categories.none')}
        </Text>
      ) : (
        categories.map((c) => <SwitchRow key={c.id} testID={`cat-pick-${c.id}`} title={c.name} value={ids.has(c.id)} onValueChange={(v) => toggle(c.id, v)} />)
      )}
      <ListRow leading="pencil-outline" title={t('categories.edit')} onPress={onEdit} testID="cat-pick-edit" />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: spacing.md, padding: spacing.lg }}>
        <TextButton label={t('common.cancel')} onPress={onClose} />
        <Button
          testID="cat-pick-save"
          label={t('categories.save')}
          onPress={() => {
            library.setSeriesCategories(mangaIds, [...ids]);
            onClose();
          }}
        />
      </View>
    </Sheet>
  );
}
