import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { newId } from '../db/ids'
import { SEED_EXERCISES } from '../db/seed/exercises'
import { TEMPLATES, type PlanTemplate } from '../db/seed/templates'
import { estimateMinutes } from '../logic/nextDay'
import { fmtDuration } from '../logic/units'
import { nav } from '../state/nav'
import { Screen } from '../ui/Screen'
import { Btn, Card, Empty, Label, List, Row, SectionTitle } from '../ui/basics'
import { Sheet } from '../ui/Sheet'
import { celebrate, toast } from '../ui/feedback'
import { PlanBuilder } from './PlanBuilder'

const exById = new Map(SEED_EXERCISES.map((e) => [e.id, e]))

async function applyTemplate(t: PlanTemplate): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.plans, async () => {
    await db.plans.where('active').equals(1).modify({ active: 0, mt: now })
    await db.plans.add({ id: newId(now), mt: now, name: t.name, emoji: t.emoji, days: t.days, active: 1 })
  })
}

async function activate(id: number): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.plans, async () => {
    await db.plans.where('active').equals(1).modify({ active: 0, mt: now })
    await db.plans.update(id, { active: 1, mt: now })
  })
}

export function Plans() {
  const plans = useLiveQuery(async () => (await db.plans.toArray()).filter((p) => !p.del), [])
  const [open, setOpen] = useState<PlanTemplate | null>(null)
  const [menu, setMenu] = useState<number | null>(null)
  const picked = plans?.find((p) => p.id === menu)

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

      <SectionTitle>Templates</SectionTitle>
      <div className="grid">
        {TEMPLATES.map((t) => (
          <Card key={t.key} onClick={() => setOpen(t)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(t) }}>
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

      <Sheet open={!!picked} onClose={() => setMenu(null)} title={picked?.name ?? ''}>
        {picked && (
          <div className="stack" style={{ gap: 10 }}>
            {!picked.active && <Btn variant="primary" block onClick={() => { void activate(picked.id); setMenu(null); toast('✅', `${picked.name} is now active`) }}>Make this my plan</Btn>}
            <Btn block onClick={() => { setMenu(null); nav.push(() => <PlanBuilder planId={picked.id} />) }}>✏️ Edit days and exercises</Btn>
            <Btn block onClick={() => { setMenu(null); nav.push(() => <PlanBuilder from={{ name: `${picked.name} copy`, emoji: picked.emoji, days: picked.days }} />) }}>📄 Duplicate</Btn>
          </div>
        )}
      </Sheet>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} full>
        {open && (
          <>
            <p className="sub" style={{ textAlign: 'center', marginBottom: 4 }}>{open.emoji} {open.desc}</p>
            {open.days.map((d) => (
              <div key={d.name}>
                <Label>{d.name} · ~{estimateMinutes(d)} min</Label>
                <div className="list" style={{ background: 'var(--card-2)' }}>
                  {d.items.map((it, i) => {
                    const ex = exById.get(it.exerciseId)!
                    return <Row key={i} emoji={ex.emoji} title={ex.name} sub={`Rest ${fmtDuration(it.rest)}`} end={<span className="num">{it.sets} × {it.reps || 'time'}</span>} />
                  })}
                </div>
              </div>
            ))}
            <div style={{ position: 'sticky', bottom: 0, paddingTop: 16, display: 'flex', gap: 10 }}>
              <Btn style={{ flex: 1 }} onClick={() => { setOpen(null); nav.push(() => <PlanBuilder from={{ name: open.name, emoji: open.emoji, days: open.days }} />) }}>Customize</Btn>
              <Btn variant="primary" style={{ flex: 2 }} onClick={() => { void applyTemplate(open); setOpen(null); celebrate(); toast('🗓️', `${open.name} is your plan`); nav.go('today') }}>Use this plan</Btn>
            </div>
          </>
        )}
      </Sheet>
    </Screen>
  )
}
