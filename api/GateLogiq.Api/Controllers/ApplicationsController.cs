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
[Route("api/v1/admin/applications")]
[Authorize(Policy = Policies.TenantAdmin)]
public sealed class ApplicationsController(
    GovernanceDbContext database,
    IRequestScope scope,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<ApplicationResponse>>> List(CancellationToken cancellationToken)
    {
        var applications = await database.Applications.AsNoTracking()
            .OrderBy(item => item.Name).ToListAsync(cancellationToken);
        return Ok(applications.Select(ToResponse).ToArray());
    }

    [HttpPost]
    public async Task<ActionResult<ApplicationResponse>> Create(
        CreateApplicationRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Name) || string.IsNullOrWhiteSpace(request.ClientId) ||
            string.IsNullOrWhiteSpace(request.Reason) || !Uri.TryCreate(request.Origin, UriKind.Absolute, out var origin) ||
            origin.Scheme != Uri.UriSchemeHttps || request.Scopes is null || request.Scopes.Length == 0)
        {
            return BadRequest(new ProblemDetails
            {
                Detail = "Name, client ID, HTTPS origin, at least one scope, and an audit reason are required.",
            });
        }

        var workspace = await database.Workspaces.SingleOrDefaultAsync(
            item => item.Id == request.WorkspaceId, cancellationToken);
        if (workspace is null) return NotFound();
        if (!scope.IsPlatformAdmin && scope.TenantId != workspace.TenantId) return NotFound();
        if (!workspace.IsActive || !await database.Tenants.AnyAsync(
                item => item.Id == workspace.TenantId && item.Status == TenantStatus.Active, cancellationToken))
        {
            return Conflict(new ProblemDetails { Detail = "Applications can only be registered in an active tenant and workspace." });
        }

        var scopes = request.Scopes
            .Where(item => !string.IsNullOrWhiteSpace(item))
            .Select(item => item.Trim()).Distinct(StringComparer.Ordinal).ToArray();
        if (scopes.Length == 0)
        {
            return BadRequest(new ProblemDetails { Detail = "At least one non-empty application scope is required." });
        }

        var application = new ApplicationRegistration
        {
            Id = Guid.NewGuid(),
            TenantId = workspace.TenantId,
            WorkspaceId = workspace.Id,
            Name = request.Name.Trim(),
            Origin = origin.GetLeftPart(UriPartial.Authority),
            ClientId = request.ClientId.Trim(),
            ScopesJson = JsonSerializer.Serialize(scopes),
        };
        database.Applications.Add(application);
        auditWriter.Add(application.TenantId, application.WorkspaceId, "application.create",
            "application", application.Id.ToString(), request.Reason,
            new { application.Name, application.ClientId, application.Origin, scopes = request.Scopes });
        await database.SaveChangesAsync(cancellationToken);
        return CreatedAtAction(nameof(List), new { }, ToResponse(application));
    }

    private static ApplicationResponse ToResponse(ApplicationRegistration item) =>
        new(item.Id, item.WorkspaceId, item.Name, item.Origin, item.ClientId,
            JsonSerializer.Deserialize<string[]>(item.ScopesJson) ?? [], item.IsActive);
}

public sealed record CreateApplicationRequest(
    Guid WorkspaceId,
    string Name,
    string Origin,
    string ClientId,
    string[] Scopes,
    string Reason);

public sealed record ApplicationResponse(
    Guid Id,
    Guid? WorkspaceId,
    string Name,
    string Origin,
    string ClientId,
    string[] Scopes,
    bool IsActive);
