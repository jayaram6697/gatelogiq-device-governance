using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using GateLogiq.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Controllers;

[ApiController]
[Route("api/v1/admin")]
[Authorize(Policy = Policies.TenantAdmin)]
public sealed class WorkspacesController(
    GovernanceDbContext database,
    IRequestScope scope,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet("workspaces")]
    public async Task<ActionResult<IReadOnlyList<Workspace>>> List(CancellationToken cancellationToken) =>
        Ok(await database.Workspaces.AsNoTracking().OrderBy(item => item.Name).ToListAsync(cancellationToken));

    [HttpPost("tenants/{tenantId:guid}/workspaces")]
    public async Task<ActionResult<Workspace>> Create(
        Guid tenantId,
        CreateWorkspaceRequest request,
        CancellationToken cancellationToken)
    {
        if (!scope.IsPlatformAdmin && scope.TenantId != tenantId)
        {
            return NotFound();
        }

        if (string.IsNullOrWhiteSpace(request.Name) || string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "Workspace name and audit reason are required." });
        }

        var tenant = await database.Tenants.SingleOrDefaultAsync(item => item.Id == tenantId, cancellationToken);
        if (tenant is null) return NotFound();
        if (tenant.Status != TenantStatus.Active)
        {
            return Conflict(new ProblemDetails { Detail = "Workspaces can only be created for an active tenant." });
        }

        var workspace = new Workspace
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            Name = request.Name.Trim(),
        };
        database.Workspaces.Add(workspace);
        database.AccessPolicies.Add(new AccessPolicy
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            WorkspaceId = workspace.Id,
            DenyByDefault = true,
            RequiresApproval = true,
        });
        auditWriter.Add(tenantId, workspace.Id, "workspace.create", "workspace", workspace.Id.ToString(),
            request.Reason, new { workspace.Name });
        await database.SaveChangesAsync(cancellationToken);
        return CreatedAtAction(nameof(List), new { }, workspace);
    }

    [HttpPut("workspaces/{workspaceId:guid}/status")]
    public async Task<IActionResult> SetStatus(
        Guid workspaceId,
        UpdateWorkspaceStatusRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Reason)) return BadRequest(new ProblemDetails { Detail = "An audit reason is required." });
        var workspace = await database.Workspaces.SingleOrDefaultAsync(item => item.Id == workspaceId, cancellationToken);
        if (workspace is null) return NotFound();
        workspace.IsActive = request.IsActive;
        auditWriter.Add(workspace.TenantId, workspace.Id, "workspace.status.update", "workspace",
            workspace.Id.ToString(), request.Reason, new { active = request.IsActive });
        await database.SaveChangesAsync(cancellationToken);
        return NoContent();
    }
}

public sealed record CreateWorkspaceRequest(string Name, string Reason);
public sealed record UpdateWorkspaceStatusRequest(bool IsActive, string Reason);
