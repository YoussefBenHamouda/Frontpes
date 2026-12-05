// Vite client types come from tsconfig "types": ["vite/client"].

interface ImportMetaEnv {
  /** "mock" (default) or "api" to use the FastAPI adapter stub. */
  readonly VITE_DATA_SOURCE?: 'mock' | 'api';
  /** Base URL of the future FastAPI backend. */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Side-effect font import (CSS only, no exports). */
declare module '@fontsource-variable/inter';
