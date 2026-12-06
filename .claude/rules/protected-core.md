---
paths:
  - "src/services/**"
  - "src/store/**"
  - "src/main.tsx"
  - "src/App.tsx"
  - "src/app/navigation.ts"
  - "src/lib/router.ts"
  - "src/types/index.ts"
  - "src/components/shell/LoginScreen.tsx"
  - "src/components/shell/RoleSwitcher.tsx"
---

# Protected core

- `src/services/dataService.ts` is the only data boundary. Components call `getDataService()`; only `src/main.tsx` imports `mockAdapter.ts` or `futureApiAdapter.ts`.
- Any method added to `IDataService` must be implemented in both adapters. In `futureApiAdapter.ts` it stays an explicit "not implemented" failure; never invent endpoints, payloads or schemas there.
- Never replace adapter logic with hardcoded values inside components, and never move mock data into `.tsx` files.
- `useDemoStore.ts`: changing the persisted shape means bumping `STORE_SCHEMA_VERSION` and handling migration. "Reset Demo Data" restores baseline data and clears imported CSVs and scenarios, but keeps theme and language.
- Keep the Client → Supervisor loop intact: a client request reaches the supervisor queue, a supervisor decision updates the client view and writes an audit log entry. `house_01` in Ariana anchors that loop.
- Routing: sections come from `CLIENT_SECTIONS` / `SUPERVISOR_SECTIONS` / `ADMIN_SECTIONS` and `isSectionAllowed` in `navigation.ts`; hash parsing stays in `router.ts`. Do not add a router library.
- The demo sign-in has three fixed accounts and no credentials. Do not add real auth, passwords or tokens.
- Prefer extending types in `src/types/index.ts` over loosening them; no `any`, no non-null `!` to silence `noUncheckedIndexedAccess`.
