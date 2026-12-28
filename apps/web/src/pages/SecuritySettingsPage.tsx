import { useState, type SyntheticEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, MonitorSmartphone, Trash2 } from 'lucide-react';
import { PASSWORD_MIN_LENGTH, changePasswordRequestSchema } from '@signalbridge/shared';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiClient } from '@/lib/api-client';

export function SecuritySettingsPage() {
  const queryClient = useQueryClient();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const sessionsQuery = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: () => apiClient.listSessions(),
  });

  const changePasswordMutation = useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      apiClient.changePassword(input),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setPasswordError(null);
      setPasswordSuccess('Password updated. Other active sessions have been revoked.');
      void queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
    },
    onError: (err: unknown) => {
      setPasswordSuccess(null);
      setPasswordError(err instanceof Error ? err.message : 'Unable to change password.');
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (sessionId: string) => apiClient.revokeSession(sessionId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
    },
  });

  const handlePasswordSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    const parsed = changePasswordRequestSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      setPasswordError(parsed.error.issues[0]?.message ?? 'Please check password fields.');
      return;
    }

    changePasswordMutation.mutate(parsed.data);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Security &amp; Sessions</h1>
        <p className="text-sm text-muted-foreground">
          Manage your password and revoke active device sessions.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />
              <CardTitle>Change password</CardTitle>
            </div>
            <CardDescription>
              Changing your password immediately revokes all other active sessions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePasswordSubmit} className="space-y-4" noValidate>
              {passwordError !== null && <Alert variant="destructive">{passwordError}</Alert>}
              {passwordSuccess !== null && <Alert variant="success">{passwordSuccess}</Alert>}

              <div className="space-y-1.5">
                <Label htmlFor="current-password">Current password</Label>
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => {
                    setCurrentPassword(event.target.value);
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => {
                    setNewPassword(event.target.value);
                  }}
                  placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
                />
              </div>

              <Button type="submit" disabled={changePasswordMutation.isPending}>
                {changePasswordMutation.isPending ? 'Updating…' : 'Update password'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <MonitorSmartphone className="h-4 w-4 text-primary" aria-hidden="true" />
              <CardTitle>Active sessions</CardTitle>
            </div>
            <CardDescription>
              Refresh tokens are stored hashed in MongoDB inside HttpOnly cookies.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {sessionsQuery.isLoading && (
              <p className="text-sm text-muted-foreground">Loading sessions…</p>
            )}
            {sessionsQuery.isError && (
              <Alert variant="destructive">Failed to load active sessions.</Alert>
            )}
            {sessionsQuery.data?.map((session) => (
              <div
                key={session.id}
                className="flex items-start justify-between gap-3 rounded-lg border p-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-xs font-medium">
                      {session.userAgent ?? 'Unknown client'}
                    </p>
                    {session.isCurrent && <Badge>Current</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    IP: {session.ipAddress ?? 'unknown'} · Last active{' '}
                    {new Date(session.lastUsedAt).toLocaleString()}
                  </p>
                </div>
                {!session.isCurrent && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      revokeMutation.mutate(session.id);
                    }}
                    disabled={revokeMutation.isPending}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
