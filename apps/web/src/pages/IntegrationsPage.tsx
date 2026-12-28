import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, RefreshCw, Trash2, Webhook } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/context/AuthContext';
import { apiClient } from '@/lib/api-client';

export function IntegrationsPage() {
  const { selectedOrganization } = useAuth();
  const orgId = selectedOrganization?.id;
  const organizationId = orgId;
  const queryClient = useQueryClient();
  const [keyName, setKeyName] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const integrations = useQuery({
    queryKey: ['integrations', orgId],
    queryFn: () => apiClient.getIntegrations(organizationId ?? ''),
    enabled: orgId !== undefined,
  });
  const createKey = useMutation({
    mutationFn: () =>
      apiClient.createApiKey(organizationId ?? '', { name: keyName, scopes: ['events:ingest'] }),
    onSuccess: (result) => {
      setKeyName('');
      setSecret(result.plaintextKey);
      void queryClient.invalidateQueries({ queryKey: ['integrations', orgId] });
    },
  });
  const rotateWebhook = useMutation({
    mutationFn: () => apiClient.rotateWebhookSecret(organizationId ?? ''),
    onSuccess: (result) => {
      setSecret(result.plaintextSecret);
      void queryClient.invalidateQueries({ queryKey: ['integrations', orgId] });
    },
  });
  const revokeKey = useMutation({
    mutationFn: (keyId: string) => apiClient.revokeApiKey(organizationId ?? '', keyId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['integrations', orgId] });
    },
  });
  const data = integrations.data;

  if (selectedOrganization === null) {
    return <Alert>Create or select an organization before managing integrations.</Alert>;
  }

  if (integrations.isLoading)
    return <p className="text-sm text-muted-foreground">Loading integrations…</p>;
  if (integrations.isError) {
    return (
      <Alert variant="destructive">
        {integrations.error instanceof Error
          ? integrations.error.message
          : 'Unable to load integrations.'}
      </Alert>
    );
  }
  if (data === undefined) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Integrations</h1>
        <p className="text-sm text-muted-foreground">
          Manage secure event ingestion for this organization.
        </p>
      </div>
      {secret !== null && (
        <Alert variant="success">
          <p className="font-medium">Copy this secret now. It will not be shown again.</p>
          <code className="mt-2 block break-all">{secret}</code>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Webhook className="h-5 w-5" />
            <CardTitle>Customer webhook</CardTitle>
          </div>
          <CardDescription>
            Send normalized event payloads to this endpoint with an HMAC signature.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <code className="block rounded bg-muted p-3 text-xs break-all">
            {data.webhook.endpointPath}
          </code>
          <p className="text-xs text-muted-foreground">
            Secret prefix: {data.webhook.secretPrefix}
          </p>
          <Button
            variant="outline"
            onClick={() => {
              rotateWebhook.mutate();
            }}
            disabled={rotateWebhook.isPending}
          >
            <RefreshCw className="h-4 w-4" />
            Rotate secret
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5" />
            <CardTitle>API keys</CardTitle>
          </div>
          <CardDescription>Keys are displayed only once and are stored as hashes.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2">
            <div className="flex-1">
              <Label htmlFor="key-name" className="sr-only">
                Key name
              </Label>
              <Input
                id="key-name"
                value={keyName}
                onChange={(event) => {
                  setKeyName(event.target.value);
                }}
                placeholder="Production collector"
              />
            </div>
            <Button
              onClick={() => {
                createKey.mutate();
              }}
              disabled={createKey.isPending || keyName.trim().length < 2}
            >
              Create key
            </Button>
          </div>
          <div className="space-y-2">
            {data.apiKeys.map((key) => (
              <div
                key={key.id}
                className="flex items-center justify-between rounded border p-3 text-sm"
              >
                <div>
                  <p className="font-medium">{key.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {key.keyPrefix}… · {key.scopes.join(', ')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={key.revokedAt === null ? 'secondary' : 'outline'}>
                    {key.revokedAt === null ? 'Active' : 'Revoked'}
                  </Badge>
                  {key.revokedAt === null && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Revoke ${key.name}`}
                      onClick={() => {
                        revokeKey.mutate(key.id);
                      }}
                      disabled={revokeKey.isPending}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>GitHub</CardTitle>
          <CardDescription>Webhook readiness and connected repository context.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>
            Status:{' '}
            <Badge variant={data.github.connected ? 'secondary' : 'outline'}>
              {data.github.connected ? 'Connected' : 'Not connected'}
            </Badge>
          </p>
          <p className="text-muted-foreground">
            Webhook path: <code>{data.github.webhookPath}</code>
          </p>
          <p className="text-muted-foreground">
            OAuth configuration is {data.github.oauthConfigured ? 'available' : 'not configured'}.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
