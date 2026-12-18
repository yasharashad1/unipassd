import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import type { Profile, Role, University } from '@/lib/types';

interface AuthState {
  sessionReady: boolean;
  user: { id: string; email: string | null } | null;
  profile: Profile | null;
  university: University | null;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasRole: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthState>({
  sessionReady: false,
  user: null,
  profile: null,
  university: null,
  signOut: async () => {},
  refreshProfile: async () => {},
  hasRole: () => false,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [sessionReady, setSessionReady] = useState(false);
  const [user, setUser] = useState<AuthState['user']>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [university, setUniversity] = useState<University | null>(null);

  const loadProfile = useCallback(async (userId: string) => {
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    let profile = (data as Profile) ?? null;
    if (profile?.avatar_path && !profile.avatar_url) {
      const { data: signed } = await supabase.storage.from('student-docs').createSignedUrl(profile.avatar_path, 3600);
      if (signed?.signedUrl) profile = { ...profile, avatar_url: signed.signedUrl };
    }
    setProfile(profile);
    if (profile?.university_id) {
      const { data: uni } = await supabase.from('universities').select('*').eq('id', profile.university_id).maybeSingle();
      setUniversity((uni as University) ?? null);
    } else {
      setUniversity(null);
    }
  }, []);
  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      const u = data.session?.user ?? null;
      setUser(u ? { id: u.id, email: u.email ?? null } : null);
      if (u) await loadProfile(u.id);
      setSessionReady(true);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const u = session?.user ?? null;
      setUser(u ? { id: u.id, email: u.email ?? null } : null);
      // Do not call the Auth-backed data client synchronously in the SDK's auth callback.
      window.setTimeout(() => {
        if (!mounted) return;
        if (u) void loadProfile(u.id);
        else { setProfile(null); setUniversity(null); }
      }, 0);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
    setUniversity(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (user) await loadProfile(user.id);
  }, [user, loadProfile]);

  const hasRole = useCallback(
    (...roles: Role[]) => !!profile && roles.includes(profile.role),
    [profile]
  );

  return (
    <AuthContext.Provider value={{ sessionReady, user, profile, university, signOut, refreshProfile, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
