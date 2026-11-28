# Native contract — Fit Note

One web app (`src/`, built to `dist/`) runs inside Capacitor (iOS + Android), Electron (Windows) and the browser.
Native code never reads the database. The web app pushes a small JSON **summary** to native, and native sends **actions** back.

- App id / bundle id: `com.fitnote.app` · App Group (iOS): `group.com.fitnote.app` · URL scheme: `fitnote://`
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

## 5. Surfaces

- **iPhone widgets (WidgetKit):** Rings (S/M), Next workout + Start (M), Rest timer (S), Water + quick add (S), Streak (S/M), Weight trend (M); Lock Screen accessory versions of rings, rest, water, streak. iOS 17 interactive buttons: `+ water`, `set:done`. iOS 18 controls: Start workout, Log water.
- **Siri / App Shortcuts (App Intents):** Start workout, Log weight, Log water.
- **Android:** the same AppWidgets, Quick Settings tiles (Start workout, + Water), ongoing rest notification.
- **Windows (Electron):** tray menu, floating bubble (rest timer + quick log), global shortcut `Ctrl+Alt+F`.

## 6. Rules for everyone working in this repo

- Write files as UTF-8 **without BOM**.
- Never commit secrets. Public Firebase web config may live in `.env.production`; everything else in `.env.local`.
- Release builds only for Android (R8 minify, `debuggable false`), `allowBackup=false`, Android 13+ notification permission flow.
