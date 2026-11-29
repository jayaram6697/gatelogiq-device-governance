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
[Route("api/v1/access/decisions")]
[Authorize]
public sealed class AccessDecisionsController(
    GovernanceDbContext database,
    IRequestScope scope,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpPost]
    public async Task<ActionResult<AccessDecisionResponse>> Decide(
        AccessDecisionRequest request,
        [FromHeader(Name = "X-Device-Grant")] string? grantToken,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.RequestedScope))
        {
            return BadRequest(new ProblemDetails { Detail = "A requested scope is required." });
        }

        if (scope.TenantId is not Guid tenantId)
        {
            return Ok(new AccessDecisionResponse(false, "TENANT_WORKSPACE_MISMATCH"));
        }

        var tenant = await database.Tenants.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Id == tenantId, cancellationToken);
        var device = await database.Devices.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Id == request.DeviceId, cancellationToken);
        var workspace = device?.WorkspaceId is Guid workspaceId
            ? await database.Workspaces.AsNoTracking()
                .SingleOrDefaultAsync(item => item.Id == workspaceId, cancellationToken)
            : null;
        var reason = tenant is null || tenant.Status != TenantStatus.Active
            ? "TENANT_WORKSPACE_MISMATCH"
            : "ACCESS_POLICY_DENY";
        var allowed = false;

        if (tenant is null || tenant.Status != TenantStatus.Active)
        {
            reason = "TENANT_WORKSPACE_MISMATCH";
        }
        else if (device is null || device.TenantId != tenantId)
        {
            reason = "DEVICE_UNREGISTERED";
        }
        else if (workspace is null || workspace.TenantId != tenantId || !workspace.IsActive)
        {
            reason = "TENANT_WORKSPACE_MISMATCH";
        }
        else
        {
            var policy = await database.AccessPolicies.AsNoTracking().SingleOrDefaultAsync(
                item => item.TenantId == tenantId && item.WorkspaceId == device.WorkspaceId,
                cancellationToken);
            var application = await database.Applications.AsNoTracking().SingleOrDefaultAsync(
                item => item.Id == request.ApplicationId && item.TenantId == tenantId &&
                        item.WorkspaceId == device.WorkspaceId && item.IsActive,
                cancellationToken);

            if (policy is null || !policy.Enabled || !policy.DenyByDefault)
            {
                reason = "ACCESS_POLICY_DENY";
            }
            else if (application is null)
            {
                reason = "APPLICATION_DISABLED";
            }
            else if (device.ApprovalState != DeviceApprovalState.Approved)
            {
                reason = "DEVICE_NOT_APPROVED";
            }
            else if (policy.RequiresApproval && device.ApprovalState != DeviceApprovalState.Approved)
            {
                reason = "DEVICE_NOT_APPROVED";
            }
            else if (device.LifecycleState != DeviceLifecycleState.Active)
            {
                reason = "DEVICE_UNREGISTERED";
            }
            else if (device.ComplianceState != DeviceComplianceState.Compliant)
            {
                reason = "DEVICE_NONCOMPLIANT";
            }
            else if (device.LastMdmSyncAt is null ||
                     DateTimeOffset.UtcNow - device.LastMdmSyncAt > TimeSpan.FromHours(policy.MaxComplianceAgeHours))
            {
                reason = "COMPLIANCE_DATA_STALE";
            }
            else if (string.IsNullOrWhiteSpace(grantToken))
            {
                reason = "DEVICE_CREDENTIAL_INVALID";
            }
            else
            {
                var grant = await database.DeviceAccessGrants.AsNoTracking().SingleOrDefaultAsync(
                    item => item.TokenHash == DeviceAccessGrantsController.Hash(grantToken) &&
                            item.DeviceId == device.Id &&
                            item.ApplicationId == application.Id &&
                            item.Subject == scope.ActorSubject &&
                            item.ExpiresAt > DateTimeOffset.UtcNow &&
                            item.RevokedAt == null,
                    cancellationToken);
                var scopes = grant is null ? [] : JsonSerializer.Deserialize<string[]>(grant.ScopesJson) ?? [];
                if (grant is not null && scopes.Contains(request.RequestedScope, StringComparer.Ordinal))
                {
                    allowed = true;
                    reason = "ALLOW";
                }
                else
                {
                    reason = "DEVICE_CREDENTIAL_INVALID";
                }
            }
        }

        auditWriter.Add(tenantId, device?.WorkspaceId, allowed ? "access.allow" : "access.deny",
            "device", request.DeviceId.ToString(), reason,
            new { applicationId = request.ApplicationId, requestedScope = request.RequestedScope, reasonCode = reason },
            allowed ? "success" : "denied");
        await database.SaveChangesAsync(cancellationToken);

        return Ok(new AccessDecisionResponse(allowed, reason));
    }
}

public sealed record AccessDecisionRequest(Guid DeviceId, Guid ApplicationId, string RequestedScope);
public sealed record AccessDecisionResponse(bool Allowed, string ReasonCode);
