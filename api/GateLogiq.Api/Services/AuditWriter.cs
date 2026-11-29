using System.Text.Json;
using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;

namespace GateLogiq.Api.Services;

public sealed class AuditWriter(GovernanceDbContext database, IRequestScope scope)
{
    public AuditEvent Add(
        Guid tenantId,
        Guid? workspaceId,
        string action,
        string targetType,
        string targetId,
        string reason,
        object? metadata = null,
        string result = "success")
    {
        if (string.IsNullOrWhiteSpace(reason))
        {
            throw new ArgumentException("An audit reason is required.", nameof(reason));
        }

        if (!scope.IsPlatformAdmin && scope.TenantId != tenantId)
        {
            throw new UnauthorizedAccessException("Cannot write an audit event outside the authenticated tenant.");
        }

        if (!scope.CanAccessWorkspace(workspaceId))
        {
            throw new UnauthorizedAccessException("Cannot write an audit event outside the authenticated workspace.");
        }

        var eventRecord = new AuditEvent
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            WorkspaceId = workspaceId,
            ActorSubject = scope.ActorSubject,
            ActorName = scope.ActorName,
            Action = action,
            TargetType = targetType,
            TargetId = targetId,
            Reason = reason.Trim(),
            Result = result,
            MetadataJson = JsonSerializer.Serialize(metadata ?? new { }),
            CorrelationId = Guid.NewGuid().ToString("N"),
            OccurredAt = DateTimeOffset.UtcNow,
        };
        database.AuditEvents.Add(eventRecord);
        return eventRecord;
    }
}
