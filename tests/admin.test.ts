import { describe, expect, it } from 'vitest'
import {
  buildOverview, defaultDir, displayName, filterUsers, fmtAgo, fmtSet, leaderboard, liftLeaderboards, parseProfile, showValue,
  signupsPerWeek, sortUsers, toMillis, viewSnapshot, type AdminUser,
} from '../src/admin/logic'
import type { PlanDay } from '../src/db/types'
import { DAY, dayKey, startOfWeek } from '../src/logic/dates'
import { MAX_TEMPLATE_DAYS, MAX_TEMPLATE_ITEMS, parseTemplate, sortTemplates, toPlanDays, toTemplateDays, type CommunityTemplate } from '../src/sync/community'
import type { Snapshot } from '../src/sync/core'
import { buildProfileStats, detectPlatform, type ProfileStats, type ProfileStatsInput } from '../src/sync/profile'

// ───────── buildProfileStats ─────────
const at = (y: number, m: number, d: number, h = 18) => new Date(y, m - 1, d, h).getTime()
const NAMES = new Map<number, string>([[1, 'Bench Press'], [2, 'Squat'], [3, 'Plank'], [4, 'Deadlift'], [5, 'Row'], [6, 'Curl'], [7, 'Press']])

function input(extra: Partial<ProfileStatsInput> = {}): ProfileStatsInput {
  return { workouts: [], sets: [], plans: [], body: [], exerciseNames: NAMES, today: '2026-11-28', ...extra }
}
const set = (workoutId: number, exerciseId: number, kg: number | undefined, reps: number | undefined, extra: Record<string, unknown> = {}) =>
  ({ workoutId, exerciseId, kg, reps, done: 1, ...extra })

describe('buildProfileStats', () => {
  it('is all zeros for a new account', () => {
    expect(buildProfileStats(input())).toEqual({
      workouts: 0, sets: 0, volumeKg: 0, prs: 0, plans: 0, customPlans: 0, longestStreak: 0, currentStreak: 0, lastWorkoutAt: 0, best: [],
    } satisfies ProfileStats)
  })

  it('counts finished workouts and their finished sets only', () => {
    const s = buildProfileStats(input({
      workouts: [
        { id: 1, startedAt: at(2026, 11, 26), endedAt: at(2026, 11, 26, 19) },
        { id: 2, startedAt: at(2026, 11, 27), endedAt: at(2026, 11, 27, 19) },
        { id: 3, startedAt: at(2026, 11, 28) }, // still going
        { id: 4, startedAt: at(2026, 11, 20), endedAt: at(2026, 11, 20, 19), del: 1 }, // deleted
      ],
      sets: [
        set(1, 1, 100, 5), // 500
        set(1, 1, 60, 10, { warm: 1 }), // warm-up: a set, but no volume
        set(1, 1, 100, 5, { done: 0 }), // not done
        set(2, 2, 120, 3, { isPR: 1 }), // 360
        set(2, 2, 50, 5, { del: 1 }), // deleted
        set(3, 2, 200, 1), // unfinished workout
        set(4, 2, 300, 1), // deleted workout
      ],
    }))
    expect(s.workouts).toBe(2)
    expect(s.sets).toBe(3)
    expect(s.volumeKg).toBe(860)
    expect(s.prs).toBe(1)
    expect(s.lastWorkoutAt).toBe(at(2026, 11, 27))
  })

  it('works out the longest and the current streak', () => {
    const day = (d: number, id: number) => ({ id, startedAt: at(2026, 11, d), endedAt: at(2026, 11, d, 19) })
    const workouts = [day(10, 1), day(11, 2), day(12, 3), day(13, 4), day(26, 5), day(27, 6)]
    expect(buildProfileStats(input({ workouts, today: '2026-11-28' }))).toMatchObject({ longestStreak: 4, currentStreak: 2 })
    expect(buildProfileStats(input({ workouts, today: '2026-11-30' }))).toMatchObject({ longestStreak: 4, currentStreak: 0 })
  })

  it('lists the top five lifts by estimated one-rep max, best first', () => {
    const workouts = [{ id: 1, startedAt: at(2026, 11, 1), endedAt: at(2026, 11, 1, 19) }]
    const s = buildProfileStats(input({
      workouts,
      sets: [
        set(1, 1, 100, 1), // 100
        set(1, 1, 90, 10), // 120 ← best bench
        set(1, 2, 150, 1), // 150
        set(1, 2, 400, 1, { warm: 1 }), // warm-ups never count
        set(1, 3, undefined, 60), // body-weight reps: no 1RM
        set(1, 4, 180, 1),
        set(1, 5, 80, 1),
        set(1, 6, 40, 1),
        set(1, 7, 60, 1),
        set(1, 99, 500, 1), // exercise with no name
      ],
    }))
    expect(s.best).toEqual([
      { exercise: 'Deadlift', oneRmKg: 180 }, { exercise: 'Squat', oneRmKg: 150 }, { exercise: 'Bench Press', oneRmKg: 120 },
      { exercise: 'Row', oneRmKg: 80 }, { exercise: 'Press', oneRmKg: 60 },
    ])
  })

  it('tells custom plans from unchanged built-in ones', () => {
    const ppl: PlanDay[] = [{ name: 'Push', items: [{ exerciseId: 1, sets: 4, reps: 8, rest: 120 }] }]
    const mine: PlanDay[] = [{ name: 'Push', items: [{ exerciseId: 1, sets: 5, reps: 5, rest: 180 }] }]
    const s = buildProfileStats(input({
      plans: [{ name: 'PPL', days: ppl }, { name: 'My 5x5', days: mine }, { name: 'Old', days: mine, del: 1 }],
      builtinPlans: [{ days: ppl }],
    }))
    expect(s.plans).toBe(2)
    expect(s.customPlans).toBe(1)
    // with no list of built-in plans, every plan counts as custom
    expect(buildProfileStats(input({ plans: [{ name: 'PPL', days: ppl }] })).customPlans).toBe(1)
  })

  it('takes the latest body weight, and leaves the field out when there is none', () => {
    const s = buildProfileStats(input({
      body: [{ at: 100, weightKg: 80.04 }, { at: 300, weightKg: 78.26 }, { at: 400 }, { at: 500, weightKg: 70, del: 1 }],
    }))
    expect(s.bodyWeightKg).toBe(78.3)
    expect('bodyWeightKg' in buildProfileStats(input())).toBe(false)
  })

  it('only produces whole, non-negative numbers the security rules accept', () => {
    const s = buildProfileStats(input({
      workouts: [{ id: 1, startedAt: at(2026, 11, 1), endedAt: at(2026, 11, 1, 19) }],
      sets: [set(1, 1, 42.5, 7), set(1, 2, 33.3, 3)],
    }))
    for (const k of ['workouts', 'sets', 'volumeKg', 'prs', 'plans', 'customPlans', 'longestStreak', 'currentStreak', 'lastWorkoutAt'] as const) {
      expect(Number.isInteger(s[k]), k).toBe(true)
      expect(s[k]).toBeGreaterThanOrEqual(0)
    }
    expect(s.volumeKg).toBe(Math.round(42.5 * 7 + 33.3 * 3))
    expect(s.best.length).toBeLessThanOrEqual(5)
  })
})

