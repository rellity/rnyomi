import { useEffect } from 'react';

import { useServices, useSetting } from './services';

/**
 * NFR-21: `app.secureScreen` = always, or incognito while incognito mode is on,
 * blocks screenshots, screen recording and the recents thumbnail.
 */
export function SecureScreen() {
  const { device } = useServices();
  const [mode] = useSetting('app.secureScreen');
  const [incognito] = useSetting('reader.incognito');
  const on = mode === 'always' || (mode === 'incognito' && incognito);
  useEffect(() => {
    device?.setSecure(on);
  }, [device, on]);
  return null;
}
