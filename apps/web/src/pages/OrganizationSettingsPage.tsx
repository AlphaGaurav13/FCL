import { useState, type SyntheticEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, ScrollText, UserPlus, Users } from 'lucide-react';
import {
  ORG_ROLES,
  addMemberRequestSchema,
  canAssignRole,
  canManageMember,
  createOrganizationRequestSchema,
  hasOrgPermission,
  type OrgRole,
} from '@signalbridge/shared';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/context/AuthContext';
import { apiClient } from '@/lib/api-client';

export function OrganizationSettingsPage() {
  const { selectedOrganization, selectOrganization, refreshSessionData, user } = useAuth();
  const queryClient = useQueryClient();

  const [orgName, setOrgName] = useState('');
  const [orgDesc, setOrgDesc] = useState('');
  const [orgError, setOrgError] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrgRole>('MEMBER');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);

  const orgId = selectedOrganization?.id ?? null;
  const currentRole = selectedOrganization?.role ?? null;
  const canInvite = currentRole !== null && hasOrgPermission(currentRole, 'members:invite');
  const canViewAudit = currentRole !== null && hasOrgPermission(currentRole, 'audit:read');

  const membersQuery = useQuery({
    queryKey: ['organizations', orgId, 'members'],
    queryFn: () => apiClient.listMembers(orgId ?? ''),
    enabled: orgId !== null,
  });

  const auditQuery = useQuery({
    queryKey: ['organizations', orgId, 'audit'],
    queryFn: () => apiClient.listAuditLogs(orgId ?? '', 1, 20),
    enabled: orgId !== null && canViewAudit,
  });

  const createOrgMutation = useMutation({
    mutationFn: (input: { name: string; description?: string | undefined }) =>
      apiClient.createOrganization(input),
    onSuccess: async (org) => {
      setOrgName('');
      setOrgDesc('');
      setOrgError(null);
      selectOrganization(org.id);
      await refreshSessionData();
    },
    onError: (err: unknown) => {
      setOrgError(err instanceof Error ? err.message : 'Unable to create organization.');
    },
  });

  const inviteMutation = useMutation({
    mutationFn: (input: { email: string; role: OrgRole }) =>
      apiClient.addMember(orgId ?? '', input),
    onSuccess: () => {
      setInviteEmail('');
      setInviteError(null);
      setInviteSuccess('Member added to organization.');
      void queryClient.invalidateQueries({ queryKey: ['organizations', orgId, 'members'] });
      void queryClient.invalidateQueries({ queryKey: ['organizations', orgId, 'audit'] });
    },
    onError: (err: unknown) => {
      setInviteSuccess(null);
      setInviteError(err instanceof Error ? err.message : 'Unable to add member.');
    },
  });

  const updateRoleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: OrgRole }) =>
      apiClient.updateMemberRole(orgId ?? '', userId, role),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['organizations', orgId, 'members'] });
      void queryClient.invalidateQueries({ queryKey: ['organizations', orgId, 'audit'] });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (userId: string) => apiClient.removeMember(orgId ?? '', userId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['organizations', orgId, 'members'] });
      void queryClient.invalidateQueries({ queryKey: ['organizations', orgId, 'audit'] });
    },
  });

  const handleCreateOrg = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setOrgError(null);
    const parsed = createOrganizationRequestSchema.safeParse({
      name: orgName,
      description: orgDesc.trim().length > 0 ? orgDesc : undefined,
    });
    if (!parsed.success) {
      setOrgError(parsed.error.issues[0]?.message ?? 'Invalid organization details.');
      return;
    }
    createOrgMutation.mutate({ name: parsed.data.name, description: parsed.data.description });
  };

  const handleInvite = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setInviteError(null);
    setInviteSuccess(null);
    const parsed = addMemberRequestSchema.safeParse({ email: inviteEmail, role: inviteRole });
    if (!parsed.success) {
      setInviteError(parsed.error.issues[0]?.message ?? 'Invalid member details.');
      return;
    }
    inviteMutation.mutate(parsed.data);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Organization Settings</h1>
        <p className="text-sm text-muted-foreground">
          Create tenant workspaces, manage member roles, and inspect security audit events.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
            <CardTitle>Create organization</CardTitle>
          </div>
          <CardDescription>You will automatically become the organization OWNER.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreateOrg} className="grid gap-4 md:grid-cols-3" noValidate>
            {orgError !== null && (
              <div className="md:col-span-3">
                <Alert variant="destructive">{orgError}</Alert>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="new-org-name">Organization name</Label>
              <Input
                id="new-org-name"
                value={orgName}
                onChange={(event) => {
                  setOrgName(event.target.value);
                }}
                placeholder="Acme Engineering"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-org-desc">Description (optional)</Label>
              <Input
                id="new-org-desc"
                value={orgDesc}
                onChange={(event) => {
                  setOrgDesc(event.target.value);
                }}
                placeholder="Core platform team"
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={createOrgMutation.isPending}>
                {createOrgMutation.isPending ? 'Creating…' : 'Create organization'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {selectedOrganization !== null && (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-primary" aria-hidden="true" />
                  <CardTitle>Members · {selectedOrganization.name}</CardTitle>
                </div>
                <Badge variant="outline">Your role: {selectedOrganization.role}</Badge>
              </div>
              <CardDescription>
                Permissions are strictly enforced on the backend API per organization membership.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {canInvite && (
                <form
                  onSubmit={handleInvite}
                  className="grid gap-3 rounded-lg border bg-muted/30 p-4 md:grid-cols-4"
                  noValidate
                >
                  {inviteError !== null && (
                    <div className="md:col-span-4">
                      <Alert variant="destructive">{inviteError}</Alert>
                    </div>
                  )}
                  {inviteSuccess !== null && (
                    <div className="md:col-span-4">
                      <Alert variant="success">{inviteSuccess}</Alert>
                    </div>
                  )}
                  <div className="space-y-1 md:col-span-2">
                    <Label htmlFor="invite-email">Existing user email</Label>
                    <Input
                      id="invite-email"
                      type="email"
                      value={inviteEmail}
                      onChange={(event) => {
                        setInviteEmail(event.target.value);
                      }}
                      placeholder="teammate@company.com"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="invite-role">Role</Label>
                    <select
                      id="invite-role"
                      value={inviteRole}
                      onChange={(event) => {
                        setInviteRole(event.target.value as OrgRole);
                      }}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      {ORG_ROLES.filter((role) => canAssignRole(currentRole, role)).map((role) => (
                        <option key={role} value={role}>
                          {role}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <Button type="submit" disabled={inviteMutation.isPending} className="w-full">
                      <UserPlus className="h-4 w-4" aria-hidden="true" />
                      Add member
                    </Button>
                  </div>
                </form>
              )}

              {membersQuery.isLoading && (
                <p className="text-sm text-muted-foreground">Loading members…</p>
              )}
              {membersQuery.data?.map((member) => {
                const manageable =
                  currentRole !== null &&
                  canManageMember(currentRole, member.role) &&
                  member.userId !== user?.id;
                return (
                  <div
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                  >
                    <div>
                      <p className="text-sm font-medium">{member.user.name}</p>
                      <p className="text-xs text-muted-foreground">{member.user.email}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {manageable ? (
                        <>
                          <select
                            aria-label={`Role for ${member.user.email}`}
                            value={member.role}
                            onChange={(event) => {
                              updateRoleMutation.mutate({
                                userId: member.userId,
                                role: event.target.value as OrgRole,
                              });
                            }}
                            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                          >
                            {ORG_ROLES.filter((role) => canAssignRole(currentRole, role)).map(
                              (role) => (
                                <option key={role} value={role}>
                                  {role}
                                </option>
                              ),
                            )}
                          </select>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              removeMemberMutation.mutate(member.userId);
                            }}
                          >
                            Remove
                          </Button>
                        </>
                      ) : (
                        <Badge variant="outline">{member.role}</Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {canViewAudit && (
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <ScrollText className="h-4 w-4 text-primary" aria-hidden="true" />
                  <CardTitle>Organization audit log</CardTitle>
                </div>
                <CardDescription>
                  Immutable append-only record of recent tenant actions (OWNER/ADMIN only).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {auditQuery.isLoading && (
                  <p className="text-sm text-muted-foreground">Loading audit events…</p>
                )}
                {auditQuery.data?.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <span className="font-mono font-medium">{entry.action}</span>
                      <p className="text-muted-foreground">
                        Target: {entry.targetType}
                        {entry.targetId !== null ? ` (${entry.targetId})` : ''}
                      </p>
                    </div>
                    <span className="text-muted-foreground">
                      {new Date(entry.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
