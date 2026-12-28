import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AuthSessionPayload,
  CurrentUserResponse,
  LoginRequest,
  OrganizationSummary,
  PublicUser,
  RegisterRequest,
} from '@signalbridge/shared';
import { apiClient } from '@/lib/api-client';

const SELECTED_ORG_STORAGE_KEY = 'signalbridge.selectedOrgId';

export interface AuthContextValue {
  user: PublicUser | null;
  sessionId: string | null;
  organizations: OrganizationSummary[];
  selectedOrganization: OrganizationSummary | null;
  selectOrganization: (orgId: string) => void;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (input: LoginRequest) => Promise<AuthSessionPayload>;
  register: (input: RegisterRequest) => Promise<AuthSessionPayload>;
  logout: () => Promise<void>;
  refreshSessionData: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredOrgId(): string | null {
  try {
    return window.localStorage.getItem(SELECTED_ORG_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredOrgId(orgId: string | null): void {
  try {
    if (orgId === null) {
      window.localStorage.removeItem(SELECTED_ORG_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SELECTED_ORG_STORAGE_KEY, orgId);
    }
  } catch {
    // Ignore storage errors (e.g. private browsing restrictions).
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [bootstrapped, setBootstrapped] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(() => readStoredOrgId());

  // Attempt one silent cookie-based refresh on mount so reloads stay signed in
  // without storing any refresh or access tokens in localStorage/sessionStorage.
  useEffect(() => {
    const lifecycle = { active: true };
    void (async () => {
      try {
        await apiClient.refresh();
        if (lifecycle.active) {
          setHasSession(true);
        }
      } catch {
        if (lifecycle.active) {
          apiClient.setAccessToken(null);
          setHasSession(false);
        }
      } finally {
        if (lifecycle.active) {
          setBootstrapped(true);
        }
      }
    })();

    return () => {
      lifecycle.active = false;
    };
  }, []);

  const meQuery = useQuery<CurrentUserResponse>({
    queryKey: ['auth', 'me'],
    queryFn: () => apiClient.getMe(),
    enabled: bootstrapped && hasSession,
    retry: false,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (meQuery.isError && hasSession) {
      apiClient.setAccessToken(null);
      setHasSession(false);
      queryClient.removeQueries({ queryKey: ['auth', 'me'] });
    }
  }, [meQuery.isError, hasSession, queryClient]);

  const organizations = useMemo(
    () => meQuery.data?.organizations ?? [],
    [meQuery.data?.organizations],
  );

  const selectedOrganization = useMemo<OrganizationSummary | null>(() => {
    if (organizations.length === 0) {
      return null;
    }
    if (selectedOrgId !== null) {
      const matched = organizations.find((org) => org.id === selectedOrgId);
      if (matched !== undefined) {
        return matched;
      }
    }
    return organizations[0] ?? null;
  }, [organizations, selectedOrgId]);

  const selectOrganization = useCallback((orgId: string) => {
    setSelectedOrgId(orgId);
    writeStoredOrgId(orgId);
  }, []);

  const refreshSessionData = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    await queryClient.invalidateQueries({ queryKey: ['organizations'] });
  }, [queryClient]);

  const login = useCallback(
    async (input: LoginRequest): Promise<AuthSessionPayload> => {
      const result = await apiClient.login(input);
      setHasSession(true);
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
      return result;
    },
    [queryClient],
  );

  const register = useCallback(
    async (input: RegisterRequest): Promise<AuthSessionPayload> => {
      const result = await apiClient.register(input);
      setHasSession(true);
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
      return result;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await apiClient.logout();
    } finally {
      setHasSession(false);
      setSelectedOrgId(null);
      writeStoredOrgId(null);
      queryClient.clear();
    }
  }, [queryClient]);

  const isLoading = !bootstrapped || (hasSession && meQuery.isLoading);
  const isAuthenticated = hasSession && meQuery.data !== undefined;

  const value = useMemo<AuthContextValue>(
    () => ({
      user: meQuery.data?.user ?? null,
      sessionId: meQuery.data?.sessionId ?? null,
      organizations,
      selectedOrganization,
      selectOrganization,
      isLoading,
      isAuthenticated,
      login,
      register,
      logout,
      refreshSessionData,
    }),
    [
      meQuery.data,
      organizations,
      selectedOrganization,
      selectOrganization,
      isLoading,
      isAuthenticated,
      login,
      register,
      logout,
      refreshSessionData,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- Hook is colocated with AuthProvider
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (ctx === null) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
