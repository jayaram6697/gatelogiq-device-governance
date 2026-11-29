using System.Text.Json;
using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using GateLogiq.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Controllers;

[ApiController]
[Route("api/v1/admin/devices/{deviceId:guid}/commands")]
[Authorize(Policy = Policies.DeviceManage)]
public sealed class RemoteCommandsController(
    GovernanceDbContext database,
    IRequestScope scope,
    IMdmProvider provider,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<DeviceRemoteCommand>>> List(
        Guid deviceId,
        CancellationToken cancellationToken)
    {
        var commands = await database.DeviceRemoteCommands.AsNoTracking()
            .Where(item => item.DeviceId == deviceId)
            .OrderByDescending(item => item.RequestedAt)
            .ToListAsync(cancellationToken);
        return Ok(commands);
    }

    [HttpPost]
    public async Task<ActionResult<DeviceRemoteCommand>> Issue(
        Guid deviceId,
        IssueRemoteCommandRequest request,
        CancellationToken cancellationToken)
    {
        if (request.Command is not ("sync" or "lock" or "retire" or "wipe") ||
            string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails
            {
                Detail = "Command must be sync, lock, retire, or wipe, and an audit reason is required.",
            });
        }

        var device = await database.Devices
            .SingleOrDefaultAsync(item => item.Id == deviceId, cancellationToken);
        if (device is null) return NotFound();
        if (!device.WorkspaceId.HasValue)
        {
            return Conflict(new ProblemDetails { Detail = "The device workspace is required." });
        }

        var command = new DeviceRemoteCommand
        {
            Id = Guid.NewGuid(),
            TenantId = device.TenantId,
            WorkspaceId = device.WorkspaceId,
            DeviceId = device.Id,
            Command = request.Command,
            Status = "queued",
            RequestedBy = scope.ActorSubject,
            Reason = request.Reason.Trim(),
        };
        database.DeviceRemoteCommands.Add(command);

        try
        {
            var result = await provider.SendCommandAsync(
                device.ProviderDeviceId,
                request.Command,
                cancellationToken);
            command.ProviderCommandId = result.ProviderOperationId;
            command.Status = result.Status;
            command.ResultJson = JsonSerializer.Serialize(result);
            command.CompletedAt = string.Equals(result.Status, "Completed", StringComparison.OrdinalIgnoreCase)
                ? DateTimeOffset.UtcNow
                : null;
        }
        catch (InvalidOperationException exception)
        {
            command.Status = "failed";
            command.ResultJson = JsonSerializer.Serialize(new { error = exception.Message });
        }

        auditWriter.Add(device.TenantId, device.WorkspaceId, "device.command.issue", "device",
            device.Id.ToString(), request.Reason,
            new { command.Id, command.Command, command.Status, provider = provider.Name });
        await database.SaveChangesAsync(cancellationToken);
        return Ok(command);
    }
}

public sealed record IssueRemoteCommandRequest(string Command, string Reason);
