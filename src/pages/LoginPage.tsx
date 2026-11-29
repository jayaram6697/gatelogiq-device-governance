import { useState } from 'react'
import type { FormEvent } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/authContext'
import { demoAccounts } from '../data/demoAccounts'
import { demoAuthEnabled } from '../auth/AuthProvider'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function LoginPage() {
  const { user, signIn, signInWithSso } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [loading, setLoading] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [credentialError, setCredentialError] = useState('')
  const [message, setMessage] = useState('')

  if (user) return <Navigate to="/" replace />

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loading) return
    setEmailError('')
    setPasswordError('')
    setCredentialError('')
    setMessage('')

    const normalizedEmail = email.trim().toLowerCase()
    let hasErrors = false
    if (!normalizedEmail) {
      setEmailError('Email is required.')
      hasErrors = true
    } else if (!emailPattern.test(normalizedEmail)) {
      setEmailError('Enter a valid email address.')
      hasErrors = true
    }
    if (!password) {
      setPasswordError('Password is required.')
      hasErrors = true
    }
    if (hasErrors) return

    setLoading(true)
    window.setTimeout(() => {
      const account = demoAccounts.find((item) => item.email === normalizedEmail && item.password === password)
      if (account) signIn(account)
      else setCredentialError('Incorrect email or password')
      setLoading(false)
    }, 1000)
  }

  return (
    <main className="login-screen">
      <div className="login-layout">
        <section className="login-brand-panel" aria-label="GateLogiq device management">
          <div className="brand login-panel-brand">GateLogiq</div>
          <div className="login-shield-illustration" aria-hidden="true">
            <svg viewBox="0 0 200 200" role="presentation">
              <circle cx="100" cy="100" r="82" fill="var(--primary-light)" />
              <path d="M100 38 151 57v39c0 34-21 57-51 72-30-15-51-38-51-72V57l51-19Z" fill="var(--surface)" stroke="var(--primary)" strokeWidth="5" strokeLinejoin="round" />
              <path d="m75 99 17 17 34-37" fill="none" stroke="var(--good)" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="151" cy="143" r="17" fill="var(--surface)" stroke="var(--primary)" strokeWidth="4" />
              <path d="M151 134v18m-7-9h14" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </div>
          <div className="login-brand-copy">
            <h2>Device trust, at a glance.</h2>
            <p>Manage enrollment, approvals, compliance, and activity from one secure workspace.</p>
          </div>
          <span className="login-brand-footnote">Unified device management</span>
        </section>

        <section className="login-card" aria-labelledby="login-title">
        <div className="login-demo-banner">{demoAuthEnabled ? 'Demo environment. No real data.' : 'Production identity sign-in.'}</div>
        <h1 id="login-title">Sign in</h1>
        <form className="login-form" noValidate onSubmit={submit}>
          <label>
            <span>Email</span>
            <input
              type="email"
              autoComplete="username"
              disabled={loading}
              value={email}
              onChange={(event) => { setEmail(event.target.value); setEmailError(''); setCredentialError('') }}
              aria-invalid={Boolean(emailError)}
              aria-describedby={emailError ? 'login-email-error' : undefined}
              required
            />
          </label>
          {emailError && <p className="validation-message" id="login-email-error">{emailError}</p>}

          <label>
            <span>Password</span>
            <span className="login-password-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                aria-label="Password"
                autoComplete="current-password"
                disabled={loading}
                value={password}
                onChange={(event) => { setPassword(event.target.value); setPasswordError(''); setCredentialError('') }}
                aria-invalid={Boolean(passwordError)}
                aria-describedby={passwordError ? 'login-password-error' : undefined}
                required
              />
              <button
                className="login-password-toggle"
                type="button"
                disabled={loading}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>
          {passwordError && <p className="validation-message" id="login-password-error">{passwordError}</p>}

          <div className="login-options">
            <label className="login-remember">
              <input type="checkbox" checked={rememberMe} disabled={loading} onChange={(event) => setRememberMe(event.target.checked)} />
              <span>Remember me</span>
            </label>
            <a href="#forgot-password" aria-disabled={loading} onClick={(event) => { event.preventDefault(); if (!loading) setMessage('Contact your administrator') }}>Forgot password?</a>
          </div>

          {credentialError && <p className="validation-message" role="alert">{credentialError}</p>}
          {message && <p className="login-message" role="status">{message}</p>}

          <button className={`primary-button login-submit${loading ? ' button-loading' : ''}`} type="submit" disabled={loading} aria-busy={loading}>
            {loading && <span className="button-spinner" aria-hidden="true" />}
            <span>Sign in</span>
          </button>
          <button className="secondary-button login-sso" type="button" disabled={loading} onClick={() => {
            setLoading(true)
            void signInWithSso().catch((error: unknown) => {
              setCredentialError(error instanceof Error ? error.message : 'Single sign-on could not be started.')
              setLoading(false)
            })
          }}>
            Single sign-on (SSO)
          </button>
        </form>

        <aside className="demo-credentials" aria-label="Demo-only credentials">
          <strong>Demo only credentials</strong>
          {demoAccounts.map((account) => <p key={account.email}>
            <span>{account.user.role.name}</span>
            <code>{account.email} / {account.password}</code>
          </p>)}
        </aside>
        </section>
      </div>
    </main>
  )
}
