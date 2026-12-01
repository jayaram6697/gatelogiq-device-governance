using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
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
        database.WorkspaceMemberships.Add(CreateMembership(tenantId, workspaceId));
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

    [Fact]
    public async Task AccessDecisionDeniesAnInactiveWorkspaceMembership()
    {
        var tenantId = Guid.NewGuid();
        var workspaceId = Guid.NewGuid();
        var requestScope = new TestRequestScope(tenantId, [workspaceId]);
        var device = CreateDevice(tenantId, workspaceId);
        var membership = CreateMembership(tenantId, workspaceId);
        membership.IsActive = false;
        await using var database = new GovernanceDbContext(CreateOptions(), requestScope);
        database.Tenants.Add(new Tenant { Id = tenantId, Name = "Tenant" });
        database.Workspaces.Add(new Workspace { Id = workspaceId, TenantId = tenantId, Name = "Workspace" });
        database.Devices.Add(device);
        database.WorkspaceMemberships.Add(membership);
        await database.SaveChangesAsync();

        var controller = new AccessDecisionsController(
            database, requestScope, new AuditWriter(database, requestScope));
        var result = await controller.Decide(
            new AccessDecisionRequest(device.Id, Guid.NewGuid(), "devices.read"),
            null,
            CancellationToken.None);

        var response = Assert.IsType<AccessDecisionResponse>(
            Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.False(response.Allowed);
        Assert.Equal("USER_DISABLED", response.ReasonCode);
    }

    [Fact]
    public async Task AccessDecisionAllowsOnlyWhenAllSevenChecksPass()
    {
        var tenantId = Guid.NewGuid();
        var workspaceId = Guid.NewGuid();
        var device = CreateDevice(tenantId, workspaceId);
        device.ApprovalState = DeviceApprovalState.Approved;
        device.LifecycleState = DeviceLifecycleState.Active;
        device.ComplianceState = DeviceComplianceState.Compliant;
        device.LastMdmSyncAt = DateTimeOffset.UtcNow;
        var application = CreateApplication(tenantId, workspaceId, ["devices.read"]);
        const string grantToken = "valid-device-grant";
        var requestScope = new TestRequestScope(tenantId, [workspaceId]);
        await using var database = new GovernanceDbContext(CreateOptions(), requestScope);
        database.Tenants.Add(new Tenant { Id = tenantId, Name = "Tenant" });
        database.Workspaces.Add(new Workspace { Id = workspaceId, TenantId = tenantId, Name = "Workspace" });
        database.Devices.Add(device);
        database.WorkspaceMemberships.Add(CreateMembership(tenantId, workspaceId));
        database.AccessPolicies.Add(new AccessPolicy
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            WorkspaceId = workspaceId,
            Enabled = true,
            DenyByDefault = true,
            MaxComplianceAgeHours = 24,
        });
        database.Applications.Add(application);
        database.DeviceAccessGrants.Add(CreateGrant(tenantId, workspaceId, device.Id, application.Id, grantToken));
        await database.SaveChangesAsync();

        var controller = new AccessDecisionsController(
            database, requestScope, new AuditWriter(database, requestScope));
        var result = await controller.Decide(
            new AccessDecisionRequest(device.Id, application.Id, "devices.read"),
            grantToken,
            CancellationToken.None);

        var response = Assert.IsType<AccessDecisionResponse>(
            Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.True(response.Allowed);
        Assert.Equal("ALLOW", response.ReasonCode);
    }

    [Fact]
    public async Task AccessDecisionDeniesScopesNotRegisteredForThePwa()
    {
        var tenantId = Guid.NewGuid();
        var workspaceId = Guid.NewGuid();
        var device = CreateDevice(tenantId, workspaceId);
        device.ApprovalState = DeviceApprovalState.Approved;
        device.LifecycleState = DeviceLifecycleState.Active;
        device.ComplianceState = DeviceComplianceState.Compliant;
        device.LastMdmSyncAt = DateTimeOffset.UtcNow;
        var application = CreateApplication(tenantId, workspaceId, ["profile.read"]);
        const string grantToken = "valid-device-grant";
        var requestScope = new TestRequestScope(tenantId, [workspaceId]);
        await using var database = new GovernanceDbContext(CreateOptions(), requestScope);
        database.Tenants.Add(new Tenant { Id = tenantId, Name = "Tenant" });
        database.Workspaces.Add(new Workspace { Id = workspaceId, TenantId = tenantId, Name = "Workspace" });
        database.Devices.Add(device);
        database.WorkspaceMemberships.Add(CreateMembership(tenantId, workspaceId));
        database.AccessPolicies.Add(new AccessPolicy
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            WorkspaceId = workspaceId,
            Enabled = true,
            DenyByDefault = true,
            MaxComplianceAgeHours = 24,
        });
        database.Applications.Add(application);
        database.DeviceAccessGrants.Add(CreateGrant(tenantId, workspaceId, device.Id, application.Id, grantToken));
        await database.SaveChangesAsync();

        var controller = new AccessDecisionsController(
            database, requestScope, new AuditWriter(database, requestScope));
        var result = await controller.Decide(
            new AccessDecisionRequest(device.Id, application.Id, "devices.read"),
            grantToken,
            CancellationToken.None);

        var response = Assert.IsType<AccessDecisionResponse>(
            Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.False(response.Allowed);
        Assert.Equal("SCOPE_NOT_AUTHORIZED", response.ReasonCode);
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

    private static WorkspaceMembership CreateMembership(Guid tenantId, Guid workspaceId) => new()
    {
        Id = Guid.NewGuid(),
        TenantId = tenantId,
        WorkspaceId = workspaceId,
        UserSubject = "test-actor",
        RoleName = "PWA User",
        PermissionsJson = JsonSerializer.Serialize(new[] { "devices.read" }),
    };

    private static ApplicationRegistration CreateApplication(Guid tenantId, Guid workspaceId, string[] scopes) => new()
    {
        Id = Guid.NewGuid(),
        TenantId = tenantId,
        WorkspaceId = workspaceId,
        Name = "Test PWA",
        Origin = "https://pwa.example",
        ClientId = "test-pwa",
        ScopesJson = JsonSerializer.Serialize(scopes),
    };

    private static DeviceAccessGrant CreateGrant(
        Guid tenantId,
        Guid workspaceId,
        Guid deviceId,
        Guid applicationId,
        string token)
    {
        var tokenHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
        return new DeviceAccessGrant
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            WorkspaceId = workspaceId,
            DeviceId = deviceId,
            ApplicationId = applicationId,
            Subject = "test-actor",
            TokenHash = tokenHash,
            ScopesJson = JsonSerializer.Serialize(new[] { "devices.read" }),
            ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(5),
        };
    }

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
