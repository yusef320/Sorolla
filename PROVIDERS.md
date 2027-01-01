# Connecting Sorolla

Open the [local app](GUIDE.md#run-on-this-mac) and choose **Settings → Models** with the gear in the sidebar or **⌘,**. The examples, editor, preview and local Motion renderer work offline.

Choose **Install & sign in** for a missing tool, **Update & sign in** for an incompatible one, or **Connect** for an existing install. On Apple silicon, Sorolla can set up all six tools in its own Application Support folder. Each installer checks the downloaded package against a pinned digest. Vibe also sets up a private Python runtime and verifies its dependency list. Allow extra time and disk space on the first install. Sorolla leaves existing executables in place. If no managed build is available, follow the linked installer and come back to **Connect**.

Approve Claude, Codex or [Copilot](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) in your browser. For [Antigravity](https://antigravity.google/docs/getting-started/?app=antigravity&tab=cli), OpenCode or [Mistral Vibe](https://docs.mistral.ai/vibe/code/cli/), follow the prompts in Terminal, return to Sorolla and choose **Check again** if needed. If you cancel a login you can return to the same account and try again.

**Disconnect** stops Sorolla from using an account until you connect again. It does not sign you out of the provider’s own tool, so Claude Code and Codex keep working elsewhere.

**Refresh** checks again. Each chat can use a different provider and model. The CLI account must be yours and eligible for the selected model. A successful account check establishes the sign-in method, but cannot guarantee access, remaining quota, or zero cost.

| Choice         | Sign-in and verification                                                                                                                                                                                                                                | What pays for a turn                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Claude         | Choose **Connect** and approve the sign-in with your Claude account. Uses [Claude Code](https://code.claude.com/docs/en/cli-reference) 2.1.286 or newer.                                                                                                | Claude Code account allowance. Sorolla accepts a first-party `claude.ai` login.                                             |
| Codex          | Choose **Connect** and approve the sign-in with your ChatGPT account. Uses the [Codex CLI](https://developers.openai.com/codex/cli/) 0.179.0 or newer.                                                                                                  | Your ChatGPT account's Codex allowance.                                                                                     |
| Gemini | Connect with a Google account in Antigravity CLI 1.5.28 or newer. Use `agy login --status` to check a manual installation. | Google OAuth account allowance. Sorolla requests `useG1Credits: false` for the session. |
| Gemini API     | Select **Gemini API** explicitly. Add a [Google AI Studio key](https://ai.google.dev/gemini-api/docs/api-key) in Provider settings, or launch Sorolla with `GEMINI_API_KEY` set. Remove the saved key and unset the environment variable to disconnect. | Separate Google API quota and potential metered charges. Key presence is checked locally. Only sending a turn validates it. |
| OpenAI API     | Save an API key in **Models → API providers** or set `OPENAI_API_KEY` for the application. Uses the Responses API.                                                                                                                                      | Separate OpenAI API billing.                                                                                                |
| Anthropic API  | Save an API key or set `ANTHROPIC_API_KEY`. Uses the Messages API.                                                                                                                                                                                      | Separate Anthropic API billing.                                                                                             |
| GitHub Copilot | Choose **Connect**. Uses the [Copilot CLI](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference). Sorolla requires a compatible SDK protocol.                                                                       | GitHub AI credits and possible additional charges.                                                                          |
| OpenCode       | Choose **Connect**. Uses [OpenCode CLI](https://opencode.ai/docs/cli/) 1.18.x. Select a supported, authenticated built-in provider and model.                                                                                                           | Your chosen account or key. The CLI may retry transient errors on that route.                                               |
| Mistral Vibe | Use the managed install on Apple silicon. For manual setup, install [Vibe](https://docs.mistral.ai/vibe/code/cli/) 3.2.9 with its `vibe-acp` companion, then choose **Connect**. | Your Mistral account allowance or API billing. |

**Mistral Vibe** supports CLI 3.2.x starting at 3.2.9. Sorolla uses the companion `vibe-acp` to list account models and reads aliases from `~/.vibe/config.toml`. Choose a model in the picker or use `/agent Vibe` for a subagent. For Mistral, sign in through Keychain or set `MISTRAL_API_KEY` in `~/.vibe/.env`. Custom providers can use HTTPS or a local HTTP server. If they require a key, give each a separate `api_key_env_var` in the provider configuration and set it in that file. Sorolla ignores credential commands, plugins and custom overrides of the built-in Mistral endpoint. Only a turn verifies access.

## Two accounts on one Mac

1. In **Settings → Models → Providers**, sign in to your first account. If the tool is already signed in on this Mac, choose **Refresh** to check it.
2. Select the provider to open its accounts, then choose [Add account](docs/images/connect-add-account.png). Sorolla starts a separate sign-in. Select your other account in the browser or Terminal, especially if your browser already has an active session.
3. The checked account is in use. Choose **Switch** beside another one to change it. The choice applies to future requests through that provider across the app. If you cancel the second sign-in, choose **Connect** to retry, or **Switch** beside the original account to go back.

With two or more Claude Code, Codex or Antigravity profiles, **Switch accounts at the usage limit** is on by default. When the provider rejects a chat request because its allowance is exhausted, Sorolla can send the same prompt, context and attachments to the next connected account with that provider and model. Each alternative gets one attempt. A successful retry makes that account active. Turn this off for a provider to keep separate work and personal accounts isolated.

Temporary throttling, sign-in errors and partial replies do not trigger account switching. Coding sessions, image generation, direct API keys and models requiring explicit credit approval keep their original account. Queued messages tied to an earlier account can pause for review.

Codex, Claude Code, Antigravity and GitHub Copilot can show an email or username from the CLI. When the tool provides no identity, including for OpenCode and Mistral Vibe, the list uses labels such as **Mac sign-in** and **Account 2**. Existing profile names remain available as fallback labels. Check the provider’s own sign-in prompt to confirm the account.

All six CLI providers support named profiles. Each gets its own configuration or home directory under Sorolla’s Accounts folder. The CLI controls how credentials are stored. Named Antigravity and Vibe profiles may use local credential files. Protect the Accounts folder and backups. Disconnecting preserves the profile and credentials. Direct API routes still use one key per route. See [account isolation and test coverage](docs/harness-audit.md).

## Usage and models

In **Limits**, drag a provider or use its up and down buttons. **Reset** restores the original order. The sidebar shows the tightest reported allowance for each of the first two connected providers in that order. Disconnecting preserves its position. The order only changes the display.

Open the gauge beside Settings for [AI limits](docs/images/ai-limits.png). The screenshot shows fixture data. [Models](docs/images/connections.png) shows the allowances, windows and reset dates exposed by the active account. Codex uses a read-only app-server probe, Claude uses the experimental usage interface when available in 2.1.312 or newer, and Antigravity uses the CLI usage report. These probes may contact the provider. Some accounts expose only percentages. Sorolla never adds unrelated plan windows together or converts them to guessed token counts. A missing value means the provider did not report it.

The implementations take cues from [T3 Code’s Codex usage adapter](https://github.com/pingdotgg/t3code/blob/4e9269a7c51d8bb482269abf6ed2a9c7eb95e054/apps/server/src/provider/codexUsageLimits.ts), [Claude usage adapter](https://github.com/pingdotgg/t3code/blob/4e9269a7c51d8bb482269abf6ed2a9c7eb95e054/apps/server/src/provider/claudeUsageLimits.ts), [Orca’s restricted Codex launch](https://github.com/stablyai/orca/blob/42a92e0f5deea92e029ac1cf82d3433ba178cdd3/src/main/codex-cli/codex-read-only-app-server-args.ts) and [Antigravity grouping](https://github.com/stablyai/orca/blob/main/src/main/antigravity/agy-quota-group.ts).

**Billing.** Sorolla never switches to another provider or key after an error. CLI requests omit inherited API keys, token overrides and Google Cloud credentials. Claude, Codex and Antigravity reject unknown or API-backed login modes before sending the prompt. Your plan's own overage, extra-usage, organizational billing or credit settings still apply. Review them at the provider before sending if you need a hard spending limit. Using the CLI option does not cap total account spend.

**Models.** The chat picker opens on the current model, connected favorites and recent choices. A running turn locks selection. Choosing another model in an existing conversation can increase token usage by invalidating cached context. Use search for the full catalog and star a configuration to save it. Sorolla asks Codex, Claude Code, Antigravity, GitHub Copilot, OpenCode and Vibe for their catalogs. Claude also offers pinned versions. Codex, Claude, Gemini and Vibe can show fallback suggestions when discovery is unavailable. Antigravity lists third-party models from `agy models` for explicit selection only. The optional weekly percentage comes from `agy usage --json`. These CLI metadata probes may contact Google and are cached for up to two minutes. Gemini API defaults to [Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) and accepts a default override through `SOROLLA_GEMINI_MODEL`.

Search for **Fable** or its spoken variant **Fibo** to see matching Claude options. Availability depends on your account and CLI version. [Claude Code may charge usage credits for Fable](https://code.claude.com/docs/en/model-config#fable-and-usage-credits). Sorolla requires a separate selection for each chat and excludes these options from defaults.

If the ChatGPT app bundled Codex and Terminal cannot find the command, use the same path Sorolla searches on this Mac.

```sh
CODEX="/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex"
"$CODEX" login status
# Only if signed out
"$CODEX" login
```

## Thinking effort, speed and activity

A saved favorite keeps its provider, model and options. A default applies to new chats and design briefs. Existing chats keep their settings. The implementation prompt in Export uses one explicit CLI turn independent of chat.

The default effort leaves the provider in control. Higher effort may use more time and tokens. Sorolla validates options in the main process before it sends design content. An unsupported choice returns an error. A rejected request is never retried automatically on a cheaper, faster or metered route.

| Route      | Available settings                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex      | Choose an explicit supported GPT-6 model for Low through Max and optional **Fast**. This passes `model_reasoning_effort` and, only on request, `service_tier="fast"` in the CLI turn. [Codex Fast](https://developers.openai.com/codex/speed/) can consume more allowance or credits. Your account determines eligibility. [Codex configuration](https://developers.openai.com/codex/config-reference/) maps Fast to priority service. |
| Claude     | Current models accept [Claude Code effort levels](https://code.claude.com/docs/en/model-config#adjust-effort-level) using `--effort`. [Claude Fast](https://code.claude.com/docs/en/fast-mode) requires separate usage credits even when plan allowance remains. Sorolla disables it for CLI turns.                                                                                                                                    |
| Gemini     | Pick the exact model and effort variant advertised by `agy models`, for example `gemini-4-neon-medium`. The [headless CLI](https://antigravity.google/docs/cli/headless/) receives this selection through `--model`.                                                                                                                                                                                                                   |
| Gemini API | [Supported thinking levels](https://ai.google.dev/gemini-api/docs/thinking) vary by model. The adapter sends the selected level as `generationConfig.thinkingConfig.thinkingLevel` on this separately metered route.                                                                                                                                                                                                                   |

A selected setting is a request. The provider may enforce account limits or organizational caps without reporting the final applied value. Sorolla does not enable add-on credits, change billing preferences, or activate additional agents. If your account has overage enabled, its existing rules still apply.

The activity display uses local request phases and [Codex App Server events](https://developers.openai.com/codex/app-server/), [Claude streaming output](https://code.claude.com/docs/en/agent-sdk/streaming-output), [Antigravity step events](https://antigravity.google/docs/cli/headless/) or Gemini API metadata. It shows a recognized model ID, token counts or a tool request only when reported. Provider tool restrictions remain in effect, so many turns show no tools. During generation, the chat shows the current slide, screen or page and any public title that has arrived. Positions for existing frames refer to the design when you sent the message. Codex design chats also show public progress notes. Models can optionally share reasoning summaries. Sorolla asks Claude Code for `--thinking-display summarized` and Codex for `model_reasoning_summary="auto"`. Raw reasoning is never requested, and some models share nothing. The summary is kept with the message on this Mac and is not sent back in later prompts. The activity payload omits raw tool IDs, arguments, commands, output, file paths and credentials. Input and output counts vary in scope by provider. For instance Claude input includes cache reads and creation, and Gemini API output counts candidate tokens. These counts are not a bill.

## Optional app-local Google CLI

Settings can install [Antigravity CLI](https://antigravity.google/docs/getting-started/?app=antigravity&tab=cli) automatically. If you manually placed a copy in the app-local bin folder, check that specific copy with the commands below.

```sh
AGY="$HOME/Library/Application Support/Sorolla/bin/agy"
"$AGY" --version
"$AGY" login --status
# Only if signed out
"$AGY" login
```

The Google adapter uses the supported [Antigravity headless interface](https://antigravity.google/docs/cli/headless/) under [Google's terms](https://antigravity.google/terms/).

## What the app runs

- The app searches absolute PATH entries, the app-local bin folder, `~/.local/bin`, Homebrew, common Node installation folders, and bundled ChatGPT/Codex locations. Set `SOROLLA_CLAUDE`, `SOROLLA_CODEX`, `SOROLLA_GEMINI`, `SOROLLA_COPILOT`, `SOROLLA_OPENCODE` or `SOROLLA_VIBE` to a trusted absolute executable path before starting Sorolla to override discovery. No login shell is invoked.
- Each CLI turn starts with a fresh status check and a new temporary working directory. Prompts are written to stdin. Sorolla passes design context, your chat instructions, the latest message and any attached feedback. Recent messages are included unless you choose **Latest message only**. Selecting an element or opening a slide does not automatically tell the provider where you are. [Design chat](#design-context-and-edits) and the [design system assistant](#design-system-assistant) can use the linked project. Review imported HTML and project files before sending a prompt because they can contain sensitive text. The provider may retain prompts, responses or CLI logs under its own policies.
- [Claude Code](https://code.claude.com/docs/en/legal-and-compliance) runs with safe and restricted modes, an empty tools list, strict MCP configuration, no slash commands and no session persistence. Codex runs an ephemeral read-only turn with user config, rules, shell tools, apps, hooks, plugins and web search disabled. For file-based sign-ins, it runs in a temporary profile with a symbolic link to the selected account’s sign-in file. The temporary profile is removed after the turn. Gemini requests strict permissions, a terminal sandbox and deny rules for files, commands, URLs and MCP tools. A global Google hooks file blocks this path because hooks can execute outside tool permissions. Use a clean CLI profile or a different provider in that case.
- CLI tools are trusted software. They retain their own authentication and may apply administrator policies, local extensions, logs or CLI updates independently. Sorolla never opens the provider's credential files. Each explicitly saved API key uses Electron safeStorage on macOS, with an encrypted file under Application Support.
- Turn progress uses streamed JSON events. Keychain-only profiles and unsupported stream handshakes use [Codex exec](https://developers.openai.com/codex/noninteractive/), which can deliver the answer all at once. A stream disconnect after submission never triggers an automatic resend through exec. The Gemini API route accepts streamed server-sent events. Some providers return only a final result. Progress counts reflect complete output markers observed in the stream. Cancellation stops the local process group or HTTP request, but cannot reverse provider usage. Design requests have a five-minute inactivity timeout, a 30-minute overall limit and a 400,000-character prompt limit. For a CLI error, verify the sign-in with the commands above, update the CLI and try the default model.

## Media generation

| Starting point                                                                 | What runs                                                                                                                                            | Usage                                                                                       |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [Make a video in chat](docs/images/video-creating.png) or submit a Video brief | The selected model writes an HTML and CSS animation. Sorolla validates it, then [renders a silent MP4](docs/images/video-rendering.png) on this Mac. | One normal chat turn under your selected route. Local rendering uses no ElevenLabs credits. |
| [Edit a clip in chat](docs/images/film-blue.png)                               | The model can specify cut intervals and color changes. Sorolla renders a separate local take.                                                        | One normal chat turn. Manual cuts and exports use no model.                                 |
| **Motion → Render MP4**                                                        | Sorolla renders the existing scene locally.                                                                                                          | No provider request.                                                                        |
| **Make video from image**                                                      | Opens an editable video brief with the image and its source frame.                                                                                   | No request until you send the message.                                                      |
| **Attach → Generate image**                                              | Review an image prompt and optional reference before adding it to the queue.                                                                         | Codex, OpenAI API, or ElevenLabs (selected in Settings → Connectors).                       |
| **Image requests in chat** | Your chat model writes the brief. The selected image model runs automatically unless you turn off **Generate images automatically** under **Settings → Connectors → Media**. | Codex allowance, OpenAI API billing or ElevenLabs credits. |
| **ElevenLabs audio or video in chat**                                   | Ask in chat for voiceover, sound effects, music or ElevenLabs/Veo video. Confirm on the inline card (or connect your API key inline when prompted).  | Separate ElevenLabs account and credits.                                                    |

Video edits can include the open clip's duration, playhead, selection, sampled colors, captions, sound settings and prior changes. A sent comment includes coordinates and time, and can include a frame for models with image support. If an earlier edit changes the clip, Sorolla drops the old still and uses the updated timestamp. The original video and soundtrack stay local.

Use Edit scene to revise the source in Motion or ask the model for another take. The active animation source can be included in later video turns. An invalid scene produces an error without switching to paid video generation. Naming ElevenLabs or Veo in chat produces an inline confirmation card (and an inline setup prompt if no ElevenLabs API key is configured yet).

- [Codex image generation](https://developers.openai.com/codex/image-generation/) needs a compatible Codex CLI with ChatGPT image access. The app checks for the native generation event before accepting output. A copy remains in the selected Codex profile’s generated images directory. The image route has no automatic API fallback.
- Connect one ElevenLabs API key in **Settings → Connectors → Media** (or inline in chat when needed, or via `ELEVENLABS_API_KEY`). This is a separate paid account. [ElevenLabs Image & Video access](https://elevenlabs.io/docs/eleven-api/guides/cookbooks/image-and-video) requires an eligible plan and Image & Video permission. Sorolla supports Veo 3.1 / Veo 3.1 Fast video (4, 6 or 8 seconds, 16:9 or 9:16, 720p or 1080p, with audio and optional first frame), Flows image generation, voiceover (with optional voice ID), music (3–120 seconds) and sound effects (0.5–30 seconds). Availability varies by account.
- External audio and video generation require confirmation. Check the prompt and settings on the inline card first. Accepted requests may still be billed after you stop waiting. Choose **Check status** to check an existing remote job.

## Tools and MCP

Open **Settings → Connectors** to configure ElevenLabs and custom MCP servers for coding agents (**Implement in project**).

- When an ElevenLabs API key is connected under **Media**, Sorolla automatically provides its built-in ElevenLabs MCP server to coding agents (Claude Code, Codex, and Gemini) with voiceover, voice listing, sound effects, music, image generation, video generation, status polling, speech-to-text, and audio isolation tools. No separate `uvx` installation or duplicate key is required.
- You can also add custom remote HTTPS MCP servers (with optional bearer tokens), loopback HTTP endpoints, or trusted local stdio executables. Custom programs run with your account's access. Verify their source and arguments. Design chat turns remain isolated and never receive automatic access to MCP servers.

## Design context and edits

A chat sees a bounded snapshot of its folder, including live frame markup, shared style values and the requested attachments. The active design, explicit references and selected frames take priority. Additional local ranking uses the latest request and current applied work to pick relevant summaries. Other conversations’ prose, queued unsent files and drafts stay out of those summaries. The design text and markup themselves may contain personal data. Moving a chat preserves its visible history and removes its old edit targets. **Latest message only** omits prior messages.

In an open linked project, briefs and regular chat messages include the project name and a list of relative file names. The model can search the list and request up to eight files at a time, with up to three follow-up requests per turn. Sorolla can send excerpts of code, documents and selectable PDF text, plus image dimensions, colors and previews. Explicit attachments and sketches take priority within the four-image limit. Other media are listed by name. Hidden entries, common credential names, dependencies and build output are excluded. Sorolla rechecks the active project before reading files. These reads cannot change project files. File lists and excerpts stay out of the saved chat unless quoted in a reply.

The Unslop button includes Felipe Basurto’s [Unslop UI 2.0.0](src/skills/unslop-ui/SKILL.md) and its three references in one request to the selected CLI or API provider. This adds about 40 KB of instructions to that request. Sorolla bundles the files with the app and reads no external skill directories at runtime. Frame markup is limited to the active design.

Video comments identify the clip, the playback time in seconds and the normalized image position. An image-capable model can receive one still. Full movies and audio are outside the chat request.

[Design files](docs/images/design-files.png) edits stay local until you send a request. **Attach to chat** prioritizes that page on the next turn. Whole-design revisions can rewrite or reorder the active design and add or remove pages. Sorolla validates the complete revision before applying it as one undoable change. It rejects stale changes, lost comment anchors and rewrites of locked or incomplete pages. Video projects use separate animation and timeline changes.

### Design system assistant

The system editor starts with the active chat’s provider, model and options. Each request includes the current system within a size budget, up to 13 messages from the system conversation, and anything you attach. Files that do not fit are named in the request and cannot be overwritten. Other chat transcripts stay out of it.

- The model can create, change or delete tokens, components, assets and guidelines in one reply. Sorolla checks the whole reply first. Scripts, event handlers, remote files, unsupported values and changes based on an older version are rejected, and nothing is applied.
- In a linked project, sending a message can share measured styles and a list of relative file names. The model can ask for up to eight relevant text files in one additional request, with up to 32,000 characters per file and 64,000 total. Sorolla checks that the project is still active and reads only eligible files. It skips common credential names, hidden entries, links, binaries and build folders. Review sensitive projects before sending. The model cannot edit project source through this chat.
- Choosing another code folder or existing designs supplies style values, patterns and counts instead. Images are sent to models that accept them.
- In a design chat, following a system adds its tokens, guidelines, and the components and icons that match your request, up to 24,000 characters. Core style values can still be present when following is off. Importing or exporting a [system ZIP](GUIDE.md#work-with-claude-design-systems) is local.

## Rendered screen context

Mockups, prototypes, websites and freeform screens include a sample of current layout measurements with the editable source. When you send from [Compare sizes](docs/images/compare-responsive.png), the model receives the three displayed viewport sizes and up to 60 layers per view. You can choose among 13 phone, tablet and laptop presets independently for each page. The regular canvas samples up to five visible screens and 34 layers per screen. Layer identifiers refer to the current source, with positions in CSS pixels, independent of editor zoom. Measurements never read form values, capture the desktop or send image pixels. User-authored markup and explicit attachments can still contain sensitive information. When the source exceeds the request budget, Sorolla marks incomplete frames and blocks full replacements.

## Attachments

On a turn with explicit attachments, Sorolla includes text and PDF excerpts in the prompt. A selected picture is re-encoded locally. Codex receives an inline image through App Server or a temporary private image file through `--image` on the exec path. Claude receives an image block through its structured input, and the optional API providers accept images on supported models. [Antigravity headless](https://antigravity.google/docs/cli/headless/) accepts text blocks only. Antigravity, Copilot, OpenCode and Mistral Vibe receive image references, dimensions and sampled colors. No provider receives microphone recordings or raw audio. [Voice input](VOICE.md) uses local speech recognition. Image routes have been tested with controlled fixtures only.

## Verification

Run `npm test` to check CLI and API requests, model options, stream handling, cancellation, account checks and refusal to switch to API billing. These tests use isolated fixtures. Run `npm run test:offline` to exercise portable design systems and native media tools.

After [packaging](README.md#install-on-macos), `npm run verify:background` exercises the editor with synthetic accounts and replies. The displayed quotas, models and conversations in the screenshots are examples. Use **Settings → Models → Refresh** to check local connections. A successful sign-in alone cannot confirm a paid tier or how many included requests remain.
