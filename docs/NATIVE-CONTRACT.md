# Native contract — Fit Note

One web app (`src/`, built to `dist/`) runs inside Capacitor (iOS + Android), Electron (Windows) and the browser.
Native code never reads the database. The web app pushes a small JSON **summary** to native, and native sends **actions** back.

- App id: Android `com.fitnote.app`, iPhone `com.fitnoteapp.app` (`com.fitnote.app` was taken on the App Store) · App Group (iOS): `group.com.fitnoteapp.app` · URL scheme: `fitnote://`
- Accent colour: `#FF453A` (red). Dark background `#000000`, card `#1C1C1E`, text white, secondary `#EBEBF5` at 62 %.

## 1. Plugin `FitWidgets` (iOS Swift + Android Java, same JS name)

| Method | Args | Returns | Notes |
|---|---|---|---|
| `setSummary` | `{ json: string }` | `{ ok: boolean }` | Stores the summary where widgets can read it, then reloads widgets. iOS: writes `summary.json` into the App Group container (find the real group at runtime from `embedded.mobileprovision`, sideloading tools rename it). Android: SharedPreferences `fitnote_widgets`, key `summary`. |
| `status` | — | `{ group: string, writable: boolean, hasSummary: boolean, widgetCount: number }` | Powers the in-app "Widget connection" check. |
| `reload` | — | `{ ok: boolean }` | Reload all widgets / tiles. |
| `takeActions` | — | `{ actions: string[] }` | Returns and clears queued actions (see §3). |
| `startRest` | `{ endsAt: number, total: number, title: string }` | `{ ok: boolean }` | iOS: Live Activity / Dynamic Island. Android: ongoing notification with countdown and actions `−15`, `+15`, `Skip`. |
| `stopRest` | — | `{ ok: boolean }` | Ends the above. |

Event: `fitAction` with `{ action: string }` fired when the app is running and an action arrives.

### 1b. Live timers (v2) — every timer the app runs

`startRest` / `stopRest` stay as they are. Two more methods cover **all** timers:

| Method | Args | Returns |
|---|---|---|
| `startTimer` | `{ id: 'rest' \| 'workout' \| 'interval', mode: 'down' \| 'up', title: string, subtitle?: string, emoji?: string, color?: string, endsAt?: number, total?: number, startedAt?: number, paused?: boolean, pausedText?: string }` | `{ ok: boolean }` |
| `stopTimer` | `{ id: 'rest' \| 'workout' \| 'interval' }` | `{ ok: boolean }` |

- `mode: 'down'` counts down to `endsAt` (ms epoch); `total` is the full length in seconds (for the progress ring/bar).
- `mode: 'up'` counts up from `startedAt` (ms epoch, already shifted for earlier pauses) — the workout clock.
- `paused: true` shows `pausedText` (e.g. `12:40`) instead of a running clock.
- Calling `startTimer` again with the same `id` **updates** it (new phase of an interval, +15 s of rest, pause/resume). Each `id` is its own activity/notification; several may be live at once.
- `color` is a hex string (default `#FF453A`; rest uses `#64D2FF`, interval work `#FF453A`, interval rest `#64D2FF`, workout `#30D158`). `emoji` is a single emoji shown next to the title.
- **iOS:** Live Activity on the Lock Screen and in the Dynamic Island (compact, minimal and expanded), with a self-updating timer text, an animated progress ring / bar for countdowns, and a gentle pulse / symbol effect while running (use `contentTransition(.numericText())`, `symbolEffect` where available, gated with `#available`). Expanded buttons (iOS 17+): rest → `−15` `+15` `Skip`; workout → `Set done ✓` and `Pause/Resume`; interval → `Open`.
- **Android:** an ongoing notification per `id` with a chronometer (count up or down), a progress bar for countdowns, the app's notification icon `ic_stat_fit`, accent colour, and action buttons: rest → `−15` `+15` `Skip`; workout → `Set done ✓` `Pause/Resume`; interval → none. Low-importance channel `fit_timers` (silent), separate from reminder channels.

New action strings: `clock:toggle` (pause / resume the workout clock).

## 2. `summary.json`

Decode **tolerantly**: every field is optional; one bad field must never blank a widget.

```json
{
  "v": 1,
  "updatedAt": 1795860000000,
  "date": "2026-11-28",
  "rings": {
    "move": { "value": 220, "goal": 400, "unit": "kcal" },
    "workout": { "value": 18, "goal": 45, "unit": "min" },
    "steps": { "value": 6240, "goal": 8000, "unit": "steps" },
    "water": { "value": 1250, "goal": 2000, "unit": "ml" }
  },
  "streak": 3,
  "week": { "done": 3, "target": 4, "days": [true, false, true, false, false, true, false] },
  "next": { "name": "Push day", "exercises": 6, "minutes": 40 },
  "weight": { "value": 78.4, "unit": "kg", "trend": [80.1, 79.6, 79.1, 78.4] },
  "rest": { "endsAt": 1795860090000, "total": 90 },
  "glassMl": 250,
  "hideNumbers": false
}
```

`next` and `rest` may be `null`. `week.days` is Monday…Sunday.

### 2b. Summary v2 — extra fields (all optional, any may be missing or `null`)

