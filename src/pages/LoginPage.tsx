import { useState } from 'react'
import type { FormEvent } from 'react'
import { Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/authContext'
import { createDemoIdentity, demoAccounts } from '../data/demoAccounts'
import { demoAuthEnabled } from '../auth/AuthProvider'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function LoginPage() {
  const { user, signIn } = useAuth()
  const [email, setEmail] = useState('demo.admin@gatelogiq.com')
  const [password, setPassword] = useState('Demo@12345')
  const [showPassword, setShowPassword] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [credentialError, setCredentialError] = useState('')

  if (user) return <Navigate to="/" replace />

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setEmailError('')
    setPasswordError('')
    setCredentialError('')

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

    if (!demoAuthEnabled) {
      setCredentialError('Email and password sign-in is not configured for this environment.')
      return
    }

    const matchingDemoAccount = demoAccounts.find((account) =>
      account.email === normalizedEmail && account.password === password,
    )
    signIn(matchingDemoAccount ?? createDemoIdentity(normalizedEmail))
  }

  return (
    <main className="login-screen">
      <section className="login-card" aria-labelledby="login-title">
        <header className="login-brand">
          <span className="login-brand-mark" aria-hidden="true"><ShieldCheck size={30} /></span>
          <span className="login-brand-name">GateLogiq</span>
          <span className="login-brand-tagline">Device Governance</span>
        </header>
        <div className="login-intro">
          <h1 id="login-title">Welcome to GateLogiq</h1>
          <p>Sign in to view the device governance app.</p>
        </div>
        <form className="login-form" noValidate onSubmit={submit}>
          <label>
            <span>Email</span>
            <input
              type="email"
              autoComplete="username"
              placeholder="name@company.com"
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
                placeholder="Enter your password"
                value={password}
                onChange={(event) => { setPassword(event.target.value); setPasswordError(''); setCredentialError('') }}
                aria-invalid={Boolean(passwordError)}
                aria-describedby={passwordError ? 'login-password-error' : undefined}
                required
              />
              <button
                className="login-password-toggle"
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>
          {passwordError && <p className="validation-message" id="login-password-error">{passwordError}</p>}

          {credentialError && <p className="validation-message" role="alert">{credentialError}</p>}

          <button className="primary-button login-submit" type="submit">
            Sign in
          </button>
        </form>
        <small className="login-demo-note">Demo credentials are pre-filled. Click Sign in to continue.</small>
        {demoAuthEnabled && <aside className="login-demo-credentials" aria-label="Demo credentials">
          <strong>Manager demo credentials</strong>
          <span><code>approver@acme.com</code> / <code>Approver@123</code></span>
          <small>Other valid email and password sign-ins use read-only demo access.</small>
        </aside>}
      </section>
    </main>
  )
}
