import { useNavigation } from "@react-navigation/native";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  SectionList,
  View,
} from "react-native";

import type {
  PluginListing,
  PluginRowState,
} from "../../../domain/plugins/types";
import { deviceLocale } from "../../../i18n";
import {
  EmptyState,
  ErrorRow,
  ListRow,
  SectionHeader,
  Tag,
  Text,
  TextButton,
} from "../../../ui/components";
import { SearchBar, SourceIcon } from "../../../ui/components/media";
import { useTheme } from "../../../ui/theme/ThemeContext";
import { spacing } from "../../../ui/theme/tokens";
import { describeError } from "../../shared/errors";
import { languageName } from "../../shared/languages";
import { useServices, useSetting } from "../../shared/services";
import { buildPluginSections } from "../pluginSections";
import { usePluginCatalog } from "../usePlugins";

type Section = {
  key: string;
  title: string;
  data: PluginRowState[];
  updateAll?: boolean;
};

export function PluginsTab() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const navigation = useNavigation();
  const { plugins } = useServices();
  const catalog = usePluginCatalog();
  const [languages] = useSetting("browse.languages");
  const [showNsfw] = useSetting("browse.showNsfw");
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");

  // Spec 1.1: repos older than the refresh interval (or never fetched, like the default repo on
  // first run) are fetched when the list opens, so plugin updates show without pulling.
  useEffect(() => {
    plugins.refreshRepos().catch(() => undefined);
  }, [plugins]);

  const sections = useMemo(() => {
    const s = buildPluginSections(catalog, {
      languages,
      showNsfw,
      deviceLanguage: deviceLocale(),
      query,
    });
    const out: Section[] = [];
    if (s.updates.length)
      out.push({
        key: "updates",
        title: t("plugins.updates", { count: s.updates.length }),
        data: s.updates,
        updateAll: true,
      });
    if (s.installed.length)
      out.push({
        key: "installed",
        title: t("plugins.installed"),
        data: s.installed,
      });
    for (const g of s.available)
      out.push({
        key: `avail-${g.lang}`,
        title: t("plugins.availableLang", { lang: languageName(g.lang, i18n.language) }),
        data: g.rows,
      });
    if (s.problems.length)
      out.push({
        key: "problems",
        title: t("plugins.problems"),
        data: s.problems,
      });
    return out;
  }, [catalog, languages, showNsfw, query, t, i18n.language]);

  const run = (p: Promise<void>, name: string) =>
    p.catch((e: unknown) => {
      const err = describeError(t, e, name);
      Alert.alert(
        t("plugins.failed", { name }),
        err.detail ? `${err.message}\n\n${err.detail}` : err.message,
      );
    });

  const refresh = async () => {
    setRefreshing(true);
    await plugins.refreshRepos(true).catch(() => undefined);
    setRefreshing(false);
  };

  const repoErrors = catalog.repos.filter(
    (r) => catalog.repoErrors[r.id] ?? r.lastError,
  );

  if (catalog.repos.length === 0 && catalog.rows.length === 0) {
    return (
      <EmptyState
        icon="source-repository"
        title={t("plugins.noRepos.title")}
        message={t("plugins.noRepos.message")}
        action={{
          label: t("plugins.addRepo"),
          onPress: () => navigation.navigate("AddRepo", {}),
        }}
      />
    );
  }

  const trailing = (row: PluginRowState) => {
    const id = row.kind === "installed" ? row.plugin.id : row.listing.id;
    const busy = catalog.busy[id];
    if (busy) {
      return (
        <View
          accessibilityLabel={t(`plugins.busy.${busy}`)}
          style={{ minWidth: 48, alignItems: "center" }}
        >
          <ActivityIndicator color={colors.primary} />
        </View>
      );
    }
    if (row.kind === "installed") {
      if (row.update) {
        return (
          <TextButton
            testID={`update-${id}`}
            label={t("plugins.update")}
            onPress={() => run(plugins.update(id), row.plugin.name)}
          />
        );
      }
      return (
        <TextButton
          label={t("plugins.open")}
          onPress={() => navigation.navigate("PluginDetails", { pluginId: id })}
        />
      );
    }
    if (row.kind === "available") {
      return (
        <TextButton
          testID={`install-${id}`}
          label={t("plugins.install")}
          onPress={() => run(plugins.install(id), row.listing.name)}
        />
      );
    }
    return null;
  };

  const subtitle = (row: PluginRowState) => {
    if (row.kind === "installed") {
      const v = row.update
        ? `${row.plugin.version} → ${row.update.version}`
        : row.plugin.version;
      const status =
        row.plugin.status !== "ok"
          ? t(`plugins.status.${row.plugin.status}`)
          : !row.plugin.enabled
            ? t("plugins.disabled")
            : null;
      return [v, row.repoName ?? t("plugins.repoRemoved"), status]
        .filter(Boolean)
        .join(" · ");
    }
    const l: PluginListing = row.listing;
    return row.kind === "incompatible"
      ? `${l.version} · ${t(`plugins.incompatible.${row.reason}`)}`
      : `${l.version} · ${row.repoName}`;
  };

  return (
    <View style={{ flex: 1 }}>
      {catalog.rows.length > 12 ? (
        <SearchBar
          testID="plugins-search"
          value={query}
          onChangeText={setQuery}
          placeholder={t("plugins.search")}
        />
      ) : null}
      <SectionList<PluginRowState, Section>
        sections={sections}
        keyExtractor={(row) =>
          `${row.kind}-${row.kind === "installed" ? row.plugin.id : row.listing.id}`
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing || catalog.refreshing}
            onRefresh={refresh}
            colors={[colors.primary]}
          />
        }
        ListHeaderComponent={
          <View>
            {repoErrors.map((r) => (
              <ErrorRow
                key={r.id}
                message={t("plugins.repoError", { repo: r.name || r.url })}
                actions={[{ label: t("common.retry"), onPress: refresh }]}
              />
            ))}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingEnd: spacing.sm,
            }}
          >
            <SectionHeader title={section.title} />
            {section.updateAll ? (
              <TextButton
                label={t("plugins.updateAll")}
                onPress={() =>
                  section.data.forEach(
                    (r) =>
                      r.kind === "installed" &&
                      void run(plugins.update(r.plugin.id), r.plugin.name),
                  )
                }
              />
            ) : null}
          </View>
        )}
        renderItem={({ item }) => {
          const p = item.kind === "installed" ? item.plugin : item.listing;
          return (
            <ListRow
              title={p.name}
              subtitle={subtitle(item)}
              leading={<SourceIcon uri={p.iconUrl} name={p.name} />}
              onPress={
                item.kind === "installed"
                  ? () =>
                      navigation.navigate("PluginDetails", { pluginId: p.id })
                  : undefined
              }
              trailing={
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.xs,
                  }}
                >
                  <Tag label={p.lang} />
                  {p.nsfw ? (
                    <Tag label={t("plugins.nsfw")} tone="danger" />
                  ) : null}
                  {trailing(item)}
                </View>
              }
            />
          );
        }}
        ListFooterComponent={
          <View style={{ padding: spacing.lg }}>
            <Text variant="caption" muted>
              {t("plugins.footer")}
            </Text>
          </View>
        }
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
      />
    </View>
  );
}