describe('detectPlatform', () => {
  it('recognises the desktop shell, the phone apps and the web', () => {
    expect(detectPlatform({ fitDesktop: {} })).toBe('desktop')
    expect(detectPlatform({ Capacitor: { getPlatform: () => 'ios' } })).toBe('ios')
    expect(detectPlatform({ Capacitor: { getPlatform: () => 'android' } })).toBe('android')
    expect(detectPlatform({ Capacitor: { getPlatform: () => 'web' } })).toBe('web')
    expect(detectPlatform({})).toBe('web')
    expect(detectPlatform(null)).toBe('web')
  })
})

// ───────── templates ─────────
const item = (exerciseId: number, exerciseName: string, sets = 3, reps = 10, rest = 90) => ({ exerciseId, exerciseName, sets, reps, rest })
const tpl = (days: CommunityTemplate['days'], extra: Partial<CommunityTemplate> = {}): CommunityTemplate => ({
  id: 'u1_0', ownerUid: 'u1', ownerName: 'Alice', name: 'Plan', emoji: '🔁', days, createdAt: 1000, updatedAt: 1000, featured: false, uses: 0, ...extra,
})
const CUSTOM = 1_800_000_000_000_123 // a custom exercise id (far above the built-in range)

describe('toPlanDays', () => {
  const known = new Set([1, 2, 3, 777_777_777_777])
  // the Plans screen passes lower-cased names
  const byName = new Map<string, number>([['bench press', 1], ['squat', 2], ['landmine twist', 777_777_777_777]])

  it('keeps built-in ids as they are', () => {
    expect(toPlanDays(tpl([{ name: 'A', items: [item(1, 'Bench Press', 4, 8, 120), item(2, 'Squat')] }]), known, byName)).toEqual([
      { name: 'A', items: [{ exerciseId: 1, sets: 4, reps: 8, rest: 120 }, { exerciseId: 2, sets: 3, reps: 10, rest: 90 }] },
    ])
  })
  it("finds someone else's custom exercise by name, whatever the letter case", () => {
    const days = toPlanDays(tpl([{ name: 'A', items: [item(CUSTOM, '  Landmine Twist ')] }]), known, byName)
    expect(days[0].items[0].exerciseId).toBe(777_777_777_777)
  })
  it('also accepts a map keyed by the exact name', () => {
    const days = toPlanDays(tpl([{ name: 'A', items: [item(CUSTOM, 'Sled Push')] }]), known, new Map([['Sled Push', 3]]))
    expect(days[0].items[0].exerciseId).toBe(3)
  })
  it('falls back to the name when a built-in id is unknown on this device', () => {
    const days = toPlanDays(tpl([{ name: 'A', items: [item(150, 'Squat')] }]), known, byName)
    expect(days[0].items[0].exerciseId).toBe(2)
  })
  it('uses your own custom exercise by id when the name was changed', () => {
    const days = toPlanDays(tpl([{ name: 'A', items: [item(777_777_777_777, 'Renamed since')] }]), known, byName)
    expect(days[0].items[0].exerciseId).toBe(777_777_777_777)
  })
  it('skips what it cannot find, and days left empty', () => {
    const days = toPlanDays(tpl([
      { name: 'A', items: [item(CUSTOM, 'Unknown move'), item(1, 'Bench Press')] },
      { name: 'B', items: [item(CUSTOM, 'Unknown move')] },
      { name: 'C', items: [item(2, 'Squat')] },
    ]), known, byName)
    expect(days.map((d) => d.name)).toEqual(['A', 'C'])
    expect(days[0].items).toHaveLength(1)
  })
  it('returns plain plan items (no names) with sane numbers', () => {
    const wild = { exerciseId: 1, exerciseName: 'Bench Press', sets: 999, reps: -4, rest: 1e9 }
    const odd = { exerciseId: 2, exerciseName: 'Squat', sets: Number.NaN, reps: 2.6, rest: 45.2 }
    const [day] = toPlanDays(tpl([{ name: '', items: [wild, odd] }]), known, byName)
    expect(day.name).toBe('Day 1')
    expect(day.items).toEqual([{ exerciseId: 1, sets: 20, reps: 1, rest: 3600 }, { exerciseId: 2, sets: 3, reps: 3, rest: 45 }])
  })
  it('never returns more than 7 days of 15 exercises', () => {
    const big = tpl(Array.from({ length: 12 }, (_, i) => ({ name: 'D' + i, items: Array.from({ length: 40 }, () => item(1, 'Bench Press')) })))
    const days = toPlanDays(big, known, byName)
    expect(days).toHaveLength(MAX_TEMPLATE_DAYS)
    expect(days.every((d) => d.items.length === MAX_TEMPLATE_ITEMS)).toBe(true)
  })
})

