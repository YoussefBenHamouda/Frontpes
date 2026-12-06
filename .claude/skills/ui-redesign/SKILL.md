---
name: ui-redesign
description: Redesign or polish one existing screen or component of STEG EnergyMind without changing its data flow.
disable-model-invocation: true
---

# /ui-redesign — $ARGUMENTS

Target: the screen or component named in the arguments. If none is given, ask which one.

1. Read the target's section of `UI_SNAPSHOT.md` and the target file. Use the `repo-explorer` subagent if you need to find shared primitives or callers.
2. Write a short plan: files to change (at most 5), what changes visually, and what stays (data calls, props, routes, store usage).
3. Implement with existing tokens and primitives. If a new token is needed, add it to `src/index.css` for both Light and Dark first, then use it.
4. Add or update EN and FR keys together for any new text.
5. Check the screen in Light and Dark, EN and FR, at desktop width and at 390px.
6. Update the screen's section of `UI_SNAPSHOT.md`.
7. Run `npm run typecheck && npm run build` once and fix errors.
8. Report what changed, what was checked, and anything left for later.
