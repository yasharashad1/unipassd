import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Button, Input, Alert, Card, Select } from '@/components/ui';
import { Eye, EyeOff, Upload, FileText, X, Building2, Globe } from 'lucide-react';
import { EmailSignupCode, requestSignupCode, requireVerifiedSignup, signupError } from '@/components/EmailSignupCode';
import type { University } from '@/lib/types';

type OrganizerType = 'university_society' | 'external_company';

export default function OrganizerSignup() {
  const { user, profile, sessionReady, refreshProfile } = useAuth();
  const [step, setStep] = useState(1);
  const [societyName, setSocietyName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [universityId, setUniversityId] = useState('');
  const [organizerType, setOrganizerType] = useState<OrganizerType>('university_society');
  const [idFile, setIdFile] = useState<File | null>(null);
  const [universities, setUniversities] = useState<University[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    supabase.from('universities').select('*').eq('is_active', true).then(({ data }) => setUniversities((data as University[]) ?? []));
  }, []);

  useEffect(() => { if (user?.email) setEmail(user.email); }, [user?.email]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!universityId) { setErr('Select your university.'); return; }
    if (step === 1 && !user && password.length < 8) { setErr('Password must be at least 8 characters.'); return; }
    if (step === 3 && !idFile) {
      setErr(organizerType === 'university_society'
        ? 'Attach your university ID card as proof of identity.'
        : 'Attach a CNIC as proof of identity.');
      return;
    }
    const domain = email.split('@')[1]?.toLowerCase() ?? '';
    const uni = universities.find((u) => u.id === universityId);
    if (organizerType === 'university_society' && uni && uni.email_domains.length > 0 && domain && !uni.email_domains.includes(domain)) {
      const other = universities.find((u) => u.email_domains.includes(domain));
      setErr(other
        ? `That email belongs to ${other.name}. Please use your ${uni.name} email (${uni.email_domains.map((d) => '@' + d).join(' or ')}).`
        : `Email must end with an approved domain for ${uni.name}: ${uni.email_domains.map((d) => '@' + d).join(', ')}`);
      return;
    }
    setBusy(true);
    try {
      if (step === 1) {
        const verified = await requestSignupCode(email, password, contactPerson);
        setPassword('');
        setStep(verified ? 3 : 2);
        return;
      }
      if (step !== 3 || !idFile) return;
      const uid = await requireVerifiedSignup(email);
      if (!['image/jpeg', 'image/png', 'application/pdf'].includes(idFile.type) || idFile.size > 5 * 1024 * 1024) throw new Error('Choose a JPEG, PNG or PDF under 5 MB.');
      const ext = idFile.type === 'application/pdf' ? 'pdf' : idFile.type === 'image/png' ? 'png' : 'jpg';
      const idPath = `${uid}/organizer-id.${ext}`;
      const up = await supabase.storage.from('student-docs').upload(idPath, idFile, { upsert: true, contentType: idFile.type });
      if (up.error) throw up.error;

      const rpc = await supabase.rpc('register_organizer', {
        p_society_name: societyName.trim(),
        p_contact_person: contactPerson.trim(),
        p_university_id: universityId,
        p_organizer_type: organizerType,
        p_identity_document_path: idPath,
      });
      if (rpc.error) throw rpc.error;
      if (rpc.data?.error) throw new Error(rpc.data.error);
      setDone(true);
      await refreshProfile();
    } catch (e2) {
      setErr(signupError(e2, 'Registration failed. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  if (!sessionReady) return <p className="p-8 text-center">Checking your account…</p>;
  if (done) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4">
        <Card className="w-full max-w-md p-8 text-center animate-fade-up">
          <div className="mx-auto mb-4 h-14 w-14 rounded-full bg-teal-50 dark:bg-teal-900/40 grid place-items-center text-teal-600 dark:text-teal-300 text-2xl">✓</div>
          <h1 className="font-display text-xl font-bold text-navy-900 dark:text-white">Application submitted</h1>
          <p className="text-sm text-surface-500 dark:text-surface-400 mt-2">
            Your application for "{societyName}" is now pending approval from the UniPass administrator, along with your attached proof of identity. You'll be able to sign in and create events once approved.
          </p>
          <Link to="/"><Button className="mt-6 w-full">Back to events</Button></Link>
        </Card>
      </div>
    );
  }

  if (user && profile && (profile.role !== 'student' || profile.status !== 'pending' || profile.student_document_path || profile.student_card_url || profile.identity_document_path)) return <Card className="max-w-lg mx-auto my-10 p-6"><p>This account already has an application or a different role.</p><Link to="/" className="text-teal-600">Back to events</Link></Card>;

  return (
    <div className="min-h-[80vh] flex items-start justify-center px-4 py-10">
      <Card className="w-full max-w-lg p-7 animate-fade-up">
        <h1 className="font-display text-2xl font-bold text-navy-900 dark:text-white">Organizer registration</h1>
        <p className="text-sm text-surface-500 dark:text-surface-400 mt-1 mb-6">Step {step} of 3 — {step === 1 ? 'organization details' : step === 2 ? 'verify your email' : 'identity document'}</p>

        {err && <div className="mb-4"><Alert kind="error">{err}</Alert></div>}

        {step === 2 ? <EmailSignupCode email={email} onVerified={() => { setErr(null); setStep(3); }} onBack={() => { setErr(null); setStep(1); }} /> : (
        <form onSubmit={submit} className="space-y-4">
          {step === 1 ? <>
          <div>
            <span className="text-sm font-medium text-navy-800 dark:text-surface-100 block mb-1.5">Organization type</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOrganizerType('university_society')}
                className={`rounded-xl border-2 p-3 text-left transition ${organizerType === 'university_society' ? 'border-teal-500 bg-teal-50 dark:bg-teal-900/30' : 'border-surface-200 dark:border-navy-600 hover:border-teal-300'}`}
              >
                <Building2 size={16} className="text-teal-600 dark:text-teal-300" />
                <p className="text-sm font-bold text-navy-900 dark:text-white mt-1.5">University society</p>
                <p className="text-[11px] text-surface-500 dark:text-surface-400 mt-0.5">Campus club or society — ID card required</p>
              </button>
              <button
                type="button"
                onClick={() => setOrganizerType('external_company')}
                className={`rounded-xl border-2 p-3 text-left transition ${organizerType === 'external_company' ? 'border-teal-500 bg-teal-50 dark:bg-teal-900/30' : 'border-surface-200 dark:border-navy-600 hover:border-teal-300'}`}
              >
                <Globe size={16} className="text-teal-600 dark:text-teal-300" />
                <p className="text-sm font-bold text-navy-900 dark:text-white mt-1.5">External company</p>
                <p className="text-[11px] text-surface-500 dark:text-surface-400 mt-0.5">Outside event company — CNIC required</p>
              </button>
            </div>
          </div>

          <Input label={organizerType === 'university_society' ? 'Society name' : 'Company name'} value={societyName} onChange={setSocietyName} required placeholder={organizerType === 'university_society' ? 'e.g. SZABIST Media Society' : 'e.g. Karachi Live Events'} />
          <Input label="Contact person" value={contactPerson} onChange={setContactPerson} required placeholder="Full name" />
          <Select
            label="University"
            value={universityId}
            onChange={setUniversityId}
            required
            hint={organizerType === 'external_company' ? 'The university where your events will be hosted' : undefined}
            options={[{ value: '', label: 'Select university' }, ...universities.map((u) => ({ value: u.id, label: u.name }))]}
          />
          <Input label="Email" type="email" value={email} onChange={setEmail} disabled={!!user} required placeholder="society@university.edu.pk" />
          {!user && <div className="relative">
            <Input label="Password" type={showPassword ? 'text' : 'password'} value={password} onChange={setPassword} required placeholder="At least 8 characters" />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 bottom-2.5 p-1 text-surface-400 hover:text-navy-700 dark:hover:text-white transition"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>}
          </> : <>
          <Alert kind="success">Email verified. Submit your proof of identity for admin approval.</Alert>
          <div>
            <span className="text-sm font-medium text-navy-800 dark:text-surface-100 block mb-1.5">
              Proof of identity <span className="text-red-500">*</span>
            </span>
            <p className="text-xs text-surface-500 dark:text-surface-400 mb-2">
              {organizerType === 'university_society'
                ? 'Upload a clear photo or PDF of your university ID card.'
                : 'Upload a clear photo or PDF of the CNIC of the contact person.'}
            </p>
            {idFile ? (
              <div className="flex items-center justify-between rounded-xl border border-teal-300 dark:border-teal-700 bg-teal-50/60 dark:bg-teal-900/20 px-3.5 py-2.5">
                <span className="flex items-center gap-2 text-sm text-navy-800 dark:text-surface-100 min-w-0">
                  <FileText size={15} className="text-teal-600 shrink-0" />
                  <span className="truncate">{idFile.name}</span>
                </span>
                <button type="button" onClick={() => setIdFile(null)} className="p-1 text-surface-400 hover:text-red-500" aria-label="Remove file">
                  <X size={15} />
                </button>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-surface-300 dark:border-navy-600 px-3.5 py-4 text-sm text-surface-500 dark:text-surface-400 hover:border-teal-400 hover:text-teal-600 dark:hover:text-teal-300 cursor-pointer transition">
                <Upload size={15} /> Choose file (photo or PDF)
                <input type="file" accept="image/jpeg,image/png,application/pdf" className="hidden" onChange={(e) => { setIdFile(e.target.files?.[0] ?? null); setErr(null); }} />
              </label>
            )}
          </div>

          </>}
          {step === 3 && <Button variant="secondary" disabled={busy} onClick={() => setStep(1)} className="w-full">Back to details</Button>}
          <Button type="submit" loading={busy} disabled={busy} className="w-full">{step === 1 ? (user ? 'Continue to documents' : 'Send verification code') : 'Submit application'}</Button>
          <p className="text-center text-sm text-surface-500 dark:text-surface-400">
            Already have an account? <Link to="/login" className="font-semibold text-teal-600 dark:text-teal-400 hover:underline">Sign in</Link>
          </p>
        </form>)}
      </Card>
    </div>
  );
}
