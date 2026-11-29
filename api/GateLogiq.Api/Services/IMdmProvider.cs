using GateLogiq.Api.Domain;

namespace GateLogiq.Api.Services;

public sealed record MdmDeviceSnapshot(
    string ProviderDeviceId,
    string Name,
    string Platform,
    string? Manufacturer,
    string? Model,
    DeviceComplianceState ComplianceState,
    DateTimeOffset LastCheckInAt);

public sealed record MdmCommandResult(string ProviderOperationId, string Status);

public interface IMdmProvider
{
    string Name { get; }
    Task<IReadOnlyList<MdmDeviceSnapshot>> GetInventoryAsync(Guid tenantId, Guid workspaceId, CancellationToken cancellationToken);
    Task<MdmCommandResult> SendCommandAsync(string providerDeviceId, string command, CancellationToken cancellationToken);
}

public sealed class DevelopmentMockMdmProvider : IMdmProvider
{
    public string Name => "Development mock";

    public Task<IReadOnlyList<MdmDeviceSnapshot>> GetInventoryAsync(
        Guid tenantId,
        Guid workspaceId,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        IReadOnlyList<MdmDeviceSnapshot> devices =
        [
            new(
                $"mock-{tenantId:N}-{workspaceId:N}-001",
                "Development mock device",
                "Windows",
                "Development adapter",
                "Mock model",
                DeviceComplianceState.Compliant,
                DateTimeOffset.UtcNow),
        ];
        return Task.FromResult(devices);
    }

    public Task<MdmCommandResult> SendCommandAsync(
        string providerDeviceId,
        string command,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        return Task.FromResult(new MdmCommandResult($"mock-op-{Guid.NewGuid():N}", "Accepted"));
    }
}

public sealed class UnavailableMdmProvider(string mode) : IMdmProvider
{
    public string Name => mode;

    public Task<IReadOnlyList<MdmDeviceSnapshot>> GetInventoryAsync(
        Guid tenantId,
        Guid workspaceId,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(
            $"MDM provider '{mode}' is not configured. The development mock is available only in Development with Mdm:Mode=Mock.");

    public Task<MdmCommandResult> SendCommandAsync(
        string providerDeviceId,
        string command,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(
            $"MDM provider '{mode}' is not configured. Configure an Intune adapter before dispatching commands.");
}
