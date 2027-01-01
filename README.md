<h1 align="center">
  <img src="docs/images/sorolla-icon.png" width="88" height="88" alt=""><br>
  Sorolla
</h1>
<p align="center">
  <strong>An open-source design studio for Mac</strong><br>
  Design an interface, test it across screen sizes and open a pull request.
</p>

<p align="center">
  <a href="https://www.sorolla.app/Sorolla.dmg"><strong>Download for Mac</strong></a> ·
  <a href="https://www.sorolla.app/#product">Live tour</a> ·
  <a href="GUIDE.md">User guide</a>
</p>

[![Alpine guide in Sorolla with a sample chat and eight mobile screens, including a trail map, weather and a packing list](docs/images/alpine-guide.jpg)](https://www.sorolla.app/#product)

Start with a blank canvas or [import a Figma file or an HTML page](GUIDE.md#import-design). Edit layouts, leave comments and preview changes offline without an account. Sorolla saves your work on your Mac.

You can also [connect Claude Code, Codex or another provider](PROVIDERS.md) to edit designs in chat or implement them in a repository. Connected providers may receive prompts, attachments and relevant project files. See the [privacy policy](https://www.sorolla.app/privacy/).

## Install on macOS

**Apple silicon · macOS 26 or later · Beta 0.2.38**

[Download Sorolla](https://www.sorolla.app/Sorolla.dmg), open the disk image and drag Sorolla into Applications. [Verify the download](https://www.sorolla.app/support/).

To update, choose **Settings → Updates & feedback → Check now** or quit and replace the app manually. Your library stays on your Mac.

## Try a sample

Choose **File → Add sample designs** to create a **Samples** folder.

- **Website** — Compare the desktop and mobile layouts, then follow **Book a seat** in the preview.
- **Forma** — Edit the cover slide and export the deck as a PowerPoint file.
- **Studio loop** — Replace the “After hours” title and export the clip as an MP4.

## From design to pull request

1. Choose **Implement in project** beside **Export**. Select a trusted Git repository and the frames to implement.
2. Review the brief and send it to the coding agent. Sorolla creates a separate Git worktree so your uncommitted changes stay in place.
3. Preview the result and review the diff. Keep working locally or choose **Open pull request** to publish to GitHub.

**Full access** is off by default. Enabling it lets the agent run commands and access files outside the worktree without asking. See the [coding guide](GUIDE.md#hand-off-a-design) for permissions, GitHub setup and GitLab merge requests.

## Build from source

Use macOS 26 or later, Apple Command Line Tools with the macOS 26 SDK or newer, Node.js 26 and npm 11. No API key is required. If you use nvm, run `nvm use` inside the checkout before setup.

```sh
git clone https://github.com/yusef320/sorolla.git
cd sorolla
npm run setup
npm run dev
```

The development app uses a separate library and can access your existing CLI accounts and any projects you open.

| Command | Purpose |
| --- | --- |
| `npm test` | Run the default Node.js tests with simulated providers. |
| `npm run test:headless` | Run Node.js and offline Chrome tests without launching Electron. |
| `npm run test:pr` | Run pull request checks, including Chrome tests and a native build. |
| `npm run package` | Build a local app in `release/<version>/`. |
| `npm run preview` | Open the local package with a separate preview library. |

## Contribute

[Report a bug](https://github.com/yusef320/sorolla/issues/new/choose) or fork the project and open a pull request. The [architecture map](docs/architecture.md) shows where each feature lives. The [contributor guide](CONTRIBUTING.md) covers testing and review. Please [report security issues privately](SECURITY.md).

## Ownership and license

**Your work is yours.** You can share, license and sell what you create without paying or crediting Sorolla. Third-party materials and AI providers may have their own terms.

The code and documentation are available under the [Apache License 2.0](LICENSE), which allows commercial use. The [Sorolla name and logo](BRAND.md) have a separate policy.

[App terms](licenses/Sorolla.txt) · [Notice](NOTICE) · [Third-party credits](THIRD_PARTY.md)
