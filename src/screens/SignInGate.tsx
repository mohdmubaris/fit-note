import { useEffect } from 'react'
import { SignInForm } from './Account'
import { startSync } from '../sync/engine'
import { watchAuth } from '../sync/auth'

const SITE = 'https://fit-note-app.web.app'

/** First screen when Fit Note needs an account: sign in or create one, then the app opens. */
export function SignInGate() {
  useEffect(() => { void watchAuth() }, [])
  return (
    <div className="gate">
      <div className="gate-inner">
        <div className="gate-brand">
          <img src="./icon.svg" alt="" />
          <h1>Fit Note</h1>
          <p className="sub">Sign in to start. Your workouts, plans and logs are kept safe and in step on all your devices.</p>
        </div>
        <SignInForm />
        <p className="sub gate-legal">
          By continuing you agree to the <a href={`${SITE}/terms`} target="_blank" rel="noreferrer">Terms</a> and the{' '}
          <a href={`${SITE}/privacy`} target="_blank" rel="noreferrer">Privacy Policy</a>.
        </p>
      </div>
    </div>
  )
}

/** Shown while Fit Note finds out whether someone is signed in (usually a split second). */
export function GateLoading() {
  useEffect(() => { void watchAuth().then(() => startSync()) }, [])
  return (
    <div className="gate" role="status" aria-label="Checking your account">
      <div className="gate-brand"><img src="./icon.svg" alt="" /></div>
    </div>
  )
}
