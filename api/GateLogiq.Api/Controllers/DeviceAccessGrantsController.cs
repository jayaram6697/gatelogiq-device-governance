using System.Security.Cryptography;
using System.Text;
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
[Route("api/v1/admin/devices/{deviceId:guid}/grants")]
[Authorize(Policy = Policies.DeviceManage)]
public sealed class DeviceAccessGrantsController(
    GovernanceDbContext database,
    IRequestScope scope,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpPost]
    public async Task<IActionResult> Issue(
        Guid deviceId,
        IssueDeviceGrantRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Reason) || request.ExpiresInMinutes is < 1 or > 30)
        {
            return BadRequest(new ProblemDetails { Detail = "An audit reason and expiry from 1 to 30 minutes are required." });
        }
        if (request.Scopes is null)
        {
            return BadRequest(new ProblemDetails { Detail = "At least one registered application scope is required." });
        }

        var device = await database.Devices.SingleOrDefaultAsync(item => item.Id == deviceId, cancellationToken);
        if (device is null) return NotFound();
        if (!await IsScopeActive(device.TenantId, device.WorkspaceId, cancellationToken))
        {
            return Conflict(new ProblemDetails { Detail = "The tenant and workspace must be active to issue a grant." });
        }
        if (device.ApprovalState != DeviceApprovalState.Approved ||
            device.LifecycleState != DeviceLifecycleState.Active ||
            device.ComplianceState != DeviceComplianceState.Compliant)
        {
            return Conflict(new ProblemDetails { Detail = "Only active, approved, compliant devices can receive a grant." });
        }

        var policy = await database.AccessPolicies.SingleOrDefaultAsync(
            item => item.WorkspaceId == device.WorkspaceId && item.TenantId == device.TenantId,
            cancellationToken);
        if (policy is null || !policy.Enabled || !policy.DenyByDefault)
        {
            return Conflict(new ProblemDetails { Detail = "An enabled deny-by-default access policy is required." });
        }

        if (device.LastMdmSyncAt is null ||
            DateTimeOffset.UtcNow - device.LastMdmSyncAt > TimeSpan.FromHours(policy.MaxComplianceAgeHours))
        {
            return Conflict(new ProblemDetails { Detail = "Device compliance data is stale or unavailable." });
        }

        var application = await database.Applications.SingleOrDefaultAsync(
            item => item.Id == request.ApplicationId &&
                    item.WorkspaceId == device.WorkspaceId &&
                    item.TenantId == device.TenantId &&
                    item.IsActive,
            cancellationToken);
        if (application is null) return NotFound();

        var availableScopes = JsonSerializer.Deserialize<string[]>(application.ScopesJson) ?? [];
        if (request.Scopes.Length == 0 || request.Scopes.Any(item => !availableScopes.Contains(item, StringComparer.Ordinal)))
        {
            return BadRequest(new ProblemDetails { Detail = "Requested scopes must be registered for the application." });
        }

        var clearToken = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var grant = new DeviceAccessGrant
        {
            Id = Guid.NewGuid(),
            TenantId = device.TenantId,
            WorkspaceId = device.WorkspaceId,
            DeviceId = device.Id,
            ApplicationId = application.Id,
            Subject = scope.ActorSubject,
            TokenHash = Hash(clearToken),
            ScopesJson = JsonSerializer.Serialize(request.Scopes.Distinct(StringComparer.Ordinal).ToArray()),
            ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(request.ExpiresInMinutes),
        };
        database.DeviceAccessGrants.Add(grant);
        auditWriter.Add(device.TenantId, device.WorkspaceId, "device.grant.issue", "device_grant",
            grant.Id.ToString(), request.Reason,
            new { deviceId, applicationId = application.Id, grant.ExpiresAt, policyVersion = policy.Version });
        await database.SaveChangesAsync(cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return CreatedAtAction(nameof(Issue), new { deviceId }, new
        {
            grant.Id,
            token = clearToken,
            grant.ExpiresAt,
            scopes = request.Scopes,
        });
    }

    [HttpPost("{grantId:guid}/rotate")]
    public async Task<IActionResult> Rotate(
        Guid deviceId,
        Guid grantId,
        RotateDeviceGrantRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "An audit reason is required." });
        }

        var existing = await database.DeviceAccessGrants.SingleOrDefaultAsync(
            item => item.Id == grantId && item.DeviceId == deviceId, cancellationToken);
        if (existing is null) return NotFound();
        if (existing.RevokedAt.HasValue || existing.ExpiresAt <= DateTimeOffset.UtcNow)
        {
            return Conflict(new ProblemDetails { Detail = "Only an active grant can be rotated." });
        }
        if (!await IsScopeActive(existing.TenantId, existing.WorkspaceId, cancellationToken))
        {
            return Conflict(new ProblemDetails { Detail = "The tenant and workspace must be active to rotate a grant." });
        }
        var device = await database.Devices.SingleOrDefaultAsync(
            item => item.Id == existing.DeviceId, cancellationToken);
        if (device is null ||
            device.ApprovalState != DeviceApprovalState.Approved ||
            device.LifecycleState != DeviceLifecycleState.Active ||
            device.ComplianceState != DeviceComplianceState.Compliant)
        {
            return Conflict(new ProblemDetails { Detail = "Only approved, active, compliant devices can receive a rotated grant." });
        }

        var policy = await database.AccessPolicies.SingleOrDefaultAsync(
            item => item.TenantId == existing.TenantId && item.WorkspaceId == existing.WorkspaceId,
            cancellationToken);
        var application = await database.Applications.SingleOrDefaultAsync(
            item => item.Id == existing.ApplicationId &&
                    item.TenantId == existing.TenantId &&
                    item.WorkspaceId == existing.WorkspaceId &&
                    item.IsActive,
            cancellationToken);
        if (policy is null || !policy.Enabled || !policy.DenyByDefault || application is null ||
            device.LastMdmSyncAt is null ||
            DateTimeOffset.UtcNow - device.LastMdmSyncAt > TimeSpan.FromHours(policy.MaxComplianceAgeHours))
        {
            return Conflict(new ProblemDetails
            {
                Detail = "An active application, enabled deny-by-default policy, and fresh compliance data are required.",
            });
        }

        var clearToken = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var rotated = new DeviceAccessGrant
        {
            Id = Guid.NewGuid(),
            TenantId = existing.TenantId,
            WorkspaceId = existing.WorkspaceId,
            DeviceId = existing.DeviceId,
            ApplicationId = existing.ApplicationId,
            Subject = existing.Subject,
            TokenHash = Hash(clearToken),
            ScopesJson = existing.ScopesJson,
            ExpiresAt = existing.ExpiresAt,
        };
        existing.RevokedAt = DateTimeOffset.UtcNow;
        database.DeviceAccessGrants.Add(rotated);
        auditWriter.Add(existing.TenantId, existing.WorkspaceId, "device.grant.rotate", "device_grant",
            existing.Id.ToString(), request.Reason,
            new { previousGrantId = existing.Id, newGrantId = rotated.Id });
        await database.SaveChangesAsync(cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { rotated.Id, token = clearToken, rotated.ExpiresAt });
    }

    [HttpPost("{grantId:guid}/revoke")]
    public async Task<IActionResult> Revoke(
        Guid deviceId,
        Guid grantId,
        RevokeDeviceGrantRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "An audit reason is required." });
        }

        var grant = await database.DeviceAccessGrants.SingleOrDefaultAsync(
            item => item.Id == grantId && item.DeviceId == deviceId, cancellationToken);
        if (grant is null) return NotFound();
        if (grant.RevokedAt.HasValue) return NoContent();
        grant.RevokedAt = DateTimeOffset.UtcNow;
        auditWriter.Add(grant.TenantId, grant.WorkspaceId, "device.grant.revoke", "device_grant",
            grant.Id.ToString(), request.Reason, new { deviceId, grant.ApplicationId });
        await database.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    internal static string Hash(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private async Task<bool> IsScopeActive(Guid tenantId, Guid? workspaceId, CancellationToken cancellationToken) =>
        workspaceId.HasValue &&
        await database.Tenants.AnyAsync(
            item => item.Id == tenantId && item.Status == TenantStatus.Active, cancellationToken) &&
        await database.Workspaces.AnyAsync(
            item => item.Id == workspaceId.Value && item.TenantId == tenantId && item.IsActive, cancellationToken);
}

public sealed record IssueDeviceGrantRequest(
    Guid ApplicationId,
    string[] Scopes,
    int ExpiresInMinutes,
    string Reason);

public sealed record RotateDeviceGrantRequest(string Reason);
public sealed record RevokeDeviceGrantRequest(string Reason);
