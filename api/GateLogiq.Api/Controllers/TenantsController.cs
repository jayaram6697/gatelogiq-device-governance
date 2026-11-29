using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using GateLogiq.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Controllers;

[ApiController]
[Route("api/v1/admin/tenants")]
[Authorize(Policy = Policies.PlatformAdmin)]
public sealed class TenantsController(
    GovernanceDbContext database,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<Tenant>>> List(CancellationToken cancellationToken) =>
        Ok(await database.Tenants.AsNoTracking().OrderBy(item => item.Name).ToListAsync(cancellationToken));

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<Tenant>> Get(Guid id, CancellationToken cancellationToken)
    {
        var tenant = await database.Tenants.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Id == id, cancellationToken);
        return tenant is null ? NotFound() : Ok(tenant);
    }

    [HttpPost]
    public async Task<ActionResult<Tenant>> Create(
        CreateTenantRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Name) || request.DeviceLimit < 1 ||
            string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "Name, a positive device limit, and an audit reason are required." });
        }

        var tenant = new Tenant
        {
            Id = Guid.NewGuid(),
            Name = request.Name.Trim(),
            DeviceLimit = request.DeviceLimit,
        };
        database.Tenants.Add(tenant);
        auditWriter.Add(tenant.Id, null, "tenant.create", "tenant", tenant.Id.ToString(), request.Reason,
            new { tenant.Name, tenant.DeviceLimit });
        await database.SaveChangesAsync(cancellationToken);
        return CreatedAtAction(nameof(Get), new { id = tenant.Id }, tenant);
    }

    [HttpPut("{id:guid}/status")]
    public async Task<IActionResult> SetStatus(
        Guid id,
        UpdateTenantStatusRequest request,
        CancellationToken cancellationToken)
    {
        if (!Enum.TryParse<TenantStatus>(request.Status, true, out var status) ||
            string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "A valid tenant status and audit reason are required." });
        }

        var tenant = await database.Tenants.SingleOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (tenant is null) return NotFound();
        var before = tenant.Status;
        tenant.Status = status;
        tenant.UpdatedAt = DateTimeOffset.UtcNow;
        auditWriter.Add(tenant.Id, null, "tenant.status.update", "tenant", tenant.Id.ToString(), request.Reason,
            new { before = before.ToString(), after = status.ToString() });
        await database.SaveChangesAsync(cancellationToken);
        return NoContent();
    }
}

public sealed record CreateTenantRequest(string Name, int DeviceLimit, string Reason);
public sealed record UpdateTenantStatusRequest(string Status, string Reason);
