import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Award, CheckCircle2, Clock, Loader2, Lock, LogOut, RefreshCw, ShieldAlert, UserPlus } from 'lucide-react';
import {
  canUseLocalDemoMode,
  clearSupabaseBrowserStorage,
  getRememberDevicePreference,
  getSupabaseClient,
  isProductionBuild,
  isSupabaseConfigured,
  PROD_UNAVAILABLE_MESSAGE,
  setRememberDevicePreference,
  supabaseConfigError,
} from '@/lib/supabase';
import { resolvePostLoginRoute } from '@/lib/routeGuards';
import {
  listActiveMaktabsForSignup,
  verifyAuthorizedStaffProfile,
  type SignupMaktabOption,
  type StaffProfile,
} from '@/lib/supabaseService';
import { UMBRELLA_NAME } from '@/lib/seedData';

export interface AuthSessionValue {
  profile: StaffProfile | null;
  email: string | null;
  signOut: () => Promise<void>;
}

const AuthSessionContext = createContext<AuthSessionValue>({
  profile: null,
  email: null,
  signOut: async () => {},
});

export function useAuthSession(): AuthSessionValue {
  return useContext(AuthSessionContext);
}

export function useAuthProfile(): StaffProfile | null {
  return useContext(AuthSessionContext).profile;
}

interface AuthGateProps {
  children: React.ReactNode;
}

/**
 * Multi-Maktab AuthGate branded Ihya-ul-Makatib Khrew.
 * Supports Sign In, Self-Signup (strictly pending approval), Pending/Suspended screens,
 * and active profile verification before mounting PortalProvider.
 */
