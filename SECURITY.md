# Fit Note: Security & Privacy

## Where your data lives

- **On the device first.** Workouts, body measurements, water and goals are stored locally (IndexedDB). The app works fully without an account (guest mode).
- **Sync is optional.** When you sign in, data syncs through Firebase (Auth + Firestore) under your own user path `users/{uid}/…`. Firestore rules are the real security layer: owner-only access, field validation and size limits, deny by default.
- **The app owner can see synced data.** Synced copies are encrypted at rest, but the key is stored in the same Firebase project, and the owner's admin panel (`/admin.html`, see `docs/ADMIN.md`) can read every signed-in user's profile, stats and synced logs. This is not end-to-end encryption. The app says so on the Account & sync screen. Guests who never sign in are not affected: nothing of theirs leaves the device.
- **Shared templates are visible to other signed-in users** together with the sharer's display name.
- **Native code never reads the database.** Widgets, tiles and the Windows shell only receive the small summary and send back the action strings described in `docs/NATIVE-CONTRACT.md`.

## App-side protections

- **Privacy lock (PIN):** the PIN is never stored. Only a PBKDF2-SHA-256 hash (150,000 rounds, with a salt) is kept, so a copied database cannot be brute-forced instantly.
- **Hide numbers:** widgets honour the `hideNumbers` flag in the summary.
- **Backup / export:** JSON backup and CSV export are created on the device and saved where you choose. They are not encrypted: keep them somewhere safe.
- **Delete everything** is available in Settings.

## Windows app (Electron)

- Sandboxed page with context isolation; no Node.js APIs reachable from the app's code (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`).
- A tiny, frozen, validated bridge (`electron/preload.cjs`, `window.fitDesktop`): contract actions, show the main window, toggle / drag the bubble, open https links. Nothing else.
- Every message from the page is checked in the main process: it must come from the top frame of `app://fitnote`, actions must match the contract's action list, bubble-only channels are accepted only from the bubble window.
- Built-in file server (`app://fitnote`) with path-traversal protection, `nosniff`, and a strict **Content-Security-Policy**: no inline scripts, no `eval`, no frames, no plugins; network access only to the app itself and Firebase (`*.googleapis.com`, `*.cloudfunctions.net`, `*.run.app`).
- The app cannot be navigated to another site, cannot open new windows or `<webview>`s; external https links open in your browser.
- Only notification and clipboard permissions are granted; camera, microphone, location and everything else are denied.
- Single instance. Dev tools are disabled in the release build. Packaged as `asar`.

## Android & iOS

- Android: release builds only (R8 minify, `debuggable false`), `allowBackup=false`, Android 13+ notification permission flow. The CI build fails if the APK is debuggable or R8 did not run.
- Signing keys come from GitHub Actions secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`); they are never in the repository.
- iOS: CI produces an unsigned `.ipa`; you sign it yourself when sideloading.
- Health data (HealthKit / Health Connect) is optional and only read after you grant access on the permission screen.

## Secrets

- Never commit secrets. The public Firebase **web** config may live in `.env.production`; everything else goes in `.env.local` (git-ignored) or GitHub Actions secrets.
- Service-account keys, keystores and tokens must never be added to the repo. Gitleaks blocks them in CI (`.gitleaks.toml`).

## Automated checks (GitHub Actions)

| Workflow | What it does |
| --- | --- |
| `checks.yml` | Lint, type-check, unit tests, production build on every push / pull request |
| `security.yml` | Gitleaks (secrets), Semgrep (OWASP Top 10, JS/TS, React), `npm audit` for shipped packages; also weekly |
| `android.yml` | Release APK / AAB, verified not debuggable and R8-minified |
| `ios.yml` | Unsigned IPA for sideloading |
| Dependabot | Weekly npm and GitHub Actions updates, monthly Gradle updates |

## Before going live (checklist)

- [ ] Deploy Firestore rules and run the rules tests
- [ ] Remove `localhost` from the Firebase Auth allowed domains
- [ ] Enable **App Check** (reCAPTCHA Enterprise / Play Integrity / App Attest)
- [ ] Add the Android signing secrets and keep the keystore backed up offline
- [ ] `npm audit --omit=dev`: 0 high / critical issues

## Reporting a problem

Found a security issue? Please report it privately through GitHub: **Security → Report a vulnerability** on this repository. Do not open a public issue.
