import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, ChevronLeft, ChevronRight, Filter, RefreshCw, X } from 'lucide-react';
import {
  EVENT_SEVERITIES,
  EVENT_TYPES,
  type EventRecord,
  type EventSeverity,
  type EventType,
} from '@signalbridge/shared';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/context/AuthContext';
import { apiClient } from '@/lib/api-client';

type TimeRangePreset = 'all' | '1h' | '24h' | '7d';

function getSeverityBadgeVariant(
  severity: EventSeverity,
): 'default' | 'secondary' | 'outline' | 'destructive' {
  if (severity === 'CRITICAL' || severity === 'ERROR') {
    return 'destructive';
  }
  if (severity === 'WARNING') {
    return 'default';
  }
  return 'outline';
}

function computeFromIso(preset: TimeRangePreset): string | undefined {
  if (preset === 'all') {
    return undefined;
  }
  const now = Date.now();
  const offsetMs = preset === '1h' ? 3_600_000 : preset === '24h' ? 86_400_000 : 7 * 86_400_000;
  return new Date(now - offsetMs).toISOString();
}

export function EventsPage() {
  const { selectedOrganization } = useAuth();
  const orgId = selectedOrganization?.id ?? null;

  const [typeFilter, setTypeFilter] = useState<EventType | ''>('');
  const [severityFilter, setSeverityFilter] = useState<EventSeverity | ''>('');
  const [serviceFilter, setServiceFilter] = useState('');
  const [environmentFilter, setEnvironmentFilter] = useState('');
  const [timeRange, setTimeRange] = useState<TimeRangePreset>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const fromIso = useMemo(() => computeFromIso(timeRange), [timeRange]);

  const queryParams = useMemo(
    () => ({
      ...(typeFilter !== '' ? { type: typeFilter } : {}),
      ...(severityFilter !== '' ? { severity: severityFilter } : {}),
      ...(serviceFilter.trim().length > 0 ? { serviceId: serviceFilter.trim() } : {}),
      ...(environmentFilter.trim().length > 0 ? { environment: environmentFilter.trim() } : {}),
      ...(fromIso !== undefined ? { from: fromIso } : {}),
      ...(searchTerm.trim().length > 0 ? { search: searchTerm.trim() } : {}),
      page,
      pageSize: 20,
    }),
    [typeFilter, severityFilter, serviceFilter, environmentFilter, fromIso, searchTerm, page],
  );

  const eventsQuery = useQuery({
    queryKey: ['events', orgId, queryParams],
    queryFn: () => apiClient.listEvents(orgId ?? '', queryParams),
    enabled: orgId !== null,
  });

  const statsQuery = useQuery({
    queryKey: ['events', 'stats', orgId, fromIso],
    queryFn: () =>
      apiClient.getEventStats(orgId ?? '', fromIso !== undefined ? { from: fromIso } : {}),
    enabled: orgId !== null,
  });

  const detailQuery = useQuery({
    queryKey: ['events', 'detail', orgId, selectedEventId],
    queryFn: () => apiClient.getEvent(orgId ?? '', selectedEventId ?? ''),
    enabled: orgId !== null && selectedEventId !== null,
  });

  const resetFilters = () => {
    setTypeFilter('');
    setSeverityFilter('');
    setServiceFilter('');
    setEnvironmentFilter('');
    setTimeRange('all');
    setSearchTerm('');
    setPage(1);
  };

  if (selectedOrganization === null) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Event Explorer</CardTitle>
          <CardDescription>
            Select or create an organization to inspect ingested telemetry events.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            to="/settings/organization"
            className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Go to Organization settings
          </Link>
        </CardContent>
      </Card>
    );
  }

  const events = eventsQuery.data?.events ?? [];
  const pagination = eventsQuery.data?.pagination;
  const totalPages = Math.max(1, pagination?.totalPages ?? 1);
  const activeEvent: EventRecord | undefined =
    detailQuery.data ?? events.find((item) => item.eventId === selectedEventId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Event Explorer</h1>
          <p className="text-sm text-muted-foreground">
            Normalized telemetry events for{' '}
            <span className="font-medium text-foreground">{selectedOrganization.name}</span>
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void eventsQuery.refetch();
            void statsQuery.refetch();
          }}
          disabled={eventsQuery.isFetching}
        >
          <RefreshCw
            className={eventsQuery.isFetching ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>

      {statsQuery.data !== undefined && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="p-4">
              <CardDescription>Total events</CardDescription>
              <CardTitle className="text-2xl">{statsQuery.data.total}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="p-4">
              <CardDescription>Critical / Error</CardDescription>
              <CardTitle className="text-2xl">
                {(statsQuery.data.bySeverity.CRITICAL ?? 0) +
                  (statsQuery.data.bySeverity.ERROR ?? 0)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="p-4">
              <CardDescription>Alerts &amp; Signals</CardDescription>
              <CardTitle className="text-2xl">
                {(statsQuery.data.byType.ALERT ?? 0) +
                  (statsQuery.data.byType.INCIDENT_SIGNAL ?? 0)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="p-4">
              <CardDescription>Synthetic demo events</CardDescription>
              <CardTitle className="text-2xl">{statsQuery.data.syntheticCount}</CardTitle>
            </CardHeader>
          </Card>
        </section>
      )}

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <CardTitle className="text-base">Filters</CardTitle>
            </div>
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              Clear filters
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="space-y-1">
              <Label htmlFor="filter-type">Event type</Label>
              <select
                id="filter-type"
                value={typeFilter}
                onChange={(event) => {
                  setTypeFilter(event.target.value as EventType | '');
                  setPage(1);
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="">All types</option>
                {EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="filter-severity">Severity</Label>
              <select
                id="filter-severity"
                value={severityFilter}
                onChange={(event) => {
                  setSeverityFilter(event.target.value as EventSeverity | '');
                  setPage(1);
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="">All severities</option>
                {EVENT_SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="filter-service">Service</Label>
              <Input
                id="filter-service"
                value={serviceFilter}
                onChange={(event) => {
                  setServiceFilter(event.target.value);
                  setPage(1);
                }}
                placeholder="checkout-api"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="filter-environment">Environment</Label>
              <Input
                id="filter-environment"
                value={environmentFilter}
                onChange={(event) => {
                  setEnvironmentFilter(event.target.value);
                  setPage(1);
                }}
                placeholder="production"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="filter-time">Time range</Label>
              <select
                id="filter-time"
                value={timeRange}
                onChange={(event) => {
                  setTimeRange(event.target.value as TimeRangePreset);
                  setPage(1);
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="all">All time</option>
                <option value="1h">Last 1 hour</option>
                <option value="24h">Last 24 hours</option>
                <option value="7d">Last 7 days</option>
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="filter-search">Search</Label>
              <Input
                id="filter-search"
                value={searchTerm}
                onChange={(event) => {
                  setSearchTerm(event.target.value);
                  setPage(1);
                }}
                placeholder="Title or service"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Normalized Events</CardTitle>
            {pagination !== undefined && (
              <span className="text-xs text-muted-foreground">
                {pagination.totalItems} total · Page {pagination.page} of {totalPages}
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {eventsQuery.isLoading && (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading events…</p>
          )}

          {eventsQuery.isError && (
            <Alert variant="destructive">
              {eventsQuery.error instanceof Error
                ? eventsQuery.error.message
                : 'Failed to load events for this organization.'}
            </Alert>
          )}

          {!eventsQuery.isLoading && !eventsQuery.isError && events.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
              <Activity className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
              <p className="text-sm font-medium">No events match the current filters</p>
              <p className="max-w-md text-xs text-muted-foreground">
                Ingest events via POST /api/v1/events or run the synthetic demo seed script to
                populate local sample data.
              </p>
            </div>
          )}

          {!eventsQuery.isLoading && !eventsQuery.isError && events.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Time (UTC)</th>
                    <th className="py-2 pr-3 font-medium">Type</th>
                    <th className="py-2 pr-3 font-medium">Severity</th>
                    <th className="py-2 pr-3 font-medium">Service</th>
                    <th className="py-2 pr-3 font-medium">Env</th>
                    <th className="py-2 font-medium">Title</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((evt) => (
                    <tr
                      key={evt.eventId}
                      onClick={() => {
                        setSelectedEventId(evt.eventId);
                      }}
                      className="cursor-pointer border-b transition-colors hover:bg-muted/50"
                    >
                      <td className="py-2.5 pr-3 font-mono text-xs whitespace-nowrap text-muted-foreground">
                        {new Date(evt.occurredAt).toISOString().replace('T', ' ').slice(0, 19)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge variant="outline">{evt.type}</Badge>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge variant={getSeverityBadgeVariant(evt.severity)}>
                          {evt.severity}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{evt.serviceId ?? '—'}</td>
                      <td className="py-2.5 pr-3 text-xs">{evt.environment}</td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{evt.title}</span>
                          {evt.isSynthetic && <Badge variant="secondary">Synthetic</Badge>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pagination !== undefined && pagination.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setPage((p) => Math.max(1, p - 1));
                }}
                disabled={page <= 1}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setPage((p) => Math.min(totalPages, p + 1));
                }}
                disabled={page >= totalPages}
              >
                Next
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {selectedEventId !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Event details"
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col border-l bg-card shadow-xl"
        >
          <div className="flex items-center justify-between border-b px-5 py-4">
            <div className="min-w-0">
              <p className="font-mono text-xs text-muted-foreground">{selectedEventId}</p>
              <h2 className="truncate text-base font-semibold">
                {activeEvent?.title ?? 'Event Details'}
              </h2>
            </div>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Close event details"
              onClick={() => {
                setSelectedEventId(null);
              }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
            {detailQuery.isLoading && activeEvent === undefined && (
              <p className="text-muted-foreground">Loading event details…</p>
            )}

            {activeEvent !== undefined && (
              <>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">{activeEvent.type}</Badge>
                  <Badge variant={getSeverityBadgeVariant(activeEvent.severity)}>
                    {activeEvent.severity}
                  </Badge>
                  <Badge variant="secondary">{activeEvent.environment}</Badge>
                  {activeEvent.isSynthetic && <Badge variant="secondary">Synthetic Demo</Badge>}
                </div>

                {activeEvent.description !== null && (
                  <p className="text-muted-foreground">{activeEvent.description}</p>
                )}

                <dl className="grid grid-cols-2 gap-3 rounded-lg border p-3 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Project</dt>
                    <dd className="font-mono font-medium">{activeEvent.projectId}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Service</dt>
                    <dd className="font-mono font-medium">{activeEvent.serviceId ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Provider</dt>
                    <dd className="font-mono font-medium">{activeEvent.source.provider}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Occurred At (UTC)</dt>
                    <dd className="font-mono">{activeEvent.occurredAt}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Received At (UTC)</dt>
                    <dd className="font-mono">{activeEvent.receivedAt}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Idempotency Key</dt>
                    <dd className="truncate font-mono">{activeEvent.idempotencyKey ?? '—'}</dd>
                  </div>
                </dl>

                {activeEvent.tags.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Tags
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {activeEvent.tags.map((tag) => (
                        <Badge key={tag} variant="outline">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Correlation IDs
                  </h3>
                  <pre className="overflow-x-auto rounded-md border bg-muted/40 p-3 font-mono text-xs">
                    {JSON.stringify(activeEvent.correlationIds, null, 2)}
                  </pre>
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Normalized Metadata
                  </h3>
                  <pre className="overflow-x-auto rounded-md border bg-muted/40 p-3 font-mono text-xs">
                    {JSON.stringify(activeEvent.metadata, null, 2)}
                  </pre>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
