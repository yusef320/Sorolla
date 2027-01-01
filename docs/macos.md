# Sorolla for macOS

## Install a release

Use the disk image matching your Mac. The `arm64` build runs on Apple silicon with macOS 26 or newer. Open the DMG, drag Sorolla onto Applications, eject the disk and launch Sorolla from Applications. Quit the old version before replacing it. The library stays in `~/Library/Application Support/Sorolla/`.

A file ending in `-local.dmg` is a packaging test for the build machine. Keep it out of releases. If macOS cannot verify a download, check the file against the publisher’s checksum and obtain a verified copy.

See [preview setup](preview.md) to configure automatic updates, optional error reporting and tester feedback before signing.

## Set up a build Mac

Follow [Install on macOS](../README.md#install-on-macos) through `npm run setup`. Install Xcode for distribution and choose the intended Apple Developer team under **Settings → Apple Accounts**. Use Python 3 with a virtual environment for the disk image layout.

```sh
python3 -m venv .venv-dmg
.venv-dmg/bin/python -m pip install -r scripts/macos/requirements.txt
npm run check
npm test
```

Run `npm run dmg` to test the Finder layout locally. The script creates an ad hoc build, verifies the image, mounts it read-only and checks the Applications link and the app signature inside it.

## Release with Xcode cloud signing

Use the ten-character team ID from your Apple Developer membership. Confirm the team before submitting. Apple receives the compiled app for signing and notarization. This process does not publish to the App Store or create a GitHub release.

```sh
export SOROLLA_TEAM_ID="YOURTEAMID"
npm run release:submit
```

The submit step builds the Swift tools and Electron app, prepares the hardened runtime and V8 entitlements, and sends a Developer ID archive through Xcode. Keep `release/<version>/Sorolla-<architecture>.xcarchive` in place while Apple processes the submission. Once the upload completes, run the finish step in the same shell. The optional `--wait` flag checks once a minute while Apple processes the app. You can interrupt the wait and resume it without uploading again.

```sh
npm run release:finish -- --wait
```

The finish step exports the notarized app, verifies the team and ticket, and packages that app in a drag-and-drop disk image. The cloud signature and ticket belong to the enclosed app. To repeat a release, increment the version or move aside the previous archive and its export first.

## Release with a local Developer ID

For a separately signed disk image, the build Mac needs a [Developer ID Application identity](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) with its private key. Set `SOROLLA_TEAM_ID` as above. If several identities match, set `SOROLLA_SIGN_IDENTITY` to the intended identity’s 40-character fingerprint from `security find-identity -v -p codesigning`.

Store notarization credentials in Keychain using the interactive prompts. Use an app-specific password when authenticating with an Apple Account. Keep passwords, certificates and private keys outside the repository.

```sh
xcrun notarytool store-credentials Sorolla
npm run release:mac
```

This path signs nested code, the app and the disk image, submits the DMG to [Apple’s notary service](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution/), staples the ticket and checks Gatekeeper.

## Before sharing

Check the matching `.sha256` file from the release directory with `shasum -a 256 -c <filename>.sha256`. Test a fresh copy from the disk image on a Mac with no development tools. Review the [brand policy](../BRAND.md) and ship the verified installer with its checksum. Keep build logs, signing material, archives and sample profiles private.