describe('toTemplateDays (what gets shared)', () => {
  const names = new Map<number, string>([[1, 'Bench Press'], [CUSTOM, '  Landmine Twist  ']])
  it('adds the exercise names and trims text', () => {
    const days: PlanDay[] = [{ name: '  Push day  ', items: [{ exerciseId: 1, sets: 4, reps: 8, rest: 120 }, { exerciseId: CUSTOM, sets: 3, reps: 12, rest: 60 }] }]
    expect(toTemplateDays(days, names)).toEqual([{
      name: 'Push day',
      items: [{ exerciseId: 1, exerciseName: 'Bench Press', sets: 4, reps: 8, rest: 120 }, { exerciseId: CUSTOM, exerciseName: 'Landmine Twist', sets: 3, reps: 12, rest: 60 }],
    }])
  })
  it('leaves out exercises without a name and days without exercises, and respects the limits', () => {
    const one = { exerciseId: 1, sets: 3, reps: 10, rest: 90 }
    const days: PlanDay[] = [
      { name: 'Ghosts', items: [{ exerciseId: 424242, sets: 3, reps: 10, rest: 90 }] },
      ...Array.from({ length: 10 }, () => ({ name: 'x'.repeat(100), items: Array.from({ length: 30 }, () => one) })),
    ]
    const out = toTemplateDays(days, names)
    expect(out).toHaveLength(MAX_TEMPLATE_DAYS)
    expect(out.every((d) => d.items.length === MAX_TEMPLATE_ITEMS && d.name.length === 40)).toBe(true)
  })
  it('a shared plan comes back the same on another device', () => {
    const days: PlanDay[] = [{ name: 'Push', items: [{ exerciseId: 1, sets: 4, reps: 8, rest: 120 }] }]
    expect(toPlanDays(tpl(toTemplateDays(days, names)), new Set([1]), new Map())).toEqual(days)
  })
})

