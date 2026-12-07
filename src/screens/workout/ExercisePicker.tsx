import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { motion } from 'framer-motion'
import { db } from '../../db/db'
import { MUSCLES } from '../../db/seed/exercises'
import type { Exercise, Muscle } from '../../db/types'
import { Chip, Empty } from '../../ui/basics'
import { Icon } from '../../ui/Icon'
import { Sheet } from '../../ui/Sheet'
import { ExerciseIcon } from '../../ui/ExerciseAnim'
import { haptic, spring } from '../../ui/motion'

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
type Filter = 'all' | 'fav' | Muscle

async function load() {
  const all = (await db.exercises.toArray()).filter((e) => !e.del && !e.archived).sort((a, b) => a.name.localeCompare(b.name))
  const recentSets = await db.sets.orderBy('at').reverse().filter((s) => !s.del && !!s.done).limit(60).toArray()
  const recent = [...new Set(recentSets.map((s) => s.exerciseId))].slice(0, 5)
  return { all, recent }
}

export function ExercisePicker({ open, onClose, onPick, title = 'Add exercise', exclude = [] }: {
  open: boolean
  onClose: () => void
  onPick: (ex: Exercise) => void
  title?: string
  exclude?: number[]
}) {
  const data = useLiveQuery(load, [])
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')

  const { recent, list } = useMemo(() => {
    if (!data) return { recent: [] as Exercise[], list: [] as Exercise[] }
    const skip = new Set(exclude)
    const text = q.trim().toLowerCase()
    const list = data.all.filter((e) =>
      !skip.has(e.id) &&
      (!text || e.name.toLowerCase().includes(text) || e.muscles.some((m) => m.includes(text)) || e.equipment.includes(text)) &&
      (filter === 'all' || (filter === 'fav' ? !!e.fav : e.muscles[0] === filter)))
    const byId = new Map(data.all.map((e) => [e.id, e]))
    const recent = text || filter !== 'all' ? [] : data.recent.map((id) => byId.get(id)).filter((e): e is Exercise => !!e && !skip.has(e.id))
    return { recent, list }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, q, filter, exclude.join()])

  const pick = (e: Exercise) => { haptic(); onPick(e); onClose(); setQ('') }
  const item = (e: Exercise) => (
    <div key={e.id} className="row" style={{ padding: 0 }}>
      <button type="button" className="row" style={{ flex: 1, minWidth: 0 }} onClick={() => pick(e)}>
        <ExerciseIcon id={e.id} emoji={e.emoji} size={40} />
        <span className="grow">
          <span className="row-title" style={{ display: 'block' }}>{e.name}</span>
          <span className="row-sub" style={{ display: 'block' }}>{cap(e.muscles[0])} · {cap(e.equipment)}</span>
        </span>
      </button>
      <motion.button
        type="button" aria-label={e.fav ? `Remove ${e.name} from favourites` : `Add ${e.name} to favourites`} aria-pressed={!!e.fav}
        className={e.fav ? 'heart' : ''} style={{ width: 52, height: 56, display: 'grid', placeItems: 'center', color: e.fav ? undefined : 'var(--text-3)' }}
        whileTap={{ scale: 0.8 }} transition={spring}
        onClick={() => { haptic(); void db.exercises.update(e.id, { fav: e.fav ? 0 : 1, mt: Date.now() }) }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill={e.fav ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20s-7.5-4.6-7.5-10.200A4.300 4.300 0 0 1 12 7.500a4.300 4.300 0 0 1 7.500 2.300C19.500 15.400 12 20 12 20Z" />
        </svg>
      </motion.button>
    </div>
  )

  return (
    <Sheet open={open} onClose={onClose} title={title} full>
      <div className="search">
        <Icon name="search" size={20} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${data?.all.length ?? ''} exercises`} aria-label="Search exercises" />
      </div>
      <div className="chips" style={{ marginBottom: 12 }}>
        <Chip on={filter === 'all'} onClick={() => setFilter('all')}>All</Chip>
        <Chip on={filter === 'fav'} onClick={() => setFilter('fav')}>⭐ Favourites</Chip>
        {MUSCLES.map((m) => <Chip key={m.id} on={filter === m.id} onClick={() => setFilter(m.id)}>{m.label}</Chip>)}
      </div>
      {recent.length > 0 && (
        <>
          <div className="label" style={{ margin: '10px 4px 8px' }}>Recent</div>
          <div className="list" style={{ background: 'var(--card-2)' }}>{recent.map(item)}</div>
        </>
      )}
      {list.length > 0 ? (
        <>
          <div className="label" style={{ margin: '18px 4px 8px' }}>{filter === 'all' && !q ? 'All exercises' : `${list.length} found`}</div>
          <div className="list" style={{ background: 'var(--card-2)' }}>{list.slice(0, 80).map(item)}</div>
        </>
      ) : data ? (
        <Empty emoji="🔍" title="Nothing found" text="Try another word or filter." />
      ) : null}
    </Sheet>
  )
}
