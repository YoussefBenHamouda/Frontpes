/**
 * Reads data through IDataService with stale-while-revalidate semantics.
 * Re-runs when `key` changes, when the service reports a change, and
 * optionally on an interval (for "live" telemetry).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getDataService, isDataServiceError, type DataServiceErrorCode, type IDataService } from '@/services/dataService';

export interface QueryError {
  readonly code: DataServiceErrorCode | 'unknown';
  readonly message: string;
}

export interface DataQueryResult<T> {
  readonly data: T | undefined;
  readonly error: QueryError | null;
  /** True only while there is no data yet. */
  readonly isLoading: boolean;
  /** True while a background refresh runs. */
  readonly isRefreshing: boolean;
  refetch(): void;
}

export interface DataQueryOptions {
  readonly refreshIntervalMs?: number;
  /** Skip the query (e.g. a required id is missing). */
  readonly enabled?: boolean;
}

export function toQueryError(error: unknown): QueryError {
  if (isDataServiceError(error)) return { code: error.code, message: error.message };
  return { code: 'unknown', message: error instanceof Error ? error.message : String(error) };
}

export function useDataQuery<T>(
  key: string,
  fetcher: (service: IDataService) => Promise<T>,
  options: DataQueryOptions = {},
): DataQueryResult<T> {
  const { refreshIntervalMs, enabled = true } = options;
  const [state, setState] = useState<{ key: string; data: T | undefined; error: QueryError | null; refreshing: boolean }>(
    { key, data: undefined, error: null, refreshing: false },
  );
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const requestId = useRef(0);

  const run = useCallback(() => {
    if (!enabled) return;
    const id = requestId.current + 1;
    requestId.current = id;
    setState((previous) => (previous.key === key ? { ...previous, refreshing: true } : { key, data: undefined, error: null, refreshing: true }));
    fetcherRef
      .current(getDataService())
      .then((data) => {
        if (requestId.current === id) setState({ key, data, error: null, refreshing: false });
      })
      .catch((error: unknown) => {
        if (requestId.current === id) {
          setState((previous) => ({ key, data: previous.key === key ? previous.data : undefined, error: toQueryError(error), refreshing: false }));
        }
      });
  }, [key, enabled]);

  useEffect(() => {
    run();
    if (!enabled) return undefined;
    const unsubscribe = getDataService().subscribe(run);
    return unsubscribe;
  }, [run, enabled]);

  useEffect(() => {
    if (refreshIntervalMs === undefined || !enabled) return undefined;
    const handle = window.setInterval(run, refreshIntervalMs);
    return () => window.clearInterval(handle);
  }, [run, refreshIntervalMs, enabled]);

  const sameKey = state.key === key;
  const data = sameKey ? state.data : undefined;
  return {
    data,
    error: sameKey ? state.error : null,
    isLoading: enabled && data === undefined && (!sameKey || state.error === null),
    isRefreshing: sameKey && state.refreshing && data !== undefined,
    refetch: run,
  };
}

/** Runs a mutation and exposes its pending/error state. */
export function useMutation<TArgs extends readonly unknown[], TResult>(
  mutate: (service: IDataService, ...args: TArgs) => Promise<TResult>,
): {
  readonly run: (...args: TArgs) => Promise<TResult | undefined>;
  readonly pending: boolean;
  readonly error: QueryError | null;
  readonly reset: () => void;
} {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<QueryError | null>(null);
  const mutateRef = useRef(mutate);
  mutateRef.current = mutate;
  const run = useCallback(async (...args: TArgs): Promise<TResult | undefined> => {
    setPending(true);
    setError(null);
    try {
      return await mutateRef.current(getDataService(), ...args);
    } catch (caught: unknown) {
      setError(toQueryError(caught));
      return undefined;
    } finally {
      setPending(false);
    }
  }, []);
  const reset = useCallback(() => setError(null), []);
  return { run, pending, error, reset };
}
