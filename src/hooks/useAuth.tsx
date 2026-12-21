import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { getAuthSession, clearAuthCache } from '#/server/auth';
import { supabase } from '#/lib/supabase';
import type { User } from '@supabase/supabase-js';

type UserRole = 'super_admin' | 'admin' | 'moderator' | 'business_owner' | 'resident' | null;

interface AuthContextType {
  user: User | null;
  role: UserRole;
  barangay: string | null;
  barangay_id: string | null;
  admin_scope: string | null;
  isLoading: boolean;
  refreshAuth: () => Promise<void>;
  setUserState: (user: User | null, role: UserRole) => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  role: null,
  barangay: null,
  barangay_id: null,
  admin_scope: null,
  isLoading: true,
  refreshAuth: async () => {},
  setUserState: () => {},
});

function removeLegacyResidentId() {
  try {
    window.localStorage.removeItem('cached_resident_id_profile');
  } catch {
    // A browser that blocks storage must still be able to use the signed-in portal.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole>(null);
  const [barangay, setBarangay] = useState<string | null>(null);
  const [barangayId, setBarangayId] = useState<string | null>(null);
  const [adminScope, setAdminScope] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const sessionRead = useRef(0);
  const sessionChanges = useRef<BroadcastChannel | null>(null);

  const setUserState = useCallback((newUser: User | null, newRole: UserRole) => {
    // A request sent under the previous session must not restore that identity.
    sessionRead.current++;
    clearAuthCache();
    removeLegacyResidentId();
    setUser(newUser);
    setRole(newRole);
    if (!newUser) {
      setBarangay(null);
      setBarangayId(null);
      setAdminScope(null);
    }
    setIsLoading(false);
  }, []);

  const readAuth = useCallback(async () => {
    const read = ++sessionRead.current;
    clearAuthCache();
    try {
      const auth = await getAuthSession();
      if (read !== sessionRead.current) return;
      setUser(auth.user ?? null);
      setRole((auth.role as UserRole) ?? null);
      setBarangay(auth.barangay ?? null);
      setBarangayId(auth.barangay_id ?? null);
      setAdminScope(auth.admin_scope ?? null);
    } catch {
      if (read !== sessionRead.current) return;
      setUser(null);
      setRole(null);
      setBarangay(null);
      setBarangayId(null);
      setAdminScope(null);
    } finally {
      if (read === sessionRead.current) setIsLoading(false);
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    // The portal changes session cookies on the server; the browser SDK does not broadcast those changes.
    setUserState(null, null);
    sessionChanges.current?.postMessage(null);
    await readAuth();
  }, [readAuth, setUserState]);

  useEffect(() => {
    removeLegacyResidentId();
    const recheckSession = () => {
      setUserState(null, null);
      void readAuth();
    };
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('brgyconnect-session-change') : null;
    sessionChanges.current = channel;
    channel?.addEventListener('message', recheckSession);
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) recheckSession();
    };
    const onFocus = () => { void readAuth(); };
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('focus', onFocus);
    void readAuth();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setUserState(null, null);
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        setUser(previous => previous?.id === session?.user.id ? previous : null);
        void readAuth();
      }
    });

    return () => {
      sessionRead.current++;
      sessionChanges.current = null;
      channel?.close();
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('focus', onFocus);
      subscription.unsubscribe();
    };
  }, [readAuth, setUserState]);

  const value = useMemo(
    () => ({
      user,
      role,
      barangay,
      barangay_id: barangayId,
      admin_scope: adminScope,
      isLoading,
      refreshAuth,
      setUserState,
    }),
    [user, role, barangay, barangayId, adminScope, isLoading, refreshAuth, setUserState]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
