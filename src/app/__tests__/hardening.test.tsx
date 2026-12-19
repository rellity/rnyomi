import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ScrollView, StyleSheet, type Insets, type StyleProp, type ViewStyle } from 'react-native';

import { initDatabase } from '../../data/db/openDatabase';
import { openNodeDriver } from '../../data/db/testing/nodeDriver';
import { SettingsStore } from '../../data/settings/SettingsStore';
import { WebViewScreen } from '../../features/browse/screens/WebViewScreen';
import { DownloadQueueScreen } from '../../features/downloads/screens/DownloadQueueScreen';
import { HistoryScreen } from '../../features/history/screens/HistoryScreen';
import { LibraryScreen } from '../../features/library/screens/LibraryScreen';
import { MoreScreen } from '../../features/more/screens/MoreScreen';
import { ReaderScreen } from '../../features/reader/screens/ReaderScreen';
import { SeriesDetailsScreen } from '../../features/details/screens/SeriesDetailsScreen';
import { i18n } from '../../i18n';
import en from '../../i18n/en.json';
import { flush, makeServices, mockNav, renderScreen, tapAt } from '../testing/harness';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNav,
}));

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
const walk = (n: Node | Node[] | null, f: (n: Node) => void) => {
  if (!n) return;
  if (Array.isArray(n)) return n.forEach((x) => walk(x, f));
  f(n);
  n.children?.forEach((c) => typeof c !== 'string' && walk(c, f));
};
const texts = (n: Node): string[] => (n.children ?? []).flatMap((c) => (typeof c === 'string' ? [c] : texts(c)));

async function library() {
  const h = makeServices();
  const src = h.addSource('fake', { id: 'fake', name: 'Fake' });
  src.series = [{ ref: { url: '/s', title: 'Series' }, chapters: [2, 1].map((n) => ({ url: `/c${n}`, name: `Chapter ${n}`, number: n })) }];
  const id = h.series.open('fake', { url: '/s', title: 'Series' });
  await h.series.refresh(id);
  h.library.setInLibrary([id], true);
  const chapters = h.library.getChapters(id).sort((a, b) => a.number - b.number);
  h.library.touchHistory(chapters[0]!.id, Date.now());
  return { h, id, chapters };
}

describe('@req NFR-15 no hard-coded or missing strings', () => {
  it('every literal t() key used in src exists in en.json', () => {
    const keys = new Set(Object.keys(en).map((k) => k.replace(/_(one|other)$/, '')));
    const missing: string[] = [];
    const scan = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== '__tests__') scan(p);
        } else if (/\.tsx?$/.test(e.name)) {
          for (const m of fs.readFileSync(p, 'utf8').matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)) if (!keys.has(m[1]!)) missing.push(`${p}: ${m[1]}`);
        }
      }
    };
    scan(path.join(__dirname, '../../features'));
    scan(path.join(__dirname, '../../app'));
    scan(path.join(__dirname, '../../ui'));
    expect(missing).toEqual([]);
  });

  it('RTL: layout outside the reader uses start/end, and text can scale to 200 %', () => {
    // The reader is exempt: its page geometry follows the reading mode, not the UI direction.
    const physical = /\b(margin|padding|border)(Left|Right)\b|[{,]\s*(left|right):(?!\s*0\b)|textAlign:\s*'(left|right)'|row-reverse/;
    const noScale = /allowFontScaling=\{false\}|maxFontSizeMultiplier/;
    const bad: string[] = [];
    const scan = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== '__tests__' && e.name !== 'reader') scan(p);
        } else if (/\.tsx?$/.test(e.name)) {
          fs.readFileSync(p, 'utf8')
            .split('\n')
            .forEach((line, i) => {
              if (physical.test(line) || noScale.test(line)) bad.push(`${p}:${i + 1}`);
            });
        }
      }
    };
    scan(path.join(__dirname, '../../features'));
    scan(path.join(__dirname, '../../ui'));
    expect(bad).toEqual([]);
  });

  it('pseudo-locale: screens show only translated text', async () => {
    const pseudo = Object.fromEntries(Object.entries(en).map(([k, v]) => [k, `⟦${v}⟧`]));
    i18n.addResourceBundle('xx', 'translation', pseudo);
    await act(() => i18n.changeLanguage('xx'));
    try {
      const h = makeServices();
      for (const [S, name] of [
        [MoreScreen, 'More'],
        [HistoryScreen, 'History'],
        [DownloadQueueScreen, 'DownloadQueue'],
        [LibraryScreen, 'Library'],
      ] as const) {
        await renderScreen(h, S as never, name, undefined);
        const bad: string[] = [];
        walk(screen.toJSON() as Node, (n) => {
          if (n.type === 'Text') {
            const s = texts(n).join('');
            if (/[A-Za-z]/.test(s) && !s.includes('⟦')) bad.push(s);
          }
        });
        expect({ name, bad }).toEqual({ name, bad: [] });
        await act(() => cleanup());
      }
    } finally {
      await act(() => i18n.changeLanguage('en'));
    }
  });
});

/**
 * Controls that declare a size must reach 48 dp in both directions, counting
 * hitSlop. Controls sized only by padding and text are covered by the device audit.
 */
