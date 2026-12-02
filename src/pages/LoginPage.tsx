import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, UserCog } from 'lucide-react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/authContext'
import { createDemoIdentity, demoAccounts, demoLoginAccounts } from '../data/demoAccounts'
import { demoAuthEnabled } from '../auth/AuthProvider'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function LoginPage() {
  const { user, signIn } = useAuth()
  const [email, setEmail] = useState(demoLoginAccounts[1].email)
  const [password, setPassword] = useState(demoLoginAccounts[1].password)
  const [selectedDemoAccount, setSelectedDemoAccount] = useState(demoLoginAccounts[1].email)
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

    const identifier = email.trim().toLowerCase()
    let hasErrors = false
    if (!identifier) {
      setEmailError('Email or username is required.')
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
      account.email.toLowerCase() === identifier || account.username?.toLowerCase() === identifier,
    )
    if (matchingDemoAccount) {
      if (matchingDemoAccount.password !== password) {
        setCredentialError('Email, username, or password is incorrect.')
        return
      }
      signIn(matchingDemoAccount)
      return
    }

    if (!emailPattern.test(identifier)) {
      setEmailError('Enter a registered username or valid email address.')
      return
    }
    signIn(createDemoIdentity(identifier))
  }

  return (
    <main className="login-screen">
      <section className="login-card" aria-labelledby="login-title">
        <header className="login-brand">
          <span className="login-brand-mark" aria-hidden="true"><ShieldCheck size={22} /></span>
          <span className="login-brand-name">GateLogiq</span>
          <span className="login-brand-tagline">Device Governance</span>
        </header>
        <div className="login-intro">
          <h1 id="login-title">Welcome to GateLogiq</h1>
          <p>Sign in to view the device governance app.</p>
        </div>
        <form className="login-form" noValidate onSubmit={submit}>
          {demoAuthEnabled && <div className="login-demo-account-selector" role="group" aria-label="Demo accounts">
            <div className="login-demo-heading">
              <strong>Demo accounts</strong>
              <span>Quick fill</span>
            </div>
            <div className="login-demo-account-buttons">
              {demoLoginAccounts.map((account, index) => <button
                key={account.email}
                type="button"
                className={index === 0 ? 'login-demo-account-button login-demo-account-platform' : 'login-demo-account-button login-demo-account-customer'}
                aria-pressed={selectedDemoAccount === account.email}
                onClick={() => {
                  setEmail(account.email)
                  setPassword(account.password)
                  setSelectedDemoAccount(account.email)
                  setEmailError('')
                  setPasswordError('')
                  setCredentialError('')
                }}
              >
                <span className="login-demo-account-icon" aria-hidden="true">
                  {index === 0 ? <ShieldCheck size={14} /> : <UserCog size={14} />}
                </span>
                <span className="login-demo-account-copy">
                  <strong>{account.label}</strong>
                  <small>{account.email}</small>
                </span>
              </button>)}
            </div>
            <small>Select a role to fill the form, then click <span className="login-demo-action">Sign in</span>.</small>
          </div>}
          <label>
            <span>Email or username</span>
            <span className="login-field-control">
              <Mail size={15} aria-hidden="true" />
              <input
                type="text"
                autoComplete="username"
                placeholder="name@company.com or username"
                value={email}
                onChange={(event) => { setEmail(event.target.value); setSelectedDemoAccount(''); setEmailError(''); setCredentialError('') }}
                aria-invalid={Boolean(emailError)}
                aria-describedby={emailError ? 'login-identifier-error' : undefined}
                required
              />
            </span>
          </label>
          {emailError && <p className="validation-message" id="login-identifier-error">{emailError}</p>}

          <label>
            <span>Password</span>
            <span className="login-password-wrap login-field-control">
              <LockKeyhole size={15} aria-hidden="true" />
              <input
                type={showPassword ? 'text' : 'password'}
                aria-label="Password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(event) => { setPassword(event.target.value); setSelectedDemoAccount(''); setPasswordError(''); setCredentialError('') }}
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
            Sign in <ArrowRight size={16} aria-hidden="true" />
          </button>
        </form>
        <small className="login-demo-note">Demo accounts use sample data. Other email and password sign-ins use read-only demo access.</small>
      </section>
    </main>
  )
}
