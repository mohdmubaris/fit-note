import { useRef, useState } from 'react'
import { db } from '../db/db'
import { download, exportBackup, exportCsv, parseBackup, restoreBackup } from '../db/backup'
import { checkPin, makePin } from '../logic/pin'
import { fmtDuration, fmtMl } from '../logic/units'
import { setSetting, useSettings, type Settings } from '../state/settings'
import { Screen } from '../ui/Screen'
import { Btn, Label, List, Row, Toggle } from '../ui/basics'
import { KeypadSheet } from '../ui/Keypad'
import { PinPad } from '../ui/Lock'
import { Confirm, Sheet } from '../ui/Sheet'
import { toast } from '../ui/feedback'

interface NumEdit { key: keyof Settings; title: string; unit: string; min: number; max: number }

/** Rows that open the keypad to change a number setting. */
function useNumEdit(s: Settings | undefined) {
  const [edit, setEdit] = useState<NumEdit | null>(null)
  const sheet = (
    <KeypadSheet
      open={!!edit} onClose={() => setEdit(null)} title={edit?.title ?? ''} unit={edit?.unit ?? ''} decimals={0}
      initial={edit && s ? (s[edit.key] as number) : undefined}
      onSubmit={(v) => { if (edit) void setSetting(edit.key, Math.min(edit.max, Math.max(edit.min, Math.round(v))) as never) }}
    />
  )
  return { setEdit, sheet }
}

export function WorkoutOptions() {
  const s = useSettings()
  const { setEdit, sheet } = useNumEdit(s)
  if (!s) return <Screen title="Workout options" pushed>{null}</Screen>
  const flag = (key: 'autoRest' | 'restSound' | 'haptics', storage?: string) => (on: boolean) => {
    void setSetting(key, on)
    if (storage) localStorage.setItem(storage, on ? '1' : '0')
  }
  return (
    <Screen title="Workout options" pushed>
      <Label>Rest timer</Label>
      <List>
        <Row emoji="⏱" title="Default rest" end={fmtDuration(s.restSeconds)} chevron onClick={() => setEdit({ key: 'restSeconds', title: 'Default rest', unit: 'sec', min: 5, max: 900 })} />
        <Row emoji="▶️" title="Start after each set" end={<Toggle on={s.autoRest} label="Start rest after each set" onChange={flag('autoRest')} />} />
        <Row emoji="🔔" title="Chime at the end" sub="Soft tone" end={<Toggle on={s.restSound} label="Chime when rest ends" onChange={flag('restSound', 'fitnote.restSound')} />} />
      </List>
      <Label>Feel</Label>
      <List>
        <Row emoji="📳" title="Haptics" sub="Light tick on taps, where the device supports it" end={<Toggle on={s.haptics} label="Haptics" onChange={flag('haptics', 'fitnote.haptics')} />} />
      </List>
      <p className="sub" style={{ margin: '12px 18px 0' }}>Plans set their own rest per exercise; this is used for exercises you add yourself.</p>
      {sheet}
    </Screen>
  )
}

export function DailyGoals() {
  const s = useSettings()
  const { setEdit, sheet } = useNumEdit(s)
  if (!s) return <Screen title="Daily goals" pushed>{null}</Screen>
  return (
    <Screen title="Daily goals" pushed>
      <Label>Rings</Label>
      <List>
        <Row emoji="🔥" title="Move" end={`${s.moveGoalKcal} kcal`} chevron onClick={() => setEdit({ key: 'moveGoalKcal', title: 'Move goal', unit: 'kcal', min: 50, max: 5000 })} />
        <Row emoji="🏋️" title="Workout" end={`${s.workoutGoalMin} min`} chevron onClick={() => setEdit({ key: 'workoutGoalMin', title: 'Workout goal', unit: 'min', min: 5, max: 600 })} />
        <Row emoji="👣" title="Steps" end={s.stepsGoal.toLocaleString()} chevron onClick={() => setEdit({ key: 'stepsGoal', title: 'Step goal', unit: 'steps', min: 500, max: 100000 })} />
        <Row emoji="💧" title="Water" end={fmtMl(s.waterGoalMl)} chevron onClick={() => setEdit({ key: 'waterGoalMl', title: 'Water goal', unit: 'ml', min: 250, max: 10000 })} />
      </List>
      {sheet}
    </Screen>
  )
}

