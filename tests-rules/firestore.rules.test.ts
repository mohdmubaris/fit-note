/**
 * Security-rule tests against the local Firestore emulator.
 * Run:  npm run test:rules   (needs Java 11+ and the Firebase CLI; see docs/FIREBASE-SETUP.md)
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { deleteField, increment, serverTimestamp } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

let env: RulesTestEnvironment

// The admin is named in one place only: the SHA-256 of their address in isAdmin() (firestore.rules).
// The tests swap in the hash of a test address, so the real address is never needed here.
const ADMIN_EMAIL = 'owner@fitnote.test'
const REAL_RULES = readFileSync('firestore.rules', 'utf8')
const ADMIN_HASH = /'([a-f0-9]{64})' \/\/ ADMIN_SHA256/.exec(REAL_RULES)?.[1] ?? ''
const RULES = REAL_RULES.replace(/'[a-f0-9]{64}' \/\/ ADMIN_SHA256/, `'${createHash('sha256').update(ADMIN_EMAIL).digest('hex')}' // ADMIN_SHA256`)

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-fit-note-rules', firestore: { rules: RULES } })
})
afterAll(() => env.cleanup())
beforeEach(() => env.clearFirestore())

type Claims = Record<string, unknown>
const password = (verified: boolean): Claims => ({ email: 'a@example.com', email_verified: verified, firebase: { sign_in_provider: 'password' } })
const google: Claims = { email: 'a@example.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } }
const apple: Claims = { email_verified: false, firebase: { sign_in_provider: 'apple.com' } }
const anonymous: Claims = { firebase: { sign_in_provider: 'anonymous' } }

const as = (uid: string | null, claims: Claims = password(true)) => (uid ? env.authenticatedContext(uid, claims) : env.unauthenticatedContext()).firestore()

const ID1 = 'a'.repeat(24)
const ID2 = 'b'.repeat(24)
const KEY = 'A'.repeat(43) + '='
const meta = (rev: number, id = ID1, chunks = 1, extra: Record<string, unknown> = {}) => ({ v: 1, rev, id, chunks, size: 4, at: serverTimestamp(), ...extra })
const chunk = (rev: number, id = ID1, d = 'abcd') => ({ rev, id, d })

/** One upload, the way the app does it: meta + chunks in a single atomic write. */
function upload(db: ReturnType<typeof as>, uid: string, rev: number, id = ID1, chunks = 1, d = 'abcd') {
  const b = db.batch()
  for (let i = 0; i < chunks; i++) b.set(db.doc(`users/${uid}/sync/c${i}`), chunk(rev, id, d))
  b.set(db.doc(`users/${uid}/sync/meta`), meta(rev, id, chunks))
  return b.commit()
}
/** Data that is already there (written with the rules switched off). */
const seed = (uid: string, rev = 1, id = ID1) =>
  env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore()
    await db.doc(`users/${uid}/sync/meta`).set({ v: 1, rev, id, chunks: 1, size: 4, at: new Date() })
    await db.doc(`users/${uid}/sync/c0`).set(chunk(rev, id))
    await db.doc(`users/${uid}/sync/key`).set({ k: KEY, at: new Date() })
  })

