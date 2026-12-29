import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  getTranslation,
  translateDynamicTerm,
  type Locale,
  type TranslationKey,
} from '@/i18n/translations';

export const LOCALE_STORAGE_KEY = 'ihya_portal_locale_v1';

interface LanguageContextValue {
  locale: Locale;
  isRtl: boolean;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: (key: TranslationKey, fallback?: string) => string;
  tTerm: (text: string) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function readStoredLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return raw === 'ur' ? 'ur' : 'en';
  } catch {
    return 'en';
  }
}

export function applyDocumentLocale(locale: Locale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ur' ? 'rtl' : 'ltr';
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
}

export const LanguageProvider: React.FC<{ children: React.ReactNode; initialLocale?: Locale }> = ({
  children,
  initialLocale,
}) => {
  const [locale, setLocaleState] = useState<Locale>(() => initialLocale ?? readStoredLocale());

  useEffect(() => {
    applyDocumentLocale(locale);
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    applyDocumentLocale(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next: Locale = prev === 'en' ? 'ur' : 'en';
      applyDocumentLocale(next);
      return next;
    });
  }, []);

  const t = useCallback(
    (key: TranslationKey, fallback?: string) => getTranslation(locale, key, fallback),
    [locale]
  );

  const tTerm = useCallback(
    (text: string) => translateDynamicTerm(text, locale),
    [locale]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      locale,
      isRtl: locale === 'ur',
      setLocale,
      toggleLocale,
      t,
      tTerm,
    }),
    [locale, setLocale, toggleLocale, t, tTerm]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    return {
      locale: 'en',
      isRtl: false,
      setLocale: () => {},
      toggleLocale: () => {},
      t: (key, fallback) => getTranslation('en', key, fallback),
      tTerm: (text) => text,
    };
  }
  return ctx;
}
