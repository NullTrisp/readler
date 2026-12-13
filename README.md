# Readler

Readler is an offline-first reader for Android, iOS, and the web. It opens CBZ, EPUB, and PDF libraries stored on the device, in browser storage, or in a selected Google Drive folder. Reading progress and bookmarks for Drive files synchronize privately through the Google Drive `appDataFolder`.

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

## Pull request checks

Pull requests into `master` run Jest with LCOV coverage, wait for the SonarQube Cloud quality gate, then run Trivy. Trivy compares dependency findings against the PR base commit and blocks new high or critical vulnerabilities and any detected secrets. The `PR merge gate` check passes when all three jobs succeed.

Import `NullTrisp/readler` in SonarQube Cloud and use CI-based analysis. Set `SONAR_TOKEN` as a GitHub Actions secret and set `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY` as GitHub Actions variables. The workflow also analyzes pushes to `master` so SonarQube Cloud has a baseline for comparing pull requests.

GitHub withholds repository secrets from fork pull requests. A maintainer can review the changes and open a pull request from a branch in `NullTrisp/readler` to run the full pipeline.

## Android APK previews

Add `apk-preview` to an open pull request whose source branch is in `NullTrisp/readler`. GitHub Actions builds the commit at the tip of the PR when you add the label. Download `readler-preview-pr-<PR number>` from the run's **Artifacts** section and extract `readler.apk`. The artifact is available for seven days.

To build a newer commit, remove and reapply the label. The preview uses the existing EAS `preview` profile and Android package `com.nicolas.readler`. It can replace an installed Readler build with the same signing key.

## Android APK releases

Add the `release-apk` label before merging a pull request into `master`. GitHub Actions builds the merged commit with the `github-apk` EAS profile and publishes `readler.apk` in the GitHub release tagged `apk-pr-<PR number>`.

Before the first release, set the repository's Actions secret `EXPO_TOKEN` to a token with build access to the linked Expo project. Set up that project's Android signing credentials for `com.nicolas.readler` using `npx eas-cli credentials --platform android`. The build uses the project's production environment and automatically increments Android's version code. If a release fails, rerun the workflow from the Actions tab.

## Architecture

- `src/domain`: format-independent library, locator, bookmark, download, and sync contracts.
- `src/data`: versioned SQLite schema and repository functions.
- `src/services`: native and web local/Drive sources, persistent downloads, and per-device Drive synchronization.
- `src/readers`: native and web adapters for CBZ, EPUB, and PDF behind one reader interface.
- `src/app`: Expo Router onboarding, tabs, Drive browser, and full-screen reader.

Drive content is read-only. Readler never uploads, edits, or deletes books. It only writes `state-<installationId>.json` snapshots to the hidden application-data space and can delete those snapshots from Settings.

See [Google Drive setup](docs/GOOGLE_DRIVE_SETUP.md) and the [privacy checklist](docs/PRIVACY.md) before publishing.
