# Readler

Readler is an offline-first reader for Android, iOS, and the web. It opens CBZ, EPUB, and PDF libraries in one exclusive mode at a time: local files or a selected Google Drive folder. Switching modes keeps the inactive library intact. Reading progress and bookmarks for Drive files synchronize privately through the Google Drive `appDataFolder`.

## Requirements

- Node.js 22 or newer
- Expo SDK 57
- Android API 24+ and iOS 16.4+ (the native minimums required by Expo SDK 57 / React Native 0.86)
- An Expo development build for Android/iOS; Expo Go cannot load the PDF, ZIP, or Google Sign-In native modules
- A browser with IndexedDB, Web Workers, and WebAssembly for web reading

## Local development

```bash
npm install
npx expo prebuild --clean
npx expo run:android
# or: npx expo run:ios
```

Web development and production export:

```bash
npm run web
npm run web:export
```

The production files are written to `dist`. The hosting service must return the `Cross-Origin-Embedder-Policy: credentialless` and `Cross-Origin-Opener-Policy: same-origin` headers included in `public/_headers`; these are required by SQLite WASM.

Copy `.env.example` to `.env.local` and add the OAuth client IDs before testing Google Drive. Local files work without Google configuration.

Quality checks:

```bash
npm run typecheck
npm run lint
npm test
npm run doctor
```

After installing dependencies, run `git config --local core.hooksPath .githooks` once per clone to enable the pre-commit hook. It checks staged changes for whitespace errors and lints the staged JavaScript and TypeScript content.

## Pull request checks

Pull requests into `master` run TypeScript, ESLint, and Jest with LCOV coverage, wait for the SonarQube Cloud quality gate, then run Trivy. Trivy compares dependency findings against the PR base commit and blocks new high or critical vulnerabilities and any detected secrets. The `PR merge gate` check passes when all three jobs succeed.

Trivy scans `master` on every push and daily at 04:17 UTC. Open the **PR checks** run in GitHub Actions to see vulnerability totals and individual findings sorted by severity, with affected packages and available fixes. The **trivy-vulnerabilities** artifact contains the complete JSON for 30 days. Trivy publishes the report before failing the job for high or critical vulnerabilities or detected secrets. Android releases run in a separate workflow.

Import `NullTrisp/readler` in SonarQube Cloud and use CI-based analysis. Set `SONAR_TOKEN` as a GitHub Actions secret and set `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY` as GitHub Actions variables. The workflow also analyzes pushes to `master` so SonarQube Cloud has a baseline for comparing pull requests.

GitHub withholds repository secrets from fork pull requests. A maintainer can review the changes and open a pull request from a branch in `NullTrisp/readler` to run the full pipeline.

## Android APK previews

Add `apk-preview` to an open pull request whose source branch is in `NullTrisp/readler`. GitHub Actions builds the commit at the tip of the PR on its own runner with EAS Build's local mode, then posts a download link in a PR comment. The APK compilation runs in GitHub Actions instead of Expo's build servers. Download the artifact while signed in to GitHub and extract `readler.apk`. The artifact is available for up to seven days.

Removing `apk-preview` deletes the PR's preview artifact and download comment from GitHub. To build a newer commit, push it to the PR, then remove and reapply the label. The preview uses the existing EAS `preview` profile and Android package `com.nicolas.readler`. `EXPO_TOKEN` is still required so EAS CLI can retrieve the existing Android signing credentials; this keeps previews installable over an existing Readler build signed with the same key.

## Android APK releases

Release Please keeps a version PR up to date as changes land in `master`. Use Conventional Commit prefixes such as `feat:` and `fix:` in squash merge titles so Release Please can calculate the next version and update `CHANGELOG.md`.

Release Please uses a private GitHub App installed only on `NullTrisp/readler`. Configure its client ID as the Actions variable `RELEASE_PLEASE_APP_CLIENT_ID` and its private key as the Actions secret `RELEASE_PLEASE_APP_PRIVATE_KEY`. The app needs read and write access to contents, issues, and pull requests so it can update the version PR and create the release draft. Its PR checks start automatically.

Wait for `PR merge gate` to pass and merge the version PR to create the `v<version>` tag and a draft GitHub release. GitHub Actions builds the tagged commit on its own runner with EAS Build's local mode and the `github-apk` profile, attaches `readler.apk`, and publishes the release. APK compilation runs in GitHub Actions instead of Expo's build servers.

EAS uses the `EXPO_TOKEN` Actions secret and the linked project's production environment and Android signing credentials. It automatically increments Android's version code. If the build or upload fails, use **Re-run failed jobs** on the release workflow.

## Architecture

- `src/domain`: format-independent library, locator, bookmark, download, and sync contracts.
- `src/data`: versioned SQLite schema and repository functions.
- `src/services`: native and web local/Drive sources, persistent downloads, and per-device Drive synchronization.
- `src/readers`: native and web adapters for CBZ, EPUB, and PDF behind one reader interface.
- `src/app`: Expo Router onboarding, tabs, Drive browser, and full-screen reader.

Drive content is read-only. Readler never uploads, edits, or deletes books. It only writes `state-<installationId>.json` snapshots to the hidden application-data space and can delete those snapshots from Settings.

See [Google Drive setup](docs/GOOGLE_DRIVE_SETUP.md) and the [privacy checklist](docs/PRIVACY.md) before publishing.
