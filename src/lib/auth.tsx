import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { supabase, isSupabaseConfigured } from './supabase';
import { DEMO_ACCOUNTS } from './demoData';
import type { Profile, Role } from './types';

const LS_SESSION = 'rl_demo_session';

interface AuthState {
  profile: Profile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signUp: (
    name: string,
    email: string,
    password: string,
    role: Role,
    district: string,
  ) => Promise<SignUpResult>;
  signOut: () => Promise<void>;
}

// Signup can end two ways: signed in right away, or waiting on the
// email confirmation link (no session yet). The caller needs to tell
// those apart, so signUp returns both.
export interface SignUpResult {
  error: string | null;
  needsEmailConfirmation: boolean;
}

const AuthContext = createContext<AuthState | null>(null);

async function fetchProfile(userId: string): Promise<Profile | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();
  if (error) return null;
  return data as Profile;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  // Sync session with Supabase Auth (live mode) or the demo session (demo mode).
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      try {
        const raw = localStorage.getItem(LS_SESSION);
        if (raw) setProfile(JSON.parse(raw) as Profile);
      } catch {
        // no demo session stored
      }
      setLoading(false);
      return;
    }
    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      if (data.session?.user) {
        setProfile(await fetchProfile(data.session.user.id));
      }
      setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!mounted) return;
      if (session?.user) {
        setProfile(await fetchProfile(session.user.id));
      } else {
        setProfile(null);
      }
    });
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string): Promise<string | null> => {
    if (!isSupabaseConfigured || !supabase) {
      const account = DEMO_ACCOUNTS.find(
        (a) => a.email === email && a.password === password,
      );
      if (!account) return 'Wrong email or password. Use a demo account from the list below.';
      localStorage.setItem(LS_SESSION, JSON.stringify(account.profile));
      setProfile(account.profile);
      return null;
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return error.message;
    if (data.user) {
      const p = await fetchProfile(data.user.id);
      if (!p) return 'Account found but no profile row. Ask the admin to create your profile.';
      setProfile(p);
    }
    return null;
  };

  const signUp = async (
    name: string,
    email: string,
    password: string,
    role: Role,
    district: string,
  ): Promise<SignUpResult> => {
    if (!isSupabaseConfigured || !supabase) {
      const p: Profile = {
        id: `demo-${Date.now()}`,
        email,
        name,
        role,
        org_name: role === 'ngo' ? name : null,
        phone: null,
        district,
      };
      localStorage.setItem(LS_SESSION, JSON.stringify(p));
      setProfile(p);
      return { error: null, needsEmailConfirmation: false };
    }
    // The profile fields travel as user metadata: the on_auth_user_created
    // trigger reads them to build the profile row. That matters because
    // with email confirmation on, signup returns no session, so the app
    // cannot insert the profile itself (anon has no privileges on profiles).
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          name,
          role,
          district,
          org_name: role === 'ngo' ? name : null,
        },
      },
    });
    if (error) return { error: error.message, needsEmailConfirmation: false };
    if (!data.session) {
      // Email confirmation is on: no session yet, so a profile insert
      // here would run as anon and fail. The trigger already created the
      // row — the user just has to confirm by email, then log in.
      return { error: null, needsEmailConfirmation: true };
    }
    if (data.user) {
      // Idempotent: the trigger may already have created this row.
      // ignoreDuplicates makes the insert a no-op in that case instead
      // of failing on the duplicate key.
      const { error: perr } = await supabase.from('profiles').upsert(
        {
          id: data.user.id,
          email,
          name,
          role,
          org_name: role === 'ngo' ? name : null,
          district,
        },
        { onConflict: 'id', ignoreDuplicates: true },
      );
      if (perr) return { error: perr.message, needsEmailConfirmation: false };
      setProfile({ id: data.user.id, email, name, role, org_name: role === 'ngo' ? name : null, phone: null, district });
    }
    return { error: null, needsEmailConfirmation: false };
  };

  const signOut = async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
    } else {
      localStorage.removeItem(LS_SESSION);
    }
    setProfile(null);
  };

  return (
    <AuthContext.Provider value={{ profile, loading, signIn, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
