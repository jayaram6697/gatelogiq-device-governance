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
[Route("api/v1/admin/workspaces/{workspaceId:guid}/memberships")]
[Authorize(Policy = Policies.TenantAdmin)]
public sealed class WorkspaceMembershipsController(
    GovernanceDbContext database,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<WorkspaceMembership>>> List(
        Guid workspaceId,
        CancellationToken cancellationToken)
    {
        var memberships = await database.WorkspaceMemberships.AsNoTracking()
            .Where(item => item.WorkspaceId == workspaceId)
            .OrderBy(item => item.UserSubject)
            .ToListAsync(cancellationToken);
        return Ok(memberships);
    }

    [HttpPut("{userSubject}")]
    public async Task<IActionResult> Assign(
        Guid workspaceId,
        string userSubject,
        AssignMembershipRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.RoleName) ||
            string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "A role name and audit reason are required." });
        }

        var workspace = await database.Workspaces
            .SingleOrDefaultAsync(item => item.Id == workspaceId, cancellationToken);
        if (workspace is null) return NotFound();

        var membership = await database.WorkspaceMemberships
            .SingleOrDefaultAsync(item => item.WorkspaceId == workspaceId &&
                                          item.UserSubject == userSubject,
                cancellationToken);
        if (membership is null)
        {
            membership = new WorkspaceMembership
            {
                Id = Guid.NewGuid(),
                TenantId = workspace.TenantId,
                WorkspaceId = workspaceId,
                UserSubject = userSubject,
                RoleName = request.RoleName.Trim(),
                PermissionsJson = JsonSerializer.Serialize(request.Permissions),
            };
            database.WorkspaceMemberships.Add(membership);
        }
        membership.RoleName = request.RoleName.Trim();
        membership.PermissionsJson = JsonSerializer.Serialize(request.Permissions);
        membership.IsActive = request.IsActive;

        auditWriter.Add(workspace.TenantId, workspaceId, "workspace.membership.assign",
            "workspace_membership", membership.Id.ToString(), request.Reason,
            new { userSubject, membership.RoleName, membership.IsActive, request.Permissions });
        await database.SaveChangesAsync(cancellationToken);
        return NoContent();
    }
}

public sealed record AssignMembershipRequest(
    string RoleName,
    string[] Permissions,
    bool IsActive,
    string Reason);
