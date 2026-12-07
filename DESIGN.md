# DESIGN.md — Fit Note (fitness & gym tracker)

> Same family as **Mony Note**: same look, same feel, same "do it in one tap" UX — tuned for workouts.
> Every value below is taken from Mony Note's real stylesheet, so both apps feel like siblings.
> App name "Fit Note" is a placeholder — search & replace it if you choose another name.

---

## 1. Product principles (carry these over from Mony Note)

1. **One tap to log.** The most common action (log a set, add water, start a workout) is ≤ 2 taps from anywhere: big FAB, widgets, Lock Screen, Quick Settings tile, Siri/Shortcuts, Windows bubble.
2. **Works offline, instantly.** Everything is saved on the device first (IndexedDB). Sync is a bonus, never a wait.
3. **Calm, premium, iOS-like.** Dark-first, glass surfaces, soft colour, big friendly numbers, emoji for warmth.
4. **Smart defaults, no setup walls.** The app is useful in 10 seconds; suggestions fill the gaps (last weight used, usual rest time, next exercise).
5. **Private by default.** No ads, no tracking. Data stays on the device unless the user signs in to sync.
6. **Motivating, never guilt-tripping.** Streaks, rings and PR celebrations — gentle reminders, Soft tone by default.

---

## 2. Colour

### 2.1 Base tokens (dark — default)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#000000` | app background |
| `--bg-2` | `#0b0b0e` | secondary background |
| `--card` | `#1c1c1e` | cards, lists |
| `--card-2` | `#2c2c2e` | buttons, chips, inputs |
| `--card-3` | `#3a3a3c` | pressed / tertiary |
| `--text` | `#ffffff` | primary text |
| `--text-2` | `rgba(235,235,245,.62)` | secondary text |
| `--text-3` | `rgba(235,235,245,.32)` | hints, disabled |
| `--sep` | `rgba(84,84,88,.42)` | hairline separators |
| `--glass` | `rgba(28,28,32,.58)` | glass surfaces |
| `--glass-strong` | `rgba(24,24,28,.82)` | sheets, tab bar |
| `--glass-border` | `rgba(255,255,255,.09)` | 1px glass border |
| `--glass-hi` | `rgba(255,255,255,.06)` | inner top highlight |
| `--shadow` | `0 10px 40px rgba(0,0,0,.45)` | floating elements |

### 2.2 Light theme

`--bg #f2f2f7 · --bg-2 #e9e9ef · --card #fff · --card-2 #f2f2f7 · --card-3 #e5e5ea · --text #000 · --text-2 rgba(60,60,67,.62) · --text-3 rgba(60,60,67,.3) · --sep rgba(60,60,67,.16) · --glass rgba(255,255,255,.62) · --glass-strong rgba(250,250,252,.86) · --glass-border rgba(0,0,0,.06) · --shadow 0 10px 40px rgba(30,30,60,.12)`

Themes: **Dark · Light · System**. `color-scheme` follows the theme.

### 2.3 System colours (dark / light)

| Name | Dark | Light |
|---|---|---|
| blue | `#0a84ff` | `#007aff` |
| green | `#30d158` | `#28b44c` |
| red | `#ff453a` | `#ff3b30` |
| orange | `#ff9f0a` | `#ff9500` |
| yellow | `#ffd60a` | `#f5b800` |
| purple | `#bf5af2` | `#af52de` |
| teal | `#64d2ff` | `#30b0d8` |
| pink | `#ff375f` | `#ff2d55` |

### 2.4 Fitness meaning of colour (keep it consistent everywhere)

| Meaning | Colour | Examples |
|---|---|---|
| **Accent / primary action** | red `#ff453a` | FAB, Save, Start, app icon, Move ring |
| Done / success | green `#30d158` | completed set ✓, toggles on, Workout ring |
| Cardio, water, steps | blue / teal | run, cycle, water ring, steps |
| Strength, PRs | purple | lifting volume, new personal record badge |
| Streaks, calories, energy | orange | 🔥 streak, kcal |
| Heart rate, max effort, warnings | red | HR zones, over-training, delete |
| Recovery, rest, sleep | teal | rest timer, recovery score |

