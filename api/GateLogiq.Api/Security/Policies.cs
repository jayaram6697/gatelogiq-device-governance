namespace GateLogiq.Api.Security;

public static class Policies
{
    public const string PlatformAdmin = "platform-admin";
    public const string TenantAdmin = "tenant-admin";
    public const string DeviceRead = "device-read";
    public const string DeviceManage = "device-manage";
    public const string AuditRead = "audit-read";
}
