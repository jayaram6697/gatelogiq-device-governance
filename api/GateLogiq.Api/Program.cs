using GateLogiq.Api.Data;
using GateLogiq.Api.Security;
using GateLogiq.Api.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddOpenApi();
builder.Services.AddProblemDetails();
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<IRequestScope, CurrentRequestScope>();
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
if (builder.Environment.IsDevelopment() && allowedOrigins.Length == 0)
{
    allowedOrigins = ["http://localhost:5173"];
}
builder.Services.AddCors(options => options.AddPolicy("Frontend", policy =>
{
    if (allowedOrigins.Length > 0)
    {
        policy.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod();
    }
}));

var connectionString = builder.Configuration.GetConnectionString("Governance");
if (string.IsNullOrWhiteSpace(connectionString))
{
    throw new InvalidOperationException(
        "Set ConnectionStrings:Governance with .NET user-secrets or the ConnectionStrings__Governance environment variable.");
}

builder.Services.AddDbContext<GovernanceDbContext>(options => options.UseNpgsql(connectionString));
builder.Services.AddScoped<AuditWriter>();
builder.Services.AddScoped<ApprovalService>();

var authority = builder.Configuration["Authentication:Authority"];
var audience = builder.Configuration["Authentication:Audience"];
var requireMfa = builder.Configuration.GetValue("Authentication:RequireMfa", true);
var authentication = builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = "Bearer";
    options.DefaultChallengeScheme = "Bearer";
});

if (!string.IsNullOrWhiteSpace(authority) && !string.IsNullOrWhiteSpace(audience))
{
    authentication.AddJwtBearer("Bearer", options =>
    {
        options.Authority = authority;
        options.Audience = audience;
        options.MapInboundClaims = false;
        options.RequireHttpsMetadata = true;
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            NameClaimType = "name",
            RoleClaimType = "roles",
        };
    });
}
else
{
    authentication.AddScheme<AuthenticationSchemeOptions, UnconfiguredAuthenticationHandler>("Bearer", _ => { });
}

builder.Services.AddAuthorization(options =>
{
    options.FallbackPolicy = options.DefaultPolicy;
    options.AddPolicy(Policies.PlatformAdmin, policy =>
    {
        policy.RequireAuthenticatedUser().RequireRole("platform_admin");
        RequireMfa(policy, requireMfa);
    });
    options.AddPolicy(Policies.TenantAdmin, policy =>
    {
        policy.RequireAuthenticatedUser().RequireAssertion(context =>
            context.User.IsInRole("platform_admin") || context.User.IsInRole("tenant_admin"));
        RequireMfa(policy, requireMfa);
    });
    options.AddPolicy(Policies.DeviceRead, policy =>
    {
        policy.RequireAuthenticatedUser().RequireAssertion(context =>
            context.User.IsInRole("platform_admin") || context.User.IsInRole("tenant_admin") ||
            context.User.IsInRole("workspace_admin") || context.User.HasClaim("permissions", "devices.read"));
        RequireMfa(policy, requireMfa);
    });
    options.AddPolicy(Policies.DeviceManage, policy =>
    {
        policy.RequireAuthenticatedUser().RequireAssertion(context =>
            context.User.IsInRole("platform_admin") || context.User.IsInRole("tenant_admin") ||
            context.User.IsInRole("workspace_admin") || context.User.HasClaim("permissions", "devices.manage"));
        RequireMfa(policy, requireMfa);
    });
    options.AddPolicy(Policies.AuditRead, policy =>
    {
        policy.RequireAuthenticatedUser().RequireAssertion(context =>
            context.User.IsInRole("platform_admin") || context.User.IsInRole("tenant_admin") ||
            context.User.IsInRole("security_auditor") || context.User.HasClaim("permissions", "audit.read"));
        RequireMfa(policy, requireMfa);
    });
});

var builderMdmMode = builder.Configuration["Mdm:Mode"] ?? "Unavailable";
builder.Services.AddSingleton<IMdmProvider>(serviceProvider =>
{
    if (builder.Environment.IsDevelopment() && builderMdmMode.Equals("Mock", StringComparison.OrdinalIgnoreCase))
    {
        return new DevelopmentMockMdmProvider();
    }

    return new UnavailableMdmProvider(builderMdmMode);
});

var app = builder.Build();

app.UseExceptionHandler();
app.UseHttpsRedirection();
app.UseCors("Frontend");
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/health/live", () => Results.Ok(new { status = "live" })).AllowAnonymous();
app.MapGet("/health/ready", async (GovernanceDbContext database, CancellationToken token) =>
{
    var connected = await database.Database.CanConnectAsync(token);
    return connected
        ? Results.Ok(new { status = "ready" })
        : Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
}).AllowAnonymous();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.MapControllers();

if (builder.Configuration.GetValue<bool>("Database:ApplyMigrationsOnStartup"))
{
    await using var scope = app.Services.CreateAsyncScope();
    var database = scope.ServiceProvider.GetRequiredService<GovernanceDbContext>();
    await database.Database.MigrateAsync();
}

app.Run();

static void RequireMfa(AuthorizationPolicyBuilder policy, bool enabled)
{
    if (!enabled) return;
    policy.RequireAssertion(context =>
        context.User.HasClaim("gatelogiq_mfa", "true") ||
        context.User.FindAll("amr").Any(claim =>
            claim.Value.Equals("mfa", StringComparison.OrdinalIgnoreCase) ||
            claim.Value.Equals("ngcmfa", StringComparison.OrdinalIgnoreCase)));
}

public partial class Program;
