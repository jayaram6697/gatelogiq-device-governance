using GateLogiq.Api.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace GateLogiq.Api.Data;

public sealed class GovernanceDbContextFactory : IDesignTimeDbContextFactory<GovernanceDbContext>
{
    public GovernanceDbContext CreateDbContext(string[] args)
    {
        var connectionString = Environment.GetEnvironmentVariable("ConnectionStrings__Governance")
            ?? "Host=localhost;Database=gatelogiq;Username=postgres";
        var options = new DbContextOptionsBuilder<GovernanceDbContext>()
            .UseNpgsql(connectionString)
            .Options;
        return new GovernanceDbContext(options, new DesignTimeRequestScope());
    }
}
