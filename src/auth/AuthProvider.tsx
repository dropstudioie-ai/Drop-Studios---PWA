import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { Profile } from '../api/types';
import { previewMode, setPreviewMode, type PreviewMode } from '../lib/preview';

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  /** Full admins see money (revenue, payments, refunds); managers don't. */
  canViewFinance: boolean;
  /** Admin previewing the app as a member or a logged-out visitor. */
  preview: PreviewMode;
  setPreview: (m: PreviewMode) => void;
  /** The real role, even while previewing. */
  realAdmin: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [preview, setPreviewState] = useState<PreviewMode>(previewMode());

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setProfile(null);
      return;
    }
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    setProfile((data as Profile | null) ?? null);
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await loadProfile(data.session?.user.id);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      // Defer: Supabase recommends not awaiting other calls inside the callback.
      setTimeout(() => void loadProfile(next?.user.id), 0);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const realAdmin = profile?.role === 'admin';
  const pv: PreviewMode = realAdmin ? preview : null;
  const value = useMemo<AuthState>(() => ({
    session: pv === 'visitor' ? null : session,
    profile: pv === 'visitor' ? null : pv === 'member' && profile ? { ...profile, role: 'customer' } : profile,
    loading,
    isAdmin: !pv && profile?.role === 'admin',
    isStaff: !pv && (profile?.role === 'admin' || profile?.role === 'instructor'),
    canViewFinance: !pv && profile?.role === 'admin' && profile?.finance_access !== false,
    preview: pv,
    realAdmin,
    setPreview: (m: PreviewMode) => { setPreviewMode(m); setPreviewState(m); },
    refreshProfile: () => loadProfile(session?.user.id),
    signOut: async () => {
      setPreviewMode(null); setPreviewState(null);
      await supabase.auth.signOut();
      setProfile(null);
    },
  }), [session, profile, loading, loadProfile, pv, realAdmin]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
