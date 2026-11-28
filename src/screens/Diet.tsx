import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { newId } from '../db/ids'
import { DIET_TEMPLATES } from '../db/seed/diets'
import type { Diet as DietRow } from '../db/types'
import { startOfDay } from '../logic/dates'
import { mealsTotal, prefAllows, scaleMeals, sumMacros, type DietPref, type FoodItem, type Meal } from '../logic/nutrition'
import { nav } from '../state/nav'
import { setSetting } from '../state/settings'
import { useTargets } from '../state/targets'
import { Screen } from '../ui/Screen'
import { Btn, Card, Chip, Empty, Label, List, Rise, Row, SectionTitle, Skeleton } from '../ui/basics'
import { HBar } from '../ui/charts'
import { Icon } from '../ui/Icon'
import { AnimatedNumber } from '../ui/numbers'
import { Ring } from '../ui/Ring'
import { Confirm, Sheet } from '../ui/Sheet'
import { celebrate, toast } from '../ui/feedback'
import { haptic } from '../ui/motion'
import { BodyStats } from './BodyStats'

const PREFS: { id: DietPref; label: string }[] = [
  { id: 'any', label: '🍽 Everything' }, { id: 'egg', label: '🥚 Veg + eggs' }, { id: 'veg', label: '🥗 Vegetarian' }, { id: 'vegan', label: '🌱 Vegan' },
]
const EMOJI = ['🍽️', '🥗', '🍗', '🍛', '🥑', '🌱', '🥚', '🍲', '🥙', '🍱']
const UNITS = ['g', 'ml', 'piece', 'cup', 'slice', 'glass']
const itemText = (i: FoodItem) => `${i.name} ${i.qty}${i.unit === 'g' || i.unit === 'ml' ? ` ${i.unit}` : ` ${i.unit}${i.qty === 1 ? '' : 's'}`}`

interface Preview { name: string; emoji: string; desc: string; meals: Meal[] }

async function applyDiet(name: string, emoji: string, meals: Meal[]): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.diets, async () => {
    await db.diets.where('active').equals(1).modify({ active: 0, mt: now })
    await db.diets.add({ id: newId(now), mt: now, name, emoji, meals, active: 1 })
  })
}

async function activate(id: number): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.diets, async () => {
    await db.diets.where('active').equals(1).modify({ active: 0, mt: now })
    await db.diets.update(id, { active: 1, mt: now })
  })
}

