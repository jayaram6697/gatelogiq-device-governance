import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Building2, ClipboardList, Eye, EyeOff, Info, MapPin, ShieldCheck, UserPlus, UserRound, Users } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { useAuth } from '../auth/authContext'
import { demoAccounts } from '../data/demoAccounts'
import { roles, tenants, users, workspaces } from '../data/mockData'
import { writeAuditEvent } from '../data/deviceStore'
import type { AdminAccessLevel, User } from '../types'
import { useScope } from './mdmUtils'

type AdminForm = {
  username: string
  password: string
  email: string
  mobile: string
  companyId: string
  companyType: string
  accessLevel: AdminAccessLevel | ''
  reason: string
}

const companyTypes = ['Finance', 'Healthcare', 'Retail', 'Technology', 'Other']
const accessLevels: Array<{ value: AdminAccessLevel; label: string; description: string }> = [
  { value: 'view', label: 'View', description: 'View company records without changing them or approving devices.' },
  { value: 'edit', label: 'Edit', description: 'Manage company records and devices, but not revoke, retire or wipe.' },
  { value: 'full', label: 'Full access', description: 'Manage all permissions and device actions within this company.' },
]

const emptyForm: AdminForm = {
  username: '',
  password: '',
  email: '',
  mobile: '',
  companyId: '',
  companyType: '',
  accessLevel: '',
  reason: '',
}

function createId(value: string) {
  const slug = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `user-${slug || 'admin'}-${Date.now()}`
}

function accessLevelLabel(level: AdminAccessLevel) {
  return accessLevels.find((item) => item.value === level)?.label ?? level
}

function getAdminInitials(label: string) {
  const initials = label.trim().split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  return initials || label.slice(0, 2).toUpperCase()
}