describe('parseTemplate / sortTemplates', () => {
  const raw = {
    id: 'u1_0', ownerUid: 'u1', ownerName: ' Alice ', name: ' Push Pull ', emoji: '🔁',
    days: [{ name: 'A', items: [item(1, 'Bench Press')] }], createdAt: { toMillis: () => 5000 }, updatedAt: { toMillis: () => 6000 }, featured: true, uses: 3,
  }
  it('reads a stored document, turning server times into ms', () => {
    expect(parseTemplate('u1_0', raw)).toEqual(tpl([{ name: 'A', items: [item(1, 'Bench Press')] }], {
      ownerName: 'Alice', name: 'Push Pull', createdAt: 5000, updatedAt: 6000, featured: true, uses: 3,
    }))
  })
  it('refuses documents it cannot use and repairs what it can', () => {
    expect(parseTemplate('x', null)).toBeNull()
    expect(parseTemplate('x', { ...raw, name: '' })).toBeNull()
    expect(parseTemplate('x', { ...raw, days: [] })).toBeNull()
    expect(parseTemplate('x', { ...raw, days: [{ name: 'A', items: ['junk', 7, null] }] })).toBeNull()
    const t = parseTemplate('x', { ...raw, ownerName: 5, emoji: null, featured: 'yes', uses: -4, createdAt: null, days: [{ items: [{ exerciseName: 'Row', sets: 'many' }] }] })!
    expect(t).toMatchObject({ ownerName: 'Fit Note user', emoji: '📋', featured: false, uses: 0, createdAt: 0 })
    expect(t.days).toEqual([{ name: 'Day 1', items: [{ exerciseId: 0, exerciseName: 'Row', sets: 3, reps: 10, rest: 90 }] }])
  })
  it('puts featured first, then the newest', () => {
    const a = tpl([], { id: 'a', createdAt: 100 })
    const b = tpl([], { id: 'b', createdAt: 300 })
    const c = tpl([], { id: 'c', createdAt: 200, featured: true })
    expect(sortTemplates([a, b, c]).map((t) => t.id)).toEqual(['c', 'b', 'a'])
  })
})

// ───────── admin: users ─────────
const NOW = at(2026, 11, 28, 12) // a Saturday
const stats = (extra: Partial<ProfileStats> = {}): ProfileStats => ({
  workouts: 0, sets: 0, volumeKg: 0, prs: 0, plans: 0, customPlans: 0, longestStreak: 0, currentStreak: 0, lastWorkoutAt: 0, best: [], ...extra,
})
const user = (uid: string, extra: Partial<AdminUser> = {}, s: Partial<ProfileStats> = {}): AdminUser => ({
  uid, email: `${uid}@example.com`, name: uid[0].toUpperCase() + uid.slice(1), createdAt: NOW - 100 * DAY, lastSeen: NOW - 100 * DAY,
  platform: 'web', appVersion: '0.1.0', stats: stats(s), ...extra,
})
const USERS = [
  user('alice', { lastSeen: NOW - DAY, createdAt: NOW - 2 * DAY, platform: 'ios' }, { workouts: 50, sets: 600, prs: 12, longestStreak: 9, volumeKg: 90_000, customPlans: 1, best: [{ exercise: 'Bench Press', oneRmKg: 100 }, { exercise: 'Squat', oneRmKg: 140 }] }),
  user('bob', { lastSeen: NOW - 10 * DAY, createdAt: NOW - 20 * DAY, platform: 'android' }, { workouts: 80, sets: 900, prs: 5, longestStreak: 30, volumeKg: 150_000, customPlans: 4, best: [{ exercise: 'bench press', oneRmKg: 120 }, { exercise: 'Deadlift', oneRmKg: 200 }] }),
  user('carol', { lastSeen: NOW - 45 * DAY, name: '', email: 'carol@example.com' }, { workouts: 3, sets: 30, best: [{ exercise: 'Bench Press', oneRmKg: 60 }] }),
  user('dave', { name: '', email: '' }),
]

