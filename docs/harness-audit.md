# Sorolla 0.2.20 harness audit

A designer can open a blank project, write a brief or import a design, connect a CLI from **Settings → Models**, and hand selected frames to a coding agent without leaving the project. Publication is a separate decision after reviewing the diff. The two remaining handoffs during setup are account approval and interactive setup in Terminal for three tools.

### Screens from the local test build

| Workflow | Example with fixture data |
| --- | --- |
| Getting started | [First launch](images/start.png) · [Chat prompts](images/empty-chat.png) · [Second account](images/connect-add-account.png) · [Limits](images/ai-limits.png) |
| Queue | [Queue a follow-up](images/queue-regular.png) · [Steer](images/queue-live.png) · [Paused](images/waiting-messages.png) · [Editing](images/editing-messages.png) · [Recovered](images/recovered-messages.png) |
| Coding | [Two repositories](images/coding-multi-start.png) · [Agent screenshots](images/coding-agent-gallery.png) · [GitHub draft](images/coding-pr.png) · [GitLab draft](images/coding-gitlab.png) |

## Comparison

This compares documented product behavior with the Sorolla code and fixture checks. It is not a timing benchmark or a live test of the other products.

| Task | T3 Code | Orca | Sorolla |
| --- | --- | --- | --- |
| Connect a second account | [Codex setup](https://t3.codes/docs/providers-codex) can install the CLI and pair separate accounts with shared configuration. | [Settings](https://orca.dev/docs/settings) manages accounts and service connections. [Usage tracking](https://orca.dev/docs/agents/usage-tracking) can switch eligible Codex sessions between saved accounts. | Settings installs six CLIs on Apple silicon. After the first connection, **Add account** starts a separate sign-in. Switch accounts under the provider name using the reported identity or profile label. |
| Change a waiting request | The [composer](https://t3.codes/docs/composer) offers edit, remove, immediate send and a paused queue after interruption. | [Native chat](https://orca.dev/docs/agents/native-chat) supports drag ordering, steering and combining compatible queued messages. It can restore paused queues with their options. | Queue in design, system and coding chats. Edit, reorder, pause or clear waiting messages. Steer supported design replies or explicitly interrupt. Coding turns run sequentially. On restart, recover text for manual review. |
| Read limits | [Usage](https://t3.codes/docs/usage) includes historical views with provider access. | [Usage tracking](https://orca.dev/docs/agents/usage-tracking) includes warnings at 80% used and reset timing. | The sidebar shows the first two connected providers in the chosen order. Details show separate windows for the active account. No historical rollup or automatic failover. |
| Take a design to code review | [Source control](https://t3.codes/docs/source-control) covers multiple hosts, issues, CI and merging. | [Hosted reviews](https://orca.dev/docs/review/github) connects worktrees to reviews, comments, checks and issues. | Review the local patch and create a draft with [gh](https://cli.github.com/manual/gh_pr_create) or [glab](https://docs.gitlab.com/cli/mr/create/). Continue in the browser for hosted review, CI and merge. GitHub.com and GitLab.com only. |

## What changed

Previously four integrations had a managed installer and the account picker covered Codex and Claude. Antigravity and Vibe now join the install flow. The same account controls appear on every CLI row. See [setup and billing](../PROVIDERS.md) for user instructions. The version pins live in [tools.ts](../desktop/tools.ts). Vibe's Python packages have a [platform lock](../desktop/vibe-requirements.json) and a [regeneration script](../scripts/lock-vibe.mjs).

| CLI | Managed Mac arm64 version | Sign-in from Settings | Named account boundary | Limits |
| --- | --- | --- | --- | --- |
| Codex | 0.179.0 | Browser | CODEX_HOME | When reported |
| Claude Code | 2.1.355 | Browser | CLAUDE_CONFIG_DIR | When reported |
| Antigravity (Gemini) | 1.6.4 | Terminal and Google approval | Private HOME and file token store | When reported |
| GitHub Copilot | 1.0.129 | [Browser flow](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) | Private HOME and COPILOT_HOME | Unavailable |
| OpenCode | 1.18.35 | Terminal | Private HOME and XDG_DATA_HOME | Unavailable |
| Mistral Vibe | 3.2.9 | Terminal | Private HOME, VIBE_HOME and file token store | Unavailable |

Named profiles use separate folders. The CLI controls credential storage. Recheck Antigravity’s AGY_CLI_FORCE_FILE_TOKEN_STORAGE and Vibe’s keyring and token-store settings on each upgrade. They depend on CLI implementation details. Vibe on Intel Macs uses the manual installer because the pinned environment lacks a compatible binary wheel. API key routes are separate and have one key per route. A CLI login does not guarantee model entitlement or available credits.

In 0.2.20, [design chat](../tests/queue-order.test.mjs) can queue files per message. Claude Code and GitHub Copilot accept live text when their input channel is open. Sorolla runs Codex through isolated exec turns, so an immediate replacement stops the active turn. [System chat](../tests/system-queue.test.mjs) continues with the latest files when its editor is open. [Coding chat](../tests/coding-queue.test.mjs) runs follow-ups sequentially in the original worktrees, including while another chat is open.

Each chat can hold 24 waiting messages. Only the text is recoverable as a new request. Attachments, account approvals and selection context must be checked again. The Limits panel now supports drag, keyboard-accessible move buttons, reset and a saved order that survives disconnection. Sorting never authorizes switching providers or spending API credit.

The coding flow extends the GitHub handoff to GitLab namespaces and subgroups. A session sends the selected frames to one Codex, Claude Code or Antigravity agent. Each of up to four Git repositories gets a separate worktree, patch and draft review. The first push ends agent edits for the group. The launch screen checks readiness and shows the branch and account context. A Git host login is independent of the model account. After a successful push, a saved session can link back to its branch and confirmed request. Live controls and in-progress publication attempts belong to the running app.

The first successful turn can name a design chat, design system chat or coding session. The coding agent can supply editable pull request or merge request text during the same run. A separate [comparison view](images/coding-compare.png) pairs a selected design with captures from an iOS simulator, Android emulator or local web server. The packaged build exercises a real loopback server. Device, agent and publication tests use fixtures. A live login or draft publication still needs a disposable project and an authenticated host CLI.

## Failure and recovery checks

| Situation | Expected result and recovery | Coverage |
| --- | --- | --- |
| Missing, outdated or interrupted install | Offer setup, verify integrity before extraction and discard staging on failure. Check connectivity and free space, then retry. | [Installer tests](../tests/tools.test.mjs), [connection UI](../scripts/check-connect.mjs) |
| Sign-in canceled, expired, wrong mode or corrupt profile | Show account status. Reconnect or select a valid profile. A missing named home cannot silently fall back to the Mac sign-in. | [Login](../tests/login.test.mjs), [profiles](../tests/account-profiles.test.mjs), [provider contracts](../tests/providers.test.mjs) |
| Missing quota, stale refresh or reset | Keep reported windows separate. Flag a failed refresh. No invented token counts. Changing accounts invalidates old results. | [UI checks](../tests/library-updates.test.mjs), [workspace checks](../scripts/check-workspaces.mjs) |
| Busy chat, edit, stop, rejected turn or uncertain delivery | Preserve the waiting text and draft. Review the pause reason and previous response before retrying uncertain input. Stop cannot undo a provider charge. | [Queue order](../tests/queue-order.test.mjs), [comments](../scripts/check-notes.mjs), [workers](../tests/subagents.test.mjs) |
| Account, model, target or worker changes while waiting | Pause affected work. Restore the original context or submit a fresh request. Approved Codex images keep their selected profile through save and dispatch. | [Queue tests](../tests/queue-order.test.mjs), [image checks](../tests/library-updates.test.mjs) |
| Restart with work outstanding | Recover waiting text for manual restoration. Keep pins without resending. Check an existing remote job before creating another. | [Recovery](../tests/queue-order.test.mjs), [media queue](../tests/media-queue.test.mjs) |
| Repeated repository, invalid second folder or partial setup failure | Reject duplicate checkouts. Roll back new branches and worktrees created during failed setup. | [Launch UI](../tests/coding-setup.test.mjs), [Git fixtures](../tests/implementation.test.mjs) |
| Agent omitted screenshots or a device disconnected | Ask the agent to run a preview, or start a local build, refresh the device list and capture it. | [Preview tests](../tests/implementation-preview.test.mjs), [Packaged capture](../scripts/check-packaged-coding.mjs) |
| Unborn branch, mismatched origins, new commits or changed staged content | Resolve the Git state and review again. The local worktree remains available. | [Implementation tests](../tests/implementation.test.mjs) |
| Missing host CLI, push failure or lost draft response | Finish on the host if needed. If the branch was pushed, retry draft creation after checking for an existing request. The draft retry skips pushing. | [Git fixtures](../tests/implementation.test.mjs), [coding UI](../tests/studio-polish.test.mjs) |

## Release decision

The local build is suitable for testing on Apple silicon. The [preview launcher](../scripts/preview.command) opens a separate library, so testing can run alongside an older version.

| Local checks on arm64 | Result |
| --- | --- |
| TypeScript and Node tests | Passed, 213 tests |
| Studio, coding and design system UI | 86 passed |
| Figma, SVG, image and archive imports | 17 passed |
| Offline native and renderer tests | 44 passed |
| Recovery, media and navigation | 28 passed |
| Packaged application | Signature, mounted DMG, SHA-256, first launch, relaunch, editing, migration, native .fig import, two worktrees, ordered coding messages, draft preservation, component examples, phone viewport capture and separate preview library passed |

All six pinned tools were downloaded, checked and launched with a version probe in disposable directories on an arm64 Mac. Login, quota, provider turns and host publication used controlled fixtures. The online version checks do not validate entitlement, OAuth completion or remote writes.

Before distributing to testers outside the local machine, run the [preview workflow](preview.md) and record results for these remaining checks.

1. On a clean Mac, install the signed, notarized DMG and open it through Gatekeeper. Also upgrade a copy of an existing library and verify recovery, titles, limits order and the sample folder.
2. With two approved test identities per CLI, switch A → B → A and confirm the provider identity, model list, available limits, and attribution of a minimal authorized request. Repeat after relaunch and after disconnecting one profile. Check canceled logins and expired consent.
3. In disposable GitHub and GitLab projects, verify the reviewed commit, correct base, private repository access and draft state. Test an unavailable host CLI, denied push and a lost creation response. Confirm there is only one draft and the branch link survives restart.
4. If distributing updates or collecting feedback, test an actual signed upgrade on the intended channel and check opt-in reporting with a test endpoint. Confirm reports are disabled by default.
