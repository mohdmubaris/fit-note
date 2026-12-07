# Build prompt — Fit Note (fitness & gym tracker)

Copy everything below the line into Claude Code, in an **empty project folder** that also contains `DESIGN.md`.
Tip: start the message with "Design27" if you use that skill — it will apply the premium UI pass on top.

---

You are building **Fit Note**, a fitness & gym tracking app for **iPhone, Android, Windows and the web** from **one codebase**.
It is the sister app of my money app **Mony Note**: it must use the **same technology, the same design language and the same UX patterns**.

**Before writing any code, read `DESIGN.md` in this folder and follow it exactly** (colours, type, radii, glass, motion, components, screens, tone). If something isn't in DESIGN.md, choose what Apple's Fitness / Health apps would do, in Mony Note's style.

## 1. Tech stack (same as Mony Note — do not swap anything)

- **React 19 + TypeScript + Vite** (single-page app, `src/`), plain CSS with CSS variables in `src/index.css` (no Tailwind, no UI kit).
- **framer-motion** for all animation (springs from DESIGN.md §5).
- **Dexie (IndexedDB)** as the local database — the app is **offline-first**; every write goes to Dexie first. Use `dexie-react-hooks` `useLiveQuery` for live UI.
- **Capacitor 8** for iOS & Android (`ios/`, `android/`), with: `@capacitor/local-notifications`, `@capacitor/haptics`, `@capacitor/app`, `@capacitor/preferences`; custom native plugins in Swift/Java where needed (widgets, Health, Live Activity, tiles).
- **Electron** for Windows (`electron/main.cjs`, `preload.cjs`): sandboxed renderer, `contextIsolation`, no Node in the page, strict CSP, custom `app://` protocol with a path-traversal guard, tray menu, floating quick-log bubble, global shortcut. Package with **electron-builder** (NSIS installer + portable exe).
- **PWA** with `vite-plugin-pwa` for the website.
- **Firebase (Spark / free plan)**: Auth (email + password, Google/Apple on web), **Firestore** for sync, Hosting for the website. Firebase is **loaded lazily**; the app works fully without an account (guest mode).
- **vitest** + `fake-indexeddb` for unit tests; `oxlint` for lint.
- **GitHub Actions**: `checks.yml` (lint, typecheck, tests), `android.yml` (release APK/AAB), `ios.yml` (unsigned IPA for sideloading + widget extension added with the `xcodeproj` Ruby gem), `security.yml` (Gitleaks, Semgrep, npm audit), Dependabot.

## 2. Lessons from Mony Note — build these in from day one

1. **Firebase Auth inside the apps**: on native (Capacitor) use `initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })` — the default `getAuth` hangs in iOS/Android web views. Wrap every auth call in a 30 s timeout with a friendly error.
2. **Sync engine**: global ids (`Date.now()*1024 + random`), `mt` (modified time) on every row, tombstones for deletes, per-user Firestore path `users/{uid}/…`, encrypted (AES-GCM) + gzipped snapshot chunks, conflict check by revision inside a transaction, `onSnapshot` live updates. Only verified-email or social accounts may sync.
3. **Firestore rules** are the real security layer: owner-only access, field validation, size limits, per-minute rate limits on any public collection. Write rules tests.
4. **iPhone widgets** share data through an **App Group** (`group.<bundle-id>`). Find the real group at runtime from `embedded.mobileprovision` (sideloading tools rename it), write a `summary.json` file into the container, decode it tolerantly (one bad field must never blank a widget), and add a **"Widget connection" check** screen in the app.
5. **Notifications**: per-kind settings (on/off, Time Sensitive/Priority, sound), quiet hours, bundled synthesized tones (default **Soft**), Android channels per sound, iOS `interruptionLevel`.
6. **Never commit secrets**: public Firebase web config may live in `.env.production`; everything else in `.env.local` (git-ignored). Add `.gitleaks.toml`.
7. **Release builds only** for Android (R8 minify, `debuggable false`); `allowBackup=false`; Android 13+ notification permission flow.
8. Write files with UTF-8 **without BOM**.

## 3. Features (MVP → in this order)