describe('parseProfile', () => {
  it('reads a profile document', () => {
    const u = parseProfile('u1', {
      uid: 'u1', email: 'a@example.com', name: 'Alice', createdAt: 1_700_000_000_000, lastSeen: { toMillis: () => 1_790_000_000_000 }, platform: 'android', appVersion: '1.2.0',
      stats: { workouts: 12, sets: 140, volumeKg: 25_300, prs: 4, plans: 2, customPlans: 1, longestStreak: 5, currentStreak: 2, lastWorkoutAt: 1_789_000_000_000, best: [{ exercise: 'Squat', oneRmKg: 140.5 }], bodyWeightKg: 72.4 },
    })
    expect(u).toMatchObject({ uid: 'u1', email: 'a@example.com', name: 'Alice', createdAt: 1_700_000_000_000, lastSeen: 1_790_000_000_000, platform: 'android', appVersion: '1.2.0' })
    expect(u.stats).toMatchObject({ workouts: 12, volumeKg: 25_300, best: [{ exercise: 'Squat', oneRmKg: 140.5 }], bodyWeightKg: 72.4 })
  })
  it('never throws on odd data', () => {
    for (const raw of [null, undefined, 'text', 7, [], { stats: 'x' }, { stats: { best: 'x', workouts: 'many' }, platform: 'toaster', createdAt: 'soon' }]) {
      const u = parseProfile('u9', raw)
      expect(u).toMatchObject({ uid: 'u9', email: '', name: '', createdAt: 0, lastSeen: 0, platform: 'web' })
      expect(u.stats).toEqual(stats())
    }
    const u = parseProfile('u9', { stats: { best: [{ exercise: 'Row', oneRmKg: 80 }, { exercise: '', oneRmKg: 5 }, 'junk', { exercise: 'Curl' }, ...Array.from({ length: 9 }, () => ({ exercise: 'X', oneRmKg: 1 }))] } })
    expect(u.stats.best).toEqual([{ exercise: 'Row', oneRmKg: 80 }, { exercise: 'X', oneRmKg: 1 }])
  })
  it('toMillis understands server times, dates and numbers', () => {
    expect(toMillis({ toMillis: () => 42 })).toBe(42)
    expect(toMillis(new Date(99))).toBe(99)
    expect(toMillis(7)).toBe(7)
    expect([toMillis(null), toMillis('x'), toMillis(-5), toMillis(Number.NaN), toMillis({ toMillis: () => { throw new Error('x') } })]).toEqual([0, 0, 0, 0, 0])
  })
})

describe('users: search and sort', () => {
  it('shows a name, else the email, else the id', () => {
    expect(USERS.map(displayName)).toEqual(['Alice', 'Bob', 'carol@example.com', 'dave'])
  })
  it('searches name, email, id and platform, ignoring case', () => {
    expect(filterUsers(USERS, '  ALI ').map((u) => u.uid)).toEqual(['alice'])
    expect(filterUsers(USERS, 'carol@').map((u) => u.uid)).toEqual(['carol'])
    expect(filterUsers(USERS, 'android').map((u) => u.uid)).toEqual(['bob'])
    expect(filterUsers(USERS, 'dav').map((u) => u.uid)).toEqual(['dave'])
    expect(filterUsers(USERS, '')).toBe(USERS)
    expect(filterUsers(USERS, 'zzz')).toEqual([])
  })
  it('sorts by any column, both ways, without changing the list it was given', () => {
    const ids = (list: AdminUser[]) => list.map((u) => u.uid)
    const before = ids(USERS)
    expect(ids(sortUsers(USERS, 'workouts'))).toEqual(['bob', 'alice', 'carol', 'dave'])
    expect(ids(sortUsers(USERS, 'workouts', 'asc'))).toEqual(['dave', 'carol', 'alice', 'bob'])
    expect(ids(sortUsers(USERS, 'streak'))[0]).toBe('bob')
    expect(ids(sortUsers(USERS, 'prs'))[0]).toBe('alice')
    expect(ids(sortUsers(USERS, 'customPlans'))[0]).toBe('bob')
    expect(ids(sortUsers(USERS, 'volume'))[0]).toBe('bob')
    expect(ids(sortUsers(USERS, 'lastSeen'))[0]).toBe('alice')
    expect(ids(sortUsers(USERS, 'createdAt', 'asc'))[3]).toBe('alice')
    expect(ids(sortUsers(USERS, 'name'))).toEqual(['alice', 'bob', 'carol', 'dave'])
    expect(ids(sortUsers(USERS, 'name', 'desc'))).toEqual(['dave', 'carol', 'bob', 'alice'])
    expect(ids(sortUsers(USERS, 'platform'))[0]).toBe('bob')
    expect(ids(USERS)).toEqual(before)
  })
  it('equal values keep a fixed order', () => {
    const tied = [user('zed'), user('amy'), user('kim')]
    expect(sortUsers(tied, 'workouts').map((u) => u.uid)).toEqual(['amy', 'kim', 'zed'])
    expect(sortUsers(tied, 'workouts', 'asc').map((u) => u.uid)).toEqual(['amy', 'kim', 'zed'])
  })
  it('text columns start A→Z, numbers with the biggest', () => {
    expect([defaultDir('name'), defaultDir('platform'), defaultDir('workouts'), defaultDir('lastSeen')]).toEqual(['asc', 'asc', 'desc', 'desc'])
  })
})

