namespace GateLogiq.Api.Domain;

public interface ITenantOwned
{
    Guid TenantId { get; set; }
    Guid? WorkspaceId { get; }
}

public enum TenantStatus
{
    Active,
    Suspended,
    Closed,
}

public enum DeviceApprovalState
{
    Pending,
    Approved,
    Rejected,
    Revoked,
}

public enum DeviceLifecycleState
{
    Active,
    Pending,
    Suspended,
    Retired,
    Quarantined,
    Lost,
    Stolen,
}

public enum DeviceComplianceState
{
    Compliant,
    Warning,
    Noncompliant,
    Unknown,
}

public enum SignalType
{
    MdmLastSeen,
    EntraLastSignIn,
    AppUsageLastSeen,
    NetworkLastSeen,
    VpnLastSeen,
    WifiLastSeen,
    EmailLastUsed,
    ManualLastUsed,
}

public sealed class Tenant
{
    public Guid Id { get; set; }
    public required string Name { get; set; }
    public TenantStatus Status { get; set; } = TenantStatus.Active;
    public int DeviceLimit { get; set; } = 1000;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class Workspace : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId => Id;
    public required string Name { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class Device : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public required string Provider { get; set; }
    public required string ProviderDeviceId { get; set; }
    public required string Name { get; set; }
    public required string Platform { get; set; }
    public string? Manufacturer { get; set; }
    public string? Model { get; set; }
    public DeviceLifecycleState LifecycleState { get; set; } = DeviceLifecycleState.Pending;
    public DeviceApprovalState ApprovalState { get; set; } = DeviceApprovalState.Pending;
    public DeviceComplianceState ComplianceState { get; set; } = DeviceComplianceState.Unknown;
    public DateTimeOffset? LastMdmSyncAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public List<DeviceIdentifier> Identifiers { get; set; } = [];
    public List<DeviceLastUsedSignal> LastUsedSignals { get; set; } = [];
}

public sealed class ApplicationRegistration : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public required string Name { get; set; }
    public required string Origin { get; set; }
    public required string ClientId { get; set; }
    public required string ScopesJson { get; set; } = "[]";
    public bool IsActive { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class DeviceIdentifier : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public Guid DeviceId { get; set; }
    public required string Type { get; set; }
    public required string EncryptedValue { get; set; }
    public required string ValueHash { get; set; }
    public required string Source { get; set; }
    public required string Confidence { get; set; }
    public bool IsCurrent { get; set; }
    public DateTimeOffset FirstSeenAt { get; set; }
    public DateTimeOffset LastSeenAt { get; set; }
}

public sealed class DeviceLastUsedSignal : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public Guid DeviceId { get; set; }
    public SignalType Type { get; set; }
    public DateTimeOffset? LastUsedAt { get; set; }
    public DateTimeOffset? ObservedAt { get; set; }
    public required string Source { get; set; }
    public required string Freshness { get; set; }
}

public enum EnrollmentStatus
{
    Pending,
    Correlated,
    Rejected,
    Expired,
}

public sealed class DeviceEnrollmentRequest : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public required string UserSubject { get; set; }
    public required string Email { get; set; }
    public required string Platform { get; set; }
    public string? ProviderDeviceId { get; set; }
    public Guid? CorrelatedDeviceId { get; set; }
    public EnrollmentStatus Status { get; set; } = EnrollmentStatus.Pending;
    public required string Reason { get; set; }
    public DateTimeOffset RequestedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? CompletedAt { get; set; }
}

public sealed class ComplianceRule : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public required string Name { get; set; }
    public required string Key { get; set; }
    public required string Operator { get; set; }
    public required string ExpectedValue { get; set; }
    public bool IsRequired { get; set; } = true;
    public bool Enabled { get; set; } = true;
    public long PolicyVersion { get; set; } = 1;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class ComplianceEvaluation : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public Guid DeviceId { get; set; }
    public Guid? PolicyId { get; set; }
    public long PolicyVersion { get; set; }
    public DeviceComplianceState State { get; set; }
    public required string ReasonCode { get; set; }
    public required string EvidenceJson { get; set; } = "{}";
    public DateTimeOffset EvaluatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? ExpiresAt { get; set; }
}

public sealed class WorkspaceMembership : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public required string UserSubject { get; set; }
    public required string RoleName { get; set; }
    public required string PermissionsJson { get; set; } = "[]";
    public bool IsActive { get; set; } = true;
    public DateTimeOffset AssignedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class DeviceActivityEvent : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public Guid DeviceId { get; set; }
    public Guid? ApplicationId { get; set; }
    public required string Type { get; set; }
    public required string Source { get; set; }
    public required string DetailsJson { get; set; } = "{}";
    public DateTimeOffset OccurredAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class ApplicationUsage : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public Guid DeviceId { get; set; }
    public Guid ApplicationId { get; set; }
    public required string Subject { get; set; }
    public int ForegroundSeconds { get; set; }
    public int LaunchCount { get; set; }
    public DateTimeOffset FirstUsedAt { get; set; }
    public DateTimeOffset LastUsedAt { get; set; }
    public DateTimeOffset ObservedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class DeviceRemoteCommand : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public Guid DeviceId { get; set; }
    public required string Command { get; set; }
    public required string Status { get; set; } = "queued";
    public required string RequestedBy { get; set; }
    public required string Reason { get; set; }
    public string? ProviderCommandId { get; set; }
    public string? ResultJson { get; set; }
    public DateTimeOffset RequestedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? CompletedAt { get; set; }
}

public sealed class RetentionPolicy : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public required string Category { get; set; }
    public int RetentionDays { get; set; }
    public bool IsActive { get; set; } = true;
    public long PolicyVersion { get; set; } = 1;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class WebhookSubscription : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public required string EndpointUrl { get; set; }
    public required string EventsJson { get; set; } = "[]";
    public required string SecretHash { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class AccessPolicy : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public long Version { get; set; } = 1;
    public bool Enabled { get; set; } = true;
    public bool DenyByDefault { get; set; } = true;
    public bool RequiresApproval { get; set; } = true;
    public int MaxComplianceAgeHours { get; set; } = 24;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class DeviceApproval : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public Guid DeviceId { get; set; }
    public required string Decision { get; set; }
    public required string ActorSubject { get; set; }
    public required string ActorName { get; set; }
    public required string Reason { get; set; }
    public required string Scope { get; set; }
    public Guid? ApplicationId { get; set; }
    public long PolicyVersion { get; set; }
    public DateTimeOffset DecidedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class DeviceAccessGrant : ITenantOwned
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public Guid DeviceId { get; set; }
    public Guid ApplicationId { get; set; }
    public required string Subject { get; set; }
    public required string TokenHash { get; set; }
    public required string ScopesJson { get; set; } = "[]";
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class AuditEvent
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? WorkspaceId { get; set; }
    public required string ActorSubject { get; set; }
    public required string ActorName { get; set; }
    public required string Action { get; set; }
    public required string TargetType { get; set; }
    public required string TargetId { get; set; }
    public required string Reason { get; set; }
    public required string Result { get; set; }
    public required string MetadataJson { get; set; } = "{}";
    public DateTimeOffset OccurredAt { get; set; } = DateTimeOffset.UtcNow;
    public string? CorrelationId { get; set; }
}
