import { useEffect, useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { supabase } from '@/lib/supabase';

export function signupError(error: unknown, fallback: string) {
  return typeof error === 'object' && error !== null && 'message' in error
    ? String(error.message) : fallback;
}

// An existing unfinished signup can resume after signing in. Do not use an ID
// returned by signUp until the email has been verified and a session exists.
export async function requireVerifiedSignup(email: string) {
  const { data, error } = await supabase.auth.getUser();
  const user = data.user;
  if (error || !user?.email_confirmed_at || user.email?.toLowerCase() !== email.trim().toLowerCase()) {
    throw new Error('Please verify your email or sign in with the verified account before continuing.');
  }
  const { data: profile, error: profileError } = await supabase.from('profiles')
    .select('role,status,student_document_path,student_card_url,identity_document_path')
    .eq('id', user.id).single();
  if (profileError) throw profileError;
  if (profile.role !== 'student' || profile.status !== 'pending' || profile.student_document_path || profile.student_card_url || profile.identity_document_path) {
    throw new Error('This account already has an application or a different role. Sign out to register a different account.');
  }
  return user.id;
}

export async function requestSignupCode(email: string, password: string, fullName: string) {
  const { data: current, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (current.session) {
    await requireVerifiedSignup(email);
    return true;
  }
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(), password, options: { data: { full_name: fullName.trim() } },
  });
  if (error) throw error;
  if (data.session) {
    await supabase.auth.signOut({ scope: 'local' });
    throw new Error('Email confirmation is not enabled. Please contact UniPass support before continuing.');
  }
  return false;
}

export function EmailSignupCode({ email, onVerified, onBack }: {
  email: string; onVerified: () => void; onBack: () => void;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [seconds, setSeconds] = useState(60);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(s => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setErr(''); setNotice(''); setBusy(true);
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: 'email' });
      if (error) throw error;
      if (!data.session) throw new Error('Verification did not create a session. Please sign in and resume.');
      await requireVerifiedSignup(email);
      onVerified();
    } catch (e) {
      setErr(signupError(e, 'Unable to verify this code. Please request another code.'));
    } finally { setBusy(false); }
  }
  async function resend() {
    setErr(''); setNotice(''); setBusy(true);
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
      if (error) throw error;
      setCode(''); setSeconds(60);
      setNotice('A new code has been requested. Check your inbox and spam folder.');
    } catch (e) { setErr(signupError(e, 'Could not resend the code.')); }
    finally { setBusy(false); }
  }
  return (
    <form className="space-y-4" onSubmit={verify}>
      <p className="text-sm text-surface-500 dark:text-surface-400">Enter the six-digit code sent to <strong className="break-all">{email}</strong>. Check your spam folder if needed.</p>
      <p className="text-xs text-surface-500">Already verified? Sign in to resume your application.</p>
      {err && <Alert kind="error">{err}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}
      <label className="block">
        <span className="block text-sm font-medium mb-1.5">Email verification code</span>
        <input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code}
          onChange={e => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
          placeholder="000000" className="w-full rounded-xl border border-surface-300 dark:border-navy-600 bg-white dark:bg-navy-700 px-3.5 py-3 text-center text-xl tracking-widest focus:outline-none focus:ring-2 focus:ring-teal-400" />
      </label>
      <Button type="submit" loading={busy} disabled={code.length !== 6 || busy} className="w-full">Verify email</Button>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="ghost" disabled={busy} onClick={onBack}>Change email</Button>
        <Button variant="ghost" disabled={busy || seconds > 0} onClick={resend}>{seconds > 0 ? `Resend in ${seconds}s` : 'Resend code'}</Button>
      </div>
    </form>
  );
}
