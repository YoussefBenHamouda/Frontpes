/**
 * Minimal hash router: `#/<section>[/<param>]`.
 * Supports deep links, browser back/forward and reloads without a library.
 */
import { useCallback, useSyncExternalStore } from 'react';

export interface HashRoute {
  readonly section: string;
  readonly param: string | null;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function readHash(): string {
  return window.location.hash;
}

export function parseHash(hash: string): HashRoute {
  const parts = hash.replace(/^#\/?/, '').split('/').filter((part) => part !== '');
  return {
    section: decodeURIComponent(parts[0] ?? ''),
    param: parts[1] === undefined ? null : decodeURIComponent(parts[1]),
  };
}

export function buildHash(section: string, param: string | null = null): string {
  return `#/${encodeURIComponent(section)}${param === null ? '' : `/${encodeURIComponent(param)}`}`;
}

export function useHashRoute(): [HashRoute, (section: string, param?: string | null, replace?: boolean) => void] {
  const hash = useSyncExternalStore(subscribe, readHash, () => '');
  const navigate = useCallback((section: string, param: string | null = null, replace = false) => {
    const next = buildHash(section, param);
    if (next === window.location.hash) return;
    if (replace) {
      window.history.replaceState(null, '', next);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } else {
      window.location.hash = next;
    }
  }, []);
  return [parseHash(hash), navigate];
}
