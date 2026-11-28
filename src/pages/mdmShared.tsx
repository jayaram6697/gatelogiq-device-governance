import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Monitor, Smartphone, Tablet } from 'lucide-react'
import { StatusBadge } from '../components/StatusBadge'
import type { ApprovalState, ComplianceState, Device, LifecycleState } from '../types'
import { formatAdminTime, statusTone } from './mdmUtils'

export function PlatformIcon({ platform }: { platform: Device['OS']['platform'] }) {
  const Icon = platform === 'Windows' ? Monitor : platform === 'Android' ? Tablet : Smartphone
  return <span className={`platform-avatar platform-${platform.toLowerCase()}`} aria-label={`${platform} device`}><Icon size={19} aria-hidden="true" /></span>
}

export function DeviceBadges({ device }: { device: Device }) {
  return (
    <span className="badge-pair">
      <StatusBadge status={statusTone(device.approval_state)}>{`Approval: ${device.approval_state}`}</StatusBadge>
      <StatusBadge status={statusTone(device.compliance_state)}>{`Compliance: ${device.compliance_state}`}</StatusBadge>
    </span>
  )
}

export function StateBadge({ value }: { value: LifecycleState | ApprovalState | ComplianceState | string }) {
  return <StatusBadge status={statusTone(value)}>{value.replaceAll('_', ' ')}</StatusBadge>
}

export function SectionCard({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`mdm-card ${className}`}>
      <div className="mdm-card-heading"><h2>{title}</h2></div>
      {children}
    </section>
  )
}

export function DeviceLink({ device, children }: { device: Device; children?: ReactNode }) {
  return <Link to={`/devices/${device.device_id}`} className="device-link">{children ?? device.name}</Link>
}

export function InfoValue({ label, children }: { label: string; children: ReactNode }) {
  return <div className="info-value"><span>{label}</span><strong>{children || 'Not available'}</strong></div>
}

export function Freshness({ value }: { value: string }) {
  return <StatusBadge status={statusTone(value)}>{value}</StatusBadge>
}

export function AdminTimestamp({ value }: { value: string | null | undefined }) {
  return <time dateTime={value ?? undefined}>{formatAdminTime(value)}</time>
}
