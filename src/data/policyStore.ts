import { accessPolicies, complianceRules, trackingPolicies } from './mockData'
import type { AccessPolicy, ComplianceRule, TrackingPolicy } from '../types'

export const complianceRuleRecords: ComplianceRule[] = complianceRules.map((rule) => ({ ...rule }))
export const accessPolicyRecords: AccessPolicy[] = accessPolicies.map((policy) => ({
  ...policy,
  enabled_application_ids: [...policy.enabled_application_ids],
  authorized_scopes: [...policy.authorized_scopes],
  target_device_states: [...policy.target_device_states],
  target_ownership: [...policy.target_ownership],
  deny_reason_codes: [...policy.deny_reason_codes],
}))
export const trackingPolicyRecords: TrackingPolicy[] = trackingPolicies.map((policy) => ({
  ...policy,
  telemetry: { ...policy.telemetry },
  privacy: { ...policy.privacy },
  alert_thresholds: { ...policy.alert_thresholds },
}))

export function replaceComplianceRules(nextRules: ComplianceRule[]) {
  complianceRuleRecords.splice(0, complianceRuleRecords.length, ...nextRules.map((rule) => ({ ...rule })))
}

export function replaceAccessPolicy(policyId: string, nextPolicy: AccessPolicy) {
  const index = accessPolicyRecords.findIndex((policy) => policy.id === policyId)
  if (index >= 0) accessPolicyRecords[index] = {
    ...nextPolicy,
    enabled_application_ids: [...nextPolicy.enabled_application_ids],
    authorized_scopes: [...nextPolicy.authorized_scopes],
    target_device_states: [...nextPolicy.target_device_states],
    target_ownership: [...nextPolicy.target_ownership],
    deny_reason_codes: [...nextPolicy.deny_reason_codes],
  }
  else accessPolicyRecords.push({
    ...nextPolicy,
    enabled_application_ids: [...nextPolicy.enabled_application_ids],
    authorized_scopes: [...nextPolicy.authorized_scopes],
    target_device_states: [...nextPolicy.target_device_states],
    target_ownership: [...nextPolicy.target_ownership],
    deny_reason_codes: [...nextPolicy.deny_reason_codes],
  })
}

export function replaceTrackingPolicy(policyId: string, nextPolicy: TrackingPolicy) {
  const index = trackingPolicyRecords.findIndex((policy) => policy.id === policyId)
  const copy = {
    ...nextPolicy,
    telemetry: { ...nextPolicy.telemetry },
    privacy: { ...nextPolicy.privacy },
    alert_thresholds: { ...nextPolicy.alert_thresholds },
  }
  if (index >= 0) trackingPolicyRecords[index] = copy
  else trackingPolicyRecords.push(copy)
}