export function AdminAccessPage() {
  const { user } = useAuth()
  const { tenantName, workspaceName } = useScope()
  const [form, setForm] = useState<AdminForm>({ ...emptyForm })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [success, setSuccess] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [revision, setRevision] = useState(0)
  const activeTenants = tenants.filter((tenant) => tenant.status === 'active')
  const createdAdmins = users.filter((record) => record.admin_access_level)

  useEffect(() => {
    const timer = window.setTimeout(() => setLoaded(true), 120)
    return () => window.clearTimeout(timer)
  }, [])

  const updateField = (field: keyof AdminForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: '' }))
    setSuccess('')
  }

  const resetForm = () => {
    setForm({ ...emptyForm })
    setErrors({})
    setSuccess('')
    setShowPassword(false)
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors: Record<string, string> = {}
    const username = form.username.trim()
    const email = form.email.trim().toLowerCase()
    const mobile = form.mobile.trim()
    const selectedTenant = activeTenants.find((tenant) => tenant.id === form.companyId)
    const assignedWorkspace = workspaces.find((workspace) =>
      workspace.tenant_id === selectedTenant?.id && workspace.status === 'active',
    )
    const customerAdminRole = roles.find((role) => role.id === 'role-customer-admin')

    if (user?.role.id !== 'role-platform-admin') nextErrors.permission = 'Only the Platform Super Administrator can create customer admins.'
    if (!username) nextErrors.username = 'Enter a username.'
    if (form.password.length < 8) nextErrors.password = 'Use at least 8 characters.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) nextErrors.email = 'Enter a valid email address.'
    if (!/^\d{10}$/.test(mobile)) nextErrors.mobile = 'Enter exactly 10 digits.'
    if (!selectedTenant) nextErrors.companyId = 'Select an active company.'
    if (!companyTypes.includes(form.companyType)) nextErrors.companyType = 'Select a company type.'
    if (!form.accessLevel) nextErrors.accessLevel = 'Select an access level.'
    if (!form.reason.trim()) nextErrors.reason = 'Enter a reason for creating this admin.'
    if (username && (
      users.some((record) => record.username?.toLowerCase() === username.toLowerCase()) ||
      demoAccounts.some((account) => account.username?.toLowerCase() === username.toLowerCase())
    )) nextErrors.username = 'A user with this username already exists.'
    if (email && (
      users.some((record) => record.email.toLowerCase() === email) ||
      demoAccounts.some((account) => account.email.toLowerCase() === email)
    )) nextErrors.email = 'A user with this email already exists.'
    if (selectedTenant && !assignedWorkspace) nextErrors.companyId = 'This company needs an active workspace before an admin can be assigned.'
    if (!customerAdminRole) nextErrors.permission = 'The Customer IT Administrator role is unavailable.'

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    if (!selectedTenant || !assignedWorkspace || !customerAdminRole || !form.accessLevel) return

    const permissions = form.accessLevel === 'view'
      ? ['devices.read', 'audit.read']
      : form.accessLevel === 'edit'
        ? customerAdminRole.permissions.filter((permission) => permission !== 'devices.destructive')
        : [...customerAdminRole.permissions]
    const assignedRole = { ...customerAdminRole, permissions }
    const newAdmin: User = {
      id: createId(email),
      name: username,
      username,
      email,
      mobile,
      company_type: form.companyType,
      admin_access_level: form.accessLevel,
      role_id: assignedRole.id,
      role: assignedRole,
      tenant_id: selectedTenant.id,
      workspace_id: assignedWorkspace.id,
      status: 'active',
    }

    users.push(newAdmin)
    assignedWorkspace.admin_user_ids = [...new Set([...(assignedWorkspace.admin_user_ids ?? []), newAdmin.id])]
    assignedWorkspace.user_ids = [...new Set([...(assignedWorkspace.user_ids ?? []), newAdmin.id])]
    demoAccounts.push({ email, username, password: form.password, user: newAdmin })
    writeAuditEvent({
      tenant_id: selectedTenant.id,
      workspace_id: assignedWorkspace.id,
      action: 'user.update',
      target_type: 'user',
      target_id: newAdmin.id,
      reason: form.reason.trim(),
      after: {
        email: newAdmin.email,
        role_id: newAdmin.role_id,
        access_level: accessLevelLabel(form.accessLevel),
        status: newAdmin.status,
        workspace_id: newAdmin.workspace_id,
      },
      metadata: { username, admin_access_created: true },
    })
    window.dispatchEvent(new Event('mdm-admin-data-updated'))
    setRevision((value) => value + 1)
    setSuccess('Admin created successfully')
    setForm({ ...emptyForm })
    setErrors({})
    setShowPassword(false)
  }

  return (
    <div className="admin-access-page" data-revision={revision}>
      <div className="admin-access-hero">
        <span className="admin-access-hero-icon"><UserPlus size={22} aria-hidden="true" /></span>
        <PageHeader title="Admin Access" subtitle="Create and manage company administrators." />
        <div className="admin-access-context">
          <MapPin size={15} aria-hidden="true" />
          <span>Active scope: {tenantName} / {workspaceName}</span>
        </div>
      </div>
      {success && <p className="admin-access-success" role="status">{success}</p>}
      {errors.permission && <p className="validation-message" role="alert">{errors.permission}</p>}

      <section className="content-card admin-access-role-card" aria-labelledby="admin-access-role-title">
        <h2 id="admin-access-role-title">Who does what</h2>
        <dl className="admin-access-role-list">
          <div>
            <span className="admin-access-role-icon admin-access-role-platform"><ShieldCheck size={19} aria-hidden="true" /></span>
            <div className="admin-access-role-copy">
              <dt>Platform Super Admin</dt>
              <dd>Creates the companies (tenants) on the platform and hands over control to that company&apos;s main admin.</dd>
            </div>
          </div>
          <div>
            <span className="admin-access-role-icon admin-access-role-customer"><Building2 size={19} aria-hidden="true" /></span>
            <div className="admin-access-role-copy">
              <dt>Customer IT Admin (company owner/admin)</dt>
              <dd>Runs that specific company, creates internal workspaces (teams), assigns view/edit permissions to their staff, and approves or blocks their employees&apos; devices.</dd>
            </div>
          </div>
        </dl>
      </section>

      <form className="content-card admin-access-form" aria-labelledby="create-admin-title" noValidate onSubmit={submit}>
        <h2 id="create-admin-title">Create Admin</h2>
        <section className="admin-access-form-section" aria-labelledby="admin-account-heading">
          <h3 id="admin-account-heading"><UserRound size={17} aria-hidden="true" />Account</h3>
          <div className="admin-access-fields">
            <label>
              <span>Username</span>
              <input value={form.username} onChange={(event) => updateField('username', event.target.value)} aria-invalid={Boolean(errors.username)} aria-describedby={errors.username ? 'admin-username-error' : undefined} autoComplete="off" placeholder="e.g. itadmin.acme" required />
              {errors.username && <small className="validation-message" id="admin-username-error">{errors.username}</small>}
            </label>
            <label>
              <span>Password</span>
              <span className="admin-access-password">
                <input type={showPassword ? 'text' : 'password'} value={form.password} onChange={(event) => updateField('password', event.target.value)} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? 'admin-password-error' : undefined} autoComplete="new-password" minLength={8} placeholder="Enter temporary password" required />
                <button type="button" className="admin-access-password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((value) => !value)}>
                  {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </span>
              {errors.password && <small className="validation-message" id="admin-password-error">{errors.password}</small>}
            </label>
            <label>
              <span>Email</span>
              <input type="email" value={form.email} onChange={(event) => updateField('email', event.target.value)} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'admin-email-error' : undefined} autoComplete="off" placeholder="admin@company.com" required />
              {errors.email && <small className="validation-message" id="admin-email-error">{errors.email}</small>}
            </label>
            <label>
              <span>Mobile number</span>
              <input type="tel" inputMode="numeric" pattern="[0-9]{10}" maxLength={10} value={form.mobile} onChange={(event) => updateField('mobile', event.target.value.replace(/\D/g, '').slice(0, 10))} aria-invalid={Boolean(errors.mobile)} aria-describedby={errors.mobile ? 'admin-mobile-error' : undefined} autoComplete="off" placeholder="+1 (555) 014-8920" required />
              {errors.mobile && <small className="validation-message" id="admin-mobile-error">{errors.mobile}</small>}
            </label>
          </div>
        </section>

        <section className="admin-access-form-section" aria-labelledby="admin-company-heading">
          <h3 id="admin-company-heading"><Building2 size={17} aria-hidden="true" />Company</h3>
          <div className="admin-access-fields">
            <label>
              <span>Company</span>
              <select value={form.companyId} onChange={(event) => updateField('companyId', event.target.value)} aria-invalid={Boolean(errors.companyId)} aria-describedby={errors.companyId ? 'admin-company-error' : undefined} required>
                <option value="">Select a company</option>
                {activeTenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
              </select>
              {errors.companyId && <small className="validation-message" id="admin-company-error">{errors.companyId}</small>}
            </label>
            <label>
              <span>Company type</span>
              <select value={form.companyType} onChange={(event) => updateField('companyType', event.target.value)} aria-invalid={Boolean(errors.companyType)} aria-describedby={errors.companyType ? 'admin-company-type-error' : undefined} required>
                <option value="">Select a company type</option>
                {companyTypes.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
              {errors.companyType && <small className="validation-message" id="admin-company-type-error">{errors.companyType}</small>}
            </label>
          </div>
        </section>

        <fieldset className="admin-access-levels" aria-describedby={errors.accessLevel ? 'admin-access-level-error' : undefined}>
          <legend><ShieldCheck size={17} aria-hidden="true" />Access level</legend>
          <div className="admin-access-level-options">
            {accessLevels.map((level) => <label className="admin-access-level-option" key={level.value}>
              <input type="radio" name="admin-access-level" value={level.value} checked={form.accessLevel === level.value} onChange={() => updateField('accessLevel', level.value)} required />
              <span><strong>{level.value === 'view' ? 'Viewer' : level.value === 'edit' ? 'Operator' : 'Company Owner'}</strong><small>{level.description}</small></span>
            </label>)}
          </div>
          {errors.accessLevel && <small className="validation-message" id="admin-access-level-error">{errors.accessLevel}</small>}
        </fieldset>

        <label className="admin-access-reason">
          <span><ClipboardList size={17} aria-hidden="true" />Reason for creating this admin</span>
          <textarea value={form.reason} onChange={(event) => updateField('reason', event.target.value)} aria-invalid={Boolean(errors.reason)} aria-describedby={errors.reason ? 'admin-reason-error' : undefined} placeholder="Document onboarding ticket or authorization reference…" required />
          {errors.reason && <small className="validation-message" id="admin-reason-error">{errors.reason}</small>}
        </label>
        <p className="data-limitation admin-access-demo-note"><Info size={17} aria-hidden="true" /><span>Demo only. The password stays in memory for sign-in and is not included in the user record, audit log, or this table. Accounts reset when the app is reloaded.</span></p>
        <div className="admin-access-form-actions">
          <button type="submit" className="primary-button">Create Admin</button>
          <button type="button" className="secondary-button" onClick={resetForm}>Reset</button>
        </div>
      </form>

      <section className="content-card admin-access-created" aria-labelledby="created-admins-title">
        <div className="admin-access-created-heading">
          <h2 id="created-admins-title">Admins created</h2>
          <span className="admin-access-count">{createdAdmins.length}</span>
        </div>
        {!loaded ? <p className="loading-state" role="status">Loading admins…</p>
          : createdAdmins.length === 0 ? <div className="admin-access-empty-state" role="status">
            <Users size={25} aria-hidden="true" />
            <h3>No admins created yet</h3>
            <p>Admins created from this page will appear here.</p>
          </div>
            : <div className="table-card admin-access-table"><table>
              <thead><tr><th>Username</th><th>Email</th><th>Company</th><th>Access level</th></tr></thead>
              <tbody>{createdAdmins.map((admin) => {
                const adminLabel = admin.username ?? admin.name
                return <tr key={admin.id}>
                  <td><span className="admin-access-table-user"><span className="admin-access-avatar" aria-hidden="true">{getAdminInitials(adminLabel)}</span>{adminLabel}</span></td>
                  <td>{admin.email}</td>
                  <td>{tenants.find((tenant) => tenant.id === admin.tenant_id)?.name ?? 'Unknown company'}</td>
                  <td><span className={`admin-access-level-badge admin-access-level-${admin.admin_access_level ?? 'unset'}`}>{admin.admin_access_level ? accessLevelLabel(admin.admin_access_level) : 'Not set'}</span></td>
                </tr>
              })}</tbody>
            </table></div>}
      </section>
    </div>
  )
}
