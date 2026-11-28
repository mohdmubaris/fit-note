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

const exById = new Map(SEED_EXERCISES.map((e) => [e.id, e]))

async function usePlan(t: PlanTemplate): Promise<void> {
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

  return (
    <Screen title="Plans">
      <SectionTitle>My plans</SectionTitle>
      {plans && plans.length === 0 && (
        <Card><Empty emoji="🗓️" title="No plans yet" text="Pick a template below — you can change it any time." /></Card>
      )}
      {plans && plans.length > 0 && (
        <List>
          {plans.map((p) => (
            <Row
              key={p.id} emoji={p.emoji} title={p.name}
              sub={`${p.days.length} days · ${p.days.reduce((a, d) => a + d.items.length, 0)} exercises`}
              end={p.active ? <span className="tag" style={{ ['--c' as string]: 'var(--green)' }}>Active</span> : undefined}
              chevron={!p.active}
              onClick={p.active ? undefined : () => { void activate(p.id); toast('✅', `${p.name} is now active`) }}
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
                    return (
                      <Row
                        key={i} emoji={ex.emoji} title={ex.name}
                        sub={`Rest ${fmtDuration(it.rest)}`}
                        end={<span className="num">{it.sets} × {it.reps || 'time'}</span>}
                      />
                    )
                  })}
                </div>
              </div>
            ))}
            <div style={{ position: 'sticky', bottom: 0, paddingTop: 16 }}>
              <Btn
                variant="primary" block
                onClick={() => { void usePlan(open); setOpen(null); celebrate(); toast('🗓️', `${open.name} is your plan`); nav.go('today') }}
              >
                Use this plan
              </Btn>
            </div>
          </>
        )}
      </Sheet>
    </Screen>
  )
}