function smallTargets(): string[] {
  const small: string[] = [];
  walk(screen.toJSON() as Node, (n) => {
    const role = n.props.accessibilityRole;
    if (role !== 'button' && role !== 'switch' && role !== 'adjustable' && role !== 'checkbox') return;
    const st = StyleSheet.flatten(n.props.style as StyleProp<ViewStyle>) ?? {};
    const slop = n.props.hitSlop as Insets | number | undefined;
    const s = typeof slop === 'number' ? { top: slop, bottom: slop, left: slop, right: slop } : (slop ?? {});
    const dim = (size: unknown, min: unknown, a = 0, b = 0) => {
      const v = Math.max(typeof size === 'number' ? size : 0, typeof min === 'number' ? min : 0);
      return v === 0 ? null : v + a + b;
    };
    const h = dim(st.height, st.minHeight, s.top, s.bottom);
    const w = dim(st.width, st.minWidth, s.left, s.right);
    if ((h !== null && h < 48) || (w !== null && w < 48)) small.push(`${String(n.props.testID ?? n.type)} ${w}x${h}`);
  });
  return small;
}

describe('@req NFR-14 every control has an accessible name and a 48 dp target', () => {
  it('library, details, history and reader overlay', async () => {
    const { h, id, chapters } = await library();
    h.settings.set('library.displayMode', 'list');
    h.settings.set('reader.showTapZonesOnOpen', false);
    const check = () => {
      const unnamed: string[] = [];
      walk(screen.toJSON() as Node, (n) => {
        const role = n.props.accessibilityRole;
        if (role === 'button' || role === 'adjustable' || role === 'switch') {
          if (!n.props.accessibilityLabel && !texts(n).join('').trim()) unnamed.push(String(n.props.testID ?? n.type));
        }
      });
      return [...unnamed, ...smallTargets()];
    };
    await renderScreen(h, LibraryScreen, 'Library', undefined);
    expect(check()).toEqual([]);
    await act(() => cleanup());
    await renderScreen(h, SeriesDetailsScreen, 'SeriesDetails', { mangaId: id });
    await act(flush);
    expect(check()).toEqual([]);
    await act(() => cleanup());
    await renderScreen(h, HistoryScreen, 'History', undefined);
    expect(check()).toEqual([]);
    await act(() => cleanup());
    await renderScreen(h, ReaderScreen, 'Reader', { mangaId: id, chapterId: chapters[0]!.id });
    await act(() => fireEvent(screen.getByTestId('reader'), 'layout', { nativeEvent: { layout: { width: 300, height: 600 } } }));
    await act(flush);
    await tapAt('page-zoom-1', 150, 300);
    expect(screen.getByTestId('reader-overlay')).toBeTruthy();
    expect(check()).toEqual([]);
  });
});

describe('@req NFR-19 WebView hardening', () => {
  it('no file access, no popups, no bridge', async () => {
    const h = makeServices();
    await renderScreen(h, WebViewScreen, 'WebView', { url: 'https://site.test/' });
    const p = screen.getByTestId('webview').props;
    expect(p).toMatchObject({
      allowFileAccess: false,
      allowFileAccessFromFileURLs: false,
      allowUniversalAccessFromFileURLs: false,
      javaScriptCanOpenWindowsAutomatically: false,
      setSupportMultipleWindows: false,
      mixedContentMode: 'never',
    });
    expect(p.onMessage).toBeUndefined();
    expect(p.injectedJavaScript).toBeUndefined();
    expect(p.injectedJavaScriptBeforeContentLoaded).toBeUndefined();
  });
});

async function reader(mode: 'paged_ltr' | 'webtoon') {
  const { h, id, chapters } = await library();
  h.settings.set('reader.defaultMode', mode);
  h.settings.set('reader.showTapZonesOnOpen', false);
  await renderScreen(h, ReaderScreen, 'Reader', { mangaId: id, chapterId: chapters[0]!.id });
  await act(() => fireEvent(screen.getByTestId('reader'), 'layout', { nativeEvent: { layout: { width: 300, height: 600 } } }));
  await act(flush);
  await act(flush);
  return { h, id, chapters };
}

describe('@req RDR-03 overlay hides when a page turn starts', () => {
  it('tap menu → overlay; tap next → overlay gone and page advanced', async () => {
    await reader('paged_ltr');
    await tapAt('page-zoom-1', 150, 300);
    expect(screen.queryByTestId('reader-overlay')).toBeTruthy();
    await tapAt('page-zoom-1', 290, 300);
    expect(screen.queryByTestId('reader-overlay')).toBeNull();
    expect(screen.getByTestId('page-number').props.children).toBe('2 / 5');
  });
});

describe('@req RDR-04 webtoon next scrolls 75 % of the viewport', () => {
  it('scrolls by 450 px in a 600 px viewport', async () => {
    // The webtoon list (FlashList) scrolls its scroll view.
    const spy = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    await reader('webtoon');
    await tapAt('webtoon-zoom', 290, 300);
    expect(spy).toHaveBeenLastCalledWith({ x: 0, y: 450, animated: true });
  });
});

describe('@req RDR-06 display settings apply live', () => {
  it('changing background does not reload pages', async () => {
    const { h } = await reader('paged_ltr');
    const before = h.images.calls.length;
    await act(() => h.settings.set('reader.background', 'white'));
    expect(screen.getByTestId('reader').props.style).toMatchObject({ backgroundColor: '#fff' });
    expect(h.images.calls.length).toBe(before);
  });
});

describe('@req LIB-01 library display settings survive a restart', () => {
  it('a new SettingsStore on the same database sees the values', () => {
    const db = initDatabase(openNodeDriver());
    const a = new SettingsStore(db);
    a.set('library.sort', { by: 'unreadCount', desc: true });
    a.set('library.displayMode', 'list');
    a.set('library.filter', { downloaded: 'include', unread: 'ignore', started: 'ignore', bookmarked: 'ignore', completed: 'exclude' });
    const b = new SettingsStore(db);
    expect(b.get('library.sort')).toEqual({ by: 'unreadCount', desc: true });
    expect(b.get('library.displayMode')).toBe('list');
    expect(b.get('library.filter')).toMatchObject({ downloaded: 'include', completed: 'exclude' });
  });
});
