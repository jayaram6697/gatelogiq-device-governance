using System.Text.Json;
using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Services;
using GateLogiq.Api.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Controllers;

[ApiController]
[Route("api/v1/admin/workspaces/{workspaceId:guid}")]
[Authorize(Policy = Policies.DeviceRead)]
public sealed class TrackingController(
    GovernanceDbContext database,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet("devices/{deviceId:guid}/activity")]
    public async Task<ActionResult<IReadOnlyList<DeviceActivityEvent>>> Activity(
        Guid workspaceId,
        Guid deviceId,
        CancellationToken cancellationToken)
    {
        var events = await database.DeviceActivityEvents.AsNoTracking()
            .Where(item => item.WorkspaceId == workspaceId && item.DeviceId == deviceId)
            .OrderByDescending(item => item.OccurredAt)
            .Take(500)
            .ToListAsync(cancellationToken);
        return Ok(events);
    }

    [HttpPost("devices/{deviceId:guid}/activity")]
    [Authorize(Policy = Policies.DeviceManage)]
    public async Task<ActionResult<DeviceActivityEvent>> IngestActivity(
        Guid workspaceId,
        Guid deviceId,
        IngestActivityRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Type) ||
            string.IsNullOrWhiteSpace(request.Source) ||
            string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "Type, source, and audit reason are required." });
        }

        var device = await database.Devices
            .SingleOrDefaultAsync(item => item.Id == deviceId && item.WorkspaceId == workspaceId,
                cancellationToken);
        if (device is null) return NotFound();

        var activity = new DeviceActivityEvent
        {
            Id = Guid.NewGuid(),
            TenantId = device.TenantId,
            WorkspaceId = workspaceId,
            DeviceId = deviceId,
            ApplicationId = request.ApplicationId,
            Type = request.Type.Trim(),
            Source = request.Source.Trim(),
            DetailsJson = JsonSerializer.Serialize(request.Details ?? new Dictionary<string, object?>()),
            OccurredAt = request.OccurredAt ?? DateTimeOffset.UtcNow,
        };
        database.DeviceActivityEvents.Add(activity);

        var matchingSignal = activity.Type switch
        {
            "mdm_checkin" => SignalType.MdmLastSeen,
            "login" => SignalType.EntraLastSignIn,
            "app_usage" => SignalType.AppUsageLastSeen,
            "network_connection" => SignalType.NetworkLastSeen,
            "vpn_connection" => SignalType.VpnLastSeen,
            "wifi_connection" => SignalType.WifiLastSeen,
            "email" => SignalType.EmailLastUsed,
            _ => (SignalType?)null,
        };
        if (matchingSignal.HasValue)
        {
            var signal = await database.DeviceLastUsedSignals
                .SingleOrDefaultAsync(item => item.DeviceId == deviceId &&
                                              item.Type == matchingSignal.Value,
                    cancellationToken);
            if (signal is not null)
            {
                signal.LastUsedAt = activity.OccurredAt;
                signal.ObservedAt = DateTimeOffset.UtcNow;
                signal.Source = activity.Source;
                signal.Freshness = "fresh";
            }
        }

        auditWriter.Add(device.TenantId, workspaceId, "device.activity.ingest", "device",
            device.Id.ToString(), request.Reason,
            new { activityId = activity.Id, activity.Type, activity.Source, activity.OccurredAt });
        await database.SaveChangesAsync(cancellationToken);
        return Ok(activity);
    }

    [HttpGet("usage")]
    public async Task<ActionResult<IReadOnlyList<ApplicationUsage>>> Usage(
        Guid workspaceId,
        [FromQuery] Guid? deviceId,
        [FromQuery] Guid? applicationId,
        CancellationToken cancellationToken)
    {
        var usage = database.ApplicationUsages.AsNoTracking()
            .Where(item => item.WorkspaceId == workspaceId);
        if (deviceId.HasValue)
            usage = usage.Where(item => item.DeviceId == deviceId.Value);
        if (applicationId.HasValue)
            usage = usage.Where(item => item.ApplicationId == applicationId.Value);
        var records = await usage
            .OrderByDescending(item => item.LastUsedAt)
            .Take(500)
            .ToListAsync(cancellationToken);
        return Ok(records);
    }

}

public sealed record IngestActivityRequest(
    string Type,
    string Source,
    Guid? ApplicationId,
    Dictionary<string, object?>? Details,
    DateTimeOffset? OccurredAt,
    string Reason);
