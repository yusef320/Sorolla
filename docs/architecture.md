# Sorolla architecture

[Install Sorolla](../README.md#install-on-macos) · [Contributing](../CONTRIBUTING.md)

Electron runs the desktop process and the React editor in separate processes. The renderer calls typed operations on `window.studio` through the preload bridge. The desktop process handles files, account access, native tools and the window lifecycle.

| Area | Start here | Responsibility |
| --- | --- | --- |
| Desktop | [main.ts](../desktop/main.ts), [preload.ts](../desktop/preload.ts) | Window, app data, native dialogs, IPC and cancellation |
| Studio | [index.tsx](../src/index.tsx), [model.ts](../src/model.ts), [store.ts](../src/store.ts) | Layout, persisted types, migrations, selection, undo and save |
| Library storage | [library-client.ts](../desktop/library-client.ts), [library-worker.ts](../desktop/library-worker.ts), [library.ts](../desktop/library.ts) | Ordered saves, recovery, media loading and project copies |
| Projects | [library-actions.ts](../src/library-actions.ts), [examples.ts](../src/examples.ts) | Workspace boundaries, folder switching and optional samples |
| Canvas | [Canvas.tsx](../src/Canvas.tsx), [html.ts](../src/html.ts), [guides.ts](../src/guides.ts) | Sandboxed frames, HTML cleanup, direct editing and alignment |
| Design files | [templates.ts](../src/templates.ts), [archive.ts](../src/archive.ts), [DesignFiles.tsx](../src/DesignFiles.tsx) | Formats, ZIP import and editable page source |
| Visual imports | [fig-kiwi.ts](../src/fig-kiwi.ts), [figma-import.ts](../src/figma-import.ts), [figma-layers.ts](../src/figma-layers.ts), [visual-import.ts](../src/visual-import.ts) | Decode local Figma data, convert frame trees, sanitize SVG and import image layers |
| Design systems | [System.tsx](../src/System.tsx), [system-files.ts](../src/system-files.ts), [system-assistant.ts](../src/system-assistant.ts), [system-pack.ts](../src/system-pack.ts) | Chat workspace, system files, model replies, Claude import and export |
| Starting work | [NewDesign.tsx](../src/NewDesign.tsx), [paintings.ts](../src/paintings.ts), [ChatSuggestions.tsx](../src/ChatSuggestions.tsx), [session-title.ts](../src/session-title.ts) | Full-screen start, side chat suggestions, painted loading states and first-turn chat titles |
| Conversations | [dispatch.ts](../src/dispatch.ts), [folder-context.ts](../src/folder-context.ts), [comment-queue.ts](../src/comment-queue.ts), [CommentQueue.tsx](../src/CommentQueue.tsx) | Order messages and comments, guard their destination and recover drafts |
| Chat search | [chat-tools.ts](../src/chat-tools.ts), [related-chats.ts](../src/related-chats.ts), [chat-search.ts](../desktop/chat-search.ts), [agent-mcp.ts](../desktop/agent-mcp.ts) | Handle model requests for excerpts from other conversations in the same folder over JSON or a temporary read-only MCP tool |
| Model edits | [assistant.ts](../src/assistant.ts), [chat-edits.ts](../src/chat-edits.ts), [design-revision.ts](../src/design-revision.ts) | Validate replies and apply current changes to the originating design |
| Coding chats | [CodingSetup.tsx](../src/CodingSetup.tsx), [Implementation.tsx](../src/Implementation.tsx), [worktree.ts](../desktop/worktree.ts), [agent-review.ts](../desktop/agent-review.ts), [ReviewPanel.tsx](../src/ReviewPanel.tsx), [ReviewPreview.tsx](../src/ReviewPreview.tsx), [WorktreeDiff.tsx](../src/WorktreeDiff.tsx) | Select frames, coordinate sibling worktrees in one conversation, share previews and publish each staged patch independently |
| Publication | [git-host.ts](../src/git-host.ts), [draft-request.ts](../desktop/draft-request.ts) | Validate GitHub and GitLab destinations, create and find hosted draft requests |
| Accounts | [tools.ts](../desktop/tools.ts), [login.ts](../desktop/login.ts), [account-profiles.ts](../desktop/account-profiles.ts), [provider-status.ts](../src/provider-status.ts) | Managed downloads, sign-in, per-request profiles and cached status |
| Connections | [providers.ts](../desktop/providers.ts), [direct-api.ts](../desktop/direct-api.ts), [mcp.ts](../desktop/mcp.ts) | CLI accounts, explicit API requests and tools |
| Video | [MediaPanel.tsx](../src/MediaPanel.tsx), [StudioTimeline.tsx](../src/StudioTimeline.tsx), [MediaTimeline.tsx](../src/MediaTimeline.tsx) | Player, controls, time selection, filmstrip and waveform |
| Export | [export.ts](../desktop/export.ts), [video-export.ts](../desktop/video-export.ts), [ExportVideo.swift](../scripts/ExportVideo.swift) | Write portable files and render edited media |
| Packaging | [build.mjs](../scripts/build.mjs), [package.mjs](../scripts/package.mjs), [notices.mjs](../scripts/notices.mjs) | Bundle source, compile helpers, generate icons and collect notices |

## Follow an edit

1. The library contains projects. Each project contains folders, named `Workspace` in persisted data. A folder holds designs, chats, assets and media. A design owns its frames. Several chats can point to the same design.
2. A canvas change goes through `edit()` in the store. A chat request captures its folder, design, conversation and any explicit targets. On return, Sorolla checks that the targeted content still matches. `editFolder()` directs a valid change to its original folder even if you have switched views.
3. Video edits use [film-plan.ts](../src/film-plan.ts) and [film-session.ts](../src/film-session.ts). A cut or recolor renders a new take, preserves the source and adjusts the timing of surviving notes and layers. [check-film.mjs](../scripts/check-film.mjs) demonstrates the full round trip, including decoding exported frames, undo and reopen.
4. The store schedules a save through the bridge. A dedicated worker validates and atomically replaces the library, keeps the previous JSON file as a backup and writes any linked project copies. Reads share the same queue so opening a folder waits for pending saves.
