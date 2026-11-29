using GateLogiq.Api.Domain;
using GateLogiq.Api.Security;
using Microsoft.EntityFrameworkCore;

namespace GateLogiq.Api.Data;

public sealed class GovernanceDbContext(
    DbContextOptions<GovernanceDbContext> options,
    IRequestScope requestScope) : DbContext(options)
{
    public DbSet<Tenant> Tenants => Set<Tenant>();
    public DbSet<Workspace> Workspaces => Set<Workspace>();
    public DbSet<ApplicationRegistration> Applications => Set<ApplicationRegistration>();
    public DbSet<Device> Devices => Set<Device>();
    public DbSet<DeviceIdentifier> DeviceIdentifiers => Set<DeviceIdentifier>();
    public DbSet<DeviceLastUsedSignal> DeviceLastUsedSignals => Set<DeviceLastUsedSignal>();
    public DbSet<AccessPolicy> AccessPolicies => Set<AccessPolicy>();
    public DbSet<DeviceApproval> DeviceApprovals => Set<DeviceApproval>();
    public DbSet<DeviceAccessGrant> DeviceAccessGrants => Set<DeviceAccessGrant>();
    public DbSet<AuditEvent> AuditEvents => Set<AuditEvent>();
    public DbSet<DeviceEnrollmentRequest> DeviceEnrollmentRequests => Set<DeviceEnrollmentRequest>();
    public DbSet<ComplianceRule> ComplianceRules => Set<ComplianceRule>();
    public DbSet<ComplianceEvaluation> ComplianceEvaluations => Set<ComplianceEvaluation>();
    public DbSet<WorkspaceMembership> WorkspaceMemberships => Set<WorkspaceMembership>();
    public DbSet<DeviceActivityEvent> DeviceActivityEvents => Set<DeviceActivityEvent>();
    public DbSet<ApplicationUsage> ApplicationUsages => Set<ApplicationUsage>();
    public DbSet<DeviceRemoteCommand> DeviceRemoteCommands => Set<DeviceRemoteCommand>();
    public DbSet<RetentionPolicy> RetentionPolicies => Set<RetentionPolicy>();
    public DbSet<WebhookSubscription> WebhookSubscriptions => Set<WebhookSubscription>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Tenant>(entity =>
        {
            entity.ToTable("tenants");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Name).HasMaxLength(200).IsRequired();
            entity.Property(item => item.Status).HasConversion<string>().HasMaxLength(24);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin || item.Id == requestScope.TenantId);
        });

        modelBuilder.Entity<Workspace>(entity =>
        {
            entity.ToTable("workspaces");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Name).HasMaxLength(200).IsRequired();
            entity.HasIndex(item => new { item.TenantId, item.Name }).IsUnique();
            entity.HasAlternateKey(item => new { item.TenantId, item.Id });
            entity.HasOne<Tenant>().WithMany().HasForeignKey(item => item.TenantId).OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                 (requestScope.IsTenantAdmin || requestScope.WorkspaceIds.Contains(item.Id))));
        });

        modelBuilder.Entity<ApplicationRegistration>(entity =>
        {
            entity.ToTable("applications");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Name).HasMaxLength(200).IsRequired();
            entity.Property(item => item.Origin).HasMaxLength(500).IsRequired();
            entity.Property(item => item.ClientId).HasMaxLength(240).IsRequired();
            entity.Property(item => item.ScopesJson).HasColumnType("jsonb").IsRequired();
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.ClientId }).IsUnique();
            entity.Property(item => item.WorkspaceId).IsRequired();
            entity.HasAlternateKey(item => new { item.TenantId, item.WorkspaceId, item.Id });
            entity.HasOne<Workspace>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId })
                .HasPrincipalKey(item => new { item.TenantId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                 (requestScope.IsTenantAdmin ||
                  (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<Device>(entity =>
        {
            entity.ToTable("devices");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Provider).HasMaxLength(80).IsRequired();
            entity.Property(item => item.ProviderDeviceId).HasMaxLength(240).IsRequired();
            entity.Property(item => item.Name).HasMaxLength(240).IsRequired();
            entity.Property(item => item.Platform).HasMaxLength(40).IsRequired();
            entity.Property(item => item.LifecycleState).HasConversion<string>().HasMaxLength(32);
            entity.Property(item => item.ApprovalState).HasConversion<string>().HasMaxLength(24);
            entity.Property(item => item.ComplianceState).HasConversion<string>().HasMaxLength(24);
            entity.HasIndex(item => new { item.TenantId, item.Provider, item.ProviderDeviceId }).IsUnique();
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.ApprovalState });
            entity.Property(item => item.WorkspaceId).IsRequired();
            entity.HasAlternateKey(item => new { item.TenantId, item.WorkspaceId, item.Id });
            entity.HasOne<Workspace>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId })
                .HasPrincipalKey(item => new { item.TenantId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                 (requestScope.IsTenantAdmin || (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<DeviceIdentifier>(entity =>
        {
            entity.ToTable("device_identifiers");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.EncryptedValue).HasMaxLength(1024).IsRequired();
            entity.Property(item => item.ValueHash).HasMaxLength(128).IsRequired();
            entity.Property(item => item.Source).HasMaxLength(160).IsRequired();
            entity.Property(item => item.Confidence).HasMaxLength(24).IsRequired();
            entity.Property(item => item.WorkspaceId).IsRequired();
            entity.HasIndex(item => new { item.TenantId, item.Type, item.ValueHash });
            entity.HasOne<Device>().WithMany(item => item.Identifiers)
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId, item.DeviceId })
                .HasPrincipalKey(item => new { item.TenantId, item.WorkspaceId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                 (requestScope.IsTenantAdmin || (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<DeviceLastUsedSignal>(entity =>
        {
            entity.ToTable("device_last_used_signals");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Type).HasConversion<string>().HasMaxLength(32);
            entity.Property(item => item.Source).HasMaxLength(160).IsRequired();
            entity.Property(item => item.Freshness).HasMaxLength(24).IsRequired();
            entity.Property(item => item.WorkspaceId).IsRequired();
            entity.HasIndex(item => new { item.TenantId, item.DeviceId, item.Type }).IsUnique();
            entity.HasOne<Device>().WithMany(item => item.LastUsedSignals)
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId, item.DeviceId })
                .HasPrincipalKey(item => new { item.TenantId, item.WorkspaceId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                 (requestScope.IsTenantAdmin || (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<AccessPolicy>(entity =>
        {
            entity.ToTable("access_policies");
            entity.HasKey(item => item.Id);
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId }).IsUnique();
            entity.Property(item => item.WorkspaceId).IsRequired();
            entity.HasOne<Workspace>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId })
                .HasPrincipalKey(item => new { item.TenantId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                 (requestScope.IsTenantAdmin || (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<DeviceApproval>(entity =>
        {
            entity.ToTable("device_approvals");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Decision).HasMaxLength(32).IsRequired();
            entity.Property(item => item.ActorSubject).HasMaxLength(240).IsRequired();
            entity.Property(item => item.ActorName).HasMaxLength(240).IsRequired();
            entity.Property(item => item.Reason).HasMaxLength(2000).IsRequired();
            entity.Property(item => item.Scope).HasMaxLength(32).IsRequired();
            entity.Property(item => item.WorkspaceId).IsRequired();
            entity.HasOne<Device>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId, item.DeviceId })
                .HasPrincipalKey(item => new { item.TenantId, item.WorkspaceId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<ApplicationRegistration>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId, item.ApplicationId })
                .HasPrincipalKey(item => new { item.TenantId, item.WorkspaceId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                 (requestScope.IsTenantAdmin || (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<DeviceAccessGrant>(entity =>
        {
            entity.ToTable("device_access_grants");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Subject).HasMaxLength(240).IsRequired();
            entity.Property(item => item.TokenHash).HasMaxLength(128).IsRequired();
            entity.Property(item => item.ScopesJson).HasColumnType("jsonb").IsRequired();
            entity.Property(item => item.WorkspaceId).IsRequired();
            entity.HasIndex(item => item.TokenHash).IsUnique();
            entity.HasIndex(item => new { item.TenantId, item.DeviceId, item.ApplicationId, item.ExpiresAt });
            entity.HasOne<Device>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId, item.DeviceId })
                .HasPrincipalKey(item => new { item.TenantId, item.WorkspaceId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<ApplicationRegistration>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId, item.ApplicationId })
                .HasPrincipalKey(item => new { item.TenantId, item.WorkspaceId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                 (requestScope.IsTenantAdmin ||
                  (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<AuditEvent>(entity =>
        {
            entity.ToTable("audit_events");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.ActorSubject).HasMaxLength(240).IsRequired();
            entity.Property(item => item.ActorName).HasMaxLength(240).IsRequired();
            entity.Property(item => item.Action).HasMaxLength(120).IsRequired();
            entity.Property(item => item.TargetType).HasMaxLength(80).IsRequired();
            entity.Property(item => item.TargetId).HasMaxLength(240).IsRequired();
            entity.Property(item => item.Reason).HasMaxLength(2000).IsRequired();
            entity.Property(item => item.Result).HasMaxLength(32).IsRequired();
            entity.Property(item => item.MetadataJson).HasColumnType("jsonb").IsRequired();
            entity.Property(item => item.CorrelationId).HasMaxLength(160);
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.OccurredAt });
            entity.HasOne<Workspace>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId })
                .HasPrincipalKey(item => new { item.TenantId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                 (requestScope.IsTenantAdmin ||
                  (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<DeviceEnrollmentRequest>(entity =>
        {
            entity.ToTable("device_enrollment_requests");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.UserSubject).HasMaxLength(240).IsRequired();
            entity.Property(item => item.Email).HasMaxLength(320).IsRequired();
            entity.Property(item => item.Platform).HasMaxLength(40).IsRequired();
            entity.Property(item => item.ProviderDeviceId).HasMaxLength(240);
            entity.Property(item => item.Reason).HasMaxLength(2000).IsRequired();
            entity.Property(item => item.Status).HasConversion<string>().HasMaxLength(24);
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.Status });
            entity.HasOne<Workspace>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId })
                .HasPrincipalKey(item => new { item.TenantId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                  (requestScope.IsTenantAdmin ||
                   (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<ComplianceRule>(entity =>
        {
            entity.ToTable("compliance_rules");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Name).HasMaxLength(200).IsRequired();
            entity.Property(item => item.Key).HasMaxLength(120).IsRequired();
            entity.Property(item => item.Operator).HasMaxLength(24).IsRequired();
            entity.Property(item => item.ExpectedValue).HasMaxLength(500).IsRequired();
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.Key }).IsUnique();
            entity.HasOne<Workspace>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId })
                .HasPrincipalKey(item => new { item.TenantId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                  (requestScope.IsTenantAdmin ||
                   (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<ComplianceEvaluation>(entity =>
        {
            entity.ToTable("compliance_evaluations");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.State).HasConversion<string>().HasMaxLength(24);
            entity.Property(item => item.ReasonCode).HasMaxLength(80).IsRequired();
            entity.Property(item => item.EvidenceJson).HasColumnType("jsonb").IsRequired();
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.DeviceId, item.EvaluatedAt });
            entity.HasOne<Device>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId, item.DeviceId })
                .HasPrincipalKey(item => new { item.TenantId, item.WorkspaceId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                  (requestScope.IsTenantAdmin ||
                   (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<WorkspaceMembership>(entity =>
        {
            entity.ToTable("workspace_memberships");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.UserSubject).HasMaxLength(240).IsRequired();
            entity.Property(item => item.RoleName).HasMaxLength(80).IsRequired();
            entity.Property(item => item.PermissionsJson).HasColumnType("jsonb").IsRequired();
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.UserSubject }).IsUnique();
            entity.HasOne<Workspace>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId })
                .HasPrincipalKey(item => new { item.TenantId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                   (requestScope.IsTenantAdmin ||
                    (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<DeviceActivityEvent>(entity =>
        {
            entity.ToTable("device_activity_events");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Type).HasMaxLength(80).IsRequired();
            entity.Property(item => item.Source).HasMaxLength(160).IsRequired();
            entity.Property(item => item.DetailsJson).HasColumnType("jsonb").IsRequired();
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.DeviceId, item.OccurredAt });
            entity.HasOne<Device>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId, item.DeviceId })
                .HasPrincipalKey(item => new { item.TenantId, item.WorkspaceId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                   (requestScope.IsTenantAdmin ||
                    (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<ApplicationUsage>(entity =>
        {
            entity.ToTable("application_usage");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Subject).HasMaxLength(240).IsRequired();
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.ApplicationId, item.LastUsedAt });
            entity.HasOne<Device>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId, item.DeviceId })
                .HasPrincipalKey(item => new { item.TenantId, item.WorkspaceId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<ApplicationRegistration>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId, item.ApplicationId })
                .HasPrincipalKey(item => new { item.TenantId, item.WorkspaceId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                   (requestScope.IsTenantAdmin ||
                    (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<DeviceRemoteCommand>(entity =>
        {
            entity.ToTable("device_remote_commands");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Command).HasMaxLength(40).IsRequired();
            entity.Property(item => item.Status).HasMaxLength(24).IsRequired();
            entity.Property(item => item.RequestedBy).HasMaxLength(240).IsRequired();
            entity.Property(item => item.Reason).HasMaxLength(2000).IsRequired();
            entity.Property(item => item.ProviderCommandId).HasMaxLength(240);
            entity.Property(item => item.ResultJson).HasColumnType("jsonb");
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.DeviceId, item.RequestedAt });
            entity.HasOne<Device>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId, item.DeviceId })
                .HasPrincipalKey(item => new { item.TenantId, item.WorkspaceId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                   (requestScope.IsTenantAdmin ||
                    (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<RetentionPolicy>(entity =>
        {
            entity.ToTable("retention_policies");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Category).HasMaxLength(80).IsRequired();
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.Category }).IsUnique();
            entity.HasOne<Workspace>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId })
                .HasPrincipalKey(item => new { item.TenantId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                   (requestScope.IsTenantAdmin ||
                    (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });

        modelBuilder.Entity<WebhookSubscription>(entity =>
        {
            entity.ToTable("webhook_subscriptions");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.EndpointUrl).HasMaxLength(2000).IsRequired();
            entity.Property(item => item.EventsJson).HasColumnType("jsonb").IsRequired();
            entity.Property(item => item.SecretHash).HasMaxLength(128).IsRequired();
            entity.HasIndex(item => new { item.TenantId, item.WorkspaceId, item.EndpointUrl });
            entity.HasOne<Workspace>().WithMany()
                .HasForeignKey(item => new { item.TenantId, item.WorkspaceId })
                .HasPrincipalKey(item => new { item.TenantId, item.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasQueryFilter(item => requestScope.IsPlatformAdmin ||
                (requestScope.TenantId == item.TenantId &&
                   (requestScope.IsTenantAdmin ||
                    (item.WorkspaceId.HasValue && requestScope.WorkspaceIds.Contains(item.WorkspaceId.Value)))));
        });
    }

    public override int SaveChanges()
    {
        EnforceWriteBoundaries();
        return base.SaveChanges();
    }

    public override Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        EnforceWriteBoundaries();
        return base.SaveChangesAsync(cancellationToken);
    }

    private void EnforceWriteBoundaries()
    {
        foreach (var entry in ChangeTracker.Entries())
        {
            if (entry.Entity is AuditEvent && entry.State is EntityState.Modified or EntityState.Deleted)
            {
                throw new InvalidOperationException("Audit events are append-only and cannot be changed or deleted.");
            }

            if (entry.State is not (EntityState.Added or EntityState.Modified or EntityState.Deleted))
            {
                continue;
            }

            if (entry.Entity is ITenantOwned scoped)
            {
                if (!requestScope.IsPlatformAdmin && scoped.TenantId != requestScope.TenantId)
                {
                    throw new UnauthorizedAccessException("The requested tenant is outside the authenticated scope.");
                }

                if (!requestScope.CanAccessWorkspace(scoped.WorkspaceId))
                {
                    throw new UnauthorizedAccessException("The requested workspace is outside the authenticated scope.");
                }

                if (entry.State == EntityState.Modified &&
                    (entry.Property(nameof(ITenantOwned.TenantId)).IsModified ||
                     (entry.Metadata.FindProperty(nameof(ITenantOwned.WorkspaceId)) is not null &&
                      entry.Property(nameof(ITenantOwned.WorkspaceId)).IsModified)))
                {
                    throw new InvalidOperationException("Tenant and workspace ownership cannot be changed.");
                }
            }
        }
    }
}
