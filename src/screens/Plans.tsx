import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { newId } from '../db/ids'
import { SEED_EXERCISES } from '../db/seed/exercises'
import { TEMPLATES } from '../db/seed/templates'
import type { Plan, PlanDay } from '../db/types'
import { estimateMinutes } from '../logic/nextDay'
import { fmtDuration } from '../logic/units'
import { nav } from '../state/nav'
import { Screen } from '../ui/Screen'
import { Btn, Card, Empty, Label, List, Row, SectionTitle } from '../ui/basics'
import { Confirm, Sheet } from '../ui/Sheet'
import { celebrate, toast } from '../ui/feedback'
import { PlanBuilder } from './PlanBuilder'
import { ExerciseIcon } from '../ui/ExerciseAnim'
import type { CommunityTemplate } from '../sync/community'

interface Preview { name: string; emoji: string; desc: string; days: PlanDay[]; source: 'built-in' | 'mine' | 'community'; planId?: number; communityId?: string }

const sameDays = (a: PlanDay[], b: PlanDay[]) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Makes `days` the active plan. If you already have an identical plan it is simply
 * switched on again, so using a template twice never leaves duplicates.
 */
export async function applyPlanDays(name: string, emoji: string, days: PlanDay[]): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.plans, async () => {
    const mine = (await db.plans.toArray()).filter((p) => !p.del && !p.isTemplate)
    const twin = mine.find((p) => p.name === name && sameDays(p.days, days))
    await db.plans.where('active').equals(1).modify({ active: 0, mt: now })
    if (twin) await db.plans.update(twin.id, { active: 1, mt: now })
    else await db.plans.add({ id: newId(now), mt: now, name, emoji, days, active: 1 })
  })
}

async function activate(id: number): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.plans, async () => {
    await db.plans.where('active').equals(1).modify({ active: 0, mt: now })
    await db.plans.update(id, { active: 1, mt: now })
  })
}

/** Keeps a copy of the plan under "My templates" (never active, never the plan of the day). */
async function saveAsTemplate(p: Plan): Promise<void> {
  const now = Date.now()
  await db.plans.add({ id: newId(now), mt: now, name: p.name, emoji: p.emoji, days: p.days, active: 0, isTemplate: 1 })
}

