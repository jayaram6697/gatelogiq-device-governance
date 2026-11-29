# GateLogiq API

The API is a .NET 10 modular-monolith starter using ASP.NET Core, EF Core, and PostgreSQL. All `/api/v1` routes require a validated bearer token. With OIDC unset, the API deliberately rejects protected requests rather than accepting a development identity.

## Local configuration

Use .NET user-secrets for local development; do not put connection strings, client secrets, signing keys, or provider credentials in source files:

```powershell
dotnet user-secrets init --project api\GateLogiq.Api\GateLogiq.Api.csproj
dotnet user-secrets set "ConnectionStrings:Governance" "Host=localhost;Database=gatelogiq;Username=YOUR_USER;Password=YOUR_LOCAL_SECRET" --project api\GateLogiq.Api\GateLogiq.Api.csproj
dotnet user-secrets set "Authentication:Authority" "https://login.microsoftonline.com/YOUR_DIRECTORY_ID/v2.0" --project api\GateLogiq.Api\GateLogiq.Api.csproj
dotnet user-secrets set "Authentication:Audience" "api://YOUR_API_APPLICATION_ID" --project api\GateLogiq.Api\GateLogiq.Api.csproj
```

The Entra access token must carry the application claims `gatelogiq_tenant_id`, zero or more `gatelogiq_workspace_id` claims, role claims (`platform_admin`, `tenant_admin`, `workspace_admin`, or `security_auditor`), and an MFA claim (`amr=mfa` or `gatelogiq_mfa=true`). The API never accepts tenant or workspace scope from a request body as a substitute for these claims. Provision and validate the claims mapping and Entra Conditional Access/MFA policy before enabling protected routes.

In Development, `Mdm:Mode=Mock` selects the explicitly named mock provider adapter. Other environments default to `Unavailable`; no mock adapter is registered as a live Intune integration. Provider calls fail explicitly until a real adapter is configured.

## Run and migrate

```powershell
dotnet restore api\GateLogiq.Api\GateLogiq.Api.csproj
dotnet build api\GateLogiq.Api\GateLogiq.Api.csproj
dotnet test api\GateLogiq.Api.Tests\GateLogiq.Api.Tests.csproj
dotnet run --project api\GateLogiq.Api\GateLogiq.Api.csproj
```

Development applies checked-in EF migrations at startup. For a manually managed migration:

```powershell
Set-Location api
dotnet tool restore
dotnet tool run dotnet-ef -- migrations list --project GateLogiq.Api\GateLogiq.Api.csproj --startup-project GateLogiq.Api\GateLogiq.Api.csproj
```

`/health/live` is a liveness probe; `/health/ready` checks PostgreSQL connectivity. OpenAPI is available only in Development. Configure `Cors:AllowedOrigins` with exact HTTPS origins for deployed clients.

## Implemented API slice

- Tenant creation/status (platform-admin only), workspace creation/status, and application registration.
- Tenant/workspace query filters and write-boundary checks derived from validated claims.
- Composite PostgreSQL foreign keys bind workspace-owned rows to their tenant and bind device history, approvals, and grants to the device's exact tenant/workspace. Database checks prevent scope mismatches even if a caller bypasses the API.
- Scoped device inventory with pagination/sorting, and reason-required MDM inventory sync through `IMdmProvider`.
- Reasoned approval decisions that capture actor, scope, timestamp, and policy version in one database transaction.
- Deny-by-default access policy, short-lived one-time device grants, rotation/revocation, and access decision reason codes.
- Append-only audit records enforced by both the EF write boundary and a PostgreSQL update/delete trigger, scoped search, and reasoned CSV export.
- Inactive tenants and workspaces cannot receive new applications, MDM syncs, approvals, or grants; access decisions deny requests for inactive scopes.
- Persistent enrollment requests support pending/correlated states and provider device correlation.
- Compliance rules and evaluations support equals, not-equals, minimum, maximum, required-rule failures, policy version, expiry, and persisted evidence.
- Workspace membership assignment, device activity/usage ingestion, remote command persistence, retention policies, and webhook subscriptions are persisted through scoped API endpoints.

The real Microsoft Intune adapter, PWA OIDC client, provider webhooks, compliance rule engine, activity/session ingestion, and additional modules remain unimplemented; these are not represented as complete by the mock adapter.