describe('overview', () => {
  it('adds everything up', () => {
    const o = buildOverview(USERS, 7, NOW)
    expect(o).toMatchObject({ users: 4, active7: 1, active30: 2, workouts: 133, sets: 1530, volumeKg: 240_000, prs: 17, templates: 7 })
    expect(o.platforms).toEqual({ ios: 1, android: 1, web: 2, desktop: 0 })
    // Saturday: only accounts made since Monday count as new this week
    expect(o.newThisWeek).toBe(1)
  })
  it('is all zeros with no users', () => {
    expect(buildOverview([], 0, NOW)).toMatchObject({ users: 0, active7: 0, active30: 0, newThisWeek: 0, workouts: 0, sets: 0 })
  })
  it('sign-ups per week: oldest first, this week last, Mondays as starts', () => {
    const weeks = signupsPerWeek(USERS, NOW, 4)
    expect(weeks).toHaveLength(4)
    expect(weeks[3].start).toBe(startOfWeek(NOW))
    for (const w of weeks) expect(new Date(w.start).getDay()).toBe(1)
    expect(weeks.map((w) => dayKey(w.start))).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'])
    // alice joined 2 days ago (this week), bob 20 days ago (the week of Nov 2); the others are older than 4 weeks
    expect(weeks.map((w) => w.count)).toEqual([1, 0, 0, 1])
    expect(weeks.every((w) => w.label.length > 0)).toBe(true)
  })
  it('ignores accounts with no date or a date in the future', () => {
    const odd = [user('a', { createdAt: 0 }), user('b', { createdAt: NOW + DAY })]
    expect(signupsPerWeek(odd, NOW, 12).reduce((n, w) => n + w.count, 0)).toBe(0)
  })
})

describe('leaderboards', () => {
  it('ranks people by a number and leaves out those at zero', () => {
    expect(leaderboard(USERS, 'workouts').map((r) => [r.user.uid, r.value])).toEqual([['bob', 80], ['alice', 50], ['carol', 3]])
    expect(leaderboard(USERS, 'longestStreak').map((r) => r.user.uid)).toEqual(['bob', 'alice'])
    expect(leaderboard(USERS, 'prs').map((r) => r.user.uid)).toEqual(['alice', 'bob'])
    expect(leaderboard(USERS, 'customPlans', 1).map((r) => r.user.uid)).toEqual(['bob'])
    expect(leaderboard([], 'workouts')).toEqual([])
  })
  it('ranks the most popular lifts by estimated one-rep max', () => {
    const boards = liftLeaderboards(USERS)
    // bench is in three people's lists (upper / lower case counts as the same lift)
    expect(boards[0]).toMatchObject({ exercise: 'Bench Press', lifters: 3 })
    expect(boards[0].rows.map((r) => [r.user.uid, r.value])).toEqual([['bob', 120], ['alice', 100], ['carol', 60]])
    // one lifter each: the heavier lift first
    expect(boards.slice(1).map((b) => b.exercise)).toEqual(['Deadlift', 'Squat'])
    expect(liftLeaderboards(USERS, 1, 2)).toHaveLength(1)
    expect(liftLeaderboards(USERS, 1, 2)[0].rows).toHaveLength(2)
    expect(liftLeaderboards([])).toEqual([])
  })
})

