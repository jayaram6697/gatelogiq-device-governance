using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Services;

public sealed class ApprovalService(
    GovernanceDbContext database,
    AuditWriter auditWriter,
    IRequestScope scope)
{
    public async Task<(DeviceApproval? Approval, string? Error)> DecideAsync(
        Guid deviceId,
        string decision,
        string reason,
        string scopeName,
        Guid? applicationId,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(reason))
        {
            return (null, "A reason is required.");
        }

        if (decision is not ("approved" or "rejected"))
        {
            return (null, "Decision must be approved or rejected.");
        }

        if (scopeName is not ("workspace" or "application") ||
            (scopeName == "application" && applicationId is null))
        {
            return (null, "Choose a valid workspace or application scope.");
        }

        var device = await database.Devices
            .SingleOrDefaultAsync(item => item.Id == deviceId, cancellationToken);
        if (device is null)
        {
            return (null, null);
        }

        if (!scope.IsPlatformAdmin && scope.TenantId != device.TenantId)
        {
            return (null, null);
        }

        var tenantId = device.TenantId;
        var tenantIsActive = await database.Tenants.AnyAsync(
            item => item.Id == tenantId && item.Status == TenantStatus.Active, cancellationToken);
        var workspaceIsActive = device.WorkspaceId.HasValue && await database.Workspaces.AnyAsync(
            item => item.Id == device.WorkspaceId.Value && item.TenantId == tenantId && item.IsActive, cancellationToken);
        if (!tenantIsActive || !workspaceIsActive)
        {
            return (null, "An active tenant and workspace are required before deciding this request.");
        }

        if (device.ApprovalState != DeviceApprovalState.Pending)
        {
            return (null, "Only pending devices can receive an approval decision.");
        }

        var policy = await database.AccessPolicies
            .SingleOrDefaultAsync(item => item.TenantId == tenantId && item.WorkspaceId == device.WorkspaceId, cancellationToken);
        var policyVersion = policy?.Version ?? 0;
        if (policy is null || !policy.Enabled)
        {
            return (null, "An enabled access policy is required before deciding this request.");
        }

        if (scopeName == "application")
        {
            var applicationExists = await database.Applications.AnyAsync(
                item => item.Id == applicationId &&
                        item.TenantId == tenantId &&
                        item.WorkspaceId == device.WorkspaceId &&
                        item.IsActive,
                cancellationToken);
            if (!applicationExists)
            {
                return (null, "The selected application is not active in this device workspace.");
            }
        }

        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);
        device.ApprovalState = decision == "approved" ? DeviceApprovalState.Approved : DeviceApprovalState.Rejected;
        if (decision == "approved" && device.LifecycleState == DeviceLifecycleState.Pending)
        {
            device.LifecycleState = DeviceLifecycleState.Active;
        }

        device.UpdatedAt = DateTimeOffset.UtcNow;
        var approval = new DeviceApproval
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            WorkspaceId = device.WorkspaceId,
            DeviceId = device.Id,
            Decision = decision,
            ActorSubject = scope.ActorSubject,
            ActorName = scope.ActorName,
            Reason = reason.Trim(),
            Scope = scopeName,
            ApplicationId = applicationId,
            PolicyVersion = policyVersion,
            DecidedAt = DateTimeOffset.UtcNow,
        };
        database.DeviceApprovals.Add(approval);
        auditWriter.Add(
            tenantId,
            device.WorkspaceId,
            $"device.{decision}",
            "device",
            device.Id.ToString(),
            reason,
            new
            {
                approvalId = approval.Id,
                scope = scopeName,
                applicationId,
                policyVersion,
                approvalState = device.ApprovalState.ToString(),
                lifecycleState = device.LifecycleState.ToString(),
            });

        await database.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return (approval, null);
    }
}
