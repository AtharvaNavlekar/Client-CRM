import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { User, UserRole, SecurityContext, RolePermission, Action } from '../types';
import { api, getStoredToken, setStoredToken } from '../services/api';
import { sessionSnapshot } from '../services/browserSession';

interface AuthContextType {
  currentUser: User | null;
  securityContext: SecurityContext | null;
  permissions: RolePermission | null;
  users: User[];
  isLoading: boolean;
  sessionExpiredMessage: string | null;
  login: (email: string, password?: string, mfaCode?: string, rememberMe?: boolean) => Promise<void>;
  logout: () => Promise<void>;
  refreshUsers: () => Promise<void>;
  updateCurrentRole: (role: UserRole | string) => Promise<void>;
  clearSessionExpiredMessage: () => void;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [securityContext, setSecurityContext] = useState<SecurityContext | null>(null);
  const [permissions, setPermissions] = useState<RolePermission | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);

  const fetchUsers = async () => {
    const before = sessionSnapshot();
    if (!before.token) return [];
    try {
      const userList = await api.getUsers();
      if (sessionSnapshot().generation !== before.generation) return [];
      setUsers(userList);
      return userList;
    } catch (e) {
      return [];
    }
  };

  useEffect(() => {
    let cancelled = false;
    const handleUnauthorized = () => {
      setUsers([]);
      setCurrentUser(null);
      setSecurityContext(null);
      setPermissions(null);
      setSessionExpiredMessage('Your session has expired or token is invalid. Please log in again.');
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('dialpulse:unauthorized', handleUnauthorized);
    }

    const initAuth = async () => {
      setIsLoading(true);
      const initialGeneration = sessionSnapshot().generation;
      try {
        // Reloads restore using the HttpOnly cookie, not browser storage.
        const token = getStoredToken() || await api.refreshToken();
        if (cancelled) return;
        if (token) {
          const before = sessionSnapshot();
          const me = await api.getCurrentUser();
          if (cancelled || sessionSnapshot().generation !== before.generation) return;
          if (me?.user) {
            setCurrentUser(me.user);
            setSecurityContext(me.securityContext || null);
            setPermissions(me.permissions || null);
            if (!me.securityContext?.mfaSetupOnly) await fetchUsers();
            return;
          }
        }
      } catch {
        if (cancelled || sessionSnapshot().generation !== initialGeneration) return;
        setStoredToken(null);
        setSessionExpiredMessage('Previous session expired. Please sign in.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
      if (!cancelled) {
        setUsers([]);
        setCurrentUser(null);
        setSecurityContext(null);
        setPermissions(null);
      }
    };

    initAuth();

    return () => {
      cancelled = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener('dialpulse:unauthorized', handleUnauthorized);
      }
    };
  }, []);

  const login = async (email: string, password?: string, mfaCode?: string, rememberMe?: boolean) => {
    if (!password) throw new Error('Password is required');
    setIsLoading(true);
    setSessionExpiredMessage(null);
    try {
      const res = await api.login(email, password, mfaCode, rememberMe);
      if (!sessionSnapshot().token || sessionSnapshot().subject !== res.user.id) throw new Error('Authentication context changed. Sign in again.');
      setCurrentUser(res.user);
      setSecurityContext(res.securityContext || null);
      setPermissions(res.permissions || null);
      try {
        if (res.securityContext?.mfaSetupOnly) setUsers([]);
        else await fetchUsers();
      } catch (userErr) {
        console.warn('Non-fatal: could not prefetch user list after login', userErr);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      await api.logout();
    } catch (e) {
      setSessionExpiredMessage('Server logout could not be confirmed. Close this session and sign in again before using a shared device.');
      console.error('Logout request failed');
    } finally {
      setUsers([]);
      setCurrentUser(null);
      setSecurityContext(null);
      setPermissions(null);
      setIsLoading(false);
    }
  };

  const refreshUsers = async () => {
    await fetchUsers();
  };

  const clearSessionExpiredMessage = () => {
    setSessionExpiredMessage(null);
  };

  const updateCurrentRole = async (targetRole: UserRole | string) => {
    let targetUser = users.find(u => u.role === targetRole);
    if (!targetUser) {
      const refreshed = await fetchUsers();
      targetUser = refreshed.find(u => u.role === targetRole);
    }
    if (!targetUser) {
      throw new Error(`No user with role "${targetRole}" found in the current workspace.`);
    }

    const { user } = await api.switchUser(targetUser.id);
    const before = sessionSnapshot();
    if (!before.token || before.subject !== user.id) return;
    setCurrentUser(user);
    try {
      const me = await api.getCurrentUser();
      if (sessionSnapshot().generation !== before.generation) return;
      if (me.securityContext) setSecurityContext(me.securityContext);
      if (me.permissions) setPermissions(me.permissions);
    } catch {
      // Non-fatal if me fails, user state is already updated
    }
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        securityContext,
        permissions,
        users,
        isLoading,
        sessionExpiredMessage,
        login,
        logout,
        refreshUsers,
        updateCurrentRole,
        clearSessionExpiredMessage
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

/**
 * usePolicy hook allows components to conditionally render UI based on the backend's SecurityContext
 * Note: Actual data enforcement happens on the backend. This is just for UI presentation.
 */
export const usePolicy = () => {
  const { securityContext, permissions } = useAuth();

  const can = useCallback((action: Action | string): boolean => {
    if (!securityContext || !permissions) return false;

    // 1. Platform Staff Override (if impersonating or platform admin)
    if (securityContext.isPlatformStaff) {
      if (['PLATFORM_ADMIN', 'PLATFORM_IMPERSONATE', 'platform:manage', 'users:impersonate_tenant'].includes(action)) {
        return true;
      }
      if (securityContext.impersonating) {
        return true;
      }
    }

    // 2. Role Permissions check
    const actionMap: Record<string, string> = {
      'users:create': 'MANAGE_USERS',
      'users:impersonate_tenant': 'PLATFORM_IMPERSONATE',
      'leads:read': 'VIEW',
      'leads:create': 'EDIT',
      'leads:update': 'EDIT',
      'leads:reassign': 'REASSIGN',
      'leads:export': 'EXPORT',
      'leads:delete': 'DELETE',
      'leads:import': 'REASSIGN',
      'calls:read': 'VIEW',
      'calls:create': 'EDIT',
      'messages:create': 'EDIT',
      'compliance:update': 'MANAGE_COMPLIANCE_RULES',
      'compliance:manage': 'MANAGE_COMPLIANCE_RULES',
      'platform:manage': 'PLATFORM_ADMIN',
      'ai:use': 'EDIT',
    };

    const mappedAction = actionMap[action] || action;
    const actionsList: string[] = (permissions.actions as string[]) || (permissions as any).permissions || [];
    if (actionsList.includes('all')) return true;
    return actionsList.includes(mappedAction) || actionsList.includes(action as any);
  }, [securityContext, permissions]);

  return { can, securityContext };
};
