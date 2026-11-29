using System.Text;
using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using GateLogiq.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Controllers;

[ApiController]
[Route("api/v1/admin/audit-events")]
[Authorize(Policy = Policies.AuditRead)]
public sealed class AuditEventsController(
    GovernanceDbContext database,
    IRequestScope scope,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<AuditEventListItem>>> List(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] string? action,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 100,
        CancellationToken cancellationToken = default)
    {
        if (from.HasValue && to.HasValue && from > to)
        {
            return BadRequest(new ProblemDetails { Detail = "The start time must be before the end time." });
        }

        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 500);
        var records = await Filter(from, to, action)
            .OrderByDescending(item => item.OccurredAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        return Ok(records.Select(item => new AuditEventListItem(
            item.Id, item.WorkspaceId, item.ActorSubject, item.ActorName, item.Action,
            item.TargetType, item.TargetId, item.Reason, item.Result, item.OccurredAt,
            item.CorrelationId)).ToArray());
    }

    [HttpPost("export")]
    public async Task<IActionResult> Export(
        ExportAuditRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "An audit reason is required to export audit events." });
        }

        if (request.From.HasValue && request.To.HasValue && request.From > request.To)
        {
            return BadRequest(new ProblemDetails { Detail = "The start time must be before the end time." });
        }

        var tenantId = scope.TenantId;
        if (tenantId is null)
        {
            return BadRequest(new ProblemDetails { Detail = "Select a tenant scope before exporting audit events." });
        }

        var events = await Filter(request.From, request.To, request.Action)
            .OrderBy(item => item.OccurredAt).AsNoTracking().ToListAsync(cancellationToken);
        auditWriter.Add(tenantId.Value,
            events.FirstOrDefault()?.WorkspaceId,
            "audit.export",
            "audit",
            "filtered-events",
            request.Reason,
            new { rowCount = events.Count, request.From, request.To, request.Action });
        await database.SaveChangesAsync(cancellationToken);

        var content = new StringBuilder("UTC timestamp,Action,Actor,Target type,Target ID,Result,Reason,Correlation ID\r\n");
        foreach (var item in events)
        {
            content.AppendLine(string.Join(',', new[]
            {
                item.OccurredAt.ToString("O"),
                item.Action,
                item.ActorName,
                item.TargetType,
                item.TargetId,
                item.Result,
                item.Reason,
                item.CorrelationId ?? string.Empty,
            }.Select(Csv)));
        }

        return File(Encoding.UTF8.GetBytes(content.ToString()), "text/csv; charset=utf-8",
            $"audit-events-{DateTimeOffset.UtcNow:yyyyMMddHHmmss}.csv");
    }

    private IQueryable<AuditEvent> Filter(DateTimeOffset? from, DateTimeOffset? to, string? action)
    {
        var query = database.AuditEvents.AsQueryable();
        if (from.HasValue) query = query.Where(item => item.OccurredAt >= from.Value);
        if (to.HasValue) query = query.Where(item => item.OccurredAt <= to.Value);
        if (!string.IsNullOrWhiteSpace(action)) query = query.Where(item => item.Action == action);
        return query;
    }

    private static string Csv(string value) => $"\"{value.Replace("\"", "\"\"")}\"";
}

public sealed record AuditEventListItem(
    Guid Id,
    Guid? WorkspaceId,
    string ActorSubject,
    string ActorName,
    string Action,
    string TargetType,
    string TargetId,
    string Reason,
    string Result,
    DateTimeOffset OccurredAt,
    string? CorrelationId);

public sealed record ExportAuditRequest(
    DateTimeOffset? From,
    DateTimeOffset? To,
    string? Action,
    string Reason);
