# Contributing to Sorolla

Bug reports, documentation fixes, tests and code changes are welcome. For a large change, open an issue first so the maintainer can discuss the scope with you. For security reports, use the [private reporting process](SECURITY.md).

## Work locally

[Fork Sorolla](https://github.com/yusef320/sorolla/fork) and clone your fork. Follow the [build requirements](README.md#build-from-source). Install Google Chrome in Applications for browser tests.

```sh
git clone https://github.com/YOUR-USERNAME/sorolla.git
cd sorolla
git remote add upstream https://github.com/yusef320/sorolla.git
git switch -c fix/describe-the-change
npm run setup
npm run dev
```

Use synthetic files and fixture responses. Development uses a separate library but can see your existing CLI accounts.

## Open a pull request

1. Add a regression test that fails before your fix and passes after it. Use a minimal fixture that tests the behavior.
2. Run `npm run test:pr` and any relevant [feature tests](#verification-levels). For a fast loop, run an individual suite such as `node --test tests/chat-edits.test.mjs`.
3. Review `git diff --staged`. Keep credentials, personal designs, generated builds and private transcripts out of commits.
4. Commit, run `git push -u origin HEAD` and [open a pull request](https://github.com/yusef320/sorolla/compare) against `main`. Describe the behavior, include your test results and add screenshots for visual changes.

The maintainer reviews and merges pull requests. By submitting a contribution, you confirm that you can contribute it under the [Apache License 2.0](LICENSE). Keep third-party licenses and the [brand policy](BRAND.md) in mind when proposing new assets.

## Where changes belong

The [architecture guide](docs/architecture.md) maps the editor, native helpers and Git worktrees to their source files.

- **Document state** lives in `src/model.ts` and `src/store.ts`. Preserve existing libraries. Use immutable changes through the store. Keep undoable document edits separate from account or folder settings.
- **Chat turns** start in `src/dispatch.ts`. Snapshot the folder, conversation, active design and explicit targets before any asynchronous work. Context retrieval in `src/folder-context.ts` is read-only. Validate model replies in `src/assistant.ts`. Keep the commit and undo rules together in `src/chat-edits.ts`. Only write into the original folder. Reject an entire batch if one frame is stale.
- **Provider adapters** and filesystem access live under `desktop/`. Extend the narrow preload boundary with a typed method when needed. Validate inputs in the main process. Do not expose shell, raw Electron or unrestricted filesystem access to the renderer or imported frames. Keep subscription and API routing explicit. Never log credentials, prompts, imported files or private reasoning.
- **Editor interactions** belong beside the feature in `src/`. Keep keyboard shortcuts out of text fields and dialogs. Support narrow and full-screen layouts, both themes, keyboard focus and reduced motion. Show real provider events and measured progress only.
- **Exports** should work offline and avoid modifying imported sources. Use representative synthetic files with edge cases for path resolution, unsupported content, missing assets and interrupted operations.

## Verification levels

| Command | Scope |
| --- | --- |
| `npm run check` | TypeScript without opening a window |
| `npm test` | Explicit Node-only subset, serial execution, synthetic providers |
| `npm run test:headless` | Run Node and offline headless Chrome tests on a shared desktop without launching Electron. |
| `npm run test:pr` | TypeScript, formatting, default tests, About, coding setup and Figma imports in Chrome, then native build |
| `npm run test:studio` | Real renderer in Chrome with offline provider fixtures for chat, limits, design systems and publication |
| `npm run verify:preview` | Run local release checks, build a DMG and verify the packaged application with disposable profiles |
| `npm run verify:tools` | Optional network downloads into disposable folders followed by CLI version checks |
| `npm run test:recovery` | After building, exercise queue retries, media approval, restart and navigation with disposable profiles |
| `npm run test:offline` | Native film, motion renderer, design files, revisions and portable systems with temporary profiles |
| `npm run verify:background` | After packaging, exercise the UI, responsive layouts and hidden packaged app with synthetic data |
| `npm run test:desktop` | All test files including visible Electron windows and native fullscreen |
| `npm run package` | Compile, collect third-party notices and sign a local build in a versioned directory |
| `npm run verify-app` | Validate the actual bundle and exercise the desktop UI with a temporary profile |

For renderer tests, use `withStudio` from [studio-regression.mjs](scripts/studio-regression.mjs). Each test gets a fresh headless browser and offline library. Use `saved()` after the expected UI change to wait for autosave. For tests that need real disk persistence, [layer-gestures.test.mjs](tests/layer-gestures.test.mjs) connects the renderer to the library worker in a temporary directory.

Keep the default suite free of any Electron launch, system input, real credential lookup or network provider request. Put new Node-only files on the allowlist in `scripts/test.mjs` after reviewing their setup. New test files automatically enter the full suite. Reserve desktop runs for an available display. The interactive capture scripts listed in the [user guide](GUIDE.md#data-and-verification) also open windows. The background suite writes to `screenshots/<version digits>/`. Copy only selected fixture captures to `docs/images/` after reviewing them for private information.

Use the project's Prettier configuration for changes. Include focused coverage for failure, cancellation, stale replies and migration where relevant. Report which commands actually ran and what remains unverified. Review dependency and notice changes before packaging a release.
