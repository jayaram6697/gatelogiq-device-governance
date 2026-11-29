using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using GateLogiq.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Controllers;

[ApiController]
[Route("api/v1/admin/workspaces/{workspaceId:guid}/access-policy")]
[Authorize(Policy = Policies.TenantAdmin)]
public sealed class AccessPoliciesController(
    GovernanceDbContext database,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<AccessPolicyResponse>> Get(Guid workspaceId, CancellationToken cancellationToken)
    {
        var policy = await database.AccessPolicies.AsNoTracking()
            .SingleOrDefaultAsync(item => item.WorkspaceId == workspaceId, cancellationToken);
        return policy is null
            ? NotFound()
            : Ok(new AccessPolicyResponse(policy.Id, policy.WorkspaceId!.Value, policy.Version,
                policy.Enabled, policy.DenyByDefault, policy.RequiresApproval, policy.MaxComplianceAgeHours));
    }

    [HttpPut]
    public async Task<IActionResult> Update(
        Guid workspaceId,
        UpdateAccessPolicyRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Reason) || request.MaxComplianceAgeHours is < 1 or > 720)
        {
            return BadRequest(new ProblemDetails
            {
                Detail = "An audit reason and compliance freshness from 1 to 720 hours are required.",
            });
        }

        var policy = await database.AccessPolicies
            .SingleOrDefaultAsync(item => item.WorkspaceId == workspaceId, cancellationToken);
        if (policy is null) return NotFound();
        var scopeIsActive = await database.Tenants.AnyAsync(
            item => item.Id == policy.TenantId && item.Status == TenantStatus.Active, cancellationToken) &&
            await database.Workspaces.AnyAsync(
                item => item.Id == workspaceId && item.TenantId == policy.TenantId && item.IsActive, cancellationToken);
        if (!scopeIsActive)
        {
            return Conflict(new ProblemDetails { Detail = "Access policies can only be updated in an active tenant and workspace." });
        }

        var previousVersion = policy.Version;
        policy.Enabled = request.Enabled;
        policy.DenyByDefault = true;
        policy.RequiresApproval = request.RequiresApproval;
        policy.MaxComplianceAgeHours = request.MaxComplianceAgeHours;
        policy.Version++;
        policy.UpdatedAt = DateTimeOffset.UtcNow;
        auditWriter.Add(policy.TenantId, policy.WorkspaceId, "policy.update", "access_policy",
            policy.Id.ToString(), request.Reason,
            new { previousVersion, policy.Version, policy.Enabled, policy.DenyByDefault, policy.RequiresApproval, policy.MaxComplianceAgeHours });
        await database.SaveChangesAsync(cancellationToken);
        return NoContent();
    }
}

public sealed record UpdateAccessPolicyRequest(
    bool Enabled,
    bool RequiresApproval,
    int MaxComplianceAgeHours,
    string Reason);

public sealed record AccessPolicyResponse(
    Guid Id,
    Guid WorkspaceId,
    long Version,
    bool Enabled,
    bool DenyByDefault,
    bool RequiresApproval,
    int MaxComplianceAgeHours);
