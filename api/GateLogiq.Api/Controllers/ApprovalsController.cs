using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using GateLogiq.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Controllers;

[ApiController]
[Route("api/v1/admin/approvals")]
[Authorize(Policy = Policies.DeviceManage)]
public sealed class ApprovalsController(
    GovernanceDbContext database,
    ApprovalService approvalService) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<PendingApprovalResponse>>> List(CancellationToken cancellationToken)
    {
        var pending = await database.Devices.AsNoTracking()
            .Where(item => item.ApprovalState == DeviceApprovalState.Pending)
            .OrderBy(item => item.CreatedAt)
            .Select(item => new PendingApprovalResponse(
                item.Id, item.WorkspaceId, item.Name, item.Platform, item.Provider,
                item.ComplianceState.ToString(), item.CreatedAt))
            .ToListAsync(cancellationToken);
        return Ok(pending);
    }

    [HttpPost("{deviceId:guid}/decision")]
    public async Task<IActionResult> Decide(
        Guid deviceId,
        ApprovalDecisionRequest request,
        CancellationToken cancellationToken)
    {
        var (approval, error) = await approvalService.DecideAsync(
            deviceId,
            request.Decision,
            request.Reason,
            request.Scope,
            request.ApplicationId,
            cancellationToken);

        if (error is not null) return BadRequest(new ProblemDetails { Detail = error });
        return approval is null ? NotFound() : Ok(new
        {
            approval.Id,
            approval.DeviceId,
            approval.Decision,
            approval.ActorName,
            approval.Reason,
            approval.Scope,
            approval.ApplicationId,
            approval.PolicyVersion,
            approval.DecidedAt,
        });
    }
}

public sealed record PendingApprovalResponse(
    Guid DeviceId,
    Guid? WorkspaceId,
    string DeviceName,
    string Platform,
    string Provider,
    string ComplianceState,
    DateTimeOffset RequestedAt);

public sealed record ApprovalDecisionRequest(
    string Decision,
    string Reason,
    string Scope = "workspace",
    Guid? ApplicationId = null);
