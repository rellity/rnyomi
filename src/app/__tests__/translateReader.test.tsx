import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { TranslationService } from '../../domain/translate/TranslationService';
import type { TranslationFeature } from '../../domain/translate/feature';
import type { PageTranslation, SeriesMemory, TranslateInput, Translator } from '../../domain/translate/types';
import { InMemorySettings } from '../../domain/settings/testing/InMemorySettings';
import { ReaderScreen } from '../../features/reader/screens/ReaderScreen';
import { TranslationKeyPanel } from '../../features/settings/components/TranslationKeyPanel';
import { ServicesProvider } from '../../features/shared/services';
import { partialServices } from '../../features/shared/testing/partialServices';
import en from '../../i18n/en.json';
import { flush, makeServices, mockNav, renderScreen, tapAt } from '../testing/harness';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNav,
}));

function png(): Uint8Array {
  const b = new Uint8Array(32);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  b.set([0, 0, 0x03, 0xe8], 16); // 1000
  b.set([0, 0, 0x05, 0xdc], 20); // 1500
  return b;
}

function feature(withKey: boolean): TranslationFeature & { inputs: TranslateInput[]; on: Set<number> } {
  const pages = new Map<string, PageTranslation>();
  const mem = new Map<string, SeriesMemory>();
  const inputs: TranslateInput[] = [];
  const translator: Translator = {
    coords: 'original',
    async translate(input) {
      inputs.push(input);
      return {
        json: { pages: input.pages.map((_, n) => ({ page: n + 1, regions: [{ x: 100, y: 150, width: 400, height: 300, kind: 'speech', original: 'やあ', translation: `Hello ${n + 1}` }] })), glossary: [], summary: '' },
        costUsd: null,
      };
    },
  };
  const service = new TranslationService(
    {
      page: (c, i, l) => pages.get(`${c}:${i}:${l}`) ?? null,
      chapter: (c, l) => new Map([...pages].filter(([k]) => k.startsWith(`${c}:`) && k.endsWith(`:${l}`)).map(([k, v]) => [Number(k.split(':')[1]), v])),
      savePage: (c, i, l, _m, t) => void pages.set(`${c}:${i}:${l}`, t),
      memory: (m, l) => mem.get(`${m}:${l}`) ?? { glossary: [], summary: '' },
      saveMemory: (m, l, v) => void mem.set(`${m}:${l}`, v),
    },
    { target: () => 'en', sfx: () => false, modelLabel: () => 't', translator: () => (withKey ? translator : null), addSpend: () => undefined },
  );
  const on = new Set<number>();
  return {
    inputs,
    on,
    service,
    enabled: (id) => on.has(id),
    setEnabled: (id, v) => void (v ? on.add(id) : on.delete(id)),
    clearSeries: () => undefined,
    hasKey: () => withKey,
    setKey: () => undefined,
    checkKey: async () => undefined,
  };
}

async function openReader(withKey: boolean) {
  const h = makeServices();
  const src = h.addSource('fake', { id: 'fake', name: 'Fake' });
  src.series = [{ ref: { url: '/s', title: 'Neko' }, chapters: [{ url: '/c1', name: 'Chapter 1', number: 1 }] }];
  const id = h.series.open('fake', { url: '/s', title: 'Neko' });
  await h.series.refresh(id);
  const chapter = h.library.getChapters(id)[0]!;
  h.settings.set('reader.defaultMode', 'paged_ltr');
  h.settings.set('reader.showTapZonesOnOpen', false);
  const f = feature(withKey);
  (h.services as { translation?: unknown }).translation = { feature: f, readPageBytes: async () => png() };
  await renderScreen(h, ReaderScreen, 'Reader', { mangaId: id, chapterId: chapter.id });
  await act(() => fireEvent(screen.getByTestId('reader'), 'layout', { nativeEvent: { layout: { width: 300, height: 600 } } }));
  await act(flush);
  return { h, f, id };
}

beforeEach(() => jest.clearAllMocks());

describe('@req TRN-01 @req TRN-04 translating in the reader', () => {
  it('the menu button turns translation on for the series and draws it over the page', async () => {
    const { f, id } = await openReader(true);
    await tapAt('page-zoom-1', 150, 300); // menu
    await act(async () => {
      fireEvent.press(screen.getByTestId('reader-translate'));
    });
    await act(flush);
    await act(flush);
    expect(f.on.has(id)).toBe(true);
    expect(f.inputs).toHaveLength(1);
    expect(f.inputs[0]!.pages).toHaveLength(4); // the page and the next three
    expect(f.inputs[0]!.context).toContain('Series: Neko');
    const layer = screen.getByTestId('page-translation-1');
    expect(screen.getByText('Hello 1')).toBeTruthy();
    // 1000×1500 page contained in 300×600: scale 0.3, image 450 high, 75 px down.
    expect(layer.props.style).toMatchObject({ left: 0, top: 75, width: 300, height: 450 });
  });

  it('without an API key it offers the translation settings instead', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.[1]?.onPress?.());
    const { f, id } = await openReader(false);
    await tapAt('page-zoom-1', 150, 300);
    await act(async () => {
      fireEvent.press(screen.getByTestId('reader-translate'));
    });
    expect(alert).toHaveBeenCalledWith(en['translate.reader.noKeyTitle'], en['translate.error.no_key'], expect.any(Array));
    expect(mockNav.navigate).toHaveBeenCalledWith('SettingsSection', { section: 'translate' });
    expect(f.on.has(id)).toBe(false);
    alert.mockRestore();
  });
});

describe('@req TRN-05 API key panel', () => {
  it('saves a key without showing it, checks it, and names where to get one', async () => {
    const saved: (string | null)[] = [];
    let has = false;
    const f: TranslationFeature = {
      ...feature(false),
      hasKey: () => has,
      setKey: (_p, k) => {
        saved.push(k);
        has = !!k;
      },
      checkKey: async () => undefined,
    };
    const settings = new InMemorySettings();
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 300, height: 600 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <ServicesProvider services={partialServices({ settings, translation: { feature: f, readPageBytes: async () => null } })}>
          <TranslationKeyPanel />
        </ServicesProvider>
      </SafeAreaProvider>,
    );
    expect(screen.getByText(en['translate.key.none'])).toBeTruthy();
    expect(screen.getByTestId('translate-key-input').props.secureTextEntry).toBe(true);
    await fireEvent.changeText(screen.getByTestId('translate-key-input'), 'sk-secret');
    await act(async () => {
      fireEvent.press(screen.getByTestId('translate-key-save'));
    });
    expect(saved).toEqual(['sk-secret']);
    expect(screen.getByText(en['translate.key.saved'])).toBeTruthy();
    expect(screen.getByTestId('translate-key-input').props.value).toBe('');
    await act(async () => {
      fireEvent.press(screen.getByTestId('translate-key-check'));
    });
    expect(screen.getByTestId('translate-key-ok')).toBeTruthy();
    expect(screen.getByText('platform.claude.com')).toBeTruthy();
  });
});
