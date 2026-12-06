/**
 * Single persisted demo store (Zustand + persist).
 * ---------------------------------------------------------------------------
 * Holds UI preferences, the simulated session and the mock backend's data.
 * Components read preferences/session through the selectors exported below;
 * domain data is only touched by the mock adapter (via `commitData`) and
 * reaches the UI through IDataService.
 *
 * Grid node statuses are persisted through incidents: every house state is
 * derived from the persisted incidents, which keeps a single source of truth.
 */
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { DemoSession, DemoUserId, Language, ThemeMode, UiPreferences } from '@/types';
import { DEMO_USER_IDS, LANGUAGES, THEME_MODES } from '@/types';
import { createBaselineData, type DemoDataState } from '@/services/mock/baseline';

export const STORE_PERSIST_NAME = 'steg-energymind-demo';
/** v2: incident narratives say "House 3" instead of internal ids; older saved data is rebuilt (theme + language kept). */
export const STORE_SCHEMA_VERSION = 3;

export const DEFAULT_PREFERENCES: UiPreferences = { theme: 'light', language: 'en' };

interface PersistedSlice {
  readonly preferences: UiPreferences;
  readonly session: DemoSession | null;
  readonly data: DemoDataState;
}

export interface DemoStore extends PersistedSlice {
  /** Last time data could not be written to storage (quota / private mode). */
  readonly storageWarning: boolean;
  setTheme(theme: ThemeMode): void;
  setLanguage(language: Language): void;
  signIn(userId: DemoUserId): void;
  signOut(): void;
  /** Mock-adapter only: apply an immutable update to the demo data. */
  commitData(recipe: (data: DemoDataState) => DemoDataState): void;
  /** Restore the deterministic baseline; keeps preferences and session. */
  resetData(): void;
}

/* ------------------------------------------------------------------------- */
/* Validation of persisted payloads                                          */
/* ------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsePreferences(value: unknown): UiPreferences {
  if (!isRecord(value)) return DEFAULT_PREFERENCES;
  const theme = THEME_MODES.find((mode) => mode === value.theme) ?? DEFAULT_PREFERENCES.theme;
  const language = LANGUAGES.find((lang) => lang === value.language) ?? DEFAULT_PREFERENCES.language;
  return { theme, language };
}

function parseSession(value: unknown): DemoSession | null {
  if (!isRecord(value)) return null;
  const userId = DEMO_USER_IDS.find((id) => id === value.userId);
  if (userId === undefined || typeof value.startedAt !== 'string') return null;
  return { userId, startedAt: value.startedAt };
}

function looksLikeData(value: unknown): value is DemoDataState {
  if (!isRecord(value)) return false;
  const sequences = value.sequences;
  return (
    Array.isArray(value.requests) &&
    Array.isArray(value.incidents) &&
    Array.isArray(value.auditLogs) &&
    Array.isArray(value.importedDatasets) &&
    Array.isArray(value.triggeredScenarios) &&
    typeof value.createdAt === 'string' &&
    isRecord(sequences) &&
    ['request', 'incident', 'audit', 'dataset', 'scenario'].every((key) => typeof sequences[key] === 'number')
  );
}

function freshSlice(previous: unknown): PersistedSlice {
  const record = isRecord(previous) ? previous : {};
  return {
    preferences: parsePreferences(record.preferences),
    session: parseSession(record.session),
    data: createBaselineData(Date.now()),
  };
}

/* ------------------------------------------------------------------------- */
/* Storage that never throws (quota exceeded / storage disabled)             */
/* ------------------------------------------------------------------------- */

let reportStorageFailure: (() => void) | null = null;

const memoryFallback = new Map<string, string>();

const safeStorage: StateStorage = {
  getItem: (name) => {
    try {
      return window.localStorage.getItem(name);
    } catch {
      return memoryFallback.get(name) ?? null;
    }
  },
  setItem: (name, value) => {
    try {
      window.localStorage.setItem(name, value);
    } catch {
      memoryFallback.set(name, value);
      reportStorageFailure?.();
    }
  },
  removeItem: (name) => {
    try {
      window.localStorage.removeItem(name);
    } catch {
      memoryFallback.delete(name);
    }
  },
};

/* ------------------------------------------------------------------------- */
/* Store                                                                     */
/* ------------------------------------------------------------------------- */

export const useDemoStore = create<DemoStore>()(
  persist(
    (set) => ({
      preferences: DEFAULT_PREFERENCES,
      session: null,
      data: createBaselineData(Date.now()),
      storageWarning: false,
      setTheme: (theme) => set((state) => ({ preferences: { ...state.preferences, theme } })),
      setLanguage: (language) => set((state) => ({ preferences: { ...state.preferences, language } })),
      signIn: (userId) => set({ session: { userId, startedAt: new Date().toISOString() } }),
      signOut: () => set({ session: null }),
      commitData: (recipe) => set((state) => ({ data: recipe(state.data) })),
      resetData: () => set({ data: createBaselineData(Date.now()) }),
    }),
    {
      name: STORE_PERSIST_NAME,
      version: STORE_SCHEMA_VERSION,
      storage: createJSONStorage(() => safeStorage),
      partialize: (state): PersistedSlice => ({
        preferences: state.preferences,
        session: state.session,
        data: state.data,
      }),
      migrate: (persistedState, version): PersistedSlice => {
        // No older schema exists yet: any other version is reset safely,
        // keeping the user's theme and language.
        if (version === STORE_SCHEMA_VERSION && isRecord(persistedState) && looksLikeData(persistedState.data)) {
          return {
            preferences: parsePreferences(persistedState.preferences),
            session: parseSession(persistedState.session),
            data: persistedState.data,
          };
        }
        return freshSlice(persistedState);
      },
      merge: (persistedState, currentState) => {
        if (!isRecord(persistedState)) return currentState;
        const slice = looksLikeData(persistedState.data)
          ? {
              preferences: parsePreferences(persistedState.preferences),
              session: parseSession(persistedState.session),
              data: persistedState.data,
            }
          : freshSlice(persistedState);
        return { ...currentState, ...slice };
      },
    },
  ),
);

reportStorageFailure = () => {
  if (!useDemoStore.getState().storageWarning) {
    useDemoStore.setState({ storageWarning: true });
  }
};

/* Keep several open tabs in sync (Client in one tab, Supervisor in another). */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORE_PERSIST_NAME) {
      void useDemoStore.persist.rehydrate();
    }
  });
}

/* ------------------------------------------------------------------------- */
/* Selectors                                                                 */
/* ------------------------------------------------------------------------- */

export const selectPreferences = (state: DemoStore): UiPreferences => state.preferences;
export const selectLanguage = (state: DemoStore): Language => state.preferences.language;
export const selectTheme = (state: DemoStore): ThemeMode => state.preferences.theme;
export const selectSession = (state: DemoStore): DemoSession | null => state.session;