describe('owner-only access', () => {
  beforeEach(() => seed('alice'))
  it('the owner reads their own copy and key', async () => {
    await assertSucceeds(as('alice').doc('users/alice/sync/meta').get())
    await assertSucceeds(as('alice').doc('users/alice/sync/c0').get())
    await assertSucceeds(as('alice').doc('users/alice/sync/key').get())
  })
  it("nobody else reads someone's copy or key", async () => {
    await assertFails(as('bob').doc('users/alice/sync/meta').get())
    await assertFails(as('bob').doc('users/alice/sync/c0').get())
    await assertFails(as('bob').doc('users/alice/sync/key').get())
  })
  it('signed-out visitors read nothing', async () => {
    await assertFails(as(null).doc('users/alice/sync/meta').get())
    await assertFails(as(null).doc('users/alice/sync/key').get())
  })
  it("nobody writes into someone else's account", async () => {
    await assertFails(upload(as('bob'), 'alice', 2, ID2))
    await assertFails(as('bob').doc('users/alice/sync/key').set({ k: KEY, at: serverTimestamp() }))
    await assertFails(as('bob').doc('users/alice/sync/meta').delete())
  })
  it('collections cannot be listed, not even by the owner', async () => {
    await assertFails(as('alice').collection('users/alice/sync').get())
    await assertFails(as('alice').collection('users').get())
  })
  it('there is no profile document and no other collection', async () => {
    await assertFails(as('alice').doc('users/alice').get())
    await assertFails(as('alice').doc('users/alice').set({ name: 'Alice' }))
    await assertFails(as('alice').doc('users/alice/private/x').set({ a: 1 }))
    await assertFails(as('alice').doc('anything/x').set({ a: 1 }))
    await assertFails(as(null).doc('anything/x').get())
  })
})

describe('only confirmed-email or Google / Apple accounts may sync', () => {
  it('an email + password account must confirm its address first', async () => {
    await assertFails(upload(as('alice', password(false)), 'alice', 1))
    await assertFails(as('alice', password(false)).doc('users/alice/sync/key').set({ k: KEY, at: serverTimestamp() }))
  })
  it('an unconfirmed account cannot read either', async () => {
    await seed('alice')
    await assertFails(as('alice', password(false)).doc('users/alice/sync/meta').get())
    await assertFails(as('alice', password(false)).doc('users/alice/sync/key').get())
  })
  it('a confirmed account can', () => assertSucceeds(upload(as('alice', password(true)), 'alice', 1)))
  it('a Google sign-in counts as confirmed', () => assertSucceeds(upload(as('alice', google), 'alice', 1)))
  it('an Apple sign-in counts as confirmed', () => assertSucceeds(upload(as('alice', apple), 'alice', 1)))
  it('anonymous and custom sign-ins never qualify', async () => {
    await assertFails(upload(as('alice', anonymous), 'alice', 1))
    await assertFails(upload(as('alice', { firebase: { sign_in_provider: 'custom' } }), 'alice', 1))
  })
  it('but anyone may erase their own data', async () => {
    await seed('alice')
    await assertSucceeds(as('alice', password(false)).doc('users/alice/sync/meta').delete())
    await assertSucceeds(as('alice', password(false)).doc('users/alice/sync/c0').delete())
    await assertSucceeds(as('alice', password(false)).doc('users/alice/sync/key').delete())
  })
})

describe('revisions: no upload overwrites one it has not seen', () => {
  it('the first upload must be revision 1', async () => {
    await assertFails(upload(as('alice'), 'alice', 5))
    await assertSucceeds(upload(as('alice'), 'alice', 1))
  })
  it('the next upload must be exactly one higher', async () => {
    await seed('alice', 3)
    await assertFails(upload(as('alice'), 'alice', 3, ID2)) // same revision again
    await assertFails(upload(as('alice'), 'alice', 5, ID2)) // skipping ahead
    await assertFails(upload(as('alice'), 'alice', 2, ID2)) // going back
    await assertSucceeds(upload(as('alice'), 'alice', 4, ID2))
  })
  it('a chunk cannot be changed without the matching meta document', async () => {
    await seed('alice', 1)
    await assertFails(as('alice').doc('users/alice/sync/c0').set(chunk(1, ID2))) // different upload id
    await assertFails(as('alice').doc('users/alice/sync/c0').set(chunk(2, ID1))) // different revision
    await assertFails(as('alice').doc('users/alice/sync/c1').set(chunk(7, ID2)))
  })
  it('a chunk with no meta document at all is refused', () => assertFails(as('alice').doc('users/alice/sync/c0').set(chunk(1))))
})

