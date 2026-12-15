import { MaterialCommunityIcons } from '@expo/vector-icons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  type LinkingOptions,
  type Theme as NavTheme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo, type ComponentProps, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddRepoScreen } from '../../features/browse/screens/AddRepoScreen';
import { updateCount } from '../../features/browse/pluginSections';
import { BrowseScreen } from '../../features/browse/screens/BrowseScreen';
import { CatalogueScreen } from '../../features/browse/screens/CatalogueScreen';
import { GlobalSearchScreen } from '../../features/browse/screens/GlobalSearchScreen';
import { OpenLinkScreen } from '../../features/browse/screens/OpenLinkScreen';
import { WebViewScreen } from '../../features/browse/screens/WebViewScreen';
import { PluginDetailsScreen } from '../../features/browse/screens/PluginDetailsScreen';
import { ReposScreen } from '../../features/browse/screens/ReposScreen';
import { SourceSettingsScreen } from '../../features/browse/screens/SourceSettingsScreen';
import { usePluginCatalog } from '../../features/browse/usePlugins';
import { SeriesDetailsScreen } from '../../features/details/screens/SeriesDetailsScreen';
import { DownloadQueueScreen } from '../../features/downloads/screens/DownloadQueueScreen';
import { CategoriesScreen } from '../../features/library/screens/CategoriesScreen';
import { MigrateScreen } from '../../features/migrate/screens/MigrateScreen';
import { UpdatesScreen } from '../../features/updates/screens/UpdatesScreen';
import { HistoryScreen } from '../../features/history/screens/HistoryScreen';
import { LibraryScreen } from '../../features/library/screens/LibraryScreen';
import { AboutScreen } from '../../features/more/screens/AboutScreen';
import { MoreScreen } from '../../features/more/screens/MoreScreen';
import { ReaderScreen } from '../../features/reader/screens/ReaderScreen';
import { SettingsHomeScreen } from '../../features/settings/screens/SettingsHomeScreen';
import { LogsScreen } from '../../features/settings/screens/LogsScreen';
import { ScreenErrorBoundary } from '../../features/shared/ScreenErrorBoundary';
import { SettingsSectionScreen } from '../../features/settings/screens/SettingsSectionScreen';
import type { RootStackParamList, TabParamList } from '../../features/shared/navigation';
import { useSetting } from '../../features/shared/services';
import { useTheme } from '../../ui/theme/ThemeContext';

import { withShareLinks } from './shareLinks';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];
const tabIcons: Record<keyof TabParamList, IconName> = {
  Library: 'bookshelf',
  Updates: 'update',
  Browse: 'compass-outline',
  History: 'history',
  More: 'dots-horizontal',
};

export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['rnyomi://'],
  config: {
    screens: {
      Tabs: {
        screens: { Library: 'library', Browse: 'browse', History: 'history', More: 'more' },
      },
      SeriesDetails: 'series',
      AddRepo: 'add-repo',
      OpenLink: 'open',
      Reader: 'reader',
    },
  },
};

const appLinking = withShareLinks(linking);

function Tabs() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [startTab] = useSetting('app.startTab');
  const updates = updateCount(usePluginCatalog());
  const initialRouteName = ({ library: 'Library', updates: 'Updates', browse: 'Browse', history: 'History' } as const)[startTab];
  return (
    <Tab.Navigator
      initialRouteName={initialRouteName}
      screenLayout={({ children, route }) => <ScreenErrorBoundary name={route.name}>{children}</ScreenErrorBoundary>}
      screenOptions={({ route }) => ({
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.tabInactive,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarIcon: ({ color, size }) => (
          <MaterialCommunityIcons name={tabIcons[route.name]} color={color} size={size} />
        ),
      })}
    >
      <Tab.Screen name="Library" component={LibraryScreen} options={{ title: t('tab.library') }} />
      <Tab.Screen name="Updates" component={UpdatesScreen} options={{ title: t('tab.updates') }} />
      <Tab.Screen
        name="Browse"
        component={BrowseScreen}
        options={{ title: t('tab.browse'), tabBarBadge: updates > 0 ? updates : undefined }}
      />
      <Tab.Screen name="History" component={HistoryScreen} options={{ title: t('tab.history') }} />
      <Tab.Screen name="More" component={MoreScreen} options={{ title: t('tab.more') }} />
    </Tab.Navigator>
  );
}

/** Screens that handle the system bars themselves: the tab bar pads its own bottom, the reader draws edge to edge. */
const FULL_BLEED = new Set<string>(['Tabs', 'Reader']);

/**
 * The app draws edge to edge (Android 15+), so stack screens keep their content
 * clear of the navigation bar (bottom, or the side in landscape) here.
 */
function SystemBarInsets({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={{ flex: 1, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }}>{children}</View>;
}

export function RootNavigator() {
  const { t } = useTranslation();
  const theme = useTheme();
  const navTheme = useMemo<NavTheme>(() => {
    const base = theme.dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: theme.colors.primary,
        background: theme.colors.background,
        card: theme.colors.surface,
        text: theme.colors.text,
        border: theme.colors.border,
      },
    };
  }, [theme]);

  return (
    <NavigationContainer theme={navTheme} linking={appLinking}>
      <Stack.Navigator
        screenLayout={({ children, route, navigation }) => (
          <ScreenErrorBoundary name={route.name} onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}>
            {FULL_BLEED.has(route.name) ? children : <SystemBarInsets>{children}</SystemBarInsets>}
          </ScreenErrorBoundary>
        )}
      >
        <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
        <Stack.Screen name="SeriesDetails" component={SeriesDetailsScreen} options={{ title: '' }} />
        <Stack.Screen
          name="Reader"
          component={ReaderScreen}
          options={{ title: t('reader.title'), animation: 'fade', headerShown: false }}
        />
        <Stack.Screen name="DownloadQueue" component={DownloadQueueScreen} options={{ title: t('queue.title') }} />
        <Stack.Screen
          name="AddRepo"
          component={AddRepoScreen}
          options={{ title: t('addRepo.title'), presentation: 'modal' }}
        />
        <Stack.Screen name="Catalogue" component={CatalogueScreen} />
        <Stack.Screen name="GlobalSearch" component={GlobalSearchScreen} options={{ title: t('globalSearch.title') }} />
        <Stack.Screen name="Migrate" component={MigrateScreen} options={{ title: t('migrate.title') }} />
        <Stack.Screen name="Categories" component={CategoriesScreen} options={{ title: t('categories.title') }} />
        <Stack.Screen name="WebView" component={WebViewScreen} />
        <Stack.Screen name="OpenLink" component={OpenLinkScreen} options={{ title: t('openLink.title') }} />
        <Stack.Screen name="Repos" component={ReposScreen} options={{ title: t('repos.title') }} />
        <Stack.Screen name="PluginDetails" component={PluginDetailsScreen} />
        <Stack.Screen name="SourceSettings" component={SourceSettingsScreen} />
        <Stack.Screen name="Settings" component={SettingsHomeScreen} options={{ title: t('settings.title') }} />
        <Stack.Screen name="SettingsSection" component={SettingsSectionScreen} />
        <Stack.Screen name="About" component={AboutScreen} options={{ title: t('more.about') }} />
        <Stack.Screen name="Logs" component={LogsScreen} options={{ title: t('logs.title') }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