export function Plans() {
  const all = useLiveQuery(async () => (await db.plans.toArray()).filter((p) => !p.del), [])
  const names = useLiveQuery(async () => new Map((await db.exercises.toArray()).map((e) => [e.id, e])), [])
  const [open, setOpen] = useState<Preview | null>(null)
  const [menu, setMenu] = useState<number | null>(null)
  const [del, setDel] = useState<Plan | null>(null)
  const [community, setCommunity] = useState<CommunityTemplate[] | null>(null)
  const [canShare, setCanShare] = useState(false)

  // Shared templates load only for signed-in users; guests never touch the network here.
  useEffect(() => {
    let live = true
    void import('../sync/community').then(async (m) => {
      if (!live) return
      const ok = m.canShare()
      setCanShare(ok)
      if (ok) setCommunity(await m.listCommunityTemplates(30).catch(() => []))
    }).catch(() => {})
    return () => { live = false }
  }, [])

  const plans = all?.filter((p) => !p.isTemplate)
  const mine = all?.filter((p) => p.isTemplate) ?? []
  const picked = plans?.find((p) => p.id === menu)
  const exName = (id: number) => names?.get(id) ?? SEED_EXERCISES.find((e) => e.id === id)

  const share = async (p: { name: string; emoji: string; days: PlanDay[] }) => {
    try {
      const m = await import('../sync/community')
      await m.publishTemplate(p)
      toast('🌍', 'Shared with the community')
      setCommunity(await m.listCommunityTemplates(30).catch(() => []))
    } catch (e) { toast('⚠️', e instanceof Error && e.message ? e.message : "Couldn't share right now") }
  }

  const useCommunity = async (t: CommunityTemplate) => {
    const m = await import('../sync/community')
    const exs = await db.exercises.toArray()
    const days = m.toPlanDays(t, new Set(exs.map((e) => e.id)), new Map(exs.map((e) => [e.name.toLowerCase(), e.id])))
    setOpen({ name: t.name, emoji: t.emoji, desc: `Shared by ${t.ownerName || 'a Fit Note user'}`, days, source: 'community', communityId: t.id })
  }

  const use = (p: Preview) => {
    void applyPlanDays(p.name, p.emoji, p.days)
    // Counts once per person, so the owner can see which shared plans are popular.
    if (p.communityId) void import('../sync/community').then((m) => m.markTemplateUsed(p.communityId!)).catch(() => {})
    setOpen(null)
    celebrate()
    toast('🗓️', `${p.name} is your plan`)
    nav.go('today')
  }

  return (
    <Screen title="Plans">
      <SectionTitle action="New plan" onAction={() => nav.push(() => <PlanBuilder />)}>My plans</SectionTitle>
      {plans && plans.length === 0 && (
        <Card><Empty emoji="🗓️" title="No plans yet" text="Pick a template below, or build your own." action="Build my own" onAction={() => nav.push(() => <PlanBuilder />)} /></Card>
      )}
      {plans && plans.length > 0 && (
        <List>
          {plans.map((p) => (
            <Row
              key={p.id} emoji={p.emoji} title={p.name}
              sub={`${p.days.length} ${p.days.length === 1 ? 'day' : 'days'} · ${p.days.reduce((a, d) => a + d.items.length, 0)} exercises`}
              end={p.active ? <span className="tag" style={{ ['--c' as string]: 'var(--green)' }}>Active</span> : undefined}
              chevron onClick={() => setMenu(p.id)}
            />
          ))}
        </List>
      )}

      {mine.length > 0 && (
        <>
          <SectionTitle>My templates</SectionTitle>
          <List>
            {mine.map((p) => (
              <Row
                key={p.id} emoji={p.emoji} title={p.name} sub={`${p.days.length} ${p.days.length === 1 ? 'day' : 'days'} · saved by you`} chevron
                onClick={() => setOpen({ name: p.name, emoji: p.emoji, desc: 'Your template', days: p.days, source: 'mine', planId: p.id })}
              />
            ))}
          </List>
        </>
      )}

      <SectionTitle>Templates</SectionTitle>
      <div className="grid">
        {TEMPLATES.map((t) => (
          <Card
            key={t.key} role="button" tabIndex={0}
            onClick={() => setOpen({ name: t.name, emoji: t.emoji, desc: t.desc, days: t.days, source: 'built-in' })}
            onKeyDown={(e) => { if (e.key === 'Enter') setOpen({ name: t.name, emoji: t.emoji, desc: t.desc, days: t.days, source: 'built-in' }) }}
          >
            <div className="row-h">
              <span aria-hidden="true" style={{ fontSize: 34 }}>{t.emoji}</span>
              <div className="grow">
                <div className="row-title" style={{ fontWeight: 700 }}>{t.name}</div>
                <div className="sub">{t.desc}</div>
                <span className="tag" style={{ ['--c' as string]: 'var(--purple)', marginTop: 8 }}>{t.level}</span>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {canShare && (
        <>
          <SectionTitle>From the community</SectionTitle>
          {community === null ? <p className="sub" style={{ margin: '0 4px' }}>Loading shared templates…</p> : community.length === 0 ? (
            <Card><Empty emoji="🌍" title="Nothing shared yet" text="Be the first: open one of your plans and choose Share with community." /></Card>
          ) : (
            <List>
              {community.map((t) => (
                <Row
                  key={t.id} emoji={t.emoji} title={t.name}
                  sub={`${t.days.length} ${t.days.length === 1 ? 'day' : 'days'} · by ${t.ownerName || 'a Fit Note user'}`}
                  end={t.featured ? <span className="tag" style={{ ['--c' as string]: 'var(--orange)' }}>Featured</span> : undefined}
                  chevron onClick={() => void useCommunity(t)}
                />
              ))}
            </List>
          )}
        </>
      )}
      {!canShare && <p className="sub" style={{ margin: '16px 4px 0' }}>🌍 Sign in under More → Account & sync to share your templates and use ones from other people.</p>}

      <Sheet open={!!picked} onClose={() => setMenu(null)} title={picked?.name ?? ''}>
        {picked && (
          <div className="stack" style={{ gap: 10 }}>
            {!picked.active && <Btn variant="primary" block onClick={() => { void activate(picked.id); setMenu(null); toast('✅', `${picked.name} is now active`) }}>Make this my plan</Btn>}
            <Btn block onClick={() => { setMenu(null); nav.push(() => <PlanBuilder planId={picked.id} />) }}>✏️ Edit days and exercises</Btn>
            <Btn block onClick={() => { setMenu(null); nav.push(() => <PlanBuilder from={{ name: `${picked.name} copy`, emoji: picked.emoji, days: picked.days }} />) }}>📄 Duplicate</Btn>
            <Btn block onClick={() => { void saveAsTemplate(picked); setMenu(null); toast('⭐', 'Saved to My templates') }}>⭐ Save as template</Btn>
            {canShare && <Btn block onClick={() => { setMenu(null); void share(picked) }}>🌍 Share with community</Btn>}
            <Btn variant="danger" block onClick={() => { setMenu(null); setDel(picked) }}>Delete plan</Btn>
          </div>
        )}
      </Sheet>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} full>
        {open && (
          <>
            <p className="sub" style={{ textAlign: 'center', marginBottom: 4 }}>{open.emoji} {open.desc}</p>
            {open.days.length === 0 && <Empty emoji="🤷" title="Can't use this one" text="Its exercises are not in your library." />}
            {open.days.map((d, di) => (
              <div key={di}>
                <Label>{d.name} · ~{estimateMinutes(d)} min</Label>
                <div className="list" style={{ background: 'var(--card-2)' }}>
                  {d.items.map((it, i) => {
                    const ex = exName(it.exerciseId)
                    return <Row key={i} icon={<ExerciseIcon id={it.exerciseId} emoji={ex?.emoji ?? '🏋️'} size={36} />} color="transparent" title={ex?.name ?? 'Exercise'} sub={`Rest ${fmtDuration(it.rest)}`} end={<span className="num">{it.sets} × {it.reps || 'time'}</span>} />
                  })}
                </div>
              </div>
            ))}
            {open.days.length > 0 && (
              <div style={{ position: 'sticky', bottom: 0, paddingTop: 16, display: 'flex', gap: 10 }}>
                <Btn style={{ flex: 1 }} onClick={() => { setOpen(null); nav.push(() => <PlanBuilder from={{ name: open.name, emoji: open.emoji, days: open.days }} />) }}>Customize</Btn>
                <Btn variant="primary" style={{ flex: 2 }} onClick={() => use(open)}>Use this plan</Btn>
              </div>
            )}
            {open.source === 'mine' && open.planId != null && (
              <div className="stack" style={{ gap: 10, marginTop: 10 }}>
                {canShare && <Btn block onClick={() => { setOpen(null); void share(open) }}>🌍 Share with community</Btn>}
                <Btn variant="danger" block onClick={() => { void db.plans.update(open.planId!, { del: 1, mt: Date.now() }); setOpen(null); toast('🗑️', 'Template removed') }}>Remove template</Btn>
              </div>
            )}
          </>
        )}
      </Sheet>

      <Confirm
        open={!!del} onClose={() => setDel(null)} title="Delete this plan?" text="Workouts you already logged stay in your history." action="Delete plan"
        onConfirm={() => { if (del) { void db.plans.update(del.id, { del: 1, active: 0, mt: Date.now() }); toast('🗑️', 'Plan deleted') } }}
      />
    </Screen>
  )
}
