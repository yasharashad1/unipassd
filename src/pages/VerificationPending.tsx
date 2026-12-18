import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Card, Button, Spinner, Alert, Input, Select } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { Link } from 'react-router-dom';
import { Clock, ShieldCheck, XCircle, Upload } from 'lucide-react';

export default function VerificationPending() {
  const { profile, refreshProfile } = useAuth();
  const [rejectionReason, setRejectionReason] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [cardFile, setCardFile] = useState<File | null>(null);
  const [documentType, setDocumentType] = useState<'student_id_card' | 'cnic'>('student_id_card');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (profile?.status !== 'rejected') return;
    supabase
      .from('admin_approvals')
      .select('notes')
      .eq('profile_id', profile.id)
      .order('decided_at', { ascending: false })
      .limit(1)
      .then(({ data }) => setRejectionReason(data?.[0]?.notes ?? null));
  }, [profile?.id, profile?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-check the account status when the tab regains focus or periodically,
  // so an admin approval shows up without needing a page reload.
  useEffect(() => {
    if (!profile?.id) return;
    refreshProfile();
    const check = () => { refreshProfile(); };
    window.addEventListener('focus', check);
    const t = setInterval(check, 20000);
    return () => { window.removeEventListener('focus', check); clearInterval(t); };
  }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!profile) return <Spinner label="Loading your account…" />;

  if (profile.role === 'student' && profile.status === 'pending' && !profile.student_document_path && !profile.student_card_url && !profile.pending_student_document_path) {
    return <Card className="max-w-lg mx-auto my-10 p-6 space-y-4">
      <h1 className="font-display text-xl font-bold">Complete your registration</h1>
      <p className="text-sm text-surface-500">Your account is not yet submitted for administrative approval. Finish your application and upload your documents.</p>
      <Link to="/signup/student" className="block text-teal-600 font-semibold">Continue student registration</Link>
      <Link to="/signup/organizer" className="block text-teal-600 font-semibold">Continue organizer registration</Link>
    </Card>;
  }

  const inGrace = profile.status === 'pending' && !!profile.rejection_deadline;
  const canReapply = profile.status === 'rejected' || profile.status === 'active' || inGrace;

  function pickPhoto(f: File | null) {
    setErr(null);
    if (!f) return;
    if (!['image/jpeg', 'image/png'].includes(f.type)) { setErr('Photo must be a JPEG or PNG image.'); return; }
    if (f.size > 5 * 1024 * 1024) { setErr('Photo must be under 5 MB.'); return; }
    setPhotoFile(f);
  }

  function pickCard(f: File | null) {
    setErr(null);
    if (!f) return;
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(f.type)) { setErr('Document must be a JPEG, PNG or PDF.'); return; }
    if (f.size > 5 * 1024 * 1024) { setErr('Document must be under 5 MB.'); return; }
    setCardFile(f);
  }

  async function resubmit() {
    setErr(null);
    setMsg(null);
    if (!photoFile && !cardFile) { setErr('Upload at least one file — a new photo, a new document, or both.'); return; }
    setBusy(true);
    try {
      const uid = profile!.id;
      let avatarPath: string | null = null;
      let cardPath: string | null = null;

      if (photoFile) {
        avatarPath = `${uid}/avatar.${photoFile.type === 'image/png' ? 'png' : 'jpg'}`;
        const up = await supabase.storage.from('student-docs').upload(avatarPath, photoFile, { upsert: true, contentType: photoFile.type });
        if (up.error) throw up.error;
      }
      if (cardFile) {
        cardPath = `${uid}/student-card.${cardFile.type === 'application/pdf' ? 'pdf' : cardFile.type === 'image/png' ? 'png' : 'jpg'}`;
        const up = await supabase.storage.from('student-docs').upload(cardPath, cardFile, { upsert: true, contentType: cardFile.type });
        if (up.error) throw up.error;
      }

      const { data, error } = await supabase.rpc('submit_avatar_update', {
        p_avatar_path: avatarPath,
        p_student_document_path: cardPath,
        p_identity_document_type: cardFile ? documentType : '',
      });
      if (error || data?.error) throw new Error('Could not submit your documents. Please try again.');

      setMsg('Submitted. Your documents are now waiting for admin approval — your current photo stays visible until they are approved.');
      setPhotoFile(null);
      setCardFile(null);
      setShowForm(false);
      await refreshProfile();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not submit. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const messages: Record<string, { icon: typeof Clock; title: string; body: string; tone: string }> = {
    pending: {
      icon: Clock,
      title: profile?.rejection_deadline ? 'Documents re-upload required' : 'Verification in progress',
      body: profile?.rejection_deadline
        ? `Please upload your new document by ${new Date(profile.rejection_deadline).toLocaleString('en-PK', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. If you don't upload correct documents in time, your booked tickets will be cancelled with a full refund.`
        : 'Your documents have been submitted. A UniPass administrator will review your ID and profile photo shortly. You can browse events meanwhile, but you will need an approved account to book tickets.',
      tone: profile?.rejection_deadline ? 'text-red-500 bg-red-50 dark:bg-red-900/30' : 'text-amber-500 bg-amber-50 dark:bg-amber-900/30',
    },
    rejected: {
      icon: XCircle,
      title: 'Verification not approved',
      body: 'Your verification was not approved. Fix the issue described below and upload corrected documents — the administrator will review them again.',
      tone: 'text-red-500 bg-red-50 dark:bg-red-900/30',
    },
    suspended: {
      icon: ShieldCheck,
      title: 'Account suspended',
      body: profile.suspension_reason
        ? `Your account has been suspended: ${profile.suspension_reason}. Contact your university's UniPass office for assistance.`
        : 'Your account has been suspended. Contact your university\'s UniPass office for assistance.',
      tone: 'text-red-500 bg-red-50 dark:bg-red-900/30',
    },
    active: {
      icon: ShieldCheck,
      title: 'You\'re verified',
      body: 'Your student account is approved. You can book and manage tickets. Your newly uploaded photo / document is waiting for admin approval — your current one stays visible until then.',
      tone: 'text-emerald-500 bg-emerald-50 dark:bg-emerald-900/30',
    },
  };

  const m = messages[profile.status] ?? messages.pending;
  const Icon = m.icon;

  if (profile.status === 'active' && !showForm && !profile.pending_avatar_path && !profile.pending_student_document_path) {
    return (
      <div className="min-h-[70vh] flex items-start justify-center px-4 py-10">
        <Card className="w-full max-w-md p-8 text-center animate-fade-up">
          <div className="mx-auto mb-4 h-14 w-14 rounded-full bg-emerald-50 dark:bg-emerald-900/40 grid place-items-center text-emerald-500 text-2xl">✓</div>
          <h1 className="font-display text-xl font-bold text-navy-900 dark:text-white">You're verified!</h1>
          <p className="text-sm text-surface-500 dark:text-surface-400 mt-2">Your student account is approved. You can now book and manage tickets.</p>
          <div className="mt-6 flex gap-3">
            <Link to="/" className="flex-1"><Button variant="secondary" className="w-full">Browse events</Button></Link>
            <Button className="flex-1" onClick={() => setShowForm(true)}>Update photo / ID</Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-[70vh] flex items-start justify-center px-4 py-10">
      <Card className="w-full max-w-md p-8 animate-fade-up">
        {!showForm && (
          <>
            <div className={`mx-auto mb-4 h-14 w-14 rounded-full grid place-items-center ${m.tone}`}>
              <Icon size={26} />
            </div>
            <h1 className="font-display text-xl font-bold text-navy-900 dark:text-white text-center">{m.title}</h1>
            <p className="text-sm text-surface-500 dark:text-surface-400 mt-2 text-center">{m.body}</p>
            {profile.status === 'rejected' && rejectionReason && (
              <div className="mt-4">
                <Alert kind="error"><span className="font-semibold">Reason: </span>{rejectionReason}</Alert>
              </div>
            )}
            {profile.pending_avatar_path && (
              <div className="mt-4">
                <Alert kind="info">New documents uploaded — waiting for admin approval. Your current photo stays visible until they are approved.</Alert>
              </div>
            )}
            {msg && <div className="mt-4"><Alert kind="success">{msg}</Alert></div>}
            <div className="mt-6 flex gap-3 justify-center">
              <Link to="/"><Button variant="secondary">Browse events</Button></Link>
              {canReapply && <Button onClick={() => setShowForm(true)}>{profile.status === 'rejected' ? 'Upload corrected documents' : 'Update photo / ID'}</Button>}
            </div>
          </>
        )}

        {showForm && (
          <div className="space-y-4">
            <h1 className="font-display text-xl font-bold text-navy-900 dark:text-white">Upload documents</h1>
            {profile.status === 'active' && <p className="text-xs text-surface-500 dark:text-surface-400">Your current photo stays in use until the administrator approves the new one.</p>}
            <div>
              <p className="block text-sm font-medium text-navy-800 dark:text-surface-100 mb-1.5">Passport-size photo <span className="text-surface-400 text-xs">(optional)</span></p>
              <button type="button" onClick={() => photoRef.current?.click()} className="w-full border-2 border-dashed border-surface-300 dark:border-navy-600 rounded-xl p-4 flex flex-col items-center gap-1.5 hover:border-teal-400 transition">
                <Upload size={20} className="text-surface-400" />
                <span className="text-xs text-surface-500 dark:text-surface-400">{photoFile ? photoFile.name : 'JPEG or PNG, white background'}</span>
              </button>
              <input ref={photoRef} type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0] ?? null)} />
            </div>
            <Select
              label="Document type"
              value={documentType}
              onChange={(v) => setDocumentType(v as 'student_id_card' | 'cnic')}
              options={[
                { value: 'student_id_card', label: 'University student ID card' },
                { value: 'cnic', label: 'CNIC' },
              ]}
            />
            <div>
              <p className="block text-sm font-medium text-navy-800 dark:text-surface-100 mb-1.5">Identity document <span className="text-surface-400 text-xs">(optional)</span></p>
              <button type="button" onClick={() => cardRef.current?.click()} className="w-full border-2 border-dashed border-surface-300 dark:border-navy-600 rounded-xl p-4 flex flex-col items-center gap-1.5 hover:border-teal-400 transition">
                <Upload size={20} className="text-surface-400" />
                <span className="text-xs text-surface-500 dark:text-surface-400">{cardFile ? cardFile.name : 'Clear photo or PDF'}</span>
              </button>
              <input ref={cardRef} type="file" accept="image/jpeg,image/png,application/pdf" className="hidden" onChange={(e) => pickCard(e.target.files?.[0] ?? null)} />
            </div>
            {err && <Alert kind="error">{err}</Alert>}
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setShowForm(false)}>Back</Button>
              <Button className="flex-1" loading={busy} disabled={busy} onClick={resubmit}>Submit for review</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
