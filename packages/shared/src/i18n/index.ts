import { de } from './de.js';
import { en } from './en.js';
import type { SupportedLocale, TranslationDictionary, TranslationKey, TranslationParams } from './types.js';

export type { SupportedLocale, TranslationDictionary, TranslationKey, TranslationParams };

export const DICTIONARIES: Record<SupportedLocale, TranslationDictionary> = {
  en,
  de,
};

/**
 * Resolves a browser language tag, language list, or HTTP Accept-Language header
 * to either 'de' or 'en'. Any unsupported language falls back to 'en'.
 */
export function resolveLocale(input?: string | readonly string[] | null): SupportedLocale {
  if (!input) return 'en';

  const candidates = Array.isArray(input)
    ? input
    : String(input)
        .split(',')
        .map((part) => part.split(';')[0]?.trim() ?? '')
        .filter(Boolean);

  for (const tag of candidates) {
    const primary = tag.toLowerCase().split('-')[0];
    if (primary === 'de') return 'de';
    if (primary === 'en') return 'en';
  }
  return 'en';
}

export function detectBrowserLocale(): SupportedLocale {
  if (typeof navigator === 'undefined') return 'en';
  if (navigator.languages && navigator.languages.length > 0) {
    return resolveLocale(navigator.languages);
  }
  return resolveLocale(navigator.language);
}

export type Translator = (key: TranslationKey, params?: TranslationParams) => string;

export function createTranslator(locale: SupportedLocale = 'en'): Translator {
  const dict = DICTIONARIES[locale] ?? DICTIONARIES.en;
  return (key: TranslationKey, params?: TranslationParams): string => {
    let text = dict[key] ?? DICTIONARIES.en[key] ?? key;
    if (params) {
      for (const [paramKey, value] of Object.entries(params)) {
        text = text.replaceAll(`{{${paramKey}}}`, String(value));
      }
    }
    return text;
  };
}
