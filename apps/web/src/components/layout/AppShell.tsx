import { useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Activity, Building2, ChevronDown, LogOut, Shield } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import { loadWebEnv } from '@/lib/env';

const appConfig = loadWebEnv();

export function AppShell({ children }: { children: ReactNode }) {
  const { user, organizations, selectedOrganization, selectOrganization, logout } = useAuth();
  const [profileOpen, setProfileOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = async () => {
    setProfileOpen(false);
    await logout();
    void navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <div className="flex items-center gap-6">
            <Link to="/" className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <Activity className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="text-base font-semibold tracking-tight">
                {appConfig.VITE_APP_NAME}
              </span>
            </Link>

            <nav className="flex items-center gap-1" aria-label="Primary">
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-secondary text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`
                }
              >
                Overview
              </NavLink>
              <NavLink
                to="/events"
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-secondary text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`
                }
              >
                Events
              </NavLink>
              <NavLink
                to="/incidents"
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${isActive ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'}`
                }
              >
                Incidents
              </NavLink>
              <NavLink
                to="/integrations"
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${isActive ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'}`
                }
              >
                Integrations
              </NavLink>
              <NavLink
                to="/settings/organization"
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-secondary text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`
                }
              >
                Organization
              </NavLink>
              <NavLink
                to="/settings/security"
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-secondary text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`
                }
              >
                Security
              </NavLink>
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {organizations.length > 0 && selectedOrganization !== null && (
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <label htmlFor="org-switcher" className="sr-only">
                  Select organization
                </label>
                <select
                  id="org-switcher"
                  value={selectedOrganization.id}
                  onChange={(event) => {
                    selectOrganization(event.target.value);
                  }}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name} ({org.role})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="relative">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setProfileOpen((prev) => !prev);
                }}
                aria-expanded={profileOpen}
                aria-haspopup="menu"
              >
                <span className="max-w-32 truncate">{user?.name ?? 'Account'}</span>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>

              {profileOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-60 rounded-lg border bg-card p-1.5 shadow-md"
                >
                  <div className="border-b px-2.5 py-2">
                    <p className="truncate text-sm font-medium">{user?.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
                    {selectedOrganization !== null && (
                      <Badge variant="outline" className="mt-1.5">
                        {selectedOrganization.role}
                      </Badge>
                    )}
                  </div>
                  <div className="pt-1">
                    <Link
                      to="/settings/organization"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm hover:bg-accent"
                    >
                      <Building2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      Organization settings
                    </Link>
                    <Link
                      to="/settings/security"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm hover:bg-accent"
                    >
                      <Shield className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      Security &amp; sessions
                    </Link>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        void handleLogout();
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-destructive hover:bg-destructive/10"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-8">{children}</main>
    </div>
  );
}