export const AuthGate: React.FC<AuthGateProps> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [decision, setDecision] = useState<'allow' | 'pending' | 'suspended' | 'deny' | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [checkingProfile, setCheckingProfile] = useState<boolean>(false);
  const previousUserIdRef = useRef<string | null>(null);

  // Auth mode
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [maktabChoice, setMaktabChoice] = useState<'new' | 'existing'>('new');
  const [requestedMaktabName, setRequestedMaktabName] = useState('');
  const [requestedMaktabId, setRequestedMaktabId] = useState('');
  const [activeMaktabs, setActiveMaktabs] = useState<SignupMaktabOption[]>([]);
  const [signupSuccess, setSignupSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState<boolean>(() => getRememberDevicePreference());

  const resetAuthInputs = useCallback(() => {
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setFullName('');
    setRequestedMaktabName('');
    setRequestedMaktabId('');
  }, []);

  const checkProfile = useCallback(async (nextSession: Session | null, options?: { isFreshSignIn?: boolean }) => {
    if (!nextSession?.user?.id) {
      previousUserIdRef.current = null;
      setProfile(null);
      setDecision(null);
      setAuthError(null);
      return;
    }
    const client = getSupabaseClient();
    if (!client) return;
    const result = await verifyAuthorizedStaffProfile(client, nextSession.user.id);
    const nextDecision = result.decision ?? (result.authorized ? 'allow' : 'deny');

    if (nextDecision === 'allow' && typeof window !== 'undefined') {
      const targetRoute = resolvePostLoginRoute({
        role: result.profile?.role,
        status: result.profile?.status,
        isActive: result.profile?.is_active,
        currentPath: window.location.pathname,
        isFreshSignIn: options?.isFreshSignIn,
      });
      if (targetRoute !== window.location.pathname) {
        window.history.replaceState(null, '', targetRoute);
      }
    }

    previousUserIdRef.current = nextSession.user.id;
    setProfile(result.profile ?? null);
    setDecision(nextDecision);
    setAuthError(result.authorized ? null : result.error || 'Not authorized.');
  }, []);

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
      if (sessionErr) {
        clearSupabaseBrowserStorage();
        setSession(null);
        setProfile(null);
        setDecision(null);
        setError(sessionErr.message);
        if (active) setLoading(false);
        return;
      }
      setSession(data.session ?? null);
      await checkProfile(data.session ?? null, { isFreshSignIn: false });
      if (active) setLoading(false);
    });

    const { data: listener } = client.auth.onAuthStateChange(async (event, nextSession) => {
      if (!active) return;
      const nextUserId = nextSession?.user?.id ?? null;
      const isUserTransition = Boolean(nextUserId && previousUserIdRef.current !== nextUserId);

      if (!nextUserId) {
        if (event === 'SIGNED_OUT') {
          clearSupabaseBrowserStorage();
          resetAuthInputs();
        }
        setSession(null);
        setCheckingProfile(false);
        await checkProfile(null);
        return;
      }

      if (isUserTransition) {
        setCheckingProfile(true);
        setProfile(null);
        setDecision(null);
        setAuthError(null);
      }
      setSession(nextSession);
      await checkProfile(nextSession, {
        isFreshSignIn: event === 'SIGNED_IN' && isUserTransition,
      });
      if (active && isUserTransition) {
        setCheckingProfile(false);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [checkProfile, resetAuthInputs]);

  // Lazy-fetch active Maktabs ONLY if a visitor opens Sign Up (never on unauthenticated Login screen)
  useEffect(() => {
    if (!isSupabaseConfigured || mode !== 'signup' || activeMaktabs.length > 0) return;
    const client = getSupabaseClient();
    if (!client) return;
    let active = true;
    listActiveMaktabsForSignup(client).then((res) => {
      if (active && res.ok) setActiveMaktabs(res.maktabs);
    });
    return () => {
      active = false;
    };
  }, [mode, activeMaktabs.length]);

  const handleSignOut = useCallback(async () => {
    const client = getSupabaseClient();
    try {
      await client?.auth.signOut();
    } catch {
      // Clear local session artifacts even if network signOut fails
    }
    clearSupabaseBrowserStorage();
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
    previousUserIdRef.current = null;
    resetAuthInputs();
    setSession(null);
    setProfile(null);
    setDecision(null);
    setAuthError(null);
    setError(null);
    setSignupSuccess(null);
    setMode('signin');
  }, [resetAuthInputs]);

  const authSessionValue = useMemo<AuthSessionValue>(
    () => ({
      profile,
      email: session?.user?.email ?? profile?.email ?? null,
      signOut: handleSignOut,
    }),
    [profile, session?.user?.email, handleSignOut]
  );

  // Fail closed in production builds (never enter Local Demo Mode without configured auth),
  // and block silent demo fallback if partial/invalid config exists in dev.
  if (!isSupabaseConfigured && (!canUseLocalDemoMode || Boolean(supabaseConfigError))) {
    const isProdLocked = isProductionBuild;
    return (
      <div className="min-h-dvh overflow-x-hidden flex items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-cream-300 shadow-2xl overflow-hidden">
          <div className="bg-navy-900 px-6 py-6 text-center text-white border-b-4 border-gold-500">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-navy-800 border border-gold-500/60 text-gold-400 mb-2.5">
              <Lock className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-extrabold tracking-tight">{UMBRELLA_NAME}</h1>
            <p className="mt-0.5 text-xs font-medium text-gold-400">
              Multi-Maktab Management & Result Portal
            </p>
          </div>
          <div className="p-6 space-y-3 text-center">
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-xs font-semibold text-amber-950">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <span>
                {isProdLocked
                  ? PROD_UNAVAILABLE_MESSAGE
                  : supabaseConfigError || PROD_UNAVAILABLE_MESSAGE}
              </span>
            </div>
            {!isProdLocked && (
              <p className="text-xs text-navy-600 text-left">
                Check your local environment configuration and restart the dev server.
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Local Demo Mode — strictly permitted ONLY in local development when no env vars are set
  if (!isSupabaseConfigured && canUseLocalDemoMode) {
    return <>{children}</>;
  }

  if (loading || checkingProfile) {
    return (
      <div className="min-h-dvh overflow-x-hidden flex items-center justify-center bg-navy-900 text-cream-100 p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-gold-400" />
          <p className="text-sm font-medium text-cream-200">Verifying session & Maktab permissions…</p>
        </div>
      </div>
    );
  }

  // Signed in, but pending approval
  if (session && decision === 'pending') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-gold-300 shadow-2xl overflow-hidden">
          <div className="bg-navy-900 px-6 py-6 text-center text-white border-b-4 border-gold-500">
            <Clock className="h-10 w-10 mx-auto mb-2 text-gold-400" />
            <h1 className="text-lg font-extrabold">Pending Super Admin Approval</h1>
            <p className="text-xs text-gold-300 mt-1">{UMBRELLA_NAME}</p>
          </div>
          <div className="p-6 space-y-4 text-center">
            <p className="text-sm text-navy-800">
              Your account (<strong>{session.user.email}</strong>) has been submitted for approval.
              {profile?.requested_maktab_name && (
                <> Requested Maktab: <strong>{profile.requested_maktab_name}</strong>.</>
              )}
            </p>
            <p className="text-xs text-navy-500">
              Access to students, fees, exams, and photos remains locked until the Super Admin approves your profile.
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => checkProfile(session)} className="btn-secondary flex-1">
                <RefreshCw className="h-4 w-4" /> Refresh Status
              </button>
              <button type="button" onClick={handleSignOut} className="btn-primary flex-1">
                <LogOut className="h-4 w-4" /> Sign Out
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Signed in, but suspended or denied
  if (session && decision !== 'allow') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-red-200 shadow-2xl overflow-hidden">
          <div className="bg-red-700 px-6 py-6 text-center text-white">
            <ShieldAlert className="h-10 w-10 mx-auto mb-2" />
            <h1 className="text-lg font-extrabold">
              {decision === 'suspended' ? 'Account Suspended' : 'Access Not Authorized'}
            </h1>
          </div>
          <div className="p-6 space-y-4 text-center">
            <p className="text-sm text-navy-800">
              {authError || 'Your signed-in account does not have an active authorized staff profile.'}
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
      setRememberDevicePreference(keepSignedIn);
      setSubmitting(true);
      setError(null);
      const { error: signInError } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      setSubmitting(false);
      if (signInError) setError(signInError.message);
    };

    const handleSignUp = async (e: React.FormEvent) => {
      e.preventDefault();
      const client = getSupabaseClient();
      if (!client) return;
      setError(null);
      setSignupSuccess(null);

      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (maktabChoice === 'new' && !requestedMaktabName.trim()) {
        setError('Please enter the name of your Maktab.');
        return;
      }
      if (maktabChoice === 'existing' && !requestedMaktabId) {
        setError('Please select an existing Maktab.');
        return;
      }

      setSubmitting(true);
      const { error: signUpError } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: {
          // NOTE: role & status are NEVER sent or trusted from client; DB trigger forces pending maktab_admin.
          data: {
            full_name: fullName.trim(),
            requested_maktab_name: maktabChoice === 'new' ? requestedMaktabName.trim() : null,
            requested_maktab_id: maktabChoice === 'existing' ? requestedMaktabId : null,
          },
        },
      });
      setSubmitting(false);

      if (signUpError) {
        setError(signUpError.message);
        return;
      }
      setSignupSuccess(
        `Your account and Maktab request have been submitted to the ${UMBRELLA_NAME} Super Admin for approval.`
      );
      setMode('signin');
    };

    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-cream-300 shadow-2xl overflow-hidden">
          <div className="bg-navy-900 px-6 py-6 text-center border-b-4 border-gold-500">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-navy-800 border border-gold-500/60 text-gold-400 mb-2.5">
              <Award className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-extrabold text-white tracking-tight">{UMBRELLA_NAME}</h1>
            <p className="mt-0.5 text-xs font-medium text-gold-400">
              Multi-Maktab Management & Result Portal
            </p>
          </div>

          <div className="flex border-b border-cream-200 bg-cream-50">
            <button
              type="button"
              onClick={() => { setMode('signin'); setError(null); }}
              className={`flex-1 py-2.5 text-xs font-bold transition ${
                mode === 'signin' ? 'bg-white text-navy-900 border-b-2 border-gold-500' : 'text-navy-500 hover:text-navy-800'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('signup'); setError(null); setSignupSuccess(null); }}
              className={`flex-1 py-2.5 text-xs font-bold transition ${
                mode === 'signup' ? 'bg-white text-navy-900 border-b-2 border-gold-500' : 'text-navy-500 hover:text-navy-800'
              }`}
            >
              Sign Up (Request Access)
            </button>
          </div>

          <div className="p-6 space-y-4">
            {signupSuccess && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{signupSuccess}</span>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {mode === 'signin' ? (
              <form onSubmit={handleSignIn} className="space-y-4">
                <div>
                  <label className="label" htmlFor="auth-email">Email Address</label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="input"
                    placeholder="Enter your email address"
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
                <label className="inline-flex items-center gap-2 text-xs text-navy-600 cursor-pointer select-none">
                  <input
                    id="auth-remember-device"
                    type="checkbox"
                    checked={keepSignedIn}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setKeepSignedIn(next);
                      setRememberDevicePreference(next);
                    }}
                    className="h-3.5 w-3.5 rounded accent-[#0F1E36]"
                  />
                  <span>Keep me signed in on this device</span>
                </label>
                <button type="submit" disabled={submitting} className="btn-primary w-full py-3">
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                  {submitting ? 'Signing in…' : 'Sign In to Portal'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleSignUp} className="space-y-3.5">
                <div>
                  <label className="label">Full Name *</label>
                  <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="input" placeholder="Your full name" />
                </div>
                <div>
                  <label className="label">Email Address *</label>
                  <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input" placeholder="you@example.com" />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="label">Password *</label>
                    <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} className="input" placeholder="Min 8 chars" />
                  </div>
                  <div>
                    <label className="label">Confirm *</label>
                    <input type="password" required minLength={8} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="input" placeholder="Repeat" />
                  </div>
                </div>
                <div className="flex gap-2 pt-1">
                  <button type="button" onClick={() => setMaktabChoice('new')} className={`flex-1 rounded-xl border px-2 py-2 text-xs font-bold ${maktabChoice === 'new' ? 'bg-navy-800 text-gold-300 border-navy-800' : 'bg-cream-50 text-navy-600 border-cream-300'}`}>
                    Register New Maktab
                  </button>
                  <button type="button" onClick={() => setMaktabChoice('existing')} className={`flex-1 rounded-xl border px-2 py-2 text-xs font-bold ${maktabChoice === 'existing' ? 'bg-navy-800 text-gold-300 border-navy-800' : 'bg-cream-50 text-navy-600 border-cream-300'}`}>
                    Join Existing Maktab
                  </button>
                </div>
                {maktabChoice === 'new' ? (
                  <div>
                    <label className="label">Maktab Name *</label>
                    <input type="text" required value={requestedMaktabName} onChange={(e) => setRequestedMaktabName(e.target.value)} className="input" placeholder="e.g. Maktab e Noor Khrew" />
                  </div>
                ) : (
                  <div>
                    <label className="label">Select Maktab *</label>
                    <select required value={requestedMaktabId} onChange={(e) => setRequestedMaktabId(e.target.value)} className="input">
                      <option value="">— Choose an active Maktab —</option>
                      {activeMaktabs.map((m) => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                    </select>
                  </div>
                )}
                <button type="submit" disabled={submitting} className="btn-gold w-full py-2.5">
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                  {submitting ? 'Submitting…' : 'Submit Access Request'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <AuthSessionContext.Provider value={authSessionValue}>
      {children}
    </AuthSessionContext.Provider>
  );
};