**Phase 1 — core (ship first)**
- Onboarding (3 short screens: goal, units kg/lb, experience) → optional account.
- **Today**: rings (Move kcal, Workout min, Steps, Water), next planned workout + Start, streak, quick-log chips.
- **Workout logger** (DESIGN.md §8.2): exercises, sets (kg × reps, or time/distance for cardio), previous values as ghost text, keypad entry, ✓ to complete, **auto rest timer** with notification, add/reorder/remove exercises, supersets, notes, finish summary, PR detection & celebration.
- **Exercise library**: 150+ built-in exercises (name, emoji, primary/secondary muscles, equipment, type: strength/cardio/stretch/bodyweight), search, filters, favourites, custom exercises.
- **Plans**: templates (PPL, Full body, Upper/Lower, 5×5, Beginner, Home) + plan builder; "next day" logic.
- **History** list and workout detail (edit / delete / repeat).
- **Body**: weight log with trend line, optional measurements (waist, chest, arms…), photos (local only).
- **Water tracker** (same as Mony Note: goal, glasses, reminders).
- **Progress**: volume per week, workouts per week, body-weight chart, muscle balance pie, PR board, calendar heat-map, exercise detail with estimated 1RM (Epley).
- **Settings**: theme/palette/style, units, rest-timer defaults, reminders, data backup/restore (JSON) and CSV export, privacy lock (PIN / biometrics), delete everything.

**Phase 2 — everywhere**
- Sync across devices (Firebase) + "Continue without account".
- Widgets: iPhone (WidgetKit: rings, next workout, rest timer, water, streak, weight) incl. Lock Screen; iOS 17 interactive buttons (+ water, ✓ next set); **Live Activity** for the active workout/rest timer; iOS 18 controls (Start workout, Log water). Android: AppWidgets (same set), Quick Settings tiles, ongoing workout notification with actions. Windows: floating draggable bubble with rest timer + quick log, tray menu, `Ctrl+Alt+F`.
- Siri / App Shortcuts: Start workout, Log weight, Log water.
- **Health**: Apple HealthKit (read steps, active energy, heart rate, body weight; write workouts) and Android **Health Connect** — behind a clear permission screen, everything optional. (HealthKit may need a paid Apple Developer account to sign.)

**Phase 3 — nice extras**
- Social-free challenges (weekly goals), achievements, share images of a finished workout, coach tips, deload suggestions, plate calculator, warm-up set generator, Apple Watch / Wear OS later.

## 4. Data model (Dexie, version-numbered stores)

`exercises` (id, name, emoji, muscles[], equipment, kind, custom, archived) · `plans` (id, name, days[{name, items[{exerciseId, sets, reps, rest}]}], active) · `workouts` (id, planId?, dayName?, startedAt, endedAt, notes, kcal) · `sets` (id, workoutId, exerciseId, order, kg, reps, seconds, meters, rpe, done, isPR, at) · `body` (id, at, weightKg, measurements{}) · `water` (id, at, ml) · `settings` (key, value) · `notices` · `widgets`. Every table synced (except device-only settings); store weight in kg, convert for display.

## 5. Quality bar

- Follows DESIGN.md pixel-for-pixel in spirit: glass tab bar, sheets, chips, rings, rolling numbers, springs, haptics, empty/loading/error states.
- Works on a 320 px-wide phone, tablet, and desktop (sidebar layout ≥ 1024 px).
- Every core flow ≤ 2 taps: start workout, log a set, add water, log weight.
- Unit tests for: PR detection, 1RM, plan "next day", unit conversion, streaks, sync merge, notification scheduling. `npm test`, `tsc -b`, `oxlint` all green before every commit.
- Accessibility: labels on icon buttons, 44 px targets, contrast, reduced motion.
- Security: no secrets in the repo, strict CSP in Electron, Firestore rules + tests, App Check ready.

## 6. How to work

1. Read DESIGN.md. Then propose the folder structure and the Phase-1 screen list; wait for my OK.
2. Build Phase 1 web-first (`npm run dev`), verify every screen in the browser (mobile size and desktop), then add Capacitor (iOS + Android) and Electron.
3. After each feature: run tests + typecheck, show me a screenshot, commit locally. **Push to GitHub only when I say "push".**
4. Keep everything simple: short labels, friendly copy, emoji where it helps, no clutter.
