import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps, NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { SettingSection } from '../../domain/settings/registry';

export type TabParamList = {
  Library: undefined;
  Browse: undefined;
  History: undefined;
  More: undefined;
};

export type RootStackParamList = {
  Tabs: NavigatorScreenParams<TabParamList>;
  /** Deep link: rnyomi://series?source=<id>&url=<enc> */
  SeriesDetails: { source: string; url: string };
  Reader: { mangaId?: number; chapterId?: number };
  /** Deep link: rnyomi://add-repo?url=<enc> */
  AddRepo: { url?: string };
  Repos: undefined;
  PluginDetails: { pluginId: string };
  SourceSettings: { sourceId: string; title: string };
  Settings: undefined;
  SettingsSection: { section: SettingSection };
  About: undefined;
};

export type RootScreenProps<K extends keyof RootStackParamList> = NativeStackScreenProps<
  RootStackParamList,
  K
>;

export type TabScreenProps<K extends keyof TabParamList> = CompositeScreenProps<
  BottomTabScreenProps<TabParamList, K>,
  NativeStackScreenProps<RootStackParamList>
>;

declare global {
  namespace ReactNavigation {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
