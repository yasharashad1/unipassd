import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Upload, CheckCircle2, Camera, Eye, EyeOff, X, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Button, Input, Alert, Card, Select } from '@/components/ui';
import { EmailSignupCode, requestSignupCode, requireVerifiedSignup, signupError } from '@/components/EmailSignupCode';
import type { University } from '@/lib/types';

const PHOTO_GUIDE = [
  'Plain white background, facing the camera',
  'Good lighting, no sunglasses or hat',
  'Recent photo, face clearly visible',
  'JPEG or PNG, at least 300x300 pixels',
];

export default function StudentSignup() {
  const { user, profile, sessionReady, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [fullName, setFullName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [universityId, setUniversityId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [universities, setUniversities] = useState<University[]>([]);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [cardFile, setCardFile] = useState<File | null>(null);
  const [documentType, setDocumentType] = useState<'student_id_card' | 'cnic'>('student_id_card');
  const [gender, setGender] = useState<'male' | 'female' | ''>('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    supabase.from('universities').select('*').eq('is_active', true).then(({ data }) => setUniversities((data as University[]) ?? []));
  }, []);

  useEffect(() => {
    if (user?.email) setEmail(user.email);
  }, [user?.email]);

  const uni = universities.find((u) => u.id === universityId);
  const emailDomain = email.split('@')[1]?.toLowerCase() ?? '';

  const passwordRules = useMemo(() => ([
    { label: 'At least 8 characters', ok: password.length >= 8 },
    { label: 'One uppercase letter (A–Z)', ok: /[A-Z]/.test(password) },
    { label: 'One lowercase letter (a–z)', ok: /[a-z]/.test(password) },
    { label: 'One number (0–9)', ok: /[0-9]/.test(password) },
    { label: 'One special character (!@#$…)', ok: /[^A-Za-z0-9]/.test(password) },
  ]), [password]);
  const passwordValid = passwordRules.every((r) => r.ok);

  const emailMatchesUni = !!uni && uni.email_domains.includes(emailDomain);
  const emailBelongsToOtherUni = !emailMatchesUni && !!emailDomain && universities.some((u) => u.email_domains.includes(emailDomain));
  const showEmailMismatch = emailTouched && !!emailDomain && !!uni && !emailMatchesUni;

  function pickPhoto(f: File | null) {
    setErr(null);
    if (!f) return;
    if (!['image/jpeg', 'image/png'].includes(f.type)) {
      setErr('Photo must be a JPEG or PNG image.');
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      setErr('Photo must be under 5 MB.');
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(f);
    img.onload = () => {
      if (img.width < 300 || img.height < 300) {
        setErr('Image is too small. Minimum 300x300 pixels.');
        URL.revokeObjectURL(url);
        return;
      }
      setPhotoPreview(url);
      setPhotoFile(f);
    };
    img.onerror = () => {
      setErr('Could not read that image file.');
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  function pickCard(f: File | null) {
    if (!f) return;
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(f.type)) {
      setErr('Student ID must be a JPEG, PNG or PDF.');
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      setErr('Student ID file must be under 5 MB.');
      return;
    }
    setErr(null);
    setCardFile(f);
  }

  async function beginEmail(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!uni || !emailMatchesUni) { setErr('Use the approved email domain for your university.'); return; }
    if (!user && !passwordValid) { setErr('Your password does not meet all the requirements yet.'); return; }
    setBusy(true);
    try {
      const verified = await requestSignupCode(email, password, fullName);
      setPassword('');
      setStep(verified ? 3 : 2);
    } catch (e) { setErr(signupError(e, 'Unable to request a verification code.')); }
    finally { setBusy(false); }
  }

  async function submit() {
    setErr(null);
    if (!uni) { setErr('Select your university.'); return; }
    if (!emailDomain || !uni.email_domains.includes(emailDomain)) {
      const other = universities.find((u) => u.email_domains.includes(emailDomain));
      setErr(other
        ? `That email belongs to ${other.name}. Please use your ${uni.name} email (${uni.email_domains.map((d) => '@' + d).join(' or ')}).`
        : `Email must end with an approved domain for ${uni.name}: ${uni.email_domains.map((d) => '@' + d).join(', ')}`);
      setStep(1);
      return;
    }
    if (!photoFile || !cardFile) { setErr('Both a profile photo and your student ID document are required.'); return; }
    if (!gender) { setErr('Select your gender — it is verified from your documents and used for females-only events.'); return; }

    setBusy(true);
    try {
      const uid = await requireVerifiedSignup(email);

      const avatarPath = `${uid}/avatar.${photoFile.type === 'image/png' ? 'png' : 'jpg'}`;
      const cardPath = `${uid}/student-card.${cardFile.type === 'application/pdf' ? 'pdf' : cardFile.type === 'image/png' ? 'png' : 'jpg'}`;
      const up1 = await supabase.storage.from('student-docs').upload(avatarPath, photoFile, { upsert: true, contentType: photoFile.type });
      if (up1.error) throw up1.error;
      const up2 = await supabase.storage.from('student-docs').upload(cardPath, cardFile, { upsert: true, contentType: cardFile.type });
      if (up2.error) throw up2.error;

      const { data: submission, error: submissionError } = await supabase.rpc('submit_student_verification', {
        p_full_name: fullName.trim(),
        p_student_id: studentId.trim(),
        p_university_id: uni.id,
        p_avatar_path: avatarPath,
        p_student_document_path: cardPath,
        p_identity_document_type: documentType,
        p_gender: gender,
      });
      if (submissionError || submission?.error) {
        if (submission?.error === 'student_id_taken') {
          throw new Error('This registration ID is already used by another student at your university. Check your student ID or contact support.');
        }
        if (submission?.error === 'invalid_university_email') throw new Error('Your verified email does not match the selected university.');
        if (submission?.error === 'application_already_exists') throw new Error('This account already has an application.');
        throw new Error(submissionError?.message || 'We could not submit your documents. Please try again.');
      }

      await refreshProfile();
      navigate('/verification-pending');
    } catch (e2) {
      setErr(signupError(e2, 'Signup failed. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  if (!sessionReady) return <p className="p-8 text-center">Checking your account…</p>;
  if (user && profile && (profile.role !== 'student' || profile.status !== 'pending' || profile.student_document_path || profile.student_card_url || profile.identity_document_path)) return <Card className="max-w-lg mx-auto my-10 p-6"><p>This account already has an application or a different role.</p><Link to="/" className="text-teal-600">Back to events</Link></Card>;

  return (
    <div className="min-h-[80vh] flex items-start justify-center px-4 py-10">
      <Card className="w-full max-w-lg p-7 animate-fade-up">
        <h1 className="font-display text-2xl font-bold text-navy-900 dark:text-white">Student registration</h1>
        <p className="text-sm text-surface-500 dark:text-surface-400 mt-1 mb-6">
          Step {step} of 3 — {step === 1 ? 'your details' : step === 2 ? 'verify your email' : 'photos & documents'}
        </p>

        {err && <div className="mb-4"><Alert kind="error">{err}</Alert></div>}

        {step === 1 ? (
          <form onSubmit={beginEmail} className="space-y-4">
            <Input label="Full name" value={fullName} onChange={setFullName} required placeholder="Ayesha Khan" />
            <Input label="Student ID" value={studentId} onChange={setStudentId} required placeholder="e.g. 21K-1234" />
            <Select
              label="University"
              value={universityId}
              onChange={setUniversityId}
              required
              options={[{ value: '', label: 'Select your university' }, ...universities.map((u) => ({ value: u.id, label: u.name }))]}
            />
            <Select
              label="Gender"
              value={gender}
              onChange={(v) => { setGender(v as 'male' | 'female' | ''); setErr(null); }}
              required
              options={[
                { value: '', label: 'Select gender' },
                { value: 'female', label: 'Female' },
                { value: 'male', label: 'Male' },
              ]}
              hint="Shown at gate scanning; verified by the admin from your documents."
            />
            <Input
              label="University email"
              type="email"
              value={email}
              onChange={(v) => { setEmail(v); }}
              disabled={!!user}
              onBlur={() => setEmailTouched(true)}
              required
              placeholder={uni ? `you@${uni.email_domains[0]}` : 'you@university.edu.pk'}
              hint={uni ? `Must end with: ${uni.email_domains.map((d) => '@' + d).join(' or ')}` : 'Validated against your university domain'}
            />
            {showEmailMismatch && (
              <div className="-mt-2 rounded-xl border border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-900/30 px-3 py-2 text-xs text-red-700 dark:text-red-300 flex items-start gap-1.5">
                <X size={13} className="mt-0.5 shrink-0" />
                <span>
                  {emailBelongsToOtherUni
                    ? `This is a ${universities.find((u) => u.email_domains.includes(emailDomain))?.name} email. Please use your ${uni.name} email instead (${uni.email_domains.map((d) => '@' + d).join(' or ')}).`
                    : `Please use your ${uni.name} email — it must end with ${uni.email_domains.map((d) => '@' + d).join(' or ')}.`}
                </span>
              </div>
            )}
            {emailMatchesUni && (
              <div className="-mt-2 rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-900/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <Check size={13} /> {uni.name} email domain matches
              </div>
            )}
            {!user && <div>
              <div className="relative">
                <Input
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={setPassword}
                  required
                  placeholder="At least 8 characters"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 bottom-2.5 p-1 text-surface-400 hover:text-navy-700 dark:hover:text-white transition"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {password.length > 0 && (
                <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1">
                  {passwordRules.map((r) => (
                    <li key={r.label} className={`flex items-center gap-1.5 text-xs ${r.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-surface-400 dark:text-surface-500'}`}>
                      {r.ok ? <Check size={12} className="shrink-0" /> : <X size={12} className="shrink-0" />}
                      {r.label}
                    </li>
                  ))}
                </ul>
              )}
            </div>}
            <Button type="submit" className="w-full" loading={busy} disabled={busy || !emailMatchesUni || (!user && !passwordValid)}>{user ? 'Continue to documents' : 'Send verification code'}</Button>
            <p className="text-center text-sm text-surface-500 dark:text-surface-400">
              Already registered? <Link to="/login" className="font-semibold text-teal-600 dark:text-teal-400 hover:underline">Sign in</Link>
            </p>
          </form>
        ) : step === 2 ? (
          <EmailSignupCode email={email} onVerified={() => { setErr(null); setStep(3); }} onBack={() => { setErr(null); setStep(1); }} />
        ) : (
          <div className="space-y-5">
            <Alert kind="success">Email verified. Submit your documents for admin approval.</Alert>
            <div className="rounded-xl border border-surface-200 dark:border-navy-600 p-4">
              <p className="text-sm font-semibold text-navy-800 dark:text-white mb-2 flex items-center gap-2"><Camera size={16} /> Profile photo guidelines</p>
              <ul className="text-xs text-surface-500 dark:text-surface-400 space-y-1">
                {PHOTO_GUIDE.map((g) => (
                  <li key={g} className="flex items-start gap-1.5"><CheckCircle2 size={13} className="mt-0.5 text-teal-500 shrink-0" />{g}</li>
                ))}
              </ul>
            </div>

            <div>
              <p className="block text-sm font-medium text-navy-800 dark:text-surface-100 mb-1.5">Profile photo <span className="text-accent-500">*</span></p>
              <button
                type="button"
                onClick={() => photoRef.current?.click()}
                className="w-full border-2 border-dashed border-surface-300 dark:border-navy-600 rounded-xl p-5 flex flex-col items-center gap-2 hover:border-teal-400 transition"
              >
                {photoPreview ? (
                  <img src={photoPreview} alt="Profile preview" className="h-28 w-28 rounded-full object-cover ring-4 ring-teal-100" />
                ) : (
                  <Upload size={24} className="text-surface-400" />
                )}
                <span className="text-xs text-surface-500 dark:text-surface-400">{photoFile ? photoFile.name : 'Tap to upload (white background required)'}</span>
              </button>
              <input ref={photoRef} type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0] ?? null)} />
            </div>

            <div className="space-y-3">
              <Select
                label="Document type"
                value={documentType}
                onChange={(value) => setDocumentType(value as 'student_id_card' | 'cnic')}
                options={[
                  { value: 'student_id_card', label: 'University student ID card' },
                  { value: 'cnic', label: 'CNIC' },
                ]}
              />
              <p className="text-xs text-surface-500 dark:text-surface-400">Passports and unrelated documents are not accepted. Your administrator will inspect the document before approval.</p>
              <p className="block text-sm font-medium text-navy-800 dark:text-surface-100 mb-1.5">Identity document <span className="text-accent-500">*</span></p>
              <button
                type="button"
                onClick={() => cardRef.current?.click()}
                className="w-full border-2 border-dashed border-surface-300 dark:border-navy-600 rounded-xl p-5 flex flex-col items-center gap-2 hover:border-teal-400 transition"
              >
                <Upload size={24} className="text-surface-400" />
                <span className="text-xs text-surface-500 dark:text-surface-400">{cardFile ? cardFile.name : 'Tap to upload a clear photo or PDF'}</span>
              </button>
              <input ref={cardRef} type="file" accept="image/jpeg,image/png,application/pdf" className="hidden" onChange={(e) => pickCard(e.target.files?.[0] ?? null)} />
            </div>

            <div className="flex gap-3">
              <Button variant="secondary" onClick={() => setStep(1)} disabled={busy}>Back</Button>
              <Button onClick={() => submit()} loading={busy} disabled={busy} className="flex-1">Submit for verification</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
