import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { Profile } from '../api/types';
import { previewMode, setPreviewMode, type PreviewMode } from '../lib/preview';
import { REAL_HEADER, setViewAsTarget, viewAsTarget, type ViewAsTarget } from '../lib/viewAs';
import { saveTeachView, teachViewSaved } from '../lib/teachView';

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
  /** The member being viewed as, in member preview. */
  viewAs: ViewAsTarget | null;
  /** Start viewing the app exactly as this member sees it (read-only). */
  viewAsMember: (t: ViewAsTarget) => void;
  /** Start viewing the app exactly as this instructor sees it (read-only). */
  viewAsInstructor: (t: ViewAsTarget) => void;
  /** The real role, even while previewing. */
  realAdmin: boolean;
  /** The signed-in person's own instructor profile, if they teach (also for admins). */
  myInstructorId: string | null;
  /** An admin who teaches is using the app as an instructor (fully working, admin screens hidden). */
  teachView: boolean;
  setTeachView: (on: boolean) => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [preview, setPreviewState] = useState<PreviewMode>(previewMode());
  const [teachViewOn, setTeachViewOn] = useState(teachViewSaved());
  const [myInstructorId, setMyInstructorId] = useState<string | null>(null);

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setProfile(null);
      setMyInstructorId(null);
      return;
    }
    // Always the admin's own profile, even while viewing as a member.
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).setHeader(REAL_HEADER, '1').maybeSingle();
    setProfile((data as Profile | null) ?? null);
    const ins = await supabase.from('instructors').select('id').eq('profile_id', userId).eq('is_active', true).setHeader(REAL_HEADER, '1').limit(1).maybeSingle();
    setMyInstructorId((ins.data as { id: string } | null)?.id ?? null);
  }, []);
  const [viewAs, setViewAs] = useState<ViewAsTarget | null>(viewAsTarget());
  const [memberProfile, setMemberProfile] = useState<Profile | null>(null);
  useEffect(() => {
    if (!viewAs) { setMemberProfile(null); return; }
    // Runs as the member (x-view-as), so it is their own row.
    void supabase.from('profiles').select('*').eq('id', viewAs.id).maybeSingle()
      .then(({ data }) => setMemberProfile((data as Profile | null) ?? null));
  }, [viewAs]);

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
  const tv = realAdmin && !pv && teachViewOn && Boolean(myInstructorId);
  const asMember = (pv === 'member' || pv === 'instructor') && viewAs && memberProfile ? { viewAs, memberProfile } : null;
  const asInstructor = pv === 'instructor' && Boolean(viewAs?.instructorId);
  const value = useMemo<AuthState>(() => ({
    session: pv === 'visitor' ? null
      : asMember && session ? { ...session, user: { ...session.user, id: asMember.viewAs.id, email: asMember.viewAs.email ?? undefined } }
      : session,
    profile: pv === 'visitor' ? null
      : asMember ? (pv === 'instructor' ? { ...asMember.memberProfile, role: 'instructor' } : asMember.memberProfile)
      : pv === 'member' && profile ? { ...profile, role: 'customer' }
      : tv && profile ? { ...profile, role: 'instructor' } : profile,
    loading,
    isAdmin: !pv && !tv && profile?.role === 'admin',
    isStaff: asInstructor || (!pv && (profile?.role === 'admin' || profile?.role === 'instructor')),
    canViewFinance: !pv && !tv && profile?.role === 'admin' && profile?.finance_access !== false,
    preview: pv,
    realAdmin,
    myInstructorId: asInstructor ? viewAs!.instructorId! : myInstructorId,
    teachView: tv || asInstructor,
    setTeachView: (on: boolean) => { saveTeachView(on); setTeachViewOn(on); },
    setPreview: (m: PreviewMode) => { setPreviewMode(m); setPreviewState(m); setViewAs(viewAsTarget()); },
    viewAs: pv === 'member' || pv === 'instructor' ? viewAs : null,
    viewAsMember: (t: ViewAsTarget) => { setPreviewMode('member'); setViewAsTarget(t); setPreviewState('member'); setViewAs(t); },
    viewAsInstructor: (t: ViewAsTarget) => { setPreviewMode('instructor'); setViewAsTarget(t); setPreviewState('instructor'); setViewAs(t); },
    refreshProfile: () => loadProfile(session?.user.id),
    signOut: async () => {
      setPreviewMode(null); setPreviewState(null); setViewAs(null); saveTeachView(false); setTeachViewOn(false);
      await supabase.auth.signOut();
      setProfile(null);
    },
  }), [session, profile, loading, loadProfile, pv, realAdmin, viewAs, memberProfile, tv, myInstructorId]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