describe('field validation and size limits', () => {
  const metaOnly = (data: Record<string, unknown>) => as('alice').doc('users/alice/sync/meta').set(data)
  it('accepts a well-formed meta document', () => assertSucceeds(metaOnly(meta(1))))
  it('refuses unknown fields', () => assertFails(metaOnly(meta(1, ID1, 1, { note: 'hi' }))))
  it('refuses missing fields', () => assertFails(metaOnly({ v: 1, rev: 1, id: ID1, chunks: 1, at: serverTimestamp() })))
  it('refuses another format version', () => assertFails(metaOnly(meta(1, ID1, 1, { v: 2 }))))
  it('refuses a made-up time', () => assertFails(metaOnly(meta(1, ID1, 1, { at: new Date(2020, 0, 1) }))))
  it('refuses wrong types', async () => {
    await assertFails(metaOnly(meta(1, ID1, 1, { rev: '1' })))
    await assertFails(metaOnly(meta(1, ID1, 1, { rev: 1.5 })))
    await assertFails(metaOnly(meta(1, ID1, 1, { size: 'big' })))
    await assertFails(metaOnly(meta(1, 'not-an-id')))
  })
  it('refuses too many chunks or too large a copy', async () => {
    await assertFails(metaOnly(meta(1, ID1, 13)))
    await assertFails(metaOnly(meta(1, ID1, 0)))
    await assertFails(metaOnly(meta(1, ID1, 1, { size: 8_400_001 })))
  })
  it('chunk names are c0 … c11 only', async () => {
    const db = as('alice')
    const b = db.batch()
    b.set(db.doc('users/alice/sync/c12'), chunk(1))
    b.set(db.doc('users/alice/sync/meta'), meta(1))
    await assertFails(b.commit())
    const b2 = db.batch()
    b2.set(db.doc('users/alice/sync/notes'), chunk(1))
    b2.set(db.doc('users/alice/sync/meta'), meta(1))
    await assertFails(b2.commit())
    await assertSucceeds(upload(db, 'alice', 1, ID1, 12))
  })
  it('a chunk holds text only, up to 700,000 characters, and nothing else', async () => {
    await assertSucceeds(upload(as('alice'), 'alice', 1, ID1, 1, 'x'.repeat(700_000)))
    await assertFails(upload(as('alice'), 'alice', 2, ID2, 1, 'x'.repeat(700_001)))
    const db = as('alice')
    const b = db.batch()
    b.set(db.doc('users/alice/sync/c0'), { ...chunk(2, ID2), plain: 'workout notes' })
    b.set(db.doc('users/alice/sync/meta'), meta(2, ID2))
    await assertFails(b.commit())
    const b2 = db.batch()
    b2.set(db.doc('users/alice/sync/c0'), { rev: 2, id: ID2, d: 12345 })
    b2.set(db.doc('users/alice/sync/meta'), meta(2, ID2))
    await assertFails(b2.commit())
  })
})

describe('the encryption key', () => {
  const key = (data: Record<string, unknown>) => as('alice').doc('users/alice/sync/key').set(data)
  it('is created once by the owner', () => assertSucceeds(key({ k: KEY, at: serverTimestamp() })))
  it('must look like a 256-bit key', async () => {
    await assertFails(key({ k: 'short', at: serverTimestamp() }))
    await assertFails(key({ k: 'A'.repeat(44), at: serverTimestamp() }))
    await assertFails(key({ k: 12345, at: serverTimestamp() }))
  })
  it('takes no extra fields', () => assertFails(key({ k: KEY, at: serverTimestamp(), hint: 'x' })))
  it('can never be changed afterwards', async () => {
    await seed('alice')
    await assertFails(key({ k: 'B'.repeat(43) + '=', at: serverTimestamp() }))
    await assertFails(as('alice').doc('users/alice/sync/key').update({ k: deleteField() }))
  })
})

