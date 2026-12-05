import { Moon, Sun } from 'lucide-react';
import { LANGUAGES } from '@/types';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { selectTheme, useDemoStore } from '@/store/useDemoStore';
import { IconButton } from '@/components/ui/Button';

export function LanguageToggle({ className }: { readonly className?: string }) {
  const { t, language } = useT();
  const setLanguage = useDemoStore((state) => state.setLanguage);
  return (
    <div role="group" aria-label={t('prefs.language')} className={cn('inline-flex rounded-lg border border-line bg-surface p-0.5', className)}>
      {LANGUAGES.map((lang) => (
        <button
          key={lang}
          type="button"
          aria-pressed={language === lang}
          onClick={() => setLanguage(lang)}
          lang={lang}
          title={t(`prefs.languageName.${lang}`)}
          className={cn(
            'min-h-9 min-w-10 rounded-md px-2 text-xs font-semibold tracking-wide transition-colors focus-ring max-md:min-h-11 max-md:min-w-11',
            language === lang ? 'bg-primary text-primary-fg' : 'text-ink-muted hover:text-ink',
          )}
        >
          {t(`prefs.languageCode.${lang}`)}
        </button>
      ))}
    </div>
  );
}

export function ThemeToggle() {
  const { t } = useT();
  const theme = useDemoStore(selectTheme);
  const setTheme = useDemoStore((state) => state.setTheme);
  const dark = theme === 'dark';
  return (
    <IconButton
      label={dark ? t('prefs.switchToLight') : t('prefs.switchToDark')}
      icon={dark ? Sun : Moon}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    />
  );
}
