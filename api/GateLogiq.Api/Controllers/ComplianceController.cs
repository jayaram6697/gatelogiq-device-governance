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
[Route("api/v1/admin/workspaces/{workspaceId:guid}/compliance")]
[Authorize(Policy = Policies.DeviceManage)]
public sealed class ComplianceController(
    GovernanceDbContext database,
    AuditWriter auditWriter) : ControllerBase
{
    [HttpGet("devices/{deviceId:guid}/evaluations")]
    public async Task<ActionResult<IReadOnlyList<ComplianceEvaluation>>> Evaluations(
        Guid workspaceId,
        Guid deviceId,
        CancellationToken cancellationToken)
    {
        var evaluations = await database.ComplianceEvaluations.AsNoTracking()
            .Where(item => item.WorkspaceId == workspaceId && item.DeviceId == deviceId)
            .OrderByDescending(item => item.EvaluatedAt)
            .Take(100)
            .ToListAsync(cancellationToken);
        return Ok(evaluations);
    }

    [HttpPost("devices/{deviceId:guid}/evaluate")]
    public async Task<ActionResult<ComplianceEvaluation>> Evaluate(
        Guid workspaceId,
        Guid deviceId,
        EvaluateComplianceRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(new ProblemDetails { Detail = "An audit reason is required." });
        }

        var device = await database.Devices
            .SingleOrDefaultAsync(item => item.Id == deviceId && item.WorkspaceId == workspaceId,
                cancellationToken);
        if (device is null) return NotFound();

        var policy = await database.AccessPolicies
            .SingleOrDefaultAsync(item => item.TenantId == device.TenantId &&
                                          item.WorkspaceId == workspaceId,
                cancellationToken);
        if (policy is null)
        {
            return Conflict(new ProblemDetails { Detail = "An access policy is required." });
        }

        var rules = await database.ComplianceRules.AsNoTracking()
            .Where(item => item.TenantId == device.TenantId &&
                           item.WorkspaceId == workspaceId &&
                           item.Enabled)
            .ToListAsync(cancellationToken);

        var failures = rules
            .Where(rule => rule.IsRequired)
            .Select(rule => EvaluateRule(rule, request.Posture))
            .Where(item => item is not null)
            .Cast<string>()
            .ToArray();

        var now = DateTimeOffset.UtcNow;
        var state = failures.Length == 0
            ? DeviceComplianceState.Compliant
            : DeviceComplianceState.Noncompliant;
        var evaluation = new ComplianceEvaluation
        {
            Id = Guid.NewGuid(),
            TenantId = device.TenantId,
            WorkspaceId = workspaceId,
            DeviceId = deviceId,
            PolicyId = policy.Id,
            PolicyVersion = policy.Version,
            State = state,
            ReasonCode = state == DeviceComplianceState.Compliant
                ? "COMPLIANCE_PASS"
                : "COMPLIANCE_RULE_FAIL",
            EvidenceJson = JsonSerializer.Serialize(new
            {
                receivedPosture = request.Posture,
                failures,
                policyVersion = policy.Version,
                maxComplianceAgeHours = policy.MaxComplianceAgeHours,
            }),
            EvaluatedAt = now,
            ExpiresAt = now.AddHours(policy.MaxComplianceAgeHours),
        };

        device.ComplianceState = state;
        device.LastMdmSyncAt = now;
        device.UpdatedAt = now;
        database.ComplianceEvaluations.Add(evaluation);
        auditWriter.Add(device.TenantId, workspaceId, "device.compliance.evaluate", "device",
            device.Id.ToString(), request.Reason,
            new
            {
                evaluationId = evaluation.Id,
                state = state.ToString(),
                evaluation.ReasonCode,
                evaluation.PolicyVersion,
                evaluation.ExpiresAt,
            });
        await database.SaveChangesAsync(cancellationToken);
        return Ok(evaluation);
    }

    private static string? EvaluateRule(ComplianceRule rule, Dictionary<string, JsonElement> posture)
    {
        if (!posture.TryGetValue(rule.Key, out var actual))
        {
            return rule.Key;
        }

        var actualText = actual.ValueKind switch
        {
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            JsonValueKind.Number => actual.GetRawText(),
            JsonValueKind.String => actual.GetString() ?? string.Empty,
            _ => actual.GetRawText(),
        };

        var passed = rule.Operator.ToLowerInvariant() switch
        {
            "equals" => string.Equals(actualText, rule.ExpectedValue, StringComparison.OrdinalIgnoreCase),
            "not_equals" => !string.Equals(actualText, rule.ExpectedValue, StringComparison.OrdinalIgnoreCase),
            "min" => decimal.TryParse(actualText, out var actualNumber) &&
                      decimal.TryParse(rule.ExpectedValue, out var minimum) &&
                      actualNumber >= minimum,
            "max" => decimal.TryParse(actualText, out var actualMaximum) &&
                      decimal.TryParse(rule.ExpectedValue, out var maximum) &&
                      actualMaximum <= maximum,
            _ => false,
        };
        return passed ? null : rule.Key;
    }
}

public sealed record EvaluateComplianceRequest(
    Dictionary<string, JsonElement> Posture,
    string Reason);
