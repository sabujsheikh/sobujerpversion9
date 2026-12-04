import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { User, Capability, UserRoleTier, RoleKey, PermissionOverrideMap } from '../types';
import {
  hasEffectiveCapability,
  ROLE_LABELS,
  ROLE_KEY_TO_TIER,
  TIER_TO_ROLE_KEY,
} from '../lib/permissions';
import { apiFetch, installFetchAuthInterceptor, setSessionTokenForFetch } from '../lib/fetchAuth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { ensureFirebaseWorkspaceAndUser } from '../lib/firebaseSync';

interface LoginResult {
  success: boolean;
  error?: string;
  locked?: boolean;
  remainingMinutes?: number;
}

export interface CreateUserInput {
  name: string;
  email: string;
  phone?: string;
  password: string;
  role_key?: RoleKey;
  tier: UserRoleTier;
  role?: string;
  active?: boolean;
  permission_overrides?: PermissionOverrideMap;
}

export interface ActionResult<T = User> {
  success: boolean;
  user?: T;
  error?: string;
}

interface AuthContextType {
  currentUser: User | null;
  firebaseUser: FirebaseUser | null;
  firebaseAuthReady: boolean;
  users: User[];
  allUsers: User[];
  tier: UserRoleTier;
  isAuthenticated: boolean;
  isLoading: boolean;
  sessionToken: string | null;
  login: (identifier: string, password: string) => Promise<LoginResult>;
  loginWithGoogle: () => Promise<LoginResult>;
  logout: () => Promise<void>;
  switchUser: (userId: string) => void;
  can: (capability: Capability) => boolean;
  setRoleTier: (userId: string, tier: UserRoleTier, roleKey?: RoleKey) => Promise<ActionResult>;
  toggleCapability: (userId: string, capability: Capability) => Promise<ActionResult>;
  toggleUserActive: (userId: string, active: boolean) => Promise<ActionResult>;
  updateUserToggles: (userId: string, toggles: Record<string, boolean>) => Promise<void>;
  updateProfile: (data: { name: string; email?: string; phone: string; profile_photo_url?: string; password?: string }) => Promise<{ success: boolean; error?: string }>;
  createUser: (data: CreateUserInput) => Promise<ActionResult>;
  refreshUsers: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const TOKEN_KEY = 'mirage_session_token';
const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes idle timeout

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [users, setUsers] = useState<User[]>([]);
  const [sessionToken, setSessionToken] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(TOKEN_KEY);
      setSessionTokenForFetch(saved);
      return saved;
    } catch {
      return null;
    }
  });
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const lastActiveRef = useRef<number>(Date.now());
  const lastVerifiedTokenRef = useRef<string | null>(null);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    try {
      unsub = onAuthStateChanged(auth, (fbUser) => {
        setFirebaseUser(fbUser);
        setFirebaseAuthReady(true);
      });
    } catch {
      setFirebaseAuthReady(true);
    }
    return () => {
      if (unsub) unsub();
    };
  }, []);

  useEffect(() => {
    installFetchAuthInterceptor();
  }, []);

  useEffect(() => {
    setSessionTokenForFetch(sessionToken);
  }, [sessionToken]);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await apiFetch('/api/users', {
        headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
      });
      if (res.ok) {
        const data = await res.json();
        setUsers(data);
      }
    } catch (err) {
      console.error('Error fetching users:', err);
    }
  }, [sessionToken]);

  const verifySession = useCallback(async (token: string) => {
    try {
      const res = await apiFetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated && data.user) {
          setCurrentUser(data.user);
          return true;
        }
      }
    } catch (err) {
      console.error('Session validation error:', err);
    }
    return false;
  }, []);

  // Listen for global 401 unauthorized events from central fetch interceptor
  useEffect(() => {
    const handleUnauthorized = () => {
      lastVerifiedTokenRef.current = null;
      setSessionTokenForFetch(null);
      try {
        localStorage.removeItem(TOKEN_KEY);
      } catch {
        // ignore
      }
      setSessionToken(null);
      setCurrentUser(null);
      setUsers([]);
    };

    window.addEventListener('mirage:unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('mirage:unauthorized', handleUnauthorized);
    };
  }, []);

  // Validate session on mount
  useEffect(() => {
    let isMounted = true;
    const initAuth = async () => {
      if (sessionToken && lastVerifiedTokenRef.current === sessionToken) {
        if (isMounted) setIsLoading(false);
        return;
      }
      setIsLoading(true);
      let isValid = false;
      if (sessionToken) {
        isValid = await verifySession(sessionToken);
        if (isValid) {
          lastVerifiedTokenRef.current = sessionToken;
        }
        if (!isValid && isMounted) {
          lastVerifiedTokenRef.current = null;
          try {
            localStorage.removeItem(TOKEN_KEY);
          } catch {
            // ignore
          }
          setSessionToken(null);
          setCurrentUser(null);
          setUsers([]);
        }
      } else if (isMounted) {
        lastVerifiedTokenRef.current = null;
        setCurrentUser(null);
        setUsers([]);
      }
      if (isMounted && isValid) {
        await fetchUsers();
      }
      if (isMounted) {
        setIsLoading(false);
      }
    };

    initAuth();
    return () => {
      isMounted = false;
    };
  }, [sessionToken, verifySession, fetchUsers]);

  // Idle timeout detector (30 minutes of inactivity)
  useEffect(() => {
    if (!currentUser || !sessionToken) return;

    const resetIdleTimer = () => {
      lastActiveRef.current = Date.now();
    };

    const intervalId = setInterval(() => {
      const inactiveDuration = Date.now() - lastActiveRef.current;
      if (inactiveDuration >= IDLE_TIMEOUT_MS) {
        console.warn('Session expired due to 30 minutes of inactivity');
        logout();
      }
    }, 60 * 1000); // Check every minute

    window.addEventListener('mousemove', resetIdleTimer, { passive: true });
    window.addEventListener('keydown', resetIdleTimer, { passive: true });
    window.addEventListener('click', resetIdleTimer, { passive: true });
    window.addEventListener('touchstart', resetIdleTimer, { passive: true });

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('mousemove', resetIdleTimer);
      window.removeEventListener('keydown', resetIdleTimer);
      window.removeEventListener('click', resetIdleTimer);
      window.removeEventListener('touchstart', resetIdleTimer);
    };
  }, [currentUser, sessionToken]);

  const login = async (identifier: string, password: string): Promise<LoginResult> => {
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        return {
          success: false,
          error: data.error || 'Invalid credentials',
          locked: data.locked,
          remainingMinutes: data.remainingMinutes,
        };
      }

      lastVerifiedTokenRef.current = data.token;
      setSessionTokenForFetch(data.token);
      setSessionToken(data.token);
      setCurrentUser(data.user);
      try {
        localStorage.setItem(TOKEN_KEY, data.token);
      } catch (e) {
        console.warn('Could not persist session token to localStorage', e);
      }
      lastActiveRef.current = Date.now();
      await fetchUsers();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'Network error during login' };
    }
  };

  const loginWithGoogle = async (): Promise<LoginResult> => {
    try {
      const credential = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await credential.user.getIdToken();
      await ensureFirebaseWorkspaceAndUser(credential.user);

      const res = await apiFetch('/api/auth/firebase-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });

      const data = await res.json();
      if (!res.ok) {
        return {
          success: false,
          error: data.error || 'Google sign-in is not authorized for this workspace.',
        };
      }

      lastVerifiedTokenRef.current = data.token;
      setSessionTokenForFetch(data.token);
      setSessionToken(data.token);
      setCurrentUser(data.user);
      try {
        localStorage.setItem(TOKEN_KEY, data.token);
      } catch (e) {
        console.warn('Could not persist session token to localStorage', e);
      }
      lastActiveRef.current = Date.now();
      await fetchUsers();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Google sign-in failed' };
    }
  };

  const logout = async () => {
    if (sessionToken) {
      try {
        await apiFetch('/api/auth/logout', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${sessionToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ token: sessionToken }),
        });
      } catch (err) {
        console.error('Logout error:', err);
      }
    }
    try {
      await signOut(auth);
    } catch {
      // ignore signOut errors in test/offline environments
    }
    lastVerifiedTokenRef.current = null;
    setSessionTokenForFetch(null);
    setSessionToken(null);
    setCurrentUser(null);
    setUsers([]);
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {}
  };

  const tier: UserRoleTier = currentUser?.tier || 4;

  const can = useCallback((capability: Capability): boolean => {
    return hasEffectiveCapability(currentUser, capability);
  }, [currentUser]);

  const switchUser = (userId: string) => {
    const target = users.find(u => u.id === userId);
    if (target) {
      setCurrentUser(target);
    }
  };

  const setRoleTier = async (userId: string, newTier: UserRoleTier, roleKey?: RoleKey): Promise<ActionResult> => {
    const nextRoleKey = roleKey || TIER_TO_ROLE_KEY[newTier] || 'packing';
    const nextTier = ROLE_KEY_TO_TIER[nextRoleKey] || newTier;
    const nextRoleLabel = ROLE_LABELS[nextRoleKey];

    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}/role`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({
          role_key: nextRoleKey,
          tier: nextTier,
          role: nextRoleLabel,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: data.error || 'Failed to update user role' };
      }
      setUsers(prev => prev.map(u => (u.id === userId ? data : u)));
      if (currentUser?.id === userId) {
        setCurrentUser(data);
      }
      return { success: true, user: data };
    } catch (err: any) {
      return { success: false, error: err.message || 'Network error updating role' };
    }
  };

  const toggleCapability = async (userId: string, capability: Capability): Promise<ActionResult> => {
    const targetUser = users.find(u => u.id === userId);
    if (!targetUser) return { success: false, error: 'User not found' };

    const currentlyHas = hasEffectiveCapability(targetUser, capability);
    const nextValue = !currentlyHas;

    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}/permissions`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({
          permission_overrides: {
            [capability]: nextValue ? 'allow' : 'deny',
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: data.error || 'Failed to update user permission' };
      }
      setUsers(prev => prev.map(u => (u.id === userId ? data : u)));
      if (currentUser?.id === userId) {
        setCurrentUser(data);
      }
      return { success: true, user: data };
    } catch (err: any) {
      return { success: false, error: err.message || 'Network error updating permission' };
    }
  };

  const toggleUserActive = async (userId: string, active: boolean): Promise<ActionResult> => {
    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}/active`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ active }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: data.error || 'Failed to update account status' };
      }
      setUsers(prev => prev.map(u => (u.id === userId ? data : u)));
      return { success: true, user: data };
    } catch (err: any) {
      return { success: false, error: err.message || 'Network error updating status' };
    }
  };

  const updateUserToggles = async (userId: string, toggles: Record<string, boolean>) => {
    try {
      const res = await apiFetch(`/api/users/${userId}/toggles`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({
          toggles,
        }),
      });
      if (res.ok) {
        const updated = await res.json();
        setUsers(prev => prev.map(u => (u.id === userId ? updated : u)));
        if (currentUser?.id === userId) {
          setCurrentUser(updated);
        }
        await fetchUsers();
      }
    } catch (err) {
      console.error('Failed to update toggles:', err);
    }
  };

  const updateProfile = async (data: { name: string; email?: string; phone: string; profile_photo_url?: string; password?: string }) => {
    if (!currentUser) return { success: false, error: 'No active user found' };
    try {
      const res = await apiFetch(`/api/users/${currentUser.id}/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify(data),
      });
      if (res.ok) {
        const updatedUser = await res.json();
        setUsers(prev => prev.map(u => (u.id === currentUser.id ? updatedUser : u)));
        setCurrentUser(updatedUser);
        await fetchUsers();
        return { success: true };
      } else {
        const errData = await res.json().catch(() => ({ error: 'Failed to update profile' }));
        return { success: false, error: errData.error || 'Failed to update profile' };
      }
    } catch (err: any) {
      console.error('Failed to update profile:', err);
      return { success: false, error: err.message || 'Network error updating profile' };
    }
  };

  const createUser = async (data: CreateUserInput): Promise<ActionResult> => {
    try {
      const res = await apiFetch('/api/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify(data),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: resData.error || 'Failed to create user' };
      }
      await fetchUsers();
      return { success: true, user: resData };
    } catch (err: any) {
      console.error('Failed to create user:', err);
      return { success: false, error: err.message || 'Network error creating user' };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        firebaseUser,
        firebaseAuthReady,
        users,
        allUsers: users,
        tier,
        isAuthenticated: !!currentUser,
        isLoading,
        sessionToken,
        login,
        loginWithGoogle,
        logout,
        switchUser,
        can,
        setRoleTier,
        toggleCapability,
        toggleUserActive,
        updateUserToggles,
        updateProfile,
        createUser,
        refreshUsers: fetchUsers,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};

