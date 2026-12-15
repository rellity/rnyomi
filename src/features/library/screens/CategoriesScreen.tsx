import { useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, FlatList, TextInput, View } from 'react-native';

import { CategoryError, type Category } from '../../../domain/library/types';
import { Button, EmptyState, HeaderActions, IconButton, Screen, Text, TextButton } from '../../../ui/components';
import { Sheet } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { minTouch, radius, spacing, typography } from '../../../ui/theme/tokens';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices, useStoreVersion } from '../../shared/services';

type Editing = { kind: 'add' } | { kind: 'rename'; category: Category };

/** LIB-14: add, rename, reorder and delete library categories. */
export function CategoriesScreen({ navigation }: RootScreenProps<'Categories'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { library } = useServices();
  const version = useStoreVersion(library);
  const categories = useMemo(() => {
    void version;
    return library.categories();
  }, [library, version]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const open = (e: Editing) => {
    setEditing(e);
    setName(e.kind === 'rename' ? e.category.name : '');
    setError(null);
  };

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <HeaderActions>
          <IconButton testID="cat-add" icon="plus" label={t('categories.add')} onPress={() => open({ kind: 'add' })} />
        </HeaderActions>
      ),
    });
  });

  const save = () => {
    if (!editing) return;
    try {
      if (editing.kind === 'add') library.createCategory(name);
      else library.renameCategory(editing.category.id, name);
      setEditing(null);
    } catch (e) {
      setError(e instanceof CategoryError ? t(`categories.error.${e.reason}`) : String(e));
    }
  };

  const remove = (c: Category) =>
    Alert.alert(t('categories.deleteTitle', { name: c.name }), t('categories.deleteMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('categories.delete'), style: 'destructive', onPress: () => library.deleteCategory(c.id) },
    ]);

  return (
    <Screen>
      {categories.length === 0 ? (
        <EmptyState icon="label-multiple-outline" title={t('categories.empty.title')} message={t('categories.empty.message')} action={{ label: t('categories.add'), onPress: () => open({ kind: 'add' }) }} />
      ) : (
        <FlatList
          data={categories}
          keyExtractor={(c) => String(c.id)}
          renderItem={({ item: c, index }) => (
            <View testID={`cat-row-${c.id}`} style={{ flexDirection: 'row', alignItems: 'center', paddingStart: spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <View style={{ flex: 1, paddingVertical: spacing.md }}>
                <Text>{c.name}</Text>
                <Text variant="caption" muted>
                  {t('categories.count', { count: c.count })}
                </Text>
              </View>
              <IconButton testID={`cat-up-${c.id}`} icon="arrow-up" label={t('categories.moveUp')} disabled={index === 0} onPress={() => library.moveCategory(c.id, -1)} />
              <IconButton testID={`cat-down-${c.id}`} icon="arrow-down" label={t('categories.moveDown')} disabled={index === categories.length - 1} onPress={() => library.moveCategory(c.id, 1)} />
              <IconButton testID={`cat-rename-${c.id}`} icon="pencil-outline" label={t('categories.rename')} onPress={() => open({ kind: 'rename', category: c })} />
              <IconButton testID={`cat-delete-${c.id}`} icon="delete-outline" label={t('categories.delete')} onPress={() => remove(c)} />
            </View>
          )}
        />
      )}
      <Sheet visible={!!editing} onClose={() => setEditing(null)} title={editing?.kind === 'rename' ? t('categories.rename') : t('categories.add')}>
        <View style={{ padding: spacing.lg, gap: spacing.sm }}>
          <TextInput
            testID="cat-name"
            accessibilityLabel={t('categories.name')}
            value={name}
            onChangeText={(v) => {
              setName(v);
              setError(null);
            }}
            autoFocus
            placeholder={t('categories.name')}
            placeholderTextColor={colors.textMuted}
            onSubmitEditing={save}
            style={[typography.body, { color: colors.text, borderColor: error ? colors.danger : colors.border, borderWidth: 1, borderRadius: radius.md, minHeight: minTouch, paddingHorizontal: spacing.md }]}
          />
          {error ? (
            <Text testID="cat-error" style={{ color: colors.danger }}>
              {error}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: spacing.md }}>
            <TextButton label={t('common.cancel')} onPress={() => setEditing(null)} />
            <Button testID="cat-save" label={t('categories.save')} onPress={save} />
          </View>
        </View>
      </Sheet>
    </Screen>
  );
}
