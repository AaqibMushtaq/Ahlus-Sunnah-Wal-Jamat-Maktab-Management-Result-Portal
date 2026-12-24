import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Award, Loader2, Lock, LogOut, ShieldAlert } from 'lucide-react';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase';
import { verifyAuthorizedStaffProfile, type StaffProfile } from '@/lib/supabaseService';

interface AuthGateProps {
  children: React.ReactNode;
}

/**
 * Guards all portal routes with Supabase Auth AND active profile authorization
 * whenever Supabase environment variables are configured.
 * A signed-in user WITHOUT an active authorized row in `public.profiles` is BLOCKED.
 * When env vars are absent (local demo mode), children render directly.
 */
export const AuthGate: React.FC<AuthGateProps> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const checkProfile = async (nextSession: Session | null) => {
    if (!nextSession?.user?.id) {
      setProfile(null);
      setAuthError(null);
      return;
    }
    const client = getSupabaseClient();
    if (!client) return;
    const result = await verifyAuthorizedStaffProfile(client, nextSession.user.id);
    if (!result.authorized || !result.profile) {
      setProfile(null);
      setAuthError(result.error || 'Your account is not authorized to access this Maktab portal.');
    } else {
      setProfile(result.profile);
      setAuthError(null);
    }
  };

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      setLoading(false);
      return;
    }

    let active = true;
    client.auth.getSession().then(async ({ data, error: sessionErr }) => {
      if (!active) return;
      if (sessionErr) setError(sessionErr.message);
      setSession(data.session ?? null);
      await checkProfile(data.session ?? null);
      if (active) setLoading(false);
    });

    const { data: listener } = client.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      await checkProfile(nextSession);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const handleSignOut = async () => {
    const client = getSupabaseClient();
    await client?.auth.signOut();
    setProfile(null);
    setAuthError(null);
  };

  // Local demo mode (no Supabase env vars configured)
  if (!isSupabaseConfigured) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-navy-900 text-cream-100">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-gold-400" />
          <p className="text-sm font-medium text-cream-200">Verifying session & permissions…</p>
        </div>
      </div>
    );
  }

  // Signed in, but profile is missing, inactive, or unauthorized -> BLOCK ACCESS
  if (session && !profile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-red-200 shadow-2xl overflow-hidden">
          <div className="bg-red-700 px-6 py-6 text-center text-white">
            <ShieldAlert className="h-10 w-10 mx-auto mb-2" />
            <h1 className="text-lg font-extrabold">Access Not Authorized</h1>
          </div>
          <div className="p-6 space-y-4 text-center">
            <p className="text-sm text-navy-800">
              {authError || 'Your signed-in account does not have an active authorized staff profile.'}
            </p>
            <p className="text-xs text-navy-500">
              Contact the Maktab administrator to verify your account in <code className="font-mono">public.profiles</code>.
            </p>
            <button type="button" onClick={handleSignOut} className="btn-primary w-full py-2.5">
              <LogOut className="h-4 w-4" /> Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!session) {
    const handleSignIn = async (e: React.FormEvent) => {
      e.preventDefault();
      const client = getSupabaseClient();
      if (!client) return;
      setSubmitting(true);
      setError(null);
      const { error: signInError } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      setSubmitting(false);
      if (signInError) {
        setError(signInError.message);
      }
    };

    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-cream-300 shadow-2xl overflow-hidden">
          <div className="bg-navy-900 px-6 py-7 text-center border-b-4 border-gold-500">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-navy-800 border border-gold-500/60 text-gold-400 mb-3">
              <Award className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-extrabold text-white tracking-tight">
              Ahlus Sunnah Wal Jamat
            </h1>
            <p className="mt-1 text-xs font-medium text-gold-400">
              Maktab Management & Result Portal
            </p>
          </div>

          <form onSubmit={handleSignIn} className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-navy-600 bg-cream-50 border border-cream-200 rounded-xl px-3.5 py-2.5">
              <Lock className="h-4 w-4 text-gold-600 shrink-0" />
              <span>Authorized staff sign-in required. Public registration is disabled.</span>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label className="label" htmlFor="auth-email">Email Address</label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input"
                placeholder="admin@maktab.org"
              />
            </div>

            <div>
              <label className="label" htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input"
                placeholder="••••••••"
              />
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full py-3">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              {submitting ? 'Signing in…' : 'Sign In to Portal'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      {children}
      <button
        type="button"
        onClick={handleSignOut}
        className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-1.5 rounded-xl bg-navy-800/95 px-3 py-2 text-xs font-semibold text-cream-100 border border-navy-600 shadow-lg hover:bg-navy-700 no-print"
        title={`Signed in as ${profile?.full_name || session.user.email}`}
      >
        <LogOut className="h-3.5 w-3.5 text-gold-400" />
        Sign Out
      </button>
    </div>
  );
};
