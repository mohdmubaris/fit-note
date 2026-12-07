# Fit Note: accounts and sync with Firebase, step by step

Fit Note works fully without any of this (guest mode: all data stays on the device).
Do these steps only when you want **accounts and sync between devices**.

- ⏱ About 30 minutes the first time.
- 💳 **No card needed.** Everything here runs on the free **Spark** plan.
- You need: a Google account and this project on your PC.

What gets stored online: one encrypted copy of each signed-in person's workouts, plans, body, water and step logs and synced settings, under `users/{their id}/sync/`. Nothing else. Photos, the PIN and the look of the app never leave the device.

---

## Part 1: Create the Firebase project

1. Go to **console.firebase.google.com** → **Create a project** (or **Add project**).
2. Name it (for example `fit-note`) → Continue.
3. Google Analytics: **off** (the app doesn't use it) → **Create project**.
4. You are on the **Spark (free)** plan by default. Leave it there.

## Part 2: Add the web app and copy its config

1. In the project: **⚙ Project settings** → **General** → scroll to **Your apps** → click the **Web** icon `</>`.
2. Nickname: `Fit Note web`. Tick **Also set up Firebase Hosting** if you want the website on Firebase → **Register app**.
3. You now see a block like `const firebaseConfig = { apiKey: "...", authDomain: "...", ... }`. Keep it open.
4. On your PC, copy `.env.example` to **`.env.local`** (same folder) and paste the values:

```
VITE_FIREBASE_API_KEY=              (apiKey)
VITE_FIREBASE_AUTH_DOMAIN=          (authDomain)
VITE_FIREBASE_PROJECT_ID=           (projectId)
VITE_FIREBASE_APP_ID=               (appId)
VITE_FIREBASE_MESSAGING_SENDER_ID=  (messagingSenderId)
```

Good to know:

- `.env.local` is ignored by git, so it is never committed.
- These five values are **public identifiers**, not passwords: they ship inside every copy of the app. Security comes from the database rules (Part 5), not from hiding them. If you want GitHub to build the apps with sync switched on, you may either put the same five lines in a committed `.env.production`, or add them as GitHub **repository secrets** with the same names (the Android workflow already reads them).
- **Never** put anything else in the repo: no service-account `.json` keys, no passwords, no signing keys.
- Leave them empty and the app shows "sync isn't set up" and stays in guest mode.

## Part 3: Turn on sign-in methods

Firebase console → **Build → Authentication** → **Get started** → **Sign-in method** tab.

### 3.1 Email / password (needed)
1. **Email/Password** → switch on the first toggle (leave "Email link" off) → **Save**.
2. **Templates** tab → open **Email address verification** and **Password reset** → set the sender name to `Fit Note`.
3. Recommended: **Settings** tab → **Password policy** → minimum length **10** (the app already asks for 10) → **Save**.
4. Recommended: **Settings** tab → **User actions** → keep **Email enumeration protection** on.

People who sign up with email must tap the link in the confirmation email before sync starts. The app and the database rules both enforce this.

### 3.2 Google (optional, website only)
**Add new provider → Google** → Enable → pick a **support email** → **Save**.

### 3.3 Apple (optional, website only; needs the paid Apple Developer Program)
1. **developer.apple.com** → Certificates, IDs & Profiles:
   - **Identifiers → App IDs**: your app id with **Sign in with Apple** ticked.
   - **Identifiers → Services IDs**: create one (for example `com.yourname.fitnote.signin`) → enable Sign in with Apple → **Configure**: Domains = `YOUR-PROJECT.firebaseapp.com`, Return URL = `https://YOUR-PROJECT.firebaseapp.com/__/auth/handler`.
   - **Keys → +** → tick Sign in with Apple → **Download** the `.p8` file (only possible once). Note the **Key ID** and your **Team ID**.
2. Firebase → **Add new provider → Apple** → Enable → Services ID, Team ID, Key ID, paste the `.p8` contents → **Save**.

Skip 3.2 / 3.3 if you don't want them: the buttons then answer "This sign-in method isn't available here". Inside the iPhone and Android apps only email + password is offered.

### 3.4 Allowed domains
**Authentication → Settings → Authorized domains**: keep your `*.web.app` / `*.firebaseapp.com` site and add your own domain if you use one. `localhost` is there for testing on your PC; remove it before going live if you like.

### 3.5 Do NOT turn on Anonymous sign-in
The rules already refuse anonymous accounts, but leaving it off keeps strangers from creating accounts in bulk.

## Part 4: Create the database

1. **Build → Firestore Database** → **Create database**.
2. Edition: **Standard**. Database ID: leave `(default)`.
3. Location: pick the one closest to you (it can't be changed later).
4. **Start in production mode** (everything locked) → **Create**.

## Part 5: Deploy the security rules

One-time tools on your PC:

```powershell
npm install -g firebase-tools
```
```powershell
firebase login
```
(A browser opens → choose your Google account → Allow.)

In the project folder, tell Firebase which project to use. Open **`.firebaserc`** and replace `your-firebase-project-id` with your real **Project ID** (Project settings → General). Or run:

```powershell
firebase use --add
```
(pick the project → alias `default`).

Then deploy the rules:

```powershell
firebase deploy --only firestore:rules
```

Check: Firebase console → Firestore Database → **Rules** now shows the contents of `firestore.rules`.

What the rules do: only the signed-in owner can read or write `users/{their id}/sync/…`; email accounts must be confirmed; every field, type and size is checked; revisions can only go up one at a time; everything else is denied.

## Part 6: Try it

```powershell
npm run dev
```

1. Open the app → **More → Account & sync** → **Create account** with a real email.
2. Open the confirmation email → tap the link → back in the app tap **I've confirmed it**. Sync turns on.
3. Log some water. Firebase console → Firestore Database → **Data**: you should see `users / (your id) / sync / meta, c0, key`. The `d` field is unreadable text: that is the encrypted copy.
4. Open the app in a second browser (or a private window), sign in with the same account: the water shows up. Change something there: the first window updates within a few seconds.
5. Try **Forgot password?**, **Sign out** and (with a throw-away account) **Delete account**.

## Part 7: Publish the website (optional)

```powershell
npm run build
```
```powershell
firebase deploy --only hosting
```

Your site: `https://YOUR-PROJECT-ID.web.app`. `firebase.json` already sets the security headers (CSP, HSTS, no framing).

## Part 8: App Check (optional, recommended once people use it)

App Check makes Firebase accept requests only from your real website, which blocks scripts and fake clients. The app is ready for it; it just needs a key.

1. Firebase console → **App Check** → **Apps** → your web app → **reCAPTCHA Enterprise** → follow the link to create a site key for your domain(s) → **Save**.
2. Put the site key in `.env.local` (and wherever you keep the other five values):
```
VITE_FIREBASE_APPCHECK_KEY=your-site-key
```
3. Rebuild and redeploy the website. Use it for a day and watch **App Check → APIs → Cloud Firestore**: requests should show as *verified*.
4. Only then press **Enforce** for Cloud Firestore.

Important: enforcing blocks every client that doesn't send an App Check token. The iPhone and Android apps do **not** send one yet (they need the native providers, App Attest and Play Integrity). So: **don't enforce while people use the phone apps for sync**, or their sync stops. Until then the rules in Part 5 are what protects the data.

## Part 9: Run the security-rule tests (optional on your PC; GitHub can run them)

They need **Java 11 or newer** (for the Firestore emulator) and the Firebase CLI from Part 5.

Add this script to `package.json` once:

```json
"test:rules": "firebase emulators:exec --only firestore --project demo-fit-note-rules \"vitest run --config vitest.rules.config.ts\""
```

Then:

```powershell
npm run test:rules
```

The `demo-` project name means the emulator never touches your real project and needs no login.

---

## Staying on the free plan

Spark allows 50,000 document reads and 20,000 writes per day and 1 GB of stored data. One sync is a handful of reads and writes, and a person's whole history is usually well under 1 MB, so a small app stays far below this. If the daily limit is ever hit, sync pauses with a friendly message and continues the next day; nothing is lost because every device keeps its own full copy.

## What the encryption does and doesn't do

Each account's copy is compressed and encrypted (AES-256-GCM) before upload. The key is random, created by the first device, and stored in that account's private area (`users/{id}/sync/key`), which the rules open only to the signed-in owner.

- ✅ Nobody else's account can read it, and the data is never stored as readable text.
- ✅ A leaked export or backup of the data collection alone, without the key documents, is useless.
- ❌ It is **not** end-to-end encryption. Whoever controls the Firebase project (you, as its owner, or Google) can read both the key and the data. Anyone who gets into a person's account (their password, or their unlocked phone) can too.

## If something goes wrong

| What you see | What to check |
| --- | --- |
| "Sync isn't set up in this version" | `.env.local` is missing or a value is empty. Restart `npm run dev` after editing it. |
| "This sign-in method isn't available here" | The provider isn't enabled in Part 3, or you are in the phone app (email only there). |
| Sign-in window opens and closes at once | Your domain is missing from **Authorized domains** (3.4). |
| "Sync isn't allowed for this account yet" | The email isn't confirmed, or the rules weren't deployed (Part 5). |
| "Can't reach the server" | Offline, or the Firestore database wasn't created (Part 4). |
| Sync stopped right after enforcing App Check | See the warning in Part 8: un-enforce, or finish the native App Check setup first. |