// ───────── admin, profiles, shared templates ─────────
const admin: Claims = { email: ADMIN_EMAIL, email_verified: true, firebase: { sign_in_provider: 'google.com' } }
const asAdmin = () => as('boss', admin)

const MIN5 = 5 * 60_000
const stats = (extra: Record<string, unknown> = {}) => ({
  workouts: 12, sets: 140, volumeKg: 25_300, prs: 4, plans: 2, customPlans: 1, longestStreak: 5, currentStreak: 2,
  lastWorkoutAt: 1_790_000_000_000, best: [{ exercise: 'Bench Press', oneRmKg: 92.5 }], ...extra,
})
const profile = (uid: string, extra: Record<string, unknown> = {}) => ({
  uid, email: 'a@example.com', name: 'Alice', createdAt: 1_700_000_000_000, lastSeen: serverTimestamp(),
  platform: 'web', appVersion: '0.1.0', stats: stats(), ...extra,
})
/** A profile that is already there, last written `agoMs` ago. */
const seedProfile = (uid: string, agoMs = 60 * 60_000) =>
  env.withSecurityRulesDisabled((c) => c.firestore().doc(`profiles/${uid}`).set({ ...profile(uid), lastSeen: new Date(Date.now() - agoMs) }))

const day = (items = 2, name = 'Push day') => ({
  name, items: Array.from({ length: items }, (_, i) => ({ exerciseId: i + 1, exerciseName: 'Exercise ' + (i + 1), sets: 3, reps: 10, rest: 90 })),
})
const template = (uid: string, slot = 0, extra: Record<string, unknown> = {}) => ({
  id: `${uid}_${slot}`, ownerUid: uid, ownerName: 'Alice', name: 'Push / Pull', emoji: '🔁', days: [day()],
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(), featured: false, uses: 0, ...extra,
})
const seedTemplate = (uid: string, slot = 0, extra: Record<string, unknown> = {}) =>
  env.withSecurityRulesDisabled((c) => c.firestore().doc(`templates/${uid}_${slot}`).set({ ...template(uid, slot), createdAt: new Date(), updatedAt: new Date(), ...extra }))
/** The same object without one field. */
const without = (o: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key))

describe('the admin account', () => {
  it('is named in the rules', () => { if (!ADMIN_HASH) throw new Error('ADMIN_SHA256 not found in isAdmin() in firestore.rules') })
  it("reads every person's synced copy, key included, and may list it", async () => {
    await seed('alice')
    await assertSucceeds(asAdmin().doc('users/alice/sync/meta').get())
    await assertSucceeds(asAdmin().doc('users/alice/sync/c0').get())
    await assertSucceeds(asAdmin().doc('users/alice/sync/key').get())
    await assertSucceeds(asAdmin().collection('users/alice/sync').get())
  })
  it("never writes into anyone's synced data", async () => {
    await seed('alice')
    await assertFails(upload(asAdmin(), 'alice', 2, ID2))
    await assertFails(asAdmin().doc('users/alice/sync/c0').set(chunk(1)))
    await assertFails(asAdmin().doc('users/alice/sync/meta').delete())
    await assertFails(asAdmin().doc('users/alice/sync/key').delete())
    await assertFails(asAdmin().doc('users/bob/sync/key').set({ k: KEY, at: serverTimestamp() }))
    await assertFails(asAdmin().doc('users/alice').set({ note: 'x' }))
  })
  it('needs the exact address, and it must be confirmed', async () => {
    await seed('alice')
    await seedProfile('alice')
    const unconfirmed = as('boss', { email: ADMIN_EMAIL, email_verified: false, firebase: { sign_in_provider: 'password' } })
    const lookalike = as('boss', { email: 'x' + ADMIN_EMAIL, email_verified: true, firebase: { sign_in_provider: 'google.com' } })
    const noEmail = as('boss', { email_verified: true, firebase: { sign_in_provider: 'google.com' } })
    for (const db of [unconfirmed, lookalike, noEmail, as('bob', google), as(null)]) {
      await assertFails(db.doc('users/alice/sync/key').get())
      await assertFails(db.doc('users/alice/sync/meta').get())
      await assertFails(db.collection('users/alice/sync').get())
      await assertFails(db.collection('profiles').get())
      await assertFails(db.doc('profiles/alice').get())
    }
  })
  it('a confirmed e-mail + password sign-in with the admin address is the admin too', async () => {
    await seedProfile('alice')
    await assertSucceeds(as('boss', { email: ADMIN_EMAIL, email_verified: true, firebase: { sign_in_provider: 'password' } }).collection('profiles').get())
  })
  it('still cannot use collections that do not exist', async () => {
    await assertFails(asAdmin().doc('anything/x').get())
    await assertFails(asAdmin().doc('anything/x').set({ a: 1 }))
  })
})

