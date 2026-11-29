using GateLogiq.Api.Security;

namespace GateLogiq.Api.Data;

public sealed class DesignTimeRequestScope : IRequestScope
{
    public Guid? TenantId => null;
    public IReadOnlyCollection<Guid> WorkspaceIds => [];
    public bool IsPlatformAdmin => true;
    public bool IsTenantAdmin => true;
    public string ActorSubject => "design-time";
    public string ActorName => "Design time";
    public bool CanAccessWorkspace(Guid? workspaceId) => true;
}
