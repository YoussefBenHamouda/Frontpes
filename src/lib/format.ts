/**
 * Locale-aware number/date formatting (no UI copy lives here — only Intl).
 * All wall-clock times are shown in Tunisia's time zone.
 */
import type { Language } from '@/types';

export const DISPLAY_TIME_ZONE = 'Africa/Tunis';

const LOCALES: Readonly<Record<Language, string>> = { en: 'en-GB', fr: 'fr-FR', ar: 'ar-TN-u-nu-latn' };

export function localeOf(language: Language): string {
  return LOCALES[language];
}

export interface Formatters {
  number(value: number, maximumFractionDigits?: number, minimumFractionDigits?: number): string;
  /** `value` is already a percentage (e.g. 42.5 → "42.5%"). */
  percent(value: number, maximumFractionDigits?: number): string;
  signedPercent(value: number, maximumFractionDigits?: number): string;
  dateTime(iso: string): string;
  date(iso: string): string;
  dayMonth(iso: string): string;
  weekday(iso: string): string;
  time(iso: string): string;
  hour(iso: string): string;
  monthYear(iso: string): string;
  shortMonth(iso: string): string;
  year(iso: string): string;
  relative(iso: string, nowMs: number): string;
}

export function createFormatters(language: Language): Formatters {
  const locale = LOCALES[language];
  const numberCache = new Map<string, Intl.NumberFormat>();
  const numberFormat = (max: number, min: number): Intl.NumberFormat => {
    const key = `${max.toString()}|${min.toString()}`;
    let formatter = numberCache.get(key);
    if (formatter === undefined) {
      formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: max, minimumFractionDigits: min });
      numberCache.set(key, formatter);
    }
    return formatter;
  };
  const dateFormat = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
    new Intl.DateTimeFormat(locale, { timeZone: DISPLAY_TIME_ZONE, ...options });

  const dateTimeFormat = dateFormat({ day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const dateOnly = dateFormat({ day: '2-digit', month: 'short', year: 'numeric' });
  const dayMonth = dateFormat({ day: 'numeric', month: 'short' });
  const weekday = dateFormat({ weekday: 'short', day: 'numeric' });
  const time = dateFormat({ hour: '2-digit', minute: '2-digit' });
  const hour = dateFormat({ hour: '2-digit', minute: '2-digit' });
  const monthYear = dateFormat({ month: 'long', year: 'numeric' });
  const shortMonth = dateFormat({ month: 'short' });
  const year = dateFormat({ year: 'numeric' });
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });

  return {
    number: (value, maximumFractionDigits = 1, minimumFractionDigits = 0) =>
      numberFormat(maximumFractionDigits, Math.min(minimumFractionDigits, maximumFractionDigits)).format(value),
    percent: (value, maximumFractionDigits = 1) =>
      maximumFractionDigits === 1
        ? percent.format(value / 100)
        : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits }).format(value / 100),
    signedPercent: (value, maximumFractionDigits = 1) =>
      new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits, signDisplay: 'exceptZero' }).format(
        value / 100,
      ),
    dateTime: (iso) => dateTimeFormat.format(new Date(iso)),
    date: (iso) => dateOnly.format(new Date(iso)),
    dayMonth: (iso) => dayMonth.format(new Date(iso)),
    weekday: (iso) => weekday.format(new Date(iso)),
    time: (iso) => time.format(new Date(iso)),
    hour: (iso) => hour.format(new Date(iso)),
    monthYear: (iso) => monthYear.format(new Date(iso)),
    shortMonth: (iso) => shortMonth.format(new Date(iso)),
    year: (iso) => year.format(new Date(iso)),
    relative: (iso, nowMs) => {
      const diffSeconds = Math.round((Date.parse(iso) - nowMs) / 1000);
      const abs = Math.abs(diffSeconds);
      if (abs < 60) return relative.format(diffSeconds, 'second');
      if (abs < 3600) return relative.format(Math.round(diffSeconds / 60), 'minute');
      if (abs < 86_400) return relative.format(Math.round(diffSeconds / 3600), 'hour');
      return relative.format(Math.round(diffSeconds / 86_400), 'day');
    },
  };
}

/** "2026-11" → ISO timestamp at mid-month (safe for month formatting in any time zone). */
export function yearMonthToIso(yearMonth: string): string {
  return `${yearMonth}-15T12:00:00.000Z`;
}
