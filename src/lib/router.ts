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

/** Decodes one path segment; a malformed escape (e.g. `%E0%A4%A`) yields null instead of throwing. */
function safeDecode(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

export function parseHash(hash: string): HashRoute {
  const parts = hash.replace(/^#\/?/, '').split('/').filter((part) => part !== '');
  const section = safeDecode(parts[0] ?? '');
  // A malformed section makes the whole route empty so the app falls back to the role's default section.
  if (section === null) return { section: '', param: null };
  return { section, param: parts[1] === undefined ? null : safeDecode(parts[1]) };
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