// ───────── admin: one person's synced copy ─────────
describe('viewSnapshot', () => {
  const T = at(2026, 11, 27, 18)
  const snap: Snapshot = {
    v: 1,
    tables: {
      exercises: [{ id: CUSTOM, mt: 5, name: 'Landmine Twist' }, { id: 2, mt: 9, name: 'Back Squat' }, { id: 3, mt: 9, name: 'Gone', del: 1 }],
      plans: [
        { id: 10, mt: 1, name: 'Saved', emoji: '📌', active: 0, isTemplate: 1, days: [] },
        { id: 11, mt: 1, name: 'My plan', emoji: '💪', active: 1, days: [{ name: 'Push', items: [{ exerciseId: 1, sets: 4, reps: 8, rest: 120 }, { exerciseId: CUSTOM, sets: 3, reps: 12, rest: 60 }, { exerciseId: 999, sets: 1, reps: 1, rest: 0 }] }] },
        { id: 12, mt: 1, name: 'Deleted', emoji: '', active: 0, days: [], del: 1 },
      ],
      workouts: [
        { id: 20, mt: 1, name: 'Old one', startedAt: T - 5 * DAY, endedAt: T - 5 * DAY + 30 * 60_000, order: [] },
        { id: 21, mt: 1, name: 'Push', startedAt: T, endedAt: T + 50 * 60_000, order: [2, 1], notes: 'felt strong' },
        { id: 22, mt: 1, name: 'Gone', startedAt: T + DAY, del: 1, order: [] },
      ],
      sets: [
        { id: 30, mt: 1, workoutId: 21, exerciseId: 1, order: 1, kg: 100, reps: 5, done: 1, isPR: 1, at: T },
        { id: 31, mt: 1, workoutId: 21, exerciseId: 1, order: 0, kg: 60, reps: 10, done: 1, warm: 1, at: T },
        { id: 32, mt: 1, workoutId: 21, exerciseId: 2, order: 0, kg: 120, reps: 3, done: 1, at: T },
        { id: 33, mt: 1, workoutId: 21, exerciseId: 2, order: 1, kg: 120, reps: 3, done: 0, at: T },
        { id: 34, mt: 1, workoutId: 21, exerciseId: CUSTOM, order: 0, seconds: 95, done: 1, at: T },
        { id: 35, mt: 1, workoutId: 21, exerciseId: 1, order: 2, kg: 500, reps: 1, done: 1, at: T, del: 1 },
      ],
      body: [{ id: 40, mt: 1, at: T - DAY, weightKg: 80 }, { id: 41, mt: 1, at: T, measurements: { waist: 82, chest: 100 } }, { id: 42, mt: 1, at: T, weightKg: 1, del: 1 }],
      water: [{ id: 50, mt: 1, at: T, ml: 250 }],
      steps: [{ id: 60, mt: 1, day: '2026-11-27', steps: 9000 }],
      diets: [
        { id: 70, mt: 1, name: 'Cut', emoji: '🥗', active: 1, meals: [{ name: 'Breakfast', items: [{ name: 'Oats', qty: 80, unit: 'g', kcal: 300, protein: 10, carbs: 54, fat: 5 }, { name: 'Egg', qty: 2, unit: 'pc', kcal: 140, protein: 12, carbs: 1, fat: 10 }] }] },
        { id: 71, mt: 1, name: 'Old', emoji: '', active: 0, meals: [], del: 1 },
      ],
      food: [
        { id: 80, mt: 1, at: T, name: 'Oats', kcal: 300, protein: 10, carbs: 54, fat: 5 },
        { id: 81, mt: 1, at: T + 60_000, name: 'Egg', kcal: 140, protein: 12, carbs: 1, fat: 10 },
        { id: 82, mt: 1, at: T - 2 * DAY, name: 'Rice', kcal: 200, protein: 4, carbs: 44, fat: 0 },
        { id: 83, mt: 1, at: T, name: 'Deleted', kcal: 999, protein: 0, carbs: 0, fat: 0, del: 1 },
      ],
    },
    settings: {
      weightUnit: { v: 'kg', mt: 1 }, goals: { v: [{ id: 1, kind: 'lift' }], mt: 1 }, autoRest: { v: true, mt: 1 },
      heightCm: { v: 178, mt: 1 }, birthYear: { v: 1994, mt: 1 }, sex: { v: 'male', mt: 1 }, activity: { v: 'moderate', mt: 1 }, dietPref: { v: 'veg', mt: 1 }, kcalTarget: { v: null, mt: 1 }, goal: { v: 'muscle', mt: 1 },
    },
  }
  const view = viewSnapshot(snap, new Map([[1, 'Bench Press'], [2, 'Squat']]))

  it('lists plans with exercise names (built-in, renamed and custom), the active one first', () => {
    expect(view.plans.map((p) => p.name)).toEqual(['My plan', 'Saved'])
    expect(view.plans[0]).toMatchObject({ active: true, savedTemplate: false })
    expect(view.plans[1]).toMatchObject({ active: false, savedTemplate: true })
    expect(view.plans[0].days[0].items).toEqual([
      { exercise: 'Bench Press', sets: 4, reps: 8, rest: 120 }, { exercise: 'Landmine Twist', sets: 3, reps: 12, rest: 60 }, { exercise: 'Exercise #999', sets: 1, reps: 1, rest: 0 },
    ])
  })
  it('lists workouts newest first with their sets in order', () => {
    expect(view.workoutCount).toBe(2)
    expect(view.workouts.map((w) => w.name)).toEqual(['Push', 'Old one'])
    const w = view.workouts[0]
    expect(w).toMatchObject({ minutes: 50, setCount: 4, volumeKg: 100 * 5 + 120 * 3, notes: 'felt strong' })
    // the workout's own order first (squat renamed by the user), then exercises it doesn't list
    expect(w.exercises.map((e) => e.exercise)).toEqual(['Back Squat', 'Bench Press', 'Landmine Twist'])
    expect(w.exercises[1].sets).toEqual([
      { kg: 60, reps: 10, seconds: undefined, meters: undefined, warm: true, pr: false, done: true },
      { kg: 100, reps: 5, seconds: undefined, meters: undefined, warm: false, pr: true, done: true },
    ])
    expect(w.exercises[0].sets.map((s) => s.done)).toEqual([true, false])
    expect(view.workouts[1].exercises).toEqual([])
  })
  it('can cut the workout list but still says how many there are', () => {
    const short = viewSnapshot(snap, new Map(), 1)
    expect(short.workouts).toHaveLength(1)
    expect(short.workoutCount).toBe(2)
  })
  it('lists body entries, settings and counts', () => {
    expect(view.body).toEqual([{ at: T, weightKg: undefined, measurements: 'waist 82, chest 100' }, { at: T - DAY, weightKg: 80, measurements: '' }])
    expect(view.settings.find((s) => s.key === 'weightUnit')).toEqual({ key: 'weightUnit', value: 'kg' })
    expect(view.settings.find((s) => s.key === 'autoRest')?.value).toBe('yes')
    expect(view.settings.find((s) => s.key === 'goals')?.value).toBe('[{"id":1,"kind":"lift"}]')
    expect(view.settings.map((s) => s.key)).toEqual(view.settings.map((s) => s.key).sort())
    expect(view.counts).toEqual({ exercises: 2, sets: 5, water: 1, steps: 1 })
  })
  it('shows the body profile from the settings, with the latest weight', () => {
    expect(view.bodyProfile).toEqual({ heightCm: 178, birthYear: 1994, kcalTarget: undefined, sex: 'male', activity: 'moderate', dietPref: 'veg', goal: 'muscle', weightKg: 80 })
  })
  it('lists diets with meals and totals', () => {
    expect(view.diets).toHaveLength(1)
    expect(view.diets[0]).toMatchObject({ name: 'Cut', active: true, kcal: 440, protein: 22, carbs: 55, fat: 15 })
    expect(view.diets[0].meals[0].items[0]).toEqual({ name: 'Oats', amount: '80 g', kcal: 300, protein: 10, carbs: 54, fat: 5 })
  })
  it('groups the food log by day, newest first, with day totals', () => {
    expect(view.foodCount).toBe(3)
    expect(view.foodDays.map((d) => d.day)).toEqual([dayKey(T), dayKey(T - 2 * DAY)])
    expect(view.foodDays[0]).toMatchObject({ kcal: 440, protein: 22, carbs: 55, fat: 15 })
    expect(view.foodDays[0].entries.map((e) => e.name)).toEqual(['Egg', 'Oats'])
    expect(viewSnapshot(snap, new Map(), 60, 1).foodDays).toHaveLength(1)
  })
  it('copes with an empty or damaged copy', () => {
    const empty = viewSnapshot({ v: 1, tables: {}, settings: {} }, new Map())
    expect(empty).toMatchObject({ plans: [], workouts: [], workoutCount: 0, body: [], settings: [], diets: [], foodDays: [], foodCount: 0 })
    const odd = viewSnapshot({ v: 1, tables: { plans: [{ id: 1, mt: 1, days: 'x' }, { id: 2, mt: 1, days: [null, { items: [null] }] }], workouts: [{ id: 3, mt: 1 }], diets: [{ id: 4, mt: 1, meals: [null, { items: [7] }] }], food: [{ id: 5, mt: 1 }] }, settings: {} }, new Map())
    expect(odd.plans).toHaveLength(2)
    expect(odd.workouts[0]).toMatchObject({ name: 'Workout', minutes: 0, exercises: [] })
    expect(odd.diets[0].meals).toHaveLength(2)
    expect(odd.foodDays).toHaveLength(1)
  })
})