export function Diet() {
  const t = useTargets()
  const data = useLiveQuery(async () => ({
    diets: (await db.diets.toArray()).filter((d) => !d.del),
    food: (await db.food.where('at').aboveOrEqual(startOfDay()).toArray()).filter((f) => !f.del).sort((a, b) => b.at - a.at),
  }), [])
  const [open, setOpen] = useState<Preview | null>(null)
  const [menu, setMenu] = useState<number | null>(null)
  const [add, setAdd] = useState(false)
  const [del, setDel] = useState<DietRow | null>(null)

  if (!t || !data) return <Screen title="Diet" pushed><Skeleton h={320} r={28} /></Screen>

  const s = t.settings
  const eaten = sumMacros(data.food)
  const active = data.diets.find((d) => d.active)
  const picked = data.diets.find((d) => d.id === menu)
  const doneKeys = new Set(data.food.map((f) => f.meal).filter(Boolean))
  const suggested = DIET_TEMPLATES
    .filter((d) => prefAllows(s.dietPref, d.style))
    .sort((a, b) => (a.goals.indexOf(s.goal) + 9) % 9 - (b.goals.indexOf(s.goal) + 9) % 9)
  const left = Math.max(0, t.kcal - eaten.kcal)

  const toggleMeal = async (diet: DietRow, index: number) => {
    haptic('success')
    const key = `${diet.id}:${index}`
    const existing = data.food.find((f) => f.meal === key)
    if (existing) { await db.food.update(existing.id, { del: 1, mt: Date.now() }); return }
    const m = diet.meals[index]
    const now = Date.now()
    await db.food.add({ id: newId(now), mt: now, at: now, name: m.name, meal: key, ...sumMacros(m.items) })
    if (eaten.kcal < t.kcal * 0.9 && eaten.kcal + sumMacros(m.items).kcal >= t.kcal * 0.9) { celebrate(); toast('🎉', "You've hit today's calories") } else toast('🍽', `${m.name} logged`)
  }

  return (
    <Screen title="Diet" pushed>
      <Card hero glassy>
        <div className="row-h" style={{ gap: 18 }}>
          <Ring value={eaten.kcal / t.kcal} color="var(--orange)" size={112} stroke={12} label="Calories eaten today">
            <div>
              <div className="hero-num" style={{ fontSize: 26 }}><AnimatedNumber value={eaten.kcal} /></div>
              <div className="sub" style={{ fontSize: 11.5 }}>of {t.kcal.toLocaleString()}</div>
            </div>
          </Ring>
          <div className="grow">
            <div className="title">{left > 0 ? `${left.toLocaleString()} kcal left` : 'Target reached'}</div>
            <p className="sub">{t.kcalIsPersonal ? 'Based on your body and goal' : 'A typical day — add your details for your own number'}</p>
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <HBar label="Protein" pct={(eaten.protein / (t.macros.protein || 1)) * 100} color="var(--red)" note={`${Math.round(eaten.protein)} / ${t.macros.protein} g`} />
          <HBar label="Carbs" pct={(eaten.carbs / (t.macros.carbs || 1)) * 100} color="var(--orange)" note={`${Math.round(eaten.carbs)} / ${t.macros.carbs} g`} />
          <HBar label="Fat" pct={(eaten.fat / (t.macros.fat || 1)) * 100} color="var(--purple)" note={`${Math.round(eaten.fat)} / ${t.macros.fat} g`} />
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
          <Btn variant="primary" style={{ flex: 2 }} onClick={() => setAdd(true)}>+ Add food</Btn>
          <Btn style={{ flex: 1 }} onClick={() => nav.push(() => <BodyStats />)}>My numbers</Btn>
        </div>
      </Card>

      {active && (
        <>
          <SectionTitle>{active.emoji} {active.name}</SectionTitle>
          <List>
            {active.meals.map((m, i) => {
              const done = doneKeys.has(`${active.id}:${i}`)
              return (
                <Row
                  key={i} emoji={done ? '✅' : '🍽'} title={m.name} sub={m.items.map(itemText).join(' · ')}
                  end={<span className="num" style={{ color: done ? 'var(--green)' : undefined }}>{sumMacros(m.items).kcal} kcal</span>}
                  onClick={() => void toggleMeal(active, i)}
                />
              )
            })}
          </List>
          <p className="sub" style={{ margin: '8px 18px 0' }}>Tap a meal when you have eaten it. Tap again to undo.</p>
        </>
      )}

      {data.food.length > 0 && (
        <>
          <SectionTitle>Eaten today</SectionTitle>
          <List>
            {data.food.map((f) => (
              <Row
                key={f.id} emoji="🥄" title={f.name} sub={`${Math.round(f.protein)} g protein · ${Math.round(f.carbs)} g carbs · ${Math.round(f.fat)} g fat`}
                end={<><span className="num">{f.kcal} kcal</span><span style={{ color: 'var(--text-3)' }}><Icon name="trash" size={18} /></span></>}
                onClick={() => void db.food.update(f.id, { del: 1, mt: Date.now() })}
              />
            ))}
          </List>
        </>
      )}

      <SectionTitle action="New diet" onAction={() => nav.push(() => <DietBuilder />)}>My diets</SectionTitle>
      {data.diets.length === 0 ? (
        <Card><Empty emoji="🥗" title="No diet yet" text="Pick a suggested plan below or write your own." action="Write my own" onAction={() => nav.push(() => <DietBuilder />)} /></Card>
      ) : (
        <List>
          {data.diets.map((d) => (
            <Row
              key={d.id} emoji={d.emoji} title={d.name} sub={`${d.meals.length} meals · ${mealsTotal(d.meals).kcal.toLocaleString()} kcal`}
              end={d.active ? <span className="tag" style={{ ['--c' as string]: 'var(--green)' }}>Active</span> : undefined} chevron onClick={() => setMenu(d.id)}
            />
          ))}
        </List>
      )}

      <SectionTitle>Suggested for you</SectionTitle>
      <Rise className="chips" style={{ marginBottom: 12 }}>
        {PREFS.map((p) => <Chip key={p.id} on={s.dietPref === p.id} onClick={() => void setSetting('dietPref', p.id)}>{p.label}</Chip>)}
      </Rise>
      <div className="grid">
        {suggested.map((d, i) => {
          const meals = scaleMeals(d.meals, t.kcal)
          const total = mealsTotal(meals)
          return (
            <Card key={d.key} role="button" tabIndex={0} onClick={() => setOpen({ name: d.name, emoji: d.emoji, desc: d.desc, meals })}>
              <div className="row-h">
                <span aria-hidden="true" style={{ fontSize: 34 }}>{d.emoji}</span>
                <div className="grow">
                  <div className="row-title" style={{ fontWeight: 700 }}>{d.name}</div>
                  <div className="sub">{d.desc}</div>
                  <div className="chips wrap" style={{ gap: 6, marginTop: 8 }}>
                    {i === 0 && <span className="tag" style={{ ['--c' as string]: 'var(--green)' }}>Best match</span>}
                    <span className="tag" style={{ ['--c' as string]: 'var(--orange)' }}>{total.kcal.toLocaleString()} kcal</span>
                    <span className="tag" style={{ ['--c' as string]: 'var(--red)' }}>{total.protein} g protein</span>
                  </div>
                </div>
              </div>
            </Card>
          )
        })}
      </div>
      <p className="sub" style={{ margin: '14px 4px 0' }}>Portions are sized to your daily calories. Food values are typical and rounded — real foods vary. General guidance, not medical advice.</p>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} full>
        {open && (
          <>
            <p className="sub" style={{ textAlign: 'center' }}>{open.emoji} {open.desc} · {mealsTotal(open.meals).kcal.toLocaleString()} kcal</p>
            {open.meals.map((m) => (
              <div key={m.name}>
                <Label>{m.name} · {sumMacros(m.items).kcal} kcal</Label>
                <div className="list" style={{ background: 'var(--card-2)' }}>
                  {m.items.map((it, i) => <Row key={i} title={it.name} sub={`${it.protein} g protein · ${it.carbs} g carbs · ${it.fat} g fat`} end={<span className="num">{it.qty} {it.unit} · {it.kcal}</span>} />)}
                </div>
              </div>
            ))}
            <div style={{ position: 'sticky', bottom: 0, paddingTop: 16, display: 'flex', gap: 10 }}>
              <Btn style={{ flex: 1 }} onClick={() => { setOpen(null); nav.push(() => <DietBuilder from={{ name: open.name, emoji: open.emoji, meals: open.meals }} />) }}>Customize</Btn>
              <Btn variant="primary" style={{ flex: 2 }} onClick={() => { void applyDiet(open.name, open.emoji, open.meals); setOpen(null); celebrate(); toast('🥗', `${open.name} is your diet`) }}>Use this diet</Btn>
            </div>
          </>
        )}
      </Sheet>

      <Sheet open={!!picked} onClose={() => setMenu(null)} title={picked?.name ?? ''}>
        {picked && (
          <div className="stack" style={{ gap: 10 }}>
            {!picked.active && <Btn variant="primary" block onClick={() => { void activate(picked.id); setMenu(null); toast('✅', `${picked.name} is now active`) }}>Make this my diet</Btn>}
            <Btn block onClick={() => { setMenu(null); nav.push(() => <DietBuilder dietId={picked.id} />) }}>✏️ Edit meals and foods</Btn>
            <Btn block onClick={() => { setMenu(null); nav.push(() => <DietBuilder from={{ name: `${picked.name} copy`, emoji: picked.emoji, meals: picked.meals }} />) }}>📄 Duplicate</Btn>
            <Btn variant="danger" block onClick={() => { setMenu(null); setDel(picked) }}>Delete diet</Btn>
          </div>
        )}
      </Sheet>

      <FoodSheet
        open={add} onClose={() => setAdd(false)} title="Add food"
        onSave={(f) => { const now = Date.now(); void db.food.add({ id: newId(now), mt: now, at: now, name: f.name, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat }); toast('🥄', `${f.name} added`) }}
      />
      <Confirm
        open={!!del} onClose={() => setDel(null)} title="Delete this diet?" text="Food you already logged stays in your day." action="Delete diet"
        onConfirm={() => { if (del) void db.diets.update(del.id, { del: 1, active: 0, mt: Date.now() }) }}
      />
    </Screen>
  )
}

