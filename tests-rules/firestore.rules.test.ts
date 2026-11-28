/**
 * Security-rule tests against the local Firestore emulator.
 * Run:  npm run test:rules   (needs Java 11+ and the Firebase CLI; see docs/FIREBASE-SETUP.md)
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { readFileSync } from 'node:fs'
import { deleteField, serverTimestamp } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-fit-note-rules', firestore: { rules: readFileSync('firestore.rules', 'utf8') } })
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