```json
{
  "food": { "kcal": 1450, "goal": 2200, "protein": 96, "proteinGoal": 140 },
  "meal": { "name": "Lunch", "text": "Rice, chicken, salad", "kcal": 620 },
  "active": { "name": "Push day", "exercise": "Bench Press", "setsDone": 5, "setsTotal": 18, "startedAt": 1795860000000, "paused": false },
  "last": { "name": "Pull day", "date": "2026-11-27", "minutes": 52, "volume": 8400, "unit": "kg" },
  "prsWeek": 2,
  "bmi": 24.1,
  "distance": { "value": 4.2, "unit": "km" }
}
```

- `food`: calories (and protein, grams) eaten today against the target. `meal`: the next meal of the active diet not yet ticked today.
- `active`: the workout in progress (`null` when none). `startedAt` is the workout clock's start (ms, shifted for pauses) or `null` if the clock was never started; `paused` true while the clock is paused.
- `last`: the most recent finished workout. `prsWeek`: personal records this week. `distance`: walked/run today.
- Widgets must show a friendly empty state ("Open Fit Note") when the summary is missing, and never a blank or a crash when a field is absent.

More actions: `open:diet`, `open:body`, `open:today`, `open:steps`.

## 3. Actions (native → web)

Strings, queued natively if the app is not running and delivered through `takeActions` on launch / resume,
or as deep links `fitnote://action/<name>`.

| Action | Meaning |
|---|---|
| `start` | Open the Workout tab and start the next plan day (or the start screen). |
| `water:<ml>` | Add water, e.g. `water:250`. |
| `weight:<kg>` | Log body weight in kg, e.g. `weight:80`. |
| `rest:+15`, `rest:-15`, `rest:skip` | Adjust the running rest timer. |
| `set:done` | Mark the current set done. |
| `open:workout`, `open:water`, `open:progress` | Just open that screen. |

## 4. Plugin `FitHealth` (optional, behind a permission screen)

| Method | Args | Returns |
|---|---|---|
| `isAvailable` | — | `{ available: boolean }` |
| `requestAccess` | — | `{ granted: boolean }` |
| `readToday` | — | `{ steps?: number, activeKcal?: number, weightKg?: number, restingHr?: number }` |
| `writeWorkout` | `{ start: number, end: number, kcal: number, name: string, cardio: boolean }` | `{ ok: boolean }` |

iOS: HealthKit (needs the HealthKit capability — may need a paid Apple Developer account to sign).
Android: Health Connect. Everything is optional; the app works fully without it.

## 4b. Plugin `FitSteps` — step counting from the phone itself (and Apple Watch through Health)

| Method | Args | Returns | Notes |
|---|---|---|---|
| `isAvailable` | — | `{ available: boolean }` | Does this device have a step counter? |
| `requestAccess` | — | `{ granted: boolean }` | iOS: Motion & Fitness prompt. Android: `ACTIVITY_RECOGNITION` runtime permission (API 29+). |
| `today` | — | `{ steps: number, distanceM?: number, floors?: number, source: 'pedometer' \| 'health' }` | Steps since local midnight. When Health is connected and authorised, prefer its total (it merges iPhone + Apple Watch / phone + watch without double counting); otherwise the device pedometer. |
| `start` | — | `{ ok: boolean }` | Begin a live session (a walk or run): emits `steps` events while the app is running. |
| `stop` | — | `{ steps: number, distanceM?: number }` | End the session and return its totals. |

Event: `steps` with `{ steps: number, distanceM?: number, cadence?: number }` — counts **since `start`**, at most about once a second.

- **iOS:** `CMPedometer` (`queryPedometerData` from midnight for `today`, `startUpdates(from:)` for live). Needs `NSMotionUsageDescription`. No paid account needed. Apple Watch steps arrive through HealthKit (`FitHealth` connected) — the watch itself is not addressed directly.
- **Android:** `Sensor.TYPE_STEP_COUNTER` (cumulative since boot: keep a per-day baseline in SharedPreferences and handle reboot / counter reset), `ACTIVITY_RECOGNITION` permission. When Health Connect is connected, `today` prefers it.
- Everything is optional and fail-soft: no sensor or no permission → `available:false` / `granted:false`, never a crash.

## 5. Surfaces

- **iPhone widgets (WidgetKit):** Today rings (S/M/L), Next workout (S/M), Workout in progress (S/M), Rest timer (S), Water + quick add (S), Steps (S), Streak (S/M), Weight trend (S/M), Calories (S/M), Last workout (S/M), Quick actions (M); Lock Screen accessory versions (circular, rectangular, inline) of rings, next workout, workout in progress, rest, water, steps, streak, calories. iOS 17 interactive buttons: `+ water`, `set:done`. iOS 18 controls: Start workout, Log water.
- **Siri / App Shortcuts (App Intents):** Start workout, Log weight, Log water.
- **Android:** AppWidgets — Today rings (2x2, 4x2, 4x4), Next workout, Workout in progress, Rest timer, Water, Steps, Streak (two sizes), Weight trend, Calories/food, Last workout, Quick actions; Quick Settings tiles (Start workout, + Water); ongoing timer notifications.
- **Windows (Electron):** tray menu, floating bubble (rest timer + quick log), global shortcut `Ctrl+Alt+F`.

## 6. Rules for everyone working in this repo

- Write files as UTF-8 **without BOM**.
- Never commit secrets. Public Firebase web config may live in `.env.production`; everything else in `.env.local`.
- Release builds only for Android (R8 minify, `debuggable false`), `allowBackup=false`, Android 13+ notification permission flow.
