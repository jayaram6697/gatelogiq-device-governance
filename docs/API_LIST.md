# API endpoint list

| Method | Path | Purpose | Who can use it |
|---|---|---|---|
| GET | `/health/live` | Check whether the API process is live. | Anyone |
| GET | `/health/ready` | Check whether the API can connect to PostgreSQL. | Anyone |
| GET | `/openapi/v1.json` | Return the API OpenAPI document. Development environment only. | Anyone |
| GET | `/api/v1/admin/tenants` | List tenants. | Platform administrators |
| GET | `/api/v1/admin/tenants/{id}` | Get a tenant by ID. | Platform administrators |
| POST | `/api/v1/admin/tenants` | Create a tenant. Requires an audit reason. | Platform administrators |
| PUT | `/api/v1/admin/tenants/{id}/status` | Change a tenant status. Requires an audit reason. | Platform administrators |
| GET | `/api/v1/admin/workspaces` | List workspaces in the caller's scope. | Platform or tenant administrators |
| POST | `/api/v1/admin/tenants/{tenantId}/workspaces` | Create a workspace for an active tenant. Requires an audit reason. | Platform or tenant administrators |
| PUT | `/api/v1/admin/workspaces/{workspaceId}/status` | Activate or deactivate a workspace. Requires an audit reason. | Platform or tenant administrators |
| GET | `/api/v1/admin/applications` | List registered applications. | Platform or tenant administrators |
| POST | `/api/v1/admin/applications` | Register an application in a workspace. Requires an audit reason. | Platform or tenant administrators |
| GET | `/api/v1/admin/workspaces/{workspaceId}/access-policy` | Get a workspace access policy. | Platform or tenant administrators |
| PUT | `/api/v1/admin/workspaces/{workspaceId}/access-policy` | Update a workspace access policy. Requires an audit reason. | Platform or tenant administrators |
| GET | `/api/v1/admin/workspaces/{workspaceId}/memberships` | List workspace memberships. | Platform or tenant administrators |
| PUT | `/api/v1/admin/workspaces/{workspaceId}/memberships/{userSubject}` | Assign or update a user's workspace role and permissions. Requires an audit reason. | Platform or tenant administrators |
| GET | `/api/v1/admin/workspaces/{workspaceId}/retention` | List workspace retention policies. | Platform or tenant administrators |
| PUT | `/api/v1/admin/workspaces/{workspaceId}/retention/{category}` | Create or update a retention category. Requires an audit reason. | Platform or tenant administrators |
| GET | `/api/v1/admin/workspaces/{workspaceId}/webhooks` | List workspace webhook subscriptions. | Platform or tenant administrators |
| POST | `/api/v1/admin/workspaces/{workspaceId}/webhooks` | Create a webhook subscription. Requires an audit reason. | Platform or tenant administrators |
| GET | `/api/v1/admin/devices` | List and search devices with pagination and sorting. | Users allowed to read devices |
| GET | `/api/v1/admin/devices/{id}` | Get a device and its signals and identifiers. | Users allowed to read devices |
| POST | `/api/v1/admin/devices/{id}/identifiers/{identifierId}/reveal` | Reveal a masked device identifier and write an audit event. Requires an audit reason. | Users allowed to manage devices |
| GET | `/api/v1/admin/approvals` | List pending device approvals. | Users allowed to manage devices |
| POST | `/api/v1/admin/approvals/{deviceId}/decision` | Approve or reject a device. Requires a decision reason. | Users allowed to manage devices |
| POST | `/api/v1/admin/workspaces/{workspaceId}/mdm/sync` | Synchronize workspace devices from the MDM provider. Requires an audit reason. | Users allowed to manage devices |
| GET | `/api/v1/admin/workspaces/{workspaceId}/enrollment-requests` | List device enrollment requests. | Users allowed to manage devices |
| POST | `/api/v1/admin/workspaces/{workspaceId}/enrollment-requests` | Create a device enrollment request. Requires an audit reason. | Users allowed to manage devices |
| POST | `/api/v1/admin/workspaces/{workspaceId}/enrollment-requests/{requestId}/correlate` | Correlate an enrollment request with a device. Requires an audit reason. | Users allowed to manage devices |
| POST | `/api/v1/admin/devices/{deviceId}/grants` | Issue a short-lived device access grant. Requires an audit reason. | Users allowed to manage devices |
| POST | `/api/v1/admin/devices/{deviceId}/grants/{grantId}/rotate` | Rotate an active device access grant. Requires an audit reason. | Users allowed to manage devices |
| POST | `/api/v1/admin/devices/{deviceId}/grants/{grantId}/revoke` | Revoke a device access grant. Requires an audit reason. | Users allowed to manage devices |
| GET | `/api/v1/admin/devices/{deviceId}/commands` | List remote commands for a device. | Users allowed to manage devices |
| POST | `/api/v1/admin/devices/{deviceId}/commands` | Queue a sync, lock, retire, or wipe command. Requires an audit reason. | Users allowed to manage devices |
| GET | `/api/v1/admin/workspaces/{workspaceId}/devices/{deviceId}/activity` | List recent device activity events. | Users allowed to read devices |
| POST | `/api/v1/admin/workspaces/{workspaceId}/devices/{deviceId}/activity` | Ingest a device activity event. Requires an audit reason. | Users allowed to manage devices |
| GET | `/api/v1/admin/workspaces/{workspaceId}/usage` | List application usage, optionally filtered by device or application. | Users allowed to read devices |
| GET | `/api/v1/admin/workspaces/{workspaceId}/compliance/devices/{deviceId}/evaluations` | List recent compliance evaluations for a device. | Users allowed to manage devices |
| POST | `/api/v1/admin/workspaces/{workspaceId}/compliance/devices/{deviceId}/evaluate` | Evaluate device posture against workspace compliance rules. Requires an audit reason. | Users allowed to manage devices |
| POST | `/api/v1/access/decisions` | Evaluate whether a user and device grant allow access to an application scope. | Any authenticated user with a valid tenant scope |
| GET | `/api/v1/admin/audit-events` | Search and page through audit events. | Platform administrators, tenant administrators, security auditors, or users with audit-read permission |
| POST | `/api/v1/admin/audit-events/export` | Export filtered audit events as CSV. Requires an audit reason. | Platform administrators, tenant administrators, security auditors, or users with audit-read permission |