// ---------------------------------------------------------------- food editor

const num = (v: string) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : 0 }

function FoodSheet({ open, onClose, title, initial, onSave, onDelete }: {
  open: boolean
  onClose: () => void
  title: string
  initial?: FoodItem
  onSave: (f: FoodItem) => void
  onDelete?: () => void
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {open && <FoodForm initial={initial} onSave={(f) => { onSave(f); onClose() }} onDelete={onDelete ? () => { onDelete(); onClose() } : undefined} />}
    </Sheet>
  )
}

function FoodForm({ initial, onSave, onDelete }: { initial?: FoodItem; onSave: (f: FoodItem) => void; onDelete?: () => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [qty, setQty] = useState(String(initial?.qty ?? 1))
  const [unit, setUnit] = useState(initial?.unit ?? 'piece')
  const [kcal, setKcal] = useState(initial ? String(initial.kcal) : '')
  const [protein, setProtein] = useState(initial ? String(initial.protein) : '')
  const [carbs, setCarbs] = useState(initial ? String(initial.carbs) : '')
  const [fat, setFat] = useState(initial ? String(initial.fat) : '')
  const ok = name.trim().length > 0 && num(kcal) > 0
  const field = (label: string, value: string, set: (v: string) => void, placeholder: string) => (
    <label style={{ flex: 1, minWidth: 0 }}>
      <span className="sub" style={{ display: 'block', margin: '0 4px 4px', fontSize: 12.5 }}>{label}</span>
      <input className="field" inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} aria-label={label} />
    </label>
  )
  return (
    <>
      <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Food, e.g. Chicken biryani" aria-label="Food name" maxLength={60} />
      <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
        {field('Amount', qty, setQty, '1')}
        {field('Calories (kcal)', kcal, setKcal, '0')}
      </div>
      <div className="chips" style={{ marginTop: 10 }}>{UNITS.map((u) => <Chip key={u} on={unit === u} onClick={() => setUnit(u)}>{u}</Chip>)}</div>
      <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
        {field('Protein g', protein, setProtein, '0')}
        {field('Carbs g', carbs, setCarbs, '0')}
        {field('Fat g', fat, setFat, '0')}
      </div>
      <p className="sub" style={{ margin: '8px 4px 0', fontSize: 12.5 }}>Only the name and calories are needed. Check the pack or a quick search for the numbers.</p>
      <Btn variant="primary" block disabled={!ok} style={{ marginTop: 14 }} onClick={() => onSave({ name: name.trim(), qty: num(qty) || 1, unit, kcal: Math.round(num(kcal)), protein: Math.round(num(protein)), carbs: Math.round(num(carbs)), fat: Math.round(num(fat)) })}>Save</Btn>
      {onDelete && <Btn variant="danger" block style={{ marginTop: 10 }} onClick={onDelete}>Remove food</Btn>}
    </>
  )
}

