import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';
import type { NodeSearchResult } from '@/types';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { NODE_STATE_SPEC } from '@/components/ui/tones';

/** Combobox to jump to a region, neighbourhood or house (e.g. "house_08"). */
export function GridSearch({ onSelect }: { readonly onSelect: (result: NodeSearchResult) => void }) {
  const { t, place } = useT();
  const id = useId();
  const listId = `${id}-list`;
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const query = useDebouncedValue(text.trim(), 150);
  const results = useDataQuery(`search:${query}`, (s) => s.searchNodes(query, 8), { enabled: query !== '' });
  const items = query === '' ? [] : (results.data ?? []);

  useEffect(() => setActive(0), [query]);

  const choose = (result: NodeSearchResult) => {
    onSelect(result);
    setText('');
    setOpen(false);
    inputRef.current?.blur();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(items.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter') {
      const item = items[active];
      if (item !== undefined) {
        event.preventDefault();
        choose(item);
      }
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  const showList = open && query !== '';
  const activeItem = items[active];

  return (
    <div className="relative w-full sm:w-80">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
      <input
        ref={inputRef}
        id={id}
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && activeItem !== undefined ? `${listId}-${activeItem.nodeId}` : undefined}
        aria-label={t('grid.searchLabel')}
        placeholder={t('grid.searchPlaceholder')}
        value={text}
        autoComplete="off"
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
        className="min-h-11 w-full rounded-lg border border-line bg-surface pl-9 pr-9 text-sm text-ink placeholder:text-ink-subtle focus-visible:border-primary focus-ring [&::-webkit-search-cancel-button]:hidden"
      />
      {text !== '' && (
        <button
          type="button"
          aria-label={t('common.clear')}
          onClick={() => {
            setText('');
            inputRef.current?.focus();
          }}
          className="absolute right-1 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-ink-subtle hover:text-ink focus-ring"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      )}
      {showList && (
        <ul id={listId} role="listbox" aria-label={t('grid.searchResults')} className="card absolute inset-x-0 top-full z-20 mt-1.5 max-h-80 overflow-y-auto p-1 shadow-raised">
          {items.length === 0 ? (
            <li className="px-3 py-3 text-sm text-ink-muted">{results.isLoading ? t('common.loading') : t('grid.searchNoResults')}</li>
          ) : (
            items.map((item, index) => {
              const Icon = NODE_STATE_SPEC[item.state].icon;
              return (
                <li
                  key={item.nodeId}
                  id={`${listId}-${item.nodeId}`}
                  role="option"
                  aria-selected={index === active}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    choose(item);
                  }}
                  onMouseEnter={() => setActive(index)}
                  className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2', index === active && 'bg-surface-muted')}
                >
                  <span data-tone={item.state} className="tone-solid inline-flex size-7 shrink-0 items-center justify-center rounded-full">
                    <Icon aria-hidden="true" className="size-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">{place(item.name)}</span>
                    <span className="block truncate text-xs text-ink-muted">
                      {t(`nodeLevel.${item.level}`)} · {item.path.slice(1, -1).map((p) => p.name).join(' › ') || t('grid.countryName')} · {t(`nodeState.${item.state}`)}
                    </span>
                  </span>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
