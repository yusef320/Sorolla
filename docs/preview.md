# Sorolla preview setup

Open **Help → Updates & feedback** or the same section in Settings. Use a signed release with an update URL and public Sentry DSN to test both services. A build with no configuration stays offline and shows the support email.

## Try a build alongside your regular app

After packaging, double-click [preview.command](../scripts/preview.command) in Finder or use `npm run preview`. The launcher starts this checkout’s packaged version with a separate library at `~/Library/Application Support/Sorolla Preview/`. Quit the preview from its app menu before closing the Terminal window. Opening the app directly uses your regular library.

The preview keeps its own designs, Settings, managed tools and named profiles across launches. Your Mac CLI sign-ins, shell environment and any Git projects you choose remain available. Use a test account and a disposable project for publishing checks.

## Local release checks

Use [Node 26 and the macOS SDK](../README.md#install-on-macos), Chrome in Applications and the [dmgbuild environment](macos.md). Run `npm run setup` on a fresh checkout. Then use `npm run verify:preview` from the repository root.

This runs TypeScript, Node tests, the browser suite for the studio, local Figma and image imports, native offline checks and local packaging. It verifies the mounted DMG, checks queue recovery and navigation with temporary data, runs the background checks, then opens the packaged app with disposable application data to check launch, editing, migration, relaunch and native Figma import through the desktop bridge. The packaged app loads the design system gallery, decodes the bundled artwork and switches the sample layout. The coding check uses two disposable Git repositories and a fixture agent. It queues two follow-ups during the first turn and checks their order and the unsent draft. A real loopback server verifies the phone screenshot dimensions and page color through Electron. The recovery and launch checks can display windows. Allow disk space for the staged app and temporary copies. The command stops at the first failing suite. A DMG may already exist when a later check fails.

Find the app, local DMG and its SHA-256 file in `release/<version>/`. This image is ad hoc signed for local testing. No deployment, account login or real Git publication occurs.

For a separate online installer check, run `npm run verify:tools` or choose one provider, for example `npm run verify:tools -- Gemini`. This downloads the pinned releases into temporary folders, checks version output and removes the copies. See the [harness audit](harness-audit.md#release-decision) for the live account, host and distribution checklist.

## Optional integrations

A local build works without a telemetry token, update server or reporting service. Use your own services for a fork. The fields in `preview.example.json` are public settings that ship inside the app. Keep the example blank. Use an ignored `preview.local.json` for local tests. Never embed personal tokens, signing keys or private credentials.

## Reporting and privacy

Automatic reporting defaults to off. When enabled it sends a fixed error category, timestamp, release, channel, Darwin version and CPU architecture via [Sentry envelopes](https://develop.sentry.dev/sdk/foundations/envelopes/). The server receives a network request including the source IP. No automatic chat text, file paths, screenshots, stack traces, raw exceptions, replay or memory dumps. One event per category per minute, at most 25 per launch. Delivery is best effort. A main-process uncaught exception leaves a small marker for the next launch of that build. Hard exits of the entire app may go unreported.

Feedback is separate. Only the message, optional reply email and explicitly selected system details are included with the feedback event. A failed send stays in the open form for manual retry. Sending never creates a local feedback file. The main process permits one pending submission and three attempts per rolling minute. It keeps only timestamps in memory and pauses reporting when Sentry responds with HTTP 429.
