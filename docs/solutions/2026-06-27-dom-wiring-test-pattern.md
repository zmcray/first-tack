---
date: 2026-06-27
type: testing
issue: MCR-194
module: src/lessons/
tags: [react, jsdom, localStorage, vitest]
---

# DOM wiring tests with local storage

Use per-file jsdom only for the React wiring that cannot be proven by pure reducers. Keep the default suite in node, and mark DOM tests with `// @vitest-environment jsdom`.

In this environment, `window.localStorage` is not guaranteed to exist. Install a small `Storage` fake on `window.localStorage` inside the test before rendering the component; that still exercises the production browser-storage boundary while avoiding global test setup.

For lesson wiring, the high-value assertion is not a snapshot. Mount the real `LessonView`, click through the table of contents and checkpoint controls, then inspect the persisted progress envelope. That covers the component-to-reducer-to-storage path that pure tests cannot see.
