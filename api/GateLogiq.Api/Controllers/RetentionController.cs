using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using GateLogiq.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Controllers;

[ApiController]
[Route("api/v1/admin/workspaces/{workspaceId:guid}/retention")]
[Authorize(Policy = Policies.TenantAdmin)]
public sealed class RetentionController(
    GovernanceDbContext database,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<RetentionPolicy>>> List(
        Guid workspaceId,
        CancellationToken cancellationToken)
    {
        var policies = await database.RetentionPolicies.AsNoTracking()
            .Where(item => item.WorkspaceId == workspaceId)
            .OrderBy(item => item.Category)
            .ToListAsync(cancellationToken);
        return Ok(policies);
    }

    [HttpPut("{category}")]
    public async Task<IActionResult> Update(
        Guid workspaceId,
        string category,
        UpdateRetentionRequest request,
        CancellationToken cancellationToken)
    {
        if (request.RetentionDays is < 1 or > 3650 ||
            string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails
            {
                Detail = "Retention must be from 1 to 3650 days and include an audit reason.",
            });
        }

        var workspace = await database.Workspaces
            .SingleOrDefaultAsync(item => item.Id == workspaceId, cancellationToken);
        if (workspace is null) return NotFound();

        var policy = await database.RetentionPolicies
            .SingleOrDefaultAsync(item => item.WorkspaceId == workspaceId &&
                                          item.Category == category,
                cancellationToken);
        if (policy is null)
        {
            policy = new RetentionPolicy
            {
                Id = Guid.NewGuid(),
                TenantId = workspace.TenantId,
                WorkspaceId = workspaceId,
                Category = category.Trim(),
                RetentionDays = request.RetentionDays,
            };
            database.RetentionPolicies.Add(policy);
        }
        else
        {
            policy.RetentionDays = request.RetentionDays;
            policy.IsActive = request.IsActive;
            policy.PolicyVersion++;
            policy.UpdatedAt = DateTimeOffset.UtcNow;
        }

        auditWriter.Add(workspace.TenantId, workspaceId, "retention.update", "retention_policy",
            policy.Id.ToString(), request.Reason,
            new { policy.Category, policy.RetentionDays, policy.IsActive, policy.PolicyVersion });
        await database.SaveChangesAsync(cancellationToken);
        return NoContent();
    }
}

public sealed record UpdateRetentionRequest(int RetentionDays, bool IsActive, string Reason);
