import { createInstance, type i18n as I18n } from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './en.json';

/** App-wide i18next instance; react-i18next binds to it on init. */
export const i18n: I18n = createInstance();

/** Turns `fit_screen` / `secondLast` into "Fit screen" / "Second last" as a last-resort label. */
export function humanize(value: string | number): string {
  const s = String(value)
    .replace(/[_.-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function deviceLocale(): string {
  return Intl.DateTimeFormat().resolvedOptions().locale;
}

export function initI18n(language: string = 'system'): I18n {
  const lng = language === 'system' ? deviceLocale().split('-')[0] : language;
  if (!i18n.isInitialized) {
    void i18n.use(initReactI18next).init({
      resources: { en: { translation: en } },
      lng,
      fallbackLng: 'en',
      keySeparator: false, // keys are flat, dotted strings
      interpolation: { escapeValue: false }, // React escapes
      initAsync: false,
    });
  } else if (i18n.language !== lng) {
    void i18n.changeLanguage(lng);
  }
  return i18n;
}
