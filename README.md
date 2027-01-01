<p align="center">
  <img src="assets/Sorolla-mini.png" width="64" height="64" alt="">
</p>
<h1 align="center">Sorolla</h1>
<p align="center"><strong>An open-source design studio for Mac</strong><br>
Sketch an interface, test it on different screens and turn it into a pull request.</p>

<p align="center">
  <a href="https://www.sorolla.app/Sorolla.dmg"><strong>Download for Mac</strong></a> ·
  <a href="https://www.sorolla.app/#product">Interactive tour</a> ·
  <a href="GUIDE.md">User guide</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

[![Sorolla showing the Alpine guide conversation and eight mobile screens, including a trail map, weather and a packing list](docs/images/alpine-guide.jpg)](https://www.sorolla.app/#product)

Sorolla keeps your designs on your Mac. Start from a blank canvas, import a Figma file or edit an existing HTML page. Move elements, change the type, leave comments and compare layouts. You can do all of that offline, without an account.

When you want help, [connect a model](PROVIDERS.md) such as Claude Code or Codex. Ask for a change on the canvas, then give a coding agent the frames you want to implement. Review the diff and previews before you publish.

## Install on macOS

**Apple silicon · macOS 26 or later · Beta 0.2.38**

[Download Sorolla](https://www.sorolla.app/Sorolla.dmg), open the disk image and drag the app into Applications. Already using Sorolla? Choose **Check now** in **Settings → Updates & feedback** or quit and replace the app manually. Your library stays on your Mac. [Check the download](https://www.sorolla.app/support/)

## Try a project

Choose **File → Add sample designs**. Each sample opens as an editable project.

| Start with | Try this |
| --- | --- |
| **Sessions** | Change a screen and [compare two device sizes](docs/images/compare-responsive.png). |
| **Forma** | Edit a slide, present the deck and export a PowerPoint file. |
| **Studio loop** | [Trim a video](docs/images/film-selection.png), add a caption and export an MP4. |

<table>
<tr>
<td width="50%"><img alt="Responsive design preview" src="docs/images/compare-responsive.png"></td>
<td width="50%"><img alt="Cutting a clip on the video timeline" src="docs/images/film-selection.png"></td>
</tr>
<tr>
<td><strong>Try a design at different widths</strong><br>Compare layouts without leaving the canvas.</td>
<td><strong>Edit a clip in context</strong><br>Keep the original while you try a different cut.</td>
</tr>
</table>

## From a design to a pull request

1. Select **Implement in project** and choose the frames and a trusted Git repository.
2. Review the brief. The [coding agent](docs/images/coding-chat.png) works in a separate Git worktree. **Full access** starts off. Enabling it lets the agent run commands and access files outside the worktree without asking.
3. Inspect the preview and [review the patch](docs/images/coding-review.png). Publish when ready, or keep iterating locally.

See [coding sessions](GUIDE.md#hand-off-a-design), [supported imports](GUIDE.md#import-design) and [provider access and billing](PROVIDERS.md). The screenshots use sample projects and simulated replies.

## Build from source

Use macOS 26 or later, Apple Command Line Tools with the macOS 26 SDK or newer, Node.js 26 and npm 11. No API key is required. With nvm, run `nvm use` inside the checkout.

```sh
git clone https://github.com/yusef320/sorolla.git
cd sorolla
npm run setup
npm run dev
```

Development uses a separate library. Installed CLI accounts and any projects you choose remain available. Connected providers may receive prompts, attachments and relevant project files. [Read the privacy policy](https://www.sorolla.app/privacy/).

| Command | What it does |
| --- | --- |
| `npm test` | Runs the default suite with temporary files and synthetic providers. |
| `npm run test:headless` | Runs Node and offline Chrome tests without launching Electron. |
| `npm run test:pr` | Runs the pull request checks, including Chrome tests and a native build. |
| `npm run package` | Builds a local app in `release/0.2.38/`. |
| `npm run preview` | Opens the local package with its own preview library. |

## Contribute

[Report a bug](https://github.com/yusef320/sorolla/issues/new/choose) or fork the project and open a pull request. The [architecture map](docs/architecture.md) shows where each feature lives. Read the [contributor guide](CONTRIBUTING.md) for testing and review, and [report security issues privately](SECURITY.md).

## Your work and the license

**Your work is yours.** You can share, license and sell what you create without paying or crediting Sorolla. Third-party materials and AI providers may have their own terms.

The code and documentation use [Apache 2.0](LICENSE), including commercial reuse. The [Sorolla name and logo](BRAND.md) have a separate policy. See the [app terms](licenses/Sorolla.txt), [notice](NOTICE) and [third-party credits](THIRD_PARTY.md).
