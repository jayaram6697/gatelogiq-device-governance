using GateLogiq.Api.Data;
using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using GateLogiq.Api.Controllers;
using GateLogiq.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Tests;

public sealed class TenantBoundaryTests
{
    [Fact]
    public async Task DeviceQueriesOnlyReturnTheAuthenticatedTenantAndWorkspace()
    {
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();
        var workspaceA = Guid.NewGuid();
        var workspaceB = Guid.NewGuid();
        var deviceA = CreateDevice(tenantA, workspaceA);
        var deviceB = CreateDevice(tenantB, workspaceB);
        var options = CreateOptions();

        await using (var seed = new GovernanceDbContext(options, TestRequestScope.Platform))
        {
            seed.Tenants.AddRange(
                new Tenant { Id = tenantA, Name = "Tenant A" },
                new Tenant { Id = tenantB, Name = "Tenant B" });
            seed.Workspaces.AddRange(
                new Workspace { Id = workspaceA, TenantId = tenantA, Name = "Workspace A" },
                new Workspace { Id = workspaceB, TenantId = tenantB, Name = "Workspace B" });
            seed.Devices.AddRange(deviceA, deviceB);
            await seed.SaveChangesAsync();
        }

        await using var scoped = new GovernanceDbContext(
            options, new TestRequestScope(tenantA, [workspaceA]));
        var devices = await scoped.Devices.AsNoTracking().ToListAsync();

        Assert.Equal(new[] { deviceA.Id }, devices.Select(item => item.Id));
    }

    [Fact]
    public async Task WritesCannotCrossTheAuthenticatedTenant()
    {
        var tenantA = Guid.NewGuid();
        var device = CreateDevice(Guid.NewGuid(), Guid.NewGuid());
        await using var database = new GovernanceDbContext(
            CreateOptions(), new TestRequestScope(tenantA, [Guid.NewGuid()]));
        database.Devices.Add(device);

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => database.SaveChangesAsync());
    }

    [Fact]
    public async Task AuditEventsCannotBeModified()
    {
        var tenantId = Guid.NewGuid();
        var workspaceId = Guid.NewGuid();
        var options = CreateOptions();
        var scope = new TestRequestScope(tenantId, [workspaceId]);
        var auditEvent = new AuditEvent
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            WorkspaceId = workspaceId,
            ActorSubject = "actor",
            ActorName = "Test actor",
            Action = "device.approve",
            TargetType = "device",
            TargetId = Guid.NewGuid().ToString(),
            Reason = "Test audit reason",
            Result = "success",
            MetadataJson = "{}",
        };

        await using (var database = new GovernanceDbContext(options, scope))
        {
            database.AuditEvents.Add(auditEvent);
            await database.SaveChangesAsync();
        }

        await using var update = new GovernanceDbContext(options, scope);
        var stored = await update.AuditEvents.SingleAsync();
        stored.Reason = "Changed";

        await Assert.ThrowsAsync<InvalidOperationException>(() => update.SaveChangesAsync());
    }

    [Fact]
    public async Task AccessDecisionDeniesWhenNoPolicyExistsAndWritesAudit()
    {
        var tenantId = Guid.NewGuid();
        var workspaceId = Guid.NewGuid();
        var device = CreateDevice(tenantId, workspaceId);
        device.ApprovalState = DeviceApprovalState.Approved;
        device.LifecycleState = DeviceLifecycleState.Active;
        device.ComplianceState = DeviceComplianceState.Compliant;
        device.LastMdmSyncAt = DateTimeOffset.UtcNow;
        var requestScope = new TestRequestScope(tenantId, [workspaceId]);
        await using var database = new GovernanceDbContext(CreateOptions(), requestScope);
        database.Tenants.Add(new Tenant { Id = tenantId, Name = "Tenant" });
        database.Workspaces.Add(new Workspace { Id = workspaceId, TenantId = tenantId, Name = "Workspace" });
        database.Devices.Add(device);
        await database.SaveChangesAsync();

        var controller = new AccessDecisionsController(
            database, requestScope, new AuditWriter(database, requestScope));
        var result = await controller.Decide(
            new AccessDecisionRequest(device.Id, Guid.NewGuid(), "devices.read"),
            null,
            CancellationToken.None);

        Assert.IsType<OkObjectResult>(result.Result);
        var response = Assert.IsType<AccessDecisionResponse>(
            ((OkObjectResult)result.Result!).Value);
        Assert.False(response.Allowed);
        Assert.Equal("ACCESS_POLICY_DENY", response.ReasonCode);
        Assert.Equal("access.deny", (await database.AuditEvents.SingleAsync()).Action);
    }

    private static DbContextOptions<GovernanceDbContext> CreateOptions() =>
        new DbContextOptionsBuilder<GovernanceDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .Options;

    private static Device CreateDevice(Guid tenantId, Guid workspaceId) => new()
    {
        Id = Guid.NewGuid(),
        TenantId = tenantId,
        WorkspaceId = workspaceId,
        Provider = "test",
        ProviderDeviceId = Guid.NewGuid().ToString(),
        Name = "Test device",
        Platform = "Windows",
    };

    private sealed class TestRequestScope(Guid? tenantId, IReadOnlyCollection<Guid> workspaceIds)
        : IRequestScope
    {
        public static TestRequestScope Platform { get; } = new(null, []) { IsPlatformAdmin = true };
        public Guid? TenantId => tenantId;
        public IReadOnlyCollection<Guid> WorkspaceIds => workspaceIds;
        public bool IsPlatformAdmin { get; init; }
        public bool IsTenantAdmin => IsPlatformAdmin;
        public string ActorSubject => "test-actor";
        public string ActorName => "Test actor";

        public bool CanAccessWorkspace(Guid? workspaceId) =>
            IsPlatformAdmin || (workspaceId.HasValue && workspaceIds.Contains(workspaceId.Value));
    }
}
