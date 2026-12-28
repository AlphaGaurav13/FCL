import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { apiClient } from '@/lib/api-client';
import type { IncidentStatus } from '@signalbridge/shared';

const severityVariant = (severity: string) =>
  severity === 'CRITICAL' || severity === 'ERROR'
    ? ('destructive' as const)
    : ('secondary' as const);

export function IncidentsPage() {
  const { selectedOrganization } = useAuth();
  const orgId = selectedOrganization?.id;
  const organizationId = orgId;
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const incidents = useQuery({
    queryKey: ['incidents', orgId],
    queryFn: () => apiClient.listIncidents(organizationId ?? ''),
    enabled: orgId !== undefined,
  });
  const detail = useQuery({
    queryKey: ['incident', orgId, selectedId],
    queryFn: () => apiClient.getIncident(organizationId ?? '', selectedId ?? ''),
    enabled: orgId !== undefined && selectedId !== null,
  });
  const update = useMutation({
    mutationFn: (status: IncidentStatus) =>
      apiClient.updateIncidentStatus(organizationId ?? '', selectedId ?? '', status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['incidents', orgId] });
      void queryClient.invalidateQueries({ queryKey: ['incident', orgId, selectedId] });
    },
  });
  if (selectedOrganization === null) {
    return <Alert>Create or select an organization before viewing incidents.</Alert>;
  }
  if (incidents.isLoading)
    return <p className="text-sm text-muted-foreground">Loading incidents…</p>;
  if (incidents.isError) {
    return (
      <Alert variant="destructive">
        {incidents.error instanceof Error ? incidents.error.message : 'Unable to load incidents.'}
      </Alert>
    );
  }
  const rows = incidents.data?.incidents ?? [];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Incidents</h1>
        <p className="text-sm text-muted-foreground">
          Correlated signals with evidence-backed hypotheses.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Incident queue</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              <AlertTriangle className="mx-auto mb-2 h-7 w-7" />
              No correlated incidents yet.
            </div>
          ) : (
            <div className="divide-y">
              {rows.map((incident) => (
                <button
                  type="button"
                  key={incident.incidentId}
                  onClick={() => {
                    setSelectedId(incident.incidentId);
                  }}
                  className="flex w-full items-center justify-between gap-4 py-3 text-left hover:bg-muted/40"
                >
                  <div>
                    <p className="font-medium">{incident.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {incident.serviceId ?? incident.projectId} · {incident.environment} ·{' '}
                      {incident.evidenceCount} evidence item(s)
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Badge variant={severityVariant(incident.severity)}>{incident.severity}</Badge>
                    <Badge variant="outline">{incident.status}</Badge>
                  </div>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      {detail.data !== undefined && (
        <Card>
          <CardHeader>
            <CardTitle>{detail.data.incident.title}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Badge variant={severityVariant(detail.data.incident.severity)}>
                {detail.data.incident.severity}
              </Badge>
              <Badge variant="outline">{detail.data.incident.status}</Badge>
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">Hypotheses</h3>
              {detail.data.incident.hypotheses.map((hypothesis) => (
                <div key={hypothesis.id} className="mb-2 rounded border p-3 text-sm">
                  <p>{hypothesis.statement}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {hypothesis.confidence} confidence · {hypothesis.disclaimer}
                  </p>
                </div>
              ))}
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">Evidence</h3>
              {detail.data.evidence.map((evidence) => (
                <p key={evidence.id} className="text-sm">
                  {evidence.eventTitle}{' '}
                  <span className="text-xs text-muted-foreground">({evidence.matchReason})</span>
                </p>
              ))}
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  update.mutate('ACKNOWLEDGED');
                }}
                disabled={detail.data.incident.status !== 'OPEN'}
              >
                Acknowledge
              </Button>
              <Button
                onClick={() => {
                  update.mutate('RESOLVED');
                }}
                disabled={detail.data.incident.status === 'RESOLVED'}
              >
                Resolve
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
