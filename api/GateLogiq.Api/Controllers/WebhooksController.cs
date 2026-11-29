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
[Route("api/v1/admin/workspaces/{workspaceId:guid}/webhooks")]
[Authorize(Policy = Policies.TenantAdmin)]
public sealed class WebhooksController(
    GovernanceDbContext database,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<WebhookSubscription>>> List(
        Guid workspaceId,
        CancellationToken cancellationToken)
    {
        var subscriptions = await database.WebhookSubscriptions.AsNoTracking()
            .Where(item => item.WorkspaceId == workspaceId)
            .OrderBy(item => item.CreatedAt)
            .ToListAsync(cancellationToken);
        return Ok(subscriptions);
    }

    [HttpPost]
    public async Task<ActionResult<WebhookSubscription>> Create(
        Guid workspaceId,
        CreateWebhookRequest request,
        CancellationToken cancellationToken)
    {
        if (!Uri.TryCreate(request.EndpointUrl, UriKind.Absolute, out var endpoint) ||
            endpoint.Scheme != Uri.UriSchemeHttps ||
            request.Events is null ||
            request.Events.Length == 0 ||
            string.IsNullOrWhiteSpace(request.Reason) ||
            string.IsNullOrWhiteSpace(request.Secret))
        {
            return BadRequest(new ProblemDetails
            {
                Detail = "An HTTPS endpoint, at least one event, a webhook secret, and an audit reason are required.",
            });
        }

        var workspace = await database.Workspaces
            .SingleOrDefaultAsync(item => item.Id == workspaceId, cancellationToken);
        if (workspace is null) return NotFound();

        var subscription = new WebhookSubscription
        {
            Id = Guid.NewGuid(),
            TenantId = workspace.TenantId,
            WorkspaceId = workspaceId,
            EndpointUrl = endpoint.AbsoluteUri,
            EventsJson = JsonSerializer.Serialize(request.Events.Distinct(StringComparer.Ordinal).ToArray()),
            SecretHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(request.Secret))),
        };
        database.WebhookSubscriptions.Add(subscription);
        auditWriter.Add(workspace.TenantId, workspaceId, "webhook.create", "webhook",
            subscription.Id.ToString(), request.Reason,
            new { endpoint = subscription.EndpointUrl, events = request.Events });
        await database.SaveChangesAsync(cancellationToken);
        return Ok(subscription);
    }
}

public sealed record CreateWebhookRequest(
    string EndpointUrl,
    string[] Events,
    string Secret,
    string Reason);
