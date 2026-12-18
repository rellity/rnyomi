/**
 * Registry of every user-visible setting (SET-01), mirroring
 * docs/spec/05-features/settings.md. Pure TypeScript: no React or storage.
 *
 * `SettingKey` is derived from this object, so reading or writing a key that
 * is not registered is a compile error.
 */

import { autoRefreshIntervals } from '../library/scheduledRefresh';
import { lockDelays } from '../security/appLock';
import { targetLanguages } from '../translate/prompt';
import { claudeModels, providerIds } from '../translate/providers';

export type SettingSection =
  | 'general'
  | 'library'
  | 'browse'
  | 'details'
  | 'reader'
  | 'downloads'
  | 'local'
  | 'translate'
  | 'advanced';

export const settingSections: readonly SettingSection[] = [
  'general',
  'library',
  'browse',
  'details',
  'reader',
  'downloads',
  'local',
  'translate',
  'advanced',
];

/** How the generic settings screen renders a value. `json` values are edited by feature UIs. */
export type SettingControl =
  | { type: 'switch' }
  | { type: 'choice'; options: readonly (string | number)[] }
  | { type: 'stepper'; min: number; max: number; step: number }
  | { type: 'text' }
  | { type: 'json' };

export interface SettingDef<T> {
  section: SettingSection;
  control: SettingControl;
  default: T;
  validate(value: unknown): value is T;
  /** Internal state kept with settings but not shown on the settings screens. */
  hidden?: boolean;
}

// ---- builders -------------------------------------------------------------

const bool = (section: SettingSection, def: boolean): SettingDef<boolean> => ({
  section,
  control: { type: 'switch' },
  default: def,
  validate: (v): v is boolean => typeof v === 'boolean',
});

/** A boolean the app records for itself (for example "warning acknowledged"). */
const internalBool = (section: SettingSection, def: boolean): SettingDef<boolean> => ({
  ...bool(section, def),
  hidden: true,
});

function oneOf<const T extends readonly string[]>(
  section: SettingSection,
  options: T,
  def: T[number],
): SettingDef<T[number]> {
  return {
    section,
    control: { type: 'choice', options },
    default: def,
    validate: (v): v is T[number] => typeof v === 'string' && options.includes(v),
  };
}

function intChoice(
  section: SettingSection,
  options: readonly number[],
  def: number,
): SettingDef<number> {
  return {
    section,
    control: { type: 'choice', options },
    default: def,
    validate: (v): v is number => typeof v === 'number' && options.includes(v),
  };
}

function intRange(
  section: SettingSection,
  min: number,
  max: number,
  def: number,
  step = 1,
): SettingDef<number> {
  return {
    section,
    control: { type: 'stepper', min, max, step },
    default: def,
    validate: (v): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max,
  };
}

const text = (section: SettingSection, def: string): SettingDef<string> => ({
  section,
  control: { type: 'text' },
  default: def,
  validate: (v): v is string => typeof v === 'string' && v.length <= 512,
});

function json<T>(section: SettingSection, def: T, validate: (v: unknown) => v is T): SettingDef<T> {
  return { section, control: { type: 'json' }, default: def, validate };
}

// ---- structured value types ------------------------------------------------

export type TriState = 'ignore' | 'include' | 'exclude';
const triStates: readonly TriState[] = ['ignore', 'include', 'exclude'];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

function isTriStateRecord<K extends string>(keys: readonly K[]) {
  return (v: unknown): v is Record<K, TriState> =>
    isRecord(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => triStates.includes(v[k] as TriState));
}

function isBoolRecord<K extends string>(keys: readonly K[]) {
  return (v: unknown): v is Record<K, boolean> =>
    isRecord(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => typeof v[k] === 'boolean');
}

function isSort<B extends string>(fields: readonly B[]) {
  return (v: unknown): v is { by: B; desc: boolean } =>
    isRecord(v) && fields.includes(v.by as B) && typeof v.desc === 'boolean';
}

export const libraryFilterKeys = ['downloaded', 'unread', 'started', 'bookmarked', 'completed'] as const;
export const librarySortFields = [
  'title',
  'totalChapters',
  'unreadCount',
  'lastRead',
  'latestChapter',
  'dateAdded',
] as const;
export const chapterFilterKeys = ['unread', 'downloaded', 'bookmarked'] as const;
export const chapterSortFields = ['source', 'number', 'date'] as const;
export const readerModes = ['paged_rtl', 'paged_ltr', 'paged_vertical', 'webtoon', 'webtoon_gaps'] as const;
export type ReaderMode = (typeof readerModes)[number];

