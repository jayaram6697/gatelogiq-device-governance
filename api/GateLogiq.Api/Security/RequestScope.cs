using System.Security.Claims;

namespace GateLogiq.Api.Security;

public interface IRequestScope
{
    Guid? TenantId { get; }
    IReadOnlyCollection<Guid> WorkspaceIds { get; }
    bool IsPlatformAdmin { get; }
    bool IsTenantAdmin { get; }
    string ActorSubject { get; }
    string ActorName { get; }
    bool CanAccessWorkspace(Guid? workspaceId);
}

public sealed class CurrentRequestScope(IHttpContextAccessor accessor) : IRequestScope
{
    private ClaimsPrincipal User => accessor.HttpContext?.User ?? new ClaimsPrincipal();
    private IEnumerable<string> Roles => User.FindAll("roles").Select(claim => claim.Value);

    public Guid? TenantId => Guid.TryParse(User.FindFirstValue("gatelogiq_tenant_id"), out var tenantId)
        ? tenantId
        : null;

    public IReadOnlyCollection<Guid> WorkspaceIds => User.FindAll("gatelogiq_workspace_id")
        .Select(claim => Guid.TryParse(claim.Value, out var workspaceId) ? workspaceId : Guid.Empty)
        .Where(workspaceId => workspaceId != Guid.Empty)
        .Distinct()
        .ToArray();

    public bool IsPlatformAdmin => Roles.Contains("platform_admin");
    public bool IsTenantAdmin => IsPlatformAdmin || Roles.Contains("tenant_admin");
    public string ActorSubject => User.FindFirstValue("oid") ?? User.FindFirstValue("sub") ?? string.Empty;
    public string ActorName => User.FindFirstValue("name") ?? User.FindFirstValue("preferred_username") ?? ActorSubject;

    public bool CanAccessWorkspace(Guid? workspaceId) =>
        IsPlatformAdmin || (IsTenantAdmin && !workspaceId.HasValue) ||
        (workspaceId.HasValue && (IsTenantAdmin || WorkspaceIds.Contains(workspaceId.Value)));
}
