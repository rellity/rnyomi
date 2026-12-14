import { useMemo } from 'react';

import type { SourceEntry } from '../../domain/sources/SourceGateway';
import { useServices, useSetting, useStoreVersion } from '../shared/services';
import { languageAllowed } from './pluginSections';

/** Sources the user can browse: available (BRW-01), language and NSFW filtered. */
export function useVisibleSources(deviceLanguage: string): SourceEntry[] {
  const { sources } = useServices();
  const version = useStoreVersion(sources);
  const [languages] = useSetting('browse.languages');
  const [showNsfw] = useSetting('browse.showNsfw');
  const [hideLocal] = useSetting('browse.hideLocal');
  return useMemo(
    () => {
      void version;
      return sources
        .list()
        .filter((s) => s.available)
        .filter((s) => (s.id === 'local' ? !hideLocal : true))
        .filter((s) => s.id === 'local' || showNsfw || !s.nsfw)
        .filter((s) => s.id === 'local' || s.lang === 'multi' || languageAllowed(s.lang, { languages, showNsfw, deviceLanguage }));
    },
    [sources, version, languages, showNsfw, hideLocal, deviceLanguage],
  );
}