describe('profiles', () => {
  const put = (data: Record<string, unknown>, uid = 'alice', claims: Claims = password(true)) => as(uid, claims).doc(`profiles/${uid}`).set(data)
  it('the owner creates and reads their own profile', async () => {
    await assertSucceeds(put(profile('alice')))
    await assertSucceeds(as('alice').doc('profiles/alice').get())
  })
  it('accepts a body weight, five best lifts and an empty e-mail (Apple)', async () => {
    const best = Array.from({ length: 5 }, (_, i) => ({ exercise: 'Lift ' + i, oneRmKg: 100 + i }))
    await assertSucceeds(put(profile('alice', { email: '', stats: stats({ bodyWeightKg: 72.4, best }) }), 'alice', apple))
  })
  it('nobody else reads or writes it, and only the admin lists', async () => {
    await seedProfile('alice')
    await assertFails(as('bob').doc('profiles/alice').get())
    await assertFails(as(null).doc('profiles/alice').get())
    await assertFails(as('bob').doc('profiles/alice').set(profile('alice')))
    await assertFails(as('bob').doc('profiles/alice').delete())
    await assertFails(as('alice').collection('profiles').get())
    await assertSucceeds(asAdmin().collection('profiles').get())
    await assertSucceeds(asAdmin().doc('profiles/alice').get())
  })
  it('the admin cannot write profiles, only remove them', async () => {
    await seedProfile('alice')
    await assertFails(asAdmin().doc('profiles/alice').set(profile('alice')))
    await assertFails(asAdmin().doc('profiles/alice').update({ name: 'Changed' }))
    await assertSucceeds(asAdmin().doc('profiles/alice').delete())
  })
  it('the owner may erase their own, even before confirming the e-mail', async () => {
    await seedProfile('alice')
    await assertSucceeds(as('alice', password(false)).doc('profiles/alice').delete())
  })
  it('needs a confirmed account', async () => {
    await assertFails(put(profile('alice'), 'alice', password(false)))
    await assertFails(put(profile('alice', { email: '' }), 'alice', anonymous))
  })
  it("the uid and the e-mail must be the signed-in account's", async () => {
    await assertFails(put(profile('bob')))
    await assertFails(put(profile('alice', { email: 'someone@else.com' })))
    await assertFails(put(profile('alice', { email: ADMIN_EMAIL })))
  })
  it('refuses unknown, missing and wrongly typed fields', async () => {
    await assertFails(put(profile('alice', { role: 'admin' })))
    await assertFails(put(without(profile('alice'), 'name')))
    await assertFails(put(profile('alice', { name: 'x'.repeat(81) })))
    await assertFails(put(profile('alice', { name: 42 })))
    await assertFails(put(profile('alice', { platform: 'windows' })))
    await assertFails(put(profile('alice', { appVersion: 'x'.repeat(21) })))
    await assertFails(put(profile('alice', { lastSeen: new Date(2020, 0, 1) })))
    await assertFails(put(profile('alice', { createdAt: 'yesterday' })))
    await assertFails(put(profile('alice', { createdAt: Date.now() + 3 * 86_400_000 })))
    await assertFails(put(profile('alice', { stats: 'lots' })))
  })
  it('checks the totals', async () => {
    await assertFails(put(profile('alice', { stats: stats({ workouts: -1 }) })))
    await assertFails(put(profile('alice', { stats: stats({ workouts: 1.5 }) })))
    await assertFails(put(profile('alice', { stats: stats({ sets: '140' }) })))
    await assertFails(put(profile('alice', { stats: stats({ prs: 100_000_001 }) })))
    await assertFails(put(profile('alice', { stats: stats({ volumeKg: -5 }) })))
    await assertFails(put(profile('alice', { stats: stats({ bodyWeightKg: 5000 }) })))
    await assertFails(put(profile('alice', { stats: stats({ notes: 'my diary' }) })))
    await assertFails(put(profile('alice', { stats: without(stats(), 'prs') })))
  })
  it('checks the best-lift list', async () => {
    const lift = { exercise: 'Squat', oneRmKg: 140 }
    await assertSucceeds(put(profile('alice', { stats: stats({ best: [] }) })))
    await assertFails(put(profile('bob', { stats: stats({ best: Array.from({ length: 6 }, () => lift) }) }), 'bob'))
    await assertFails(put(profile('bob', { stats: stats({ best: [lift, { exercise: 'x'.repeat(81), oneRmKg: 1 }] }) }), 'bob'))
    await assertFails(put(profile('bob', { stats: stats({ best: [lift, lift, lift, lift, { exercise: 'Row', oneRmKg: '90' }] }) }), 'bob'))
    await assertFails(put(profile('bob', { stats: stats({ best: [{ ...lift, video: 'http://x' }] }) }), 'bob'))
    await assertFails(put(profile('bob', { stats: stats({ best: 'Squat' }) }), 'bob'))
  })
  it('updates keep the join date and are limited to one every 5 minutes', async () => {
    await seedProfile('alice', 60 * 60_000)
    await assertFails(put(profile('alice', { createdAt: 1_700_000_000_001 })))
    await assertSucceeds(put(profile('alice', { name: 'Alice B' })))
    // written just now → the next write has to wait
    await assertFails(put(profile('alice', { name: 'Alice C' })))
    await seedProfile('bob', MIN5 - 60_000)
    await assertFails(put(profile('bob'), 'bob'))
    await seedProfile('carol', MIN5 + 60_000)
    await assertSucceeds(put(profile('carol'), 'carol'))
  })
})