const allIgnore = <K extends string>(keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, 'ignore'])) as Record<K, TriState>;

const isBrightness = (v: unknown): v is { enabled: boolean; value: number } =>
  isRecord(v) &&
  typeof v.enabled === 'boolean' &&
  Number.isInteger(v.value) &&
  (v.value as number) >= -75 &&
  (v.value as number) <= 100;

const blendModes = ['default', 'multiply', 'screen', 'overlay', 'lighten', 'darken'] as const;
const isColorFilter = (
  v: unknown,
): v is { enabled: boolean; rgba: string; blend: (typeof blendModes)[number] } =>
  isRecord(v) &&
  typeof v.enabled === 'boolean' &&
  typeof v.rgba === 'string' &&
  /^#[0-9a-fA-F]{8}$/.test(v.rgba) &&
  blendModes.includes(v.blend as (typeof blendModes)[number]);

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

// ---- the registry ----------------------------------------------------------

export const settingsRegistry = {
  // General
  'app.theme': oneOf('general', ['system', 'light', 'dark'], 'system'),
  'app.pureBlackDark': bool('general', false),
  'app.language': oneOf('general', ['system', 'en'], 'system'),
  'app.dateFormat': oneOf('general', ['system', 'relative', 'yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy'], 'system'),
  'app.secureScreen': oneOf('general', ['never', 'incognito', 'always'], 'never'),
  'app.startTab': oneOf('general', ['library', 'updates', 'browse', 'history'], 'library'),
  'app.checkUpdates': bool('general', false),
  // SET-07: lock with the device's screen lock.
  'app.lock': bool('general', false),
  'app.lockAfter': oneOf('general', lockDelays, 'immediately'),

  // Library
  'library.displayMode': oneOf('library', ['compact', 'comfortable', 'cover', 'list'], 'compact'),
  'library.columnsPortrait': intChoice('library', [0, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0),
  'library.columnsLandscape': intChoice('library', [0, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0),
  'library.sort': json('library', { by: 'title' as (typeof librarySortFields)[number], desc: false }, isSort(librarySortFields)),
  'library.filter': json('library', allIgnore(libraryFilterKeys), isTriStateRecord(libraryFilterKeys)),
  'library.badges': json(
    'library',
    { unread: true, downloaded: true, local: true, lang: false },
    isBoolRecord(['unread', 'downloaded', 'local', 'lang'] as const),
  ),
  'library.continueButton': bool('library', true),
  'library.showCount': bool('library', true),
  'library.refresh.skipCompleted': bool('library', true),
  // LIB-11: periodic background refresh.
  'library.autoRefresh': oneOf('library', autoRefreshIntervals, 'off'),
  'library.autoRefresh.wifiOnly': bool('library', true),
  'library.autoRefresh.charging': bool('library', false),

  // TRN: AI page translation. API keys live in the secure store, not here.
  'translate.provider': oneOf('translate', providerIds, 'anthropic'),
  'translate.claudeModel': oneOf('translate', claudeModels, 'claude-opus-5-5'),
  'translate.model': text('translate', ''),
  'translate.baseUrl': text('translate', ''),
  'translate.target': oneOf('translate', targetLanguages, 'en'),
  'translate.sfx': bool('translate', false),
  'translate.spentUsd': { ...json('translate', 0, (v): v is number => typeof v === 'number' && Number.isFinite(v)), hidden: true },

  // Browse & sources. 'system' stands for the device language.
  'browse.languages': json('browse', ['system', 'multi'], isStringArray),
  'browse.showNsfw': bool('browse', false),
  'browse.hideLocal': bool('browse', false),
  'browse.repoRefreshHours': intRange('browse', 1, 168, 24),
  'browse.repoWarningAccepted': internalBool('browse', false),
  /** PLG-27: the rnyomi plugin repo was added once; removing it afterwards sticks. */
  'browse.defaultRepoAdded': internalBool('browse', false),

  // Series details
  'details.chapterSort': json('details', { by: 'source' as (typeof chapterSortFields)[number], desc: false }, isSort(chapterSortFields)),
  'details.chapterFilter': json('details', allIgnore(chapterFilterKeys), isTriStateRecord(chapterFilterKeys)),
  'details.chapterDisplay': oneOf('details', ['name', 'number'], 'name'),
  'details.autoRefreshHours': intRange('details', 0, 168, 12),
  'details.swipeRight': oneOf('details', ['read', 'bookmark', 'download', 'none'], 'read'),
  'details.swipeLeft': oneOf('details', ['read', 'bookmark', 'download', 'none'], 'bookmark'),

  // Reader
  'reader.defaultMode': oneOf('reader', readerModes, 'paged_ltr'),
  'reader.fullscreen': bool('reader', true),
  'reader.cutoutMode': oneOf('reader', ['fill', 'avoid'], 'avoid'),
  'reader.showPageNumber': bool('reader', true),
  'reader.tapLayout': oneOf('reader', ['default', 'l_shaped', 'kindle', 'edge', 'disabled'], 'default'),
  'reader.tapInvert': oneOf('reader', ['none', 'horizontal', 'vertical', 'both'], 'none'),
  'reader.showTapZonesOnOpen': bool('reader', true),
  'reader.volumeKeys': bool('reader', false),
  'reader.volumeKeysInvert': bool('reader', false),
  'reader.scaleType': oneOf('reader', ['fit_screen', 'fit_width', 'fit_height', 'original', 'smart_fit'], 'fit_screen'),
  'reader.zoomStart': oneOf('reader', ['auto', 'left', 'right', 'center'], 'auto'),
  'reader.cropBorders': bool('reader', false),
  'reader.webtoonSidePadding': intRange('reader', 0, 25, 0, 5),
  'reader.background': oneOf('reader', ['black', 'gray', 'white', 'auto'], 'black'),
  'reader.keepScreenOn': bool('reader', true),
  'reader.orientation': oneOf('reader', ['system', 'portrait', 'landscape', 'locked'], 'system'),
  'reader.dualPageSplit': oneOf('reader', ['off', 'auto'], 'off'),
  'reader.brightness': json('reader', { enabled: false, value: 0 }, isBrightness),
  'reader.colorFilter': json(
    'reader',
    { enabled: false, rgba: '#00000000', blend: 'default' as (typeof blendModes)[number] },
    isColorFilter,
  ),
  'reader.grayscale': bool('reader', false),
  'reader.invert': bool('reader', false),
  'reader.preloadCount': intRange('reader', 2, 10, 5),
  'reader.cacheSizeMb': intChoice('reader', [64, 128, 256, 512, 1024], 256),
  'reader.skipRead': bool('reader', false),
  'reader.skipFiltered': bool('reader', true),
  'reader.incognito': bool('reader', false),

  // Downloads. 'appSpecific' or a persisted SAF tree URI.
  'downloads.location': json('downloads', 'appSpecific', isNonEmptyString),
  'downloads.saveAsCbz': bool('downloads', false),
  'downloads.writeComicInfo': bool('downloads', true),
  'downloads.wifiOnly': bool('downloads', false),
  'downloads.concurrentSources': intRange('downloads', 1, 5, 2),
  'downloads.pagesPerChapter': intRange('downloads', 1, 6, 3),
  'downloads.deleteAfterRead': oneOf('downloads', ['off', 'last', 'secondLast'], 'off'),
  'downloads.keepBookmarked': bool('downloads', true),
  'downloads.autoDownloadNew': bool('downloads', false),
  'downloads.downloadAhead': intChoice('downloads', [0, 2, 3, 5, 10], 0),

  // Local source
  'local.folders': json('local', [] as string[], isStringArray),

  // Advanced
  'advanced.userAgent': text('advanced', ''),
} satisfies Record<string, SettingDef<unknown>>;

export type SettingsRegistry = typeof settingsRegistry;
export type SettingKey = keyof SettingsRegistry;
export type SettingValue<K extends SettingKey> = SettingsRegistry[K]['default'];

export const settingKeys = Object.keys(settingsRegistry) as SettingKey[];

export function isSettingKey(key: string): key is SettingKey {
  return Object.prototype.hasOwnProperty.call(settingsRegistry, key);
}

export function keysInSection(section: SettingSection): SettingKey[] {
  return settingKeys.filter((k) => settingsRegistry[k].section === section && !settingsRegistry[k].hidden);
}
