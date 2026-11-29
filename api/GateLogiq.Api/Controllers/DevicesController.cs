using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using GateLogiq.Api.Services;

namespace GateLogiq.Api.Controllers;

[ApiController]
[Route("api/v1/admin/devices")]
[Authorize(Policy = Policies.DeviceRead)]
public sealed class DevicesController(
    GovernanceDbContext database,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<DevicePageResponse>> List(
        [FromQuery] string? search,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 50,
        [FromQuery] string sortBy = "name",
        [FromQuery] bool descending = false,
        CancellationToken cancellationToken = default)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var query = database.Devices.AsNoTracking().Include(item => item.LastUsedSignals).AsQueryable();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(item => item.Name.Contains(term) || item.ProviderDeviceId.Contains(term));
        }

        query = (sortBy.ToLowerInvariant(), descending) switch
        {
            ("platform", false) => query.OrderBy(item => item.Platform),
            ("platform", true) => query.OrderByDescending(item => item.Platform),
            ("updatedat", false) => query.OrderBy(item => item.UpdatedAt),
            ("updatedat", true) => query.OrderByDescending(item => item.UpdatedAt),
            ("approvalstate", false) => query.OrderBy(item => item.ApprovalState),
            ("approvalstate", true) => query.OrderByDescending(item => item.ApprovalState),
            (_, true) => query.OrderByDescending(item => item.Name),
            _ => query.OrderBy(item => item.Name),
        };

        var total = await query.CountAsync(cancellationToken);
        var devices = await query.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(cancellationToken);
        return Ok(new DevicePageResponse(total, page, pageSize, devices.Select(ToResponse).ToArray()));
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<DeviceResponse>> Get(Guid id, CancellationToken cancellationToken)
    {
        var device = await database.Devices.AsNoTracking()
            .Include(item => item.LastUsedSignals)
            .Include(item => item.Identifiers)
            .SingleOrDefaultAsync(item => item.Id == id, cancellationToken);
        return device is null ? NotFound() : Ok(ToResponse(device));
    }

    [HttpPost("{id:guid}/identifiers/{identifierId:guid}/reveal")]
    [Authorize(Policy = Policies.DeviceManage)]
    public async Task<IActionResult> RevealIdentifier(
        Guid id,
        Guid identifierId,
        RevealIdentifierRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "An audit reason is required." });
        }

        var identifier = await database.DeviceIdentifiers
            .SingleOrDefaultAsync(item => item.Id == identifierId && item.DeviceId == id,
                cancellationToken);
        if (identifier is null) return NotFound();

        auditWriter.Add(identifier.TenantId, identifier.WorkspaceId, "identifier.reveal",
            "device_identifier", identifier.Id.ToString(), request.Reason,
            new { identifier.Type, identifier.Source, identifier.Confidence });
        await database.SaveChangesAsync(cancellationToken);
        return Ok(new
        {
            identifier.Id,
            identifier.Type,
            value = identifier.EncryptedValue,
            identifier.Source,
            identifier.Confidence,
        });
    }

    private static DeviceResponse ToResponse(Device device) => new(
        device.Id,
        device.WorkspaceId,
        device.Provider,
        device.ProviderDeviceId,
        device.Name,
        device.Platform,
        device.Manufacturer,
        device.Model,
        device.LifecycleState.ToString(),
        device.ApprovalState.ToString(),
        device.ComplianceState.ToString(),
        device.LastMdmSyncAt,
        device.LastUsedSignals.OrderBy(item => item.Type).Select(item => new LastUsedSignalResponse(
            item.Type.ToString(), item.LastUsedAt, item.ObservedAt, item.Source, item.Freshness)).ToArray(),
        device.Identifiers.Select(item => new IdentifierResponse(
            item.Id, item.Type, MaskedValue: "••••", item.Source, item.Confidence, item.IsCurrent,
            item.FirstSeenAt, item.LastSeenAt)).ToArray());
}

public sealed record DevicePageResponse(int Total, int Page, int PageSize, DeviceResponse[] Items);

public sealed record DeviceResponse(
    Guid Id,
    Guid? WorkspaceId,
    string Provider,
    string ProviderDeviceId,
    string Name,
    string Platform,
    string? Manufacturer,
    string? Model,
    string LifecycleState,
    string ApprovalState,
    string ComplianceState,
    DateTimeOffset? LastMdmSyncAt,
    LastUsedSignalResponse[] LastUsedSignals,
    IdentifierResponse[] Identifiers);

public sealed record LastUsedSignalResponse(
    string Type,
    DateTimeOffset? LastUsedAt,
    DateTimeOffset? ObservedAt,
    string Source,
    string Freshness);

public sealed record IdentifierResponse(
    Guid Id,
    string Type,
    string MaskedValue,
    string Source,
    string Confidence,
    bool IsCurrent,
    DateTimeOffset FirstSeenAt,
    DateTimeOffset LastSeenAt);

public sealed record RevealIdentifierRequest(string Reason);
