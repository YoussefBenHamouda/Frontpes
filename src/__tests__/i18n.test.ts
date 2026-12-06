import { describe, expect, it } from 'vitest';
import { translations } from '@/i18n/translations';
import { LANGUAGES } from '@/types';

const enKeys = Object.keys(translations.en).sort();
const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();

describe('i18n tables', () => {
  for (const lang of LANGUAGES) {
    it(`${lang}: has exactly the same keys as en`, () => {
      const keys = Object.keys(translations[lang]).sort();
      expect(keys.filter((k) => !enKeys.includes(k))).toEqual([]);
      expect(enKeys.filter((k) => !keys.includes(k))).toEqual([]);
    });

    it(`${lang}: no empty values and same {placeholders} as en`, () => {
      const bad: string[] = [];
      for (const key of enKeys) {
        const value = (translations[lang] as Record<string, string>)[key];
        const source = (translations.en as Record<string, string>)[key] ?? '';
        if (value === undefined || value.trim() === '') bad.push(`${key}: empty`);
        else if (placeholders(value).join() !== placeholders(source).join()) bad.push(`${key}: placeholders differ`);
      }
      expect(bad).toEqual([]);
    });
  }

  it('ar uses Western digits only', () => {
    const offenders = Object.entries(translations.ar).filter(([, v]) => /[٠-٩۰-۹]/.test(v)).map(([k]) => k);
    expect(offenders).toEqual([]);
  });
});
