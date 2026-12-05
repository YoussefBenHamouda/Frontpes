import type { TranslationKey } from '@/i18n/translations';

/** Greeting based on the hour in Tunisia (UTC+1). */
export function greetingKey(nowMs: number): TranslationKey {
  const hour = new Date(nowMs + 3_600_000).getUTCHours();
  if (hour < 5) return 'client.greetingNight';
  if (hour < 12) return 'client.greetingMorning';
  if (hour < 18) return 'client.greetingAfternoon';
  return 'client.greetingEvening';
}
