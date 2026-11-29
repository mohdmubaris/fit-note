// Dev-only page: every exercise animation side by side, to check poses by eye.
// Open /dev/anim-gallery.html on the dev server. ?from=1&to=40 limits the range, ?live=1 plays them.
import { createRoot } from 'react-dom/client'
import '../src/index.css'
import { SEED_EXERCISES } from '../src/db/seed/exercises'
import { animFor } from '../src/db/seed/exerciseAnim'
import { ExerciseAnim } from '../src/ui/ExerciseAnim'

const q = new URLSearchParams(location.search)
const from = Number(q.get('from') ?? 1), to = Number(q.get('to') ?? 999), live = q.get('live') === '1'
const list = SEED_EXERCISES.filter((e) => e.id >= from && e.id <= to)

createRoot(document.getElementById('root')!).render(
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(' + (live ? 200 : 330) + 'px, 1fr))', gap: 8, padding: 8 }}>
    {list.map((e) => {
      const n = animFor(e.id)?.frames.length ?? 0
      return (
        <div key={e.id} style={{ fontSize: 11 }}>
          <div style={{ color: n ? '#fff' : '#f55', margin: '2px 0' }}>{e.id}. {e.name}{n ? '' : ' — MISSING'}</div>
          {live ? <ExerciseAnim id={e.id} name={e.name} /> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(' + Math.min(n, 3) + ', 1fr)', gap: 3 }}>
              {Array.from({ length: Math.min(n, 3) }, (_, i) => <ExerciseAnim key={i} id={e.id} name={e.name} frame={n > 3 ? Math.round((i * (n - 1)) / 2) : i} small={false} />)}
            </div>
          )}
        </div>
      )
    })}
  </div>,
)
