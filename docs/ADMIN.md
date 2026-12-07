# Fit Note admin panel

A private page for the app owner: who uses the app, how much they train, what they shared.

## Where it is

- Live: **https://fit-note-app.web.app/admin.html** (`/admin` works too)
- Locally: `npm run dev`, then open `http://localhost:5183/admin.html` (needs the Firebase values
  in `.env.local`; without them the page only says that this build has no Firebase settings)

It is a second page of the same website (`admin.html` + `src/admin/`), built by the normal
`npm run build` and deployed with the normal hosting deploy. It is not part of the offline app
(the service worker ignores it), it is sent with `noindex`, and nothing in the app links to it.
The file is also copied into the phone and Windows builds, where it is simply never opened.

## Who can sign in

Anyone can open the page and sign in, but only **one account** gets data: the one whose
**confirmed** e-mail address matches `isAdmin()` in `firestore.rules`. The rules hold only the
SHA-256 of the address, so the address itself is not in the (public) code. Google sign-in is
always confirmed; an e-mail + password account counts only after its confirmation link was opened.

Everyone else sees "This account is not an admin". That is decided by the database, not by the
page: the page just tries to read and Firestore refuses. There is no admin e-mail, password or
secret anywhere in the website's code.

### Changing the admin

1. Work out the SHA-256 of the new address (lower-case, exactly as the sign-in shows it):
   `node -e "console.log(require('crypto').createHash('sha256').update('you@example.com').digest('hex'))"`
2. Put it in `firestore.rules` in place of the hash marked `// ADMIN_SHA256` (it appears nowhere else).
3. Deploy the rules: `firebase deploy --only firestore:rules`.

The rule tests swap in a test address of their own, so they need no change.

## What each tab shows

| Tab | What you see |
| --- | --- |
| **Overview** | Total users, active in the last 7 / 30 days, new this week, workouts, sets and weight moved across everyone, shared templates, sign-ups per week (last 12 weeks), platforms. |
| **Users** | Everyone, with search. Click a column to sort by it (workouts, PRs, best streak, volume, custom plans, joined, last seen …); click again to reverse. Click a row for the person. |
| **User** (a row) | Profile and totals, best lifts. **Load full data** downloads that person's synced copy and shows their body profile, diets, recent food log, plans, workouts with every set, body entries and settings. Read-only. |
| **Leaderboards** | Top 10 by workouts, longest streak, personal records and custom plans, and the strongest estimated one-rep max for the lifts most people do. |
| **Templates** | Every shared plan: owner, days, exercises, uses. **Feature / Unfeature** puts it at the top of the community list in the app. **Delete** removes it for everyone (asks first). |

**Refresh** reloads users and templates. Nothing refreshes by itself, so the page costs one
database read per user and per template each time it loads (the free plan allows 50,000 a day).

## Where the numbers come from

- `profiles/{uid}` — written by each person's own app after a successful sync, at most once every
  10 minutes (`src/sync/profile.ts`). Name, e-mail, platform, app version, join date, last seen
  and totals. A person shows up after their first sync; people who never made an account never do.
  "Last seen" is the last time their app synced.
- `templates/{id}` — plans people shared (`src/sync/community.ts`). Up to 20 per person.
- `users/{uid}/sync/*` — the person's synced copy. Only read when you press **Load full data**.

There are no Cloud Functions and no server: everything is the web SDK plus `firestore.rules`.

## What the admin can and cannot do

- Can read: all profiles, all shared templates, and every person's synced copy **including its
  encryption key** — so, everything a person has synced.
- Can change: a template's "featured" flag. Can delete: shared templates and profile documents.
- Cannot: write or delete anyone's synced data, change totals, or act as another person.

## Privacy — please read

The synced copy is encrypted, but its key is stored in the same account area and the rules let
the admin read both. **So the owner of this app can read everything a signed-in person syncs:**
workouts, plans, body weight and measurements, diets and food log, water, steps and settings.
Things that never leave the device stay private: progress photos, the PIN, and all data of people
who use the app without an account.

That has to be said plainly wherever the app talks about privacy (the account / sync screen,
`SECURITY.md`, store listings and the privacy policy). Wording such as "only you can read your
data" or "end-to-end encrypted" is no longer true. Something like:

> When you sign in, your data is stored online so it can sync between your devices. The developer
> of Fit Note can see it (your name, e-mail, workouts, body and food entries) to run and improve
> the app. Without an account, everything stays on this device.

Plans a person shares are visible, with the person's display name, to every signed-in user.

When someone deletes their account, also delete their profile and shared plans
(`deleteProfile()` in `src/sync/profile.ts`; `listMyTemplates()` + `unpublishTemplate(id)` in
`src/sync/community.ts`) before the account itself is removed.

## Tests

- `npm test` — `tests/admin.test.ts` covers the totals, template conversion, sorting, leaderboards
  and the full-data view.
- `npm run test:rules` — `tests-rules/firestore.rules.test.ts` covers the admin, profile and
  template rules (needs Java for the Firestore emulator).
