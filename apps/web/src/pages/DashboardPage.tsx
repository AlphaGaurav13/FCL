import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Boxes, Building2, RefreshCw, ShieldCheck } from 'lucide-react';
import { MODULE_DEFINITIONS } from '@signalbridge/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { apiClient } from '@/lib/api-client';

export function DashboardPage() {
  const { user, selectedOrganization } = useAuth();

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => apiClient.getHealth(signal),
    retry: false,
  });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user?.name}</h1>
          <p className="text-sm text-muted-foreground">
            Phase 2 · Authentication, RBAC &amp; Tenant Isolation
          </p>
        </div>
        {selectedOrganization === null ? (
          <Link
            to="/settings/organization"
            className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Create your first organization
          </Link>
        ) : (
          <Badge variant="outline">
            Active: {selectedOrganization.name} · {selectedOrganization.role}
          </Badge>
        )}
      </div>

      <section className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-start justify-between space-y-0">
            <div className="space-y-1">
              <CardTitle>API Connectivity</CardTitle>
              <CardDescription>Live check against /api/v1/health</CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void healthQuery.refetch();
              }}
              disabled={healthQuery.isFetching}
            >
              <RefreshCw
                className={healthQuery.isFetching ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'}
                aria-hidden="true"
              />
              Check
            </Button>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {healthQuery.isLoading && <p className="text-muted-foreground">Checking API status…</p>}
            {healthQuery.isError && (
              <div className="space-y-1">
                <Badge variant="destructive">Unreachable</Badge>
                <p className="text-xs text-muted-foreground">
                  {healthQuery.error instanceof Error
                    ? healthQuery.error.message
                    : 'Unable to reach API health endpoint.'}
                </p>
              </div>
            )}
            {healthQuery.data !== undefined && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Badge variant={healthQuery.data.status === 'ok' ? 'default' : 'destructive'}>
                    {healthQuery.data.status === 'ok' ? 'Healthy' : 'Degraded'}
                  </Badge>
                  <span className="text-xs text-muted-foreground">v{healthQuery.data.version}</span>
                </div>
                {healthQuery.data.dependencies !== undefined && (
                  <p className="text-xs text-muted-foreground">
                    MongoDB: {healthQuery.data.dependencies.mongodb} · Redis:{' '}
                    {healthQuery.data.dependencies.redis}
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
              <CardTitle>Workspace Context</CardTitle>
            </div>
            <CardDescription>Tenant-scoped membership &amp; role</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            {selectedOrganization !== null ? (
              <>
                <p className="font-medium text-foreground">{selectedOrganization.name}</p>
                <p className="text-xs">
                  Role:{' '}
                  <span className="font-mono text-foreground">{selectedOrganization.role}</span>
                </p>
              </>
            ) : (
              <p className="text-xs">
                You are not a member of an organization yet. Create one in Organization settings.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
              <CardTitle>Core AI Principle</CardTitle>
            </div>
            <CardDescription>Invariant for future investigation modules</CardDescription>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-muted-foreground">
            AI-generated conclusions are always presented as{' '}
            <span className="font-medium text-foreground">evidence-backed hypotheses</span>, never
            as guaranteed facts.
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Boxes className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-sm font-semibold tracking-tight">
            Domain Modules ({MODULE_DEFINITIONS.length})
          </h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MODULE_DEFINITIONS.map((mod) => (
            <Card key={mod.name}>
              <CardHeader className="p-4">
                <div className="flex items-center justify-between">
                  <CardTitle className="font-mono text-sm">{mod.name}</CardTitle>
                  <Badge variant={mod.status === 'active' ? 'default' : 'outline'}>
                    {mod.status}
                  </Badge>
                </div>
                <CardDescription className="text-xs leading-relaxed">
                  {mod.description}
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}