describe('shared templates', () => {
  const create = (data: Record<string, unknown>, uid = 'alice', slot = 0, claims: Claims = password(true)) => as(uid, claims).doc(`templates/${uid}_${slot}`).set(data)
  it('a confirmed account shares a plan', async () => {
    await assertSucceeds(create(template('alice')))
    await assertSucceeds(create(template('alice', 19), 'alice', 19))
    await assertSucceeds(create(template('carol', 3, { days: Array.from({ length: 7 }, () => day(15)) }), 'carol', 3, google))
  })
  it('signed-in confirmed people read and list (with a limit); nobody else does', async () => {
    await seedTemplate('alice')
    await assertSucceeds(as('bob').doc('templates/alice_0').get())
    await assertSucceeds(as('bob', google).collection('templates').orderBy('createdAt', 'desc').limit(50).get())
    await assertSucceeds(as('bob').collection('templates').where('featured', '==', true).limit(30).get())
    await assertSucceeds(as('bob').collection('templates').where('ownerUid', '==', 'bob').limit(30).get())
    await assertFails(as('bob').collection('templates').get()) // no limit
    await assertFails(as('bob').collection('templates').limit(101).get())
    await assertFails(as(null).doc('templates/alice_0').get())
    await assertFails(as(null).collection('templates').limit(10).get())
    await assertFails(as('bob', password(false)).doc('templates/alice_0').get())
    await assertFails(as('bob', anonymous).collection('templates').limit(10).get())
    await assertSucceeds(asAdmin().collection('templates').get())
  })
  it('needs a confirmed account to share', async () => {
    await assertFails(create(template('alice'), 'alice', 0, password(false)))
    await assertFails(create(template('alice'), 'alice', 0, anonymous))
  })
  it('the id is "<your uid>_<slot 0…19>": at most 20 per person, never under another name', async () => {
    await assertFails(create(template('alice', 20), 'alice', 20))
    await assertFails(as('alice').doc('templates/whatever').set({ ...template('alice'), id: 'whatever' }))
    await assertFails(as('alice').doc('templates/bob_0').set({ ...template('alice'), id: 'bob_0' }))
    await assertFails(as('alice').doc('templates/bob_0').set(template('bob')))
    await assertFails(as('alice').doc('templates/alice_0_1').set({ ...template('alice'), id: 'alice_0_1' }))
    await assertFails(create(template('alice', 0, { id: 'alice_1' })))
    await assertFails(create(template('alice', 0, { ownerUid: 'bob' })))
  })
  it('starts unfeatured with no uses, stamped with the server time', async () => {
    await assertFails(create(template('alice', 0, { featured: true })))
    await assertFails(create(template('alice', 0, { uses: 500 })))
    await assertFails(create(template('alice', 0, { createdAt: new Date(2020, 0, 1) })))
    await assertFails(create(template('alice', 0, { updatedAt: new Date(2020, 0, 1) })))
  })
  it('checks the shape and the sizes', async () => {
    await assertFails(create(template('alice', 0, { name: '' })))
    await assertFails(create(template('alice', 0, { name: 'x'.repeat(51) })))
    await assertFails(create(template('alice', 0, { name: 7 })))
    await assertFails(create(template('alice', 0, { ownerName: '' })))
    await assertFails(create(template('alice', 0, { ownerName: 'x'.repeat(61) })))
    await assertFails(create(template('alice', 0, { emoji: 'x'.repeat(33) })))
    await assertFails(create(template('alice', 0, { days: [] })))
    await assertFails(create(template('alice', 0, { days: 'monday' })))
    await assertFails(create(template('alice', 0, { days: Array.from({ length: 8 }, () => day()) })))
    await assertFails(create(template('alice', 0, { days: [day(16)] })))
    await assertFails(create(template('alice', 0, { days: [day(0)] })))
    await assertFails(create(template('alice', 0, { days: [day(), day(2, 'x'.repeat(41))] })))
    await assertFails(create(template('alice', 0, { days: [day(), { ...day(), note: 'x' }] })))
    await assertFails(create(template('alice', 0, { days: [day(), day(), day(), day(), day(), day(), { name: 'Sunday', items: 'rest' }] })))
    await assertFails(create(template('alice', 0, { description: 'x' })))
    await assertFails(create(without(template('alice'), 'emoji')))
  })
  it('the owner edits the content but not featured / uses / owner / creation time', async () => {
    await seedTemplate('alice')
    const mine = as('alice').doc('templates/alice_0')
    await assertSucceeds(mine.update({ name: 'New name', emoji: '💪', days: [day(3), day(1, 'Pull day')], ownerName: 'Alice B', updatedAt: serverTimestamp() }))
    await assertFails(mine.update({ name: 'No time stamp' }))
    await assertFails(mine.update({ featured: true, updatedAt: serverTimestamp() }))
    await assertFails(mine.update({ uses: 999, updatedAt: serverTimestamp() }))
    await assertFails(mine.update({ ownerUid: 'bob', updatedAt: serverTimestamp() }))
    await assertFails(mine.update({ createdAt: serverTimestamp(), updatedAt: serverTimestamp() }))
    await assertFails(mine.update({ name: 'x'.repeat(51), updatedAt: serverTimestamp() }))
    await assertFails(mine.update({ days: [day(16)], updatedAt: serverTimestamp() }))
    await assertFails(mine.update({ extra: 1, updatedAt: serverTimestamp() }))
    // replacing the whole document is an update too: the creation time must stay as it is
    await assertFails(mine.set(template('alice')))
  })
  it("nobody edits or deletes someone else's template", async () => {
    await seedTemplate('alice')
    const theirs = as('bob').doc('templates/alice_0')
    await assertFails(theirs.update({ name: 'Hacked', updatedAt: serverTimestamp() }))
    await assertFails(theirs.update({ featured: true }))
    await assertFails(theirs.delete())
    await assertFails(as(null).doc('templates/alice_0').delete())
  })
  it('the owner deletes their own; the admin deletes any', async () => {
    await seedTemplate('alice')
    await seedTemplate('alice', 1)
    await assertSucceeds(as('alice').doc('templates/alice_0').delete())
    await assertSucceeds(asAdmin().doc('templates/alice_1').delete())
  })
  it('the admin features and unfeatures, and changes nothing else', async () => {
    await seedTemplate('alice')
    const t = asAdmin().doc('templates/alice_0')
    await assertSucceeds(t.update({ featured: true }))
    await assertSucceeds(t.update({ featured: false }))
    await assertFails(t.update({ featured: 'yes' }))
    await assertFails(t.update({ featured: true, name: 'Renamed' }))
    await assertFails(t.update({ uses: 1000 }))
    await assertFails(t.update({ ownerUid: 'boss' }))
    await assertFails(asAdmin().doc('templates/alice_5').set(template('alice', 5)))
  })

  describe('counting uses', () => {
    const use = (uid: string, by = 1, claims: Claims = password(true), withMarker = true) => {
      const db = as(uid, claims)
      const b = db.batch()
      if (withMarker) b.set(db.doc(`templates/alice_0/uses/${uid}`), { at: serverTimestamp() })
      b.update(db.doc('templates/alice_0'), { uses: increment(by) })
      return b.commit()
    }
    beforeEach(() => seedTemplate('alice', 0, { uses: 4 }))
    it('one use per person, together with their marker', async () => {
      await assertSucceeds(use('bob'))
      await assertFails(use('bob')) // a second time
      await assertSucceeds(use('carol', 1, google))
    })
    it('is +1 exactly, and never without the marker', async () => {
      await assertFails(use('bob', 2))
      await assertFails(use('bob', -1))
      await assertFails(use('bob', 1, password(true), false))
      await assertFails(as('bob').doc('templates/alice_0').update({ uses: 5 }))
    })
    it('the marker alone is refused, and so is a marker for someone else', async () => {
      await assertFails(as('bob').doc('templates/alice_0/uses/bob').set({ at: serverTimestamp() }))
      const db = as('bob')
      const b = db.batch()
      b.set(db.doc('templates/alice_0/uses/carol'), { at: serverTimestamp() })
      b.update(db.doc('templates/alice_0'), { uses: increment(1) })
      await assertFails(b.commit())
      const b2 = db.batch()
      b2.set(db.doc('templates/alice_0/uses/bob'), { at: serverTimestamp(), note: 'x' })
      b2.update(db.doc('templates/alice_0'), { uses: increment(1) })
      await assertFails(b2.commit())
    })
    it('needs a confirmed account, and markers cannot be removed to count again', async () => {
      await assertFails(use('bob', 1, password(false)))
      await assertFails(use('bob', 1, anonymous))
      await assertSucceeds(use('bob'))
      await assertFails(as('bob').doc('templates/alice_0/uses/bob').delete())
      await assertFails(as('bob').collection('templates/alice_0/uses').get())
      await assertSucceeds(asAdmin().collection('templates/alice_0/uses').get())
    })
  })
})
