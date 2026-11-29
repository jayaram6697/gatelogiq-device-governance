using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using GateLogiq.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Controllers;

[ApiController]
[Route("api/v1/admin/workspaces/{workspaceId:guid}/mdm")]
[Authorize(Policy = Policies.DeviceManage)]
public sealed class MdmController(
    GovernanceDbContext database,
    IMdmProvider provider,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpPost("sync")]
    public async Task<IActionResult> Sync(
        Guid workspaceId,
        MdmSyncRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "An audit reason is required for synchronization." });
        }

        var workspace = await database.Workspaces.SingleOrDefaultAsync(
            item => item.Id == workspaceId, cancellationToken);
        if (workspace is null) return NotFound();
        if (!workspace.IsActive || !await database.Tenants.AnyAsync(
                item => item.Id == workspace.TenantId && item.Status == TenantStatus.Active, cancellationToken))
        {
            return Conflict(new ProblemDetails { Detail = "MDM synchronization requires an active tenant and workspace." });
        }

        var snapshots = await provider.GetInventoryAsync(workspace.TenantId, workspace.Id, cancellationToken);
        var syncedAt = DateTimeOffset.UtcNow;
        foreach (var snapshot in snapshots)
        {
            if (string.IsNullOrWhiteSpace(snapshot.ProviderDeviceId) ||
                string.IsNullOrWhiteSpace(snapshot.Name) ||
                snapshot.Platform is not ("iOS" or "Android" or "Windows"))
            {
                throw new InvalidOperationException("The MDM provider returned an invalid device snapshot.");
            }

            var device = await database.Devices.Include(item => item.LastUsedSignals).SingleOrDefaultAsync(
                item => item.TenantId == workspace.TenantId &&
                        item.Provider == provider.Name &&
                        item.ProviderDeviceId == snapshot.ProviderDeviceId,
                cancellationToken);
            if (device is not null && device.WorkspaceId != workspace.Id)
            {
                return Conflict(new ProblemDetails
                {
                    Detail = "The provider device is already assigned to a different workspace in this tenant.",
                });
            }

            if (device is null)
            {
                device = new Device
                {
                    Id = Guid.NewGuid(),
                    TenantId = workspace.TenantId,
                    WorkspaceId = workspace.Id,
                    Provider = provider.Name,
                    ProviderDeviceId = snapshot.ProviderDeviceId,
                    Name = snapshot.Name,
                    Platform = snapshot.Platform,
                    Manufacturer = snapshot.Manufacturer,
                    Model = snapshot.Model,
                    ComplianceState = snapshot.ComplianceState,
                    LastMdmSyncAt = syncedAt,
                    LifecycleState = DeviceLifecycleState.Pending,
                    ApprovalState = DeviceApprovalState.Pending,
                };
                device.LastUsedSignals = Enum.GetValues<SignalType>().Select(type => new DeviceLastUsedSignal
                {
                    Id = Guid.NewGuid(),
                    TenantId = workspace.TenantId,
                    WorkspaceId = workspace.Id,
                    DeviceId = device.Id,
                    Type = type,
                    LastUsedAt = type == SignalType.MdmLastSeen ? snapshot.LastCheckInAt : null,
                    ObservedAt = syncedAt,
                    Source = type == SignalType.MdmLastSeen ? provider.Name : "Not reported",
                    Freshness = type == SignalType.MdmLastSeen ? "fresh" : "unknown",
                }).ToList();
                database.Devices.Add(device);
            }
            else
            {
                device.Name = snapshot.Name;
                device.Platform = snapshot.Platform;
                device.Manufacturer = snapshot.Manufacturer;
                device.Model = snapshot.Model;
                device.ComplianceState = snapshot.ComplianceState;
                device.LastMdmSyncAt = syncedAt;
                device.UpdatedAt = syncedAt;
                var signal = device.LastUsedSignals.SingleOrDefault(item => item.Type == SignalType.MdmLastSeen);
                if (signal is not null)
                {
                    signal.LastUsedAt = snapshot.LastCheckInAt;
                    signal.ObservedAt = syncedAt;
                    signal.Source = provider.Name;
                    signal.Freshness = "fresh";
                }
            }
        }

        auditWriter.Add(workspace.TenantId, workspace.Id, "mdm.sync", "workspace",
            workspace.Id.ToString(), request.Reason, new { provider = provider.Name, count = snapshots.Count });
        await database.SaveChangesAsync(cancellationToken);
        return Ok(new { provider = provider.Name, synchronized = snapshots.Count, syncedAt });
    }
}

public sealed record MdmSyncRequest(string Reason);
