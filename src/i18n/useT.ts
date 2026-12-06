/**
 * Translation hook. Every UI string comes from translations.ts via `t()`;
 * data-provided narrative text (LocalizedText) is resolved with `loc()`.
 */
import { useMemo } from 'react';
import type { Language, LocalizedText } from '@/types';
import { createFormatters, type Formatters } from '@/lib/format';
import { selectLanguage, useDemoStore } from '@/store/useDemoStore';
import { translations, type TranslationKey } from './translations';

export type TranslationParams = Readonly<Record<string, string | number>>;

/** Arabic is the only right-to-left language. */
export function isRtl(language: Language): boolean {
  return language === 'ar';
}

export function translate(language: Language, key: TranslationKey, params?: TranslationParams): string {
  const template = translations[language][key];
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/** Turns internal house identifiers inside a place name into readable labels (house_03 → House 3 / Maison 3). */
export function displayPlace(language: Language, name: string): string {
  return name.replace(/\bhouse_(\d+)\b/g, (_match, digits: string) => translate(language, 'node.house', { number: Number(digits) }));
}

export interface I18n {
  readonly language: Language;
  readonly t: (key: TranslationKey, params?: TranslationParams) => string;
  /** Readable place / node name for display. Internal IDs are never changed. */
  readonly place: (name: string) => string;
  readonly loc: (text: LocalizedText) => string;
  readonly fmt: Formatters;
}

export function useT(): I18n {
  const language = useDemoStore(selectLanguage);
  return useMemo<I18n>(
    () => ({
      language,
      t: (key, params) => translate(language, key, params),
      place: (name) => displayPlace(language, name),
      loc: (text) => text[language],
      fmt: createFormatters(language),
    }),
    [language],
  );
}

export type { TranslationKey };