`--accent` defaults to **red** in Fit Note (Mony Note's is blue) — this is the only intentional brand difference. The app icon is a white dumbbell over a heartbeat line on a red gradient (`public/icon.svg`; `npm run icons` regenerates every web, Windows, Android and iOS icon and the splash screens from it). Text and icons on the accent are white.

### 2.5 Palettes & styles (user-selectable, same system as Mony Note)

- **Palettes** (`data-palette`): `ocean` (blue), `aurora` (purple/indigo), `forest` (green), `candy` (pink), `ember` (red — default for Fit Note), `lagoon`, `royal`, `azure`, `pure`, `mono` (greys). Each sets `--accent`, `--brand-1/2` and the ambient blobs.
- **Styles** (`data-style`): `glass` (default, blurred), `solid` (no blur, faster on old phones), `minimal` (no ambient blobs, flat cards).
- **Ambient background**: 3–5 large blurred colour blobs (`--blob-1…5`) behind content, opacity `--blob-o: .24` dark / `.18` light, slowly drifting. Disabled in `minimal` and with `prefers-reduced-motion`.

---

## 3. Typography

```
--font:         -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI Variable Text', 'Segoe UI', Inter, Roboto, system-ui, sans-serif;
--font-display: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI Variable Display', 'Segoe UI', Inter, Roboto, system-ui, sans-serif;
```

| Role | Size / weight | Notes |
|---|---|---|
| Large title (screen) | 34 / 800, `-0.02em` | only on main tabs; collapses into the header on scroll |
| Hero number (timer, weight, kcal) | 44–56 / 800, display font, `tabular-nums` | numbers **roll** when they change |
| Title | 22 / 700 | card titles, sheet titles 17/700 centred |
| Section title | 20 / 700, `-0.01em` | with a right-aligned accent link ("See all") |
| Small section label | 13 / 600, UPPERCASE, `0.04em`, `--text-2` | settings groups |
| Body | 17 / 400–600 | rows, inputs |
| Secondary | 13–14.5 / 400, `--text-2` | row subtitles, hints |
| Chip / tag | 14.5 / 600 · tags 10–11 / 800 UPPERCASE | |

Use `font-variant-numeric: tabular-nums` for every number that updates (timers, reps, weight).

---

## 4. Shape, spacing, elevation

- **Radius**: `--r-sm 12px` (inputs, small tiles) · `--r 20px` (cards, lists) · `--r-lg 28px` (hero cards, sheets top) · buttons `16px` · chips / pills `999px`.
- **Spacing**: 4-pt grid. Screen side padding 16; card padding 18; row min-height 56 with 18 side padding; gaps 8 / 10 / 14.
- **Tap targets** ≥ 44×44 px (keypad keys 56–64 px tall).
- **Elevation**: flat cards on `--bg`; glass for anything floating (tab bar, header when scrolled, sheets, FAB shadow `0 10px 30px color-mix(accent 45%)`).
- **Glass recipe**: `background: var(--glass); backdrop-filter: blur(24px) saturate(180%); border: 1px solid var(--glass-border); box-shadow: inset 0 1px 0 var(--glass-hi), var(--shadow);` Sheets use `blur(40px)` and `--glass-strong`.

---

## 5. Motion

- **Springs** (framer-motion): `spring = { stiffness: 420, damping: 36 }` for UI; `softSpring = { stiffness: 260, damping: 30 }` for large movements (sheets, cards).
- **Easing** for CSS: `--ease: cubic-bezier(0.22, 1, 0.36, 1)`.
- **Press**: `whileTap={{ scale: 0.96 }}` (cards), `0.97` buttons, `0.9` icon keys; chips `0.95`.
- **Enter**: fade + 10–14 px rise; lists stagger 30–40 ms (cap at ~8 items).
- **Numbers**: animated count / roll on change (`AnimatedNumber`), ring progress animates with a spring.
- **Celebrations**: confetti/burst on PR, finished workout, streak milestone (≤ 1.2 s, never blocking).
- **Haptics** on phones: light tick on key press and set ✓, success on Save/PR (`navigator.vibrate(10–15)` / Capacitor Haptics).
- Respect `prefers-reduced-motion`: no blobs drift, no confetti, instant transitions.

---

## 6. Layout & navigation

- **Phone**: floating glass **tab bar** at the bottom — `height 68, radius 34, max-width 440, 12 px from edges, + safe-area`. 5 tabs: **Today · Workout · Progress · Plans · More**. Active tab = accent icon + label on a soft pill.
- **FAB** (64 px circle, accent, white icon) above the tab bar on the right: **Start workout / Quick log**.
- **Tablet ≥ 768 px**: two-column card grid. **Desktop ≥ 1024 px**: left sidebar replaces the tab bar; content max ~1100 px.
- **Pushed screens** slide in from the right with a back button (circle glass icon button, top-left).
- **Sheets** for every create/edit flow (bottom sheet on phone, centred modal on desktop), drag-to-close, Esc closes.
- Header: transparent, becomes glass when scrolled; right side: small circle icon buttons (privacy eye, notifications bell with red badge).

---

## 7. Components (reuse Mony Note's, rename where needed)

| Component | Spec |
|---|---|
| `Screen` | large title, optional left/right header items, `back` + `pushed` modes, safe-area aware |
| `Card` / `card glassy` | radius 20, padding 18; glassy = 72 % card + blur |
| `List` + `Row` | grouped list on `--card`; row = icon box (30 px, radius 8, coloured) or emoji, title, subtitle, end value, chevron; hairline separators inset 60 px |
| `Btn` | 52 px, radius 16, 17/650; variants: default (`--card-2`), `primary` (accent, white text), `green`, `danger` (red 16 % bg, red text), `sm`, `block` |
| `Chip` | 38 px pill, `--card-2`; `.on` = 18 % tint + 1.5 px border in its colour (`--c`) |
| `Segmented` | pill track `--card-2`, sliding white/glass thumb with spring |
| `Toggle` | iOS switch, green when on |
| `Ring` | circular progress (stroke 4–14), round caps, animates; used for Move/Workout/Steps/Water |
| `Sheet` | 28 px top radius, grabber, title row with ✕, `full` variant for long forms |
| `Keypad` | 4×4 grid: digits, `.`, ⌫, ±, and a tall accent ✓; keys 56–64 px, radius 12, `--card-2`; used for weight/reps/time |
| `Toast` | top pill: emoji + short text, auto-hides 2.5 s |
| `Confirm` | bottom sheet with Cancel / destructive action |
| `Empty` | big emoji, title, one sentence, one primary button |
| `Skeleton` | rounded shimmer blocks while loading |
| `Widget grid` | small / medium / large tiles (158×158 / 330×158 / 330×330 at phone width), customizable colour + style, drag to rearrange, long-press menu (Customize · Show on · Add to Home Screen · Delete) |
| `Badge` | red count dot; `NEW` tag = 10/800 uppercase on green |

Icons: thin line icons (1.8 stroke, rounded joins, SF-Symbols-like) for UI; **Apple-style emoji** for exercises, muscle groups and categories (🏋️ 🏃 🚴 🧘 🤸 🦵 💪 🫀 💧 🔥).

---

## 8. Fit Note screens

### 8.1 Today (home)
- Header: date pill · 👁 privacy · 🔔.
- **Rings card** (hero): Move (kcal, orange/green), Workout minutes (green), Steps (blue), Water (teal) — tap a ring → detail sheet.
- **Today's plan**: next workout from the active plan ("Push day · 6 exercises · ~55 min") with big **Start** button.
- **Streak** 🔥 + weekly dots (Mon–Sun, filled when trained).
- **Quick log row**: chips `+ Water`, `+ Weight`, `+ Steps`, `+ Cardio` (one tap → keypad sheet).
- Widgets the user pinned.

### 8.2 Workout (live logger) — the most important screen
- Top: workout name, elapsed timer (tabular, rolling), **Finish** (accent).
- Exercise cards: emoji + name + muscle tags; set table rows `# · previous (ghost text) · kg · reps · ✓`. Tapping kg/reps opens the **keypad** pre-filled with last time's value; ✓ marks the set done (green fill + haptic) and **auto-starts the rest timer**.
- **Rest timer pill** floats above the tab bar (glass, countdown ring, −15 / +15 / Skip); notification + Live Activity / lock-screen widget while resting.
- `+ Add exercise` (searchable sheet with recent, favourites, muscle filter), reorder by drag, superset link.
- PR detection: when a set beats the best → purple **PR** badge + small celebration.
- Finish → summary sheet (duration, volume, sets, PRs, kcal estimate, notes, share card).

### 8.3 Progress
- Segmented: Week · Month · Year · All.
- Charts: volume per week (bars), body weight (line with trend), muscle-group balance (radar or pie, same pie component as Mony Note), PR list, workout calendar heat-map.
- Exercise detail: best set, estimated 1RM, history list, chart.

### 8.4 Plans
- My plans (cards), templates (Push/Pull/Legs, Full body, 5×5, Beginner, Home no-equipment), plan builder (days → exercises → target sets/reps/rest).
- "Today" picks the next day automatically.

### 8.5 More
Profile & sync · Body measurements · Water tracker · Steps & Health (HealthKit / Health Connect) · Reminders & sounds · Widgets · Quick log shortcuts · Appearance (theme, palette, style) · Units (kg/lb, km/mi) · Data (backup, export CSV) · Privacy · Help.

---

## 9. Quick logging everywhere (same strategy as Mony Note)

- **Phone widgets**: Today rings (S/M), Next workout + Start (M), Rest timer (S), Water + quick add (S), Weekly streak (S/M), Body weight trend (M).
- **iPhone Lock Screen**: rings gauge, rest-timer countdown, + Water, Start workout, streak. **iOS 18 Control Center / Lock Screen buttons**: Start workout, Log water.
- **Live Activity / Dynamic Island**: active workout & rest timer.
- **Android**: Quick Settings tiles (Start workout, + Water), ongoing notification with rest timer and Next set ✓.
- **Siri / Shortcuts**: "Start Push day", "Log 80 kg body weight", "Add 250 ml water".
- **Windows**: draggable floating bubble (rest timer + quick log), tray menu, global shortcut.

---

## 10. Content & tone

- Short, friendly, encouraging: "Nice! New PR on Bench 💪", "Rest 1:30 — breathe", "3 days in a row 🔥".
- Numbers first, words second. Units always shown (`80 kg × 8`).
- Never shame: missed days → "Ready when you are".
- Notifications default to the **Soft** tone; daily nudge time is user-set.

---

## 11. Accessibility & quality bar

- Contrast ≥ 4.5:1 for text; never colour alone (✓ icon + colour for done).
- All icon buttons have `aria-label`; focus rings visible on desktop.
- Dynamic text up to 130 % without layout breaks; 3 small-phone checks (320–375 px wide).
- 60 fps scrolling: blur only on floating layers; `solid` style for low-end devices.
- Every screen has empty, loading (skeleton) and error states.
