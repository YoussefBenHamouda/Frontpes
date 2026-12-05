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

export function translate(language: Language, key: TranslationKey, params?: TranslationParams): string {
  const template = translations[language][key];
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

export interface I18n {
  readonly language: Language;
  readonly t: (key: TranslationKey, params?: TranslationParams) => string;
  readonly loc: (text: LocalizedText) => string;
  readonly fmt: Formatters;
}

export function useT(): I18n {
  const language = useDemoStore(selectLanguage);
  return useMemo<I18n>(
    () => ({
      language,
      t: (key, params) => translate(language, key, params),
      loc: (text) => text[language],
      fmt: createFormatters(language),
    }),
    [language],
  );
}

export type { TranslationKey };