describe('formatters', () => {
  it('shows any stored value as short text', () => {
    expect([showValue('kg'), showValue(null), showValue(undefined), showValue(true), showValue(false), showValue(90)]).toEqual(['kg', '—', '—', 'yes', 'no', '90'])
    expect(showValue('x'.repeat(500), 20)).toHaveLength(20)
  })
  it('says how long ago', () => {
    expect(fmtAgo(0, NOW)).toBe('—')
    expect(fmtAgo(NOW - 5000, NOW)).toBe('just now')
    expect(fmtAgo(NOW - 5 * 60_000, NOW)).toBe('5 min ago')
    expect(fmtAgo(NOW - 3 * 3_600_000, NOW)).toBe('3 h ago')
    expect(fmtAgo(NOW - 12 * DAY, NOW)).toBe('12 d ago')
  })
  it('writes a set the way a person would', () => {
    const base = { warm: false, pr: false, done: true }
    expect(fmtSet({ ...base, kg: 100, reps: 5 })).toBe('100 kg × 5')
    expect(fmtSet({ ...base, reps: 12 })).toBe('12 reps')
    expect(fmtSet({ ...base, seconds: 95 })).toBe('1:35')
    expect(fmtSet({ ...base, meters: 5000, seconds: 1500 })).toBe('5 km · 25:00')
    expect(fmtSet({ ...base, meters: 400 })).toBe('400 m')
    expect(fmtSet(base)).toBe('—')
  })
})
