# Fit Note

Fitness & gym tracker for iPhone, Android, Windows and the web from one codebase. Free, private, no ads.
Sister app of Mony Note: same stack, same design language. The design system is in [DESIGN.md](DESIGN.md).

## What it does

- **Today** — rings (Move, Workout, Steps, Water), next workout, streak and weekly target, quick log, recovery line.
- **Workout** — one set at a time, previous values, suggested step-up, rest timer, supersets, plates and warm-ups, PRs, finish summary and share image.
- **Progress** — volume, workouts, body weight, strength board, muscle balance, 12-week calendar, history.
- **Plans** — six templates and a builder for your own plans.
- **More** — body and measurements, water, exercise library (170+), goals and badges, recovery, 1RM calculator, interval timer, reminders, appearance, units, privacy lock, backup and CSV export, widgets, Health, account and sync.

## Run it

```bash
npm install
npm run dev          # website at http://localhost:5183
npm run desktop      # Windows app (Electron)
npm run cap:sync     # copy the web build into android/ and ios/
```

## Checks

```bash
npm run typecheck
npm run lint
npm test
npm run test:rules   # Firestore rules, needs Java + the Firebase emulator
```

## Build

| Target | How |
|---|---|
| Website / PWA | `npm run build` → `dist/` |
| Windows installer + portable exe | `npm run desktop:build` → `release/` |
| Android APK / AAB | GitHub Actions → *android* workflow |
| iPhone (unsigned IPA for sideloading) | GitHub Actions → *ios* workflow |

## Layout

```
src/            web app (React + TypeScript + Vite, plain CSS)
  db/           Dexie database, seed data, backup
  logic/        pure, unit-tested rules (PRs, 1RM, streaks, recovery, plans…)
  platform/     bridge to widgets, notifications, share, Health
  screens/      one file per screen
  sync/         optional Firebase sync (lazy-loaded; guests never download it)
  ui/           the component kit
electron/       Windows shell (sandboxed, strict CSP, tray, floating bubble)
android/ ios/   Capacitor projects with widgets, tiles, shortcuts
tests/          vitest
docs/           native contract, Firebase setup
```

## Credits

Exercise photos and how-to text: [Free Exercise DB](https://github.com/yuhonas/free-exercise-db), released into the public domain (Unlicense). Rebuild them with `node scripts/make-exercise-media.mjs`.

## Privacy

Everything is stored on the device first. Nothing leaves it unless you sign in to sync.
See [SECURITY.md](SECURITY.md).
