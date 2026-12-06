---
name: bug-investigate
description: Reproduce, locate and fix one reported bug with the smallest safe change.
disable-model-invocation: true
---

# /bug-investigate — $ARGUMENTS

1. Restate the bug: role, page (hash route), theme, language, viewport, steps, expected vs actual.
2. Reproduce it in the running app (`npm run dev`) and capture console errors. If it cannot be reproduced, say so and list what you tried before changing code.
3. Use `repo-explorer` to trace the path: component → hook (`useDataQuery`) → `getDataService()` → adapter method → store.
4. Name the root cause with file and line. Distinguish UI bugs from data or store bugs.
5. Fix with the smallest change at the root cause. Do not refactor nearby code or work around the bug with hardcoded data.
6. Re-run the reproduction steps, then check one neighbouring flow that shares the changed code.
7. If the fix changed visible UI, update `UI_SNAPSHOT.md`. Run `npm run typecheck && npm run build` once.
8. Report cause, fix, and how it was verified.
