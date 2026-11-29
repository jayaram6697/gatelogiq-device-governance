using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using GateLogiq.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Controllers;

[ApiController]
[Route("api/v1/admin/workspaces/{workspaceId:guid}/enrollment-requests")]
[Authorize(Policy = Policies.DeviceManage)]
public sealed class EnrollmentRequestsController(
    GovernanceDbContext database,
    IRequestScope scope,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<DeviceEnrollmentRequest>>> List(
        Guid workspaceId,
        CancellationToken cancellationToken)
    {
        var requests = await database.DeviceEnrollmentRequests.AsNoTracking()
            .Where(item => item.WorkspaceId == workspaceId)
            .OrderByDescending(item => item.RequestedAt)
            .ToListAsync(cancellationToken);
        return Ok(requests);
    }

    [HttpPost]
    public async Task<ActionResult<DeviceEnrollmentRequest>> Create(
        Guid workspaceId,
        CreateEnrollmentRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Email) ||
            string.IsNullOrWhiteSpace(request.Platform) ||
            string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails
            {
                Detail = "Email, platform, and an audit reason are required.",
            });
        }

        var workspace = await database.Workspaces.SingleOrDefaultAsync(
            item => item.Id == workspaceId, cancellationToken);
        if (workspace is null) return NotFound();
        if (!workspace.IsActive)
        {
            return Conflict(new ProblemDetails { Detail = "Enrollment requires an active workspace." });
        }

        var enrollment = new DeviceEnrollmentRequest
        {
            Id = Guid.NewGuid(),
            TenantId = workspace.TenantId,
            WorkspaceId = workspace.Id,
            UserSubject = scope.ActorSubject,
            Email = request.Email.Trim(),
            Platform = request.Platform.Trim(),
            ProviderDeviceId = string.IsNullOrWhiteSpace(request.ProviderDeviceId)
                ? null
                : request.ProviderDeviceId.Trim(),
            Reason = request.Reason.Trim(),
        };
        database.DeviceEnrollmentRequests.Add(enrollment);
        auditWriter.Add(workspace.TenantId, workspace.Id, "enrollment.create", "enrollment",
            enrollment.Id.ToString(), request.Reason,
            new { enrollment.Email, enrollment.Platform, enrollment.ProviderDeviceId });
        await database.SaveChangesAsync(cancellationToken);
        return CreatedAtAction(nameof(List), new { workspaceId }, enrollment);
    }

    [HttpPost("{requestId:guid}/correlate")]
    public async Task<IActionResult> Correlate(
        Guid workspaceId,
        Guid requestId,
        CorrelateEnrollmentRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "An audit reason is required." });
        }

        var enrollment = await database.DeviceEnrollmentRequests
            .SingleOrDefaultAsync(item => item.Id == requestId && item.WorkspaceId == workspaceId,
                cancellationToken);
        if (enrollment is null) return NotFound();

        var device = await database.Devices
            .SingleOrDefaultAsync(item => item.Id == request.DeviceId &&
                                          item.TenantId == enrollment.TenantId &&
                                          item.WorkspaceId == workspaceId,
                cancellationToken);
        if (device is null) return NotFound();

        enrollment.ProviderDeviceId = device.ProviderDeviceId;
        enrollment.CorrelatedDeviceId = device.Id;
        enrollment.Status = EnrollmentStatus.Correlated;
        enrollment.CompletedAt = DateTimeOffset.UtcNow;
        auditWriter.Add(enrollment.TenantId, workspaceId, "enrollment.correlate", "enrollment",
            enrollment.Id.ToString(), request.Reason,
            new { deviceId = device.Id, providerDeviceId = device.ProviderDeviceId });
        await database.SaveChangesAsync(cancellationToken);
        return NoContent();
    }
}

public sealed record CreateEnrollmentRequest(
    string Email,
    string Platform,
    string? ProviderDeviceId,
    string Reason);

public sealed record CorrelateEnrollmentRequest(Guid DeviceId, string Reason);