// ---------------------------------------------------------------- diet builder

export function DietBuilder({ dietId, from }: { dietId?: number; from?: { name: string; emoji: string; meals: Meal[] } }) {
  const existing = useLiveQuery(async () => (dietId ? (await db.diets.get(dietId)) ?? null : null), [dietId])
  const [draft, setDraft] = useState<{ name: string; emoji: string; meals: Meal[] } | null>(
    dietId ? null : from ?? { name: '', emoji: '🍽️', meals: ['Breakfast', 'Lunch', 'Snack', 'Dinner'].map((name) => ({ name, items: [] })) })
  const [edit, setEdit] = useState<{ meal: number; item: number | null } | null>(null)

  if (dietId && existing && !draft) setDraft({ name: existing.name, emoji: existing.emoji, meals: existing.meals })
  if (!draft) return <Screen title="Diet" pushed>{null}</Screen>

  const setMeals = (fn: (m: Meal[]) => Meal[]) => setDraft({ ...draft, meals: fn(draft.meals) })
  const setMeal = (i: number, patch: Partial<Meal>) => setMeals((ms) => ms.map((m, j) => (j === i ? { ...m, ...patch } : m)))
  const total = mealsTotal(draft.meals)
  const problem = !draft.name.trim() ? 'Give your diet a name' : total.kcal === 0 ? 'Add at least one food' : null
  const editing = edit && edit.item !== null ? draft.meals[edit.meal]?.items[edit.item] : undefined

  const save = async () => {
    if (problem) { toast('✏️', problem); return }
    const now = Date.now()
    const clean = { name: draft.name.trim(), emoji: draft.emoji, meals: draft.meals.filter((m) => m.items.length > 0).map((m, i) => ({ ...m, name: m.name.trim() || `Meal ${i + 1}` })) }
    if (dietId) await db.diets.update(dietId, { ...clean, mt: now })
    else await applyDiet(clean.name, clean.emoji, clean.meals)
    haptic('success')
    toast('🥗', dietId ? 'Diet saved' : `${clean.name} is your diet`)
    nav.pop()
  }

  return (
    <Screen title={dietId ? 'Edit diet' : 'New diet'} pushed>
      <Label>Name</Label>
      <input className="field" style={{ background: 'var(--card)' }} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. My cutting diet" aria-label="Diet name" maxLength={50} />
      <div className="chips" style={{ marginTop: 10 }}>{EMOJI.map((x) => <Chip key={x} on={draft.emoji === x} onClick={() => setDraft({ ...draft, emoji: x })} aria-label={`Icon ${x}`}>{x}</Chip>)}</div>

      <Card style={{ marginTop: 14 }}>
        <div className="row-h between"><span className="sub">Whole day</span><b className="num">{total.kcal.toLocaleString()} kcal</b></div>
        <p className="sub num" style={{ marginTop: 4 }}>{total.protein} g protein · {total.carbs} g carbs · {total.fat} g fat</p>
      </Card>

      {draft.meals.map((m, mi) => (
        <div key={mi}>
          <div className="row-h between" style={{ margin: '22px 4px 8px' }}>
            <span className="label" style={{ margin: 0 }}>Meal {mi + 1} · {sumMacros(m.items).kcal} kcal</span>
            {draft.meals.length > 1 && <button type="button" className="sc act" aria-label={`Remove meal ${mi + 1}`} onClick={() => setMeals((ms) => ms.filter((_, j) => j !== mi))}>✕</button>}
          </div>
          <div className="list">
            <div className="row noicon" style={{ padding: '6px 10px' }}>
              <input className="field" style={{ background: 'none', fontWeight: 600 }} value={m.name} onChange={(e) => setMeal(mi, { name: e.target.value })} placeholder={`Meal ${mi + 1} name`} aria-label={`Meal ${mi + 1} name`} maxLength={40} />
            </div>
            {m.items.map((it, ii) => (
              <Row key={ii} emoji="🥄" title={it.name} sub={`${it.qty} ${it.unit} · ${it.protein} g protein`} end={<span className="num">{it.kcal} kcal</span>} chevron onClick={() => setEdit({ meal: mi, item: ii })} />
            ))}
            <button type="button" className="row" onClick={() => setEdit({ meal: mi, item: null })}>
              <span className="row-emoji" aria-hidden="true">➕</span><span className="row-title" style={{ color: 'var(--accent)' }}>Add food</span>
            </button>
          </div>
        </div>
      ))}

      <Btn block style={{ marginTop: 16 }} onClick={() => setMeals((ms) => [...ms, { name: `Meal ${ms.length + 1}`, items: [] }])}>+ Add meal</Btn>
      <Btn variant="primary" block style={{ marginTop: 22, opacity: problem ? 0.6 : 1 }} onClick={() => void save()}>{dietId ? 'Save diet' : 'Save and use this diet'}</Btn>
      {problem && <p className="sub" style={{ textAlign: 'center', marginTop: 8 }}>{problem}</p>}

      <FoodSheet
        open={!!edit} onClose={() => setEdit(null)} title={editing ? 'Edit food' : 'Add food'} initial={editing}
        onSave={(f) => {
          if (!edit) return
          const items = draft.meals[edit.meal].items
          setMeal(edit.meal, { items: edit.item === null ? [...items, f] : items.map((x, j) => (j === edit.item ? f : x)) })
        }}
        onDelete={editing && edit ? () => setMeal(edit.meal, { items: draft.meals[edit.meal].items.filter((_, j) => j !== edit.item) }) : undefined}
      />
    </Screen>
  )
}
