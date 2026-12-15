import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps, NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { SettingSection } from '../../domain/settings/registry';

export type TabParamList = {
  /** `search` pre-fills the library search (genre chips, LIB-04). */
  Library: { search?: string } | undefined;
  /** LIB-12: chapters found by library refreshes. */
  Updates: undefined;
  Browse: undefined;
  History: undefined;
  More: undefined;
};

export type RootStackParamList = {
  Tabs: NavigatorScreenParams<TabParamList>;
  /** Deep link: rnyomi://series?source=<id>&url=<enc>. In-app navigation passes mangaId. */
  SeriesDetails: { mangaId?: number; source?: string; url?: string; fromLibrary?: boolean };
  Catalogue: { sourceId: string; mode?: 'popular' | 'latest'; query?: string };
  GlobalSearch: { query?: string };
  /** LIB-14: manage library categories. */
  Categories: undefined;
  /** LIB-13: move a series to another source. */
  Migrate: { mangaId: number };
  /** PLG-21 challenge / login flow and "Open in WebView". */
  WebView: { url: string; title?: string };
  /** ARC-06: rnyomi://open?url=<enc> or a pasted link. */
  OpenLink: { url?: string };
  Reader: { mangaId?: number; chapterId?: number };
  /** Deep link: rnyomi://add-repo?url=<enc> */
  AddRepo: { url?: string };
  Repos: undefined;
  PluginDetails: { pluginId: string };
  SourceSettings: { sourceId: string; title: string };
  Settings: undefined;
  SettingsSection: { section: SettingSection };
  About: undefined;
  Logs: undefined;
  DownloadQueue: undefined;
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