export function DataScreen() {
  const file = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<ReturnType<typeof parseBackup> | null>(null)
  const [wipe, setWipe] = useState(false)
  const stamp = () => new Date().toISOString().slice(0, 10)

  const pick = async (f: File | undefined) => {
    if (!f) return
    try {
      if (f.size > 100 * 1024 * 1024) throw new Error('The backup file is too large.')
      setPending(parseBackup(await f.text()))
    } catch (e) { toast('⚠️', e instanceof Error ? e.message : "Couldn't read that file") }
  }

  return (
    <Screen title="Backup & export" pushed>
      <Label>Backup</Label>
      <List>
        <Row emoji="💾" title="Save a backup" sub="Everything except photos, as one file" chevron onClick={() => void exportBackup().then((b) => { download(`fit-note-backup-${stamp()}.json`, JSON.stringify(b), 'application/json'); toast('💾', 'Backup saved') })} />
        <Row emoji="📥" title="Restore from backup" sub="Replaces what's on this device" chevron onClick={() => file.current?.click()} />
      </List>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />

      <Label>Export</Label>
      <List>
        <Row emoji="📊" title="Export workouts (CSV)" sub="Every set, for a spreadsheet" chevron onClick={() => void exportCsv().then((csv) => { download(`fit-note-workouts-${stamp()}.csv`, csv, 'text/csv'); toast('📊', 'CSV saved') })} />
      </List>

      <Label>Danger zone</Label>
      <Btn variant="danger" block onClick={() => setWipe(true)}>Delete everything</Btn>
      <p className="sub" style={{ margin: '12px 18px 0' }}>Your data lives only on this device. Save a backup before you switch phones or clear your browser.</p>

      <Confirm
        open={!!pending} onClose={() => setPending(null)} title="Restore this backup?"
        text={pending ? `Saved ${pending.exportedAt ? new Date(pending.exportedAt).toLocaleDateString() : 'earlier'} · ${pending.tables.workouts.length} workouts. Everything now on this device is replaced.` : ''}
        action="Replace and restore"
        onConfirm={() => { if (pending) void restoreBackup(pending).then(() => toast('✅', 'Backup restored')).catch(() => toast('⚠️', 'Restore failed — nothing was changed')) }}
      />
      <Confirm
        open={wipe} onClose={() => setWipe(false)} title="Delete everything?"
        text="All workouts, plans, body data, photos and settings on this device are removed and you are signed out. A synced copy in your account is kept — delete that from Account & sync. This can't be undone." action="Delete everything"
        onConfirm={() => {
          // Sign out first, otherwise the next sync would bring the cloud copy straight back.
          void import('../sync/auth').then((m) => m.signOut()).catch(() => {})
            .then(() => db.delete())
            .then(() => { try { localStorage.clear() } catch { /* ignore */ } location.reload() })
        }}
      />
    </Screen>
  )
}

export function PrivacyLock() {
  const s = useSettings()
  const [flow, setFlow] = useState<'set' | 'confirm' | 'off' | null>(null)
  const [first, setFirst] = useState('')
  const [error, setError] = useState(0)
  if (!s) return <Screen title="Privacy lock" pushed>{null}</Screen>
  const close = () => { setFlow(null); setFirst(''); setError(0) }

  const done = async (pin: string) => {
    if (flow === 'set') { setFirst(pin); setFlow('confirm'); return }
    if (flow === 'confirm') {
      if (pin !== first) { setError((e) => e + 1); setFlow('set'); setFirst(''); toast('🔁', "PINs didn't match — try again"); return }
      await setSetting('pin', await makePin(pin))
      toast('🔒', 'PIN lock is on')
      close()
      return
    }
    if (flow === 'off' && s.pin) {
      if (!(await checkPin(pin, s.pin))) { setError((e) => e + 1); return }
      await setSetting('pin', null)
      toast('🔓', 'PIN lock is off')
      close()
    }
  }

  return (
    <Screen title="Privacy lock" pushed>
      <Label>App lock</Label>
      <List>
        <Row emoji="🔒" title="Lock with a PIN" sub={s.pin ? 'Asked each time you open Fit Note' : 'Off'} end={<Toggle on={!!s.pin} label="PIN lock" onChange={(on) => setFlow(on ? 'set' : 'off')} />} />
      </List>
      <p className="sub" style={{ margin: '12px 18px 0' }}>
        The PIN is stored only on this device. If you forget it, the only way back in is to clear the app's data. Fingerprint and Face ID unlock come with the phone apps.
      </p>
      <Label>Privacy</Label>
      <List>
        <Row emoji="👁" title="Hide numbers" sub="Shows ••• on the Today rings" end={<Toggle on={s.hideNumbers} label="Hide numbers" onChange={(on) => void setSetting('hideNumbers', on)} />} />
      </List>
      <Sheet open={flow !== null} onClose={close} title={flow === 'off' ? 'Turn off lock' : 'Set PIN'}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20, padding: '4px 0 12px' }}>
          {flow && (
            <PinPad
              title={flow === 'set' ? 'Choose a 4-digit PIN' : flow === 'confirm' ? 'Enter it again' : 'Enter your PIN'}
              sub={flow === 'off' && error ? 'Not quite — try again' : undefined} error={error} onDone={(p) => void done(p)}
            />
          )}
        </div>
      </Sheet>
    </Screen>
  )
}
