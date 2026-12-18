import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { ShieldCheck, Building2, Globe, UserCheck, UserX, Plus, Eye, FileText, Camera, Search, MessageSquare, Ban, Trash2, AlertTriangle, Users } from 'lucide-react';
import { Card, Badge, Button, Spinner, EmptyState, Modal, Input, PageHeader, Alert, formatDateTime } from '@/components/ui';
import type { Profile, University, StudentReport } from '@/lib/types';
type ProfileRow = Profile & { universities?: { name: string } | null; organizer_type?: 'university_society' | 'external_company' | null };

export default function AdminPanel() {
  const { profile: me } = useAuth();
  const [tab, setTab] = useState<'approvals' | 'organizers' | 'reports' | 'universities'>('approvals');
  const [search, setSearch] = useState('');
  const [organizers, setOrganizers] = useState<Profile[]>([]);
  const [students, setStudents] = useState<Profile[]>([]);
  const [universities, setUniversities] = useState<University[]>([]);
  const [loading, setLoading] = useState(true);
  const [showUni, setShowUni] = useState(false);
  const [reviewing, setReviewing] = useState<Profile | null>(null);
  const [reviewingOrganizer, setReviewingOrganizer] = useState<Profile | null>(null);
  const [deletingOrganizer, setDeletingOrganizer] = useState<Profile | null>(null);
  const [suspending, setSuspending] = useState<Profile | null>(null);
  const [deleting, setDeleting] = useState<Profile | null>(null);
  const [reports, setReports] = useState<StudentReport[]>([]);
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    const [profs, unis] = await Promise.all([
      supabase.from('profiles').select('*, universities(name)').in('role', ['organizer', 'student']).order('created_at', { ascending: false }),
      supabase.from('universities').select('*').order('name'),
    ]);
    const list = ((profs.data as unknown as ProfileRow[]) ?? []);
    setOrganizers(list.filter((p) => p.role === 'organizer'));
    setStudents(list.filter((p) => p.role === 'student' && (p.status !== 'pending' || !!p.student_document_path || !!p.student_card_url || !!p.pending_student_document_path)));
    setUniversities((unis.data as University[]) ?? []);
    const reps = await supabase.from('student_reports').select('*, profiles(full_name), events(name)').order('created_at', { ascending: false }).limit(100);
    setReports((reps.data as unknown as StudentReport[]) ?? []);
    setLoading(false);
  }

  useEffect(() => {
    if (!me) return;
    if (me.role !== 'super_admin') { setLoading(false); return; }
    load();
  }, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function decide(p: Profile, decision: 'approved' | 'rejected') {
    setErr(null);
    const status = decision === 'approved' ? 'active' : 'rejected';
    const { data, error: e1 } = await supabase.rpc('admin_set_profile_status', { p_profile_id: p.id, p_status: status });
    if (e1) { setErr('Could not save the decision. Please try again.'); return; }
    if (data?.error) { setErr('Could not save the decision. Please try again.'); return; }
    const { error: e2 } = await supabase.from('admin_approvals').upsert({
      profile_id: p.id, decision, decided_by: me!.id, decided_at: new Date().toISOString(),
    }, { onConflict: 'profile_id' });
    if (e2) { setErr('Could not log the decision. Please try again.'); return; }
    await supabase.from('notifications').insert({
      user_id: p.id, kind: `organizer_${decision}`, channel: 'email',
      recipient: p.id, payload: { society: p.society_name },
    }).then(() => {}, () => {});
    await load();
  }

  async function setStudentStatus(p: Profile, status: 'active' | 'rejected' | 'suspended', notes?: string) {
    setErr(null);
    if (status === 'rejected' && (!notes || !notes.trim())) { setErr('A rejection reason is required.'); return; }
    const { data, error } = await supabase.rpc('admin_review_student', { p_profile_id: p.id, p_status: status, p_notes: notes?.trim() || null });
    if (error) { setErr('Could not update the account. Please try again.'); return; }
    if (data?.error) {
      const messages: Record<string, string> = {
        not_authorized: 'Only super admins can review accounts.',
        notes_required: 'A rejection reason is required.',
        not_found: 'This student account no longer exists.',
      };
      setErr(messages[data.error as string] ?? 'Could not update the account. Please try again.');
      return;
    }
    await supabase.from('notifications').insert({
      user_id: p.id, kind: `student_${status === 'active' ? 'approved' : 'rejected'}`, channel: 'email',
      recipient: p.id, payload: { reason: notes?.trim() ?? null },
    }).then(() => {}, () => {});
    await load();
  }

  if (loading) return <Spinner label="Loading admin panel…" />;
  if (me?.role !== 'super_admin') {
    return (
      <div className="max-w-lg mx-auto py-10">
        <Card className="p-8 text-center">
          <ShieldCheck size={36} className="mx-auto text-surface-400 mb-3" />
          <h1 className="font-display text-xl font-bold text-navy-900 dark:text-white">Admin access only</h1>
          <p className="text-sm text-surface-500 dark:text-surface-400 mt-2">This area is restricted to UniPass super administrators.</p>
        </Card>
      </div>
    );
  }

  const pendingOrganizers = organizers.filter((o) => o.status === 'pending');

  async function setOrganizerStatus(p: Profile, status: 'active' | 'suspended') {
    setErr(null);
    const { data, error } = await supabase.rpc('admin_set_profile_status', { p_profile_id: p.id, p_status: status });
    if (error || data?.error) { setErr('Could not update the organizer. Please try again.'); return; }
    await load();
  }

  return (
    <div className="animate-fade-up">
      <PageHeader title="Super Admin" subtitle="Approve organizers and manage universities" />

      <div className="flex gap-2 mb-5">
        <button onClick={() => setTab('approvals')} className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === 'approvals' ? 'bg-teal-500 text-white' : 'bg-white dark:bg-navy-700 text-navy-700 dark:text-white border border-surface-300 dark:border-navy-600'}`}>
          Approvals {pendingOrganizers.length > 0 && <span className="ml-1.5 rounded-full bg-accent-500 text-white text-[11px] px-1.5 py-0.5">{pendingOrganizers.length}</span>}
        </button>
        <button onClick={() => setTab('organizers')} className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === 'organizers' ? 'bg-teal-500 text-white' : 'bg-white dark:bg-navy-700 text-navy-700 dark:text-white border border-surface-300 dark:border-navy-600'}`}>
          Organizers <span className="ml-1.5 rounded-full bg-surface-200 dark:bg-navy-600 text-[11px] px-1.5 py-0.5">{organizers.length}</span>
        </button>
        <button onClick={() => setTab('reports')} className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === 'reports' ? 'bg-teal-500 text-white' : 'bg-white dark:bg-navy-700 text-navy-700 dark:text-white border border-surface-300 dark:border-navy-600'}`}>
          Reports
        </button>
        <button onClick={() => setTab('universities')} className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === 'universities' ? 'bg-teal-500 text-white' : 'bg-white dark:bg-navy-700 text-navy-700 dark:text-white border border-surface-300 dark:border-navy-600'}`}>
          Universities
        </button>
      </div>

      {err && <div className="mb-4"><Alert kind="error">{err}</Alert></div>}

      {tab === 'approvals' && (
        <div className="space-y-6">
          <Card className="p-5">
            <h3 className="font-semibold text-navy-900 dark:text-white mb-3 flex items-center gap-2"><UserCheck size={17} className="text-teal-500" />Organizer applications</h3>
            {pendingOrganizers.length === 0 ? (
              <p className="text-sm text-surface-500 dark:text-surface-400">No pending applications.</p>
            ) : (
              <ul className="space-y-3">
                {pendingOrganizers.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-100 dark:bg-navy-700 px-4 py-3">
                    <div>
                      <p className="font-semibold text-navy-900 dark:text-white">{o.society_name}</p>
                      <p className="text-xs text-surface-500 dark:text-surface-400">Contact: {o.contact_person} · {(o as ProfileRow).universities?.name ?? '—'}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button onClick={() => decide(o, 'approved')} className="!py-2 !px-3 text-xs">Approve</Button>
                      <Button variant="danger" onClick={() => decide(o, 'rejected')} className="!py-2 !px-3 text-xs">Reject</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h3 className="font-semibold text-navy-900 dark:text-white flex items-center gap-2"><UserX size={17} className="text-teal-500" />Student verifications</h3>
              <div className="relative w-full sm:w-64">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, student ID, email…"
                  className="w-full rounded-xl border border-surface-300 dark:border-navy-600 bg-white dark:bg-navy-700 pl-9 pr-3 py-2 text-sm text-navy-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-400"
                />
              </div>
            </div>
            {students.length === 0 ? (
              <p className="text-sm text-surface-500 dark:text-surface-400">No student accounts yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-surface-500 dark:text-surface-400 border-b border-surface-200 dark:border-navy-600">
                      <th className="pb-2 pr-4">Name</th><th className="pb-2 pr-4">Student ID</th><th className="pb-2 pr-4">University</th><th className="pb-2 pr-4">Gender</th><th className="pb-2 pr-4">Status</th><th className="pb-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.filter((s) => {
                      const q = search.trim().toLowerCase();
                      if (!q) return true;
                      return [s.full_name, s.student_id, (s as ProfileRow).universities?.name].some((v) => (v ?? '').toLowerCase().includes(q));
                    }).map((s) => (
                      <tr key={s.id} className="border-b border-surface-100 dark:border-navy-700 last:border-0">
                        <td className="py-2.5 pr-4 font-medium">{s.full_name}</td>
                        <td className="py-2.5 pr-4 font-mono text-xs">{s.student_id}</td>
                        <td className="py-2.5 pr-4">{(s as ProfileRow).universities?.name ?? '—'}</td>
                        <td className="py-2.5 pr-4">{s.gender ? <Badge tone={s.gender === 'female' ? 'warning' : 'info'}>{s.gender === 'female' ? 'Female' : 'Male'}</Badge> : '—'}</td>
                        <td className="py-2.5 pr-4">
                          <Badge tone={s.status === 'active' ? 'success' : s.status === 'pending' ? 'warning' : 'error'}>{s.status}</Badge>
                        </td>
                        <td className="py-2.5">
                          <div className="flex gap-1.5">
                            <Button variant="secondary" className="!py-1.5 !px-2.5 text-xs" onClick={() => setReviewing(s)}><Eye size={13} /> Review</Button>
                            {s.status === 'active' && (
                              <>
                                <Button variant="secondary" className="!py-1.5 !px-2.5 text-xs text-amber-600" onClick={() => setSuspending(s)}><Ban size={13} /> Suspend</Button>
                                <Button variant="danger" className="!py-1.5 !px-2.5 text-xs" onClick={() => setDeleting(s)}><Trash2 size={13} /> Delete</Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'organizers' && (
        <Card className="p-5">
          <h3 className="font-semibold text-navy-900 dark:text-white mb-3 flex items-center gap-2"><Users size={17} className="text-teal-500" />All organizers ({organizers.length})</h3>
          {organizers.length === 0 ? (
            <p className="text-sm text-surface-500 dark:text-surface-400">No organizers registered yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-surface-500 dark:text-surface-400 border-b border-surface-200 dark:border-navy-600">
                    <th className="pb-2 pr-4">Organization</th><th className="pb-2 pr-4">Contact</th><th className="pb-2 pr-4">University</th><th className="pb-2 pr-4">Type</th><th className="pb-2 pr-4">Status</th><th className="pb-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {organizers.map((o) => (
                    <tr key={o.id} className="border-b border-surface-100 dark:border-navy-700 last:border-0">
                      <td className="py-2.5 pr-4 font-medium">{o.society_name}</td>
                      <td className="py-2.5 pr-4">{o.contact_person ?? '—'}</td>
                      <td className="py-2.5 pr-4">{(o as ProfileRow).universities?.name ?? '—'}</td>
                      <td className="py-2.5 pr-4">
                        {o.organizer_type
                          ? <Badge tone={o.organizer_type === 'university_society' ? 'info' : 'warning'}>{o.organizer_type === 'university_society' ? 'University society' : 'External company'}</Badge>
                          : <span className="text-surface-400">—</span>}
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge tone={o.status === 'active' ? 'success' : o.status === 'pending' ? 'warning' : 'error'}>{o.status}</Badge>
                      </td>
                      <td className="py-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          <Button variant="secondary" className="!py-1.5 !px-2.5 text-xs" onClick={() => setReviewingOrganizer(o)}><Eye size={13} /> Review</Button>
                          {o.status === 'active' && (
                            <>
                              <Button variant="secondary" className="!py-1.5 !px-2.5 text-xs text-amber-600" onClick={() => setOrganizerStatus(o, 'suspended')}><Ban size={13} /> Suspend</Button>
                              <Button variant="danger" className="!py-1.5 !px-2.5 text-xs" onClick={() => setDeletingOrganizer(o)}><Trash2 size={13} /> Delete</Button>
                            </>
                          )}
                          {o.status === 'suspended' && (
                            <Button variant="secondary" className="!py-1.5 !px-2.5 text-xs text-emerald-600" onClick={() => setOrganizerStatus(o, 'active')}>Reinstate</Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'universities' && (
        <div>
          <div className="flex justify-end mb-3">
            <Button onClick={() => setShowUni(true)}><Plus size={15} /> Add university</Button>
          </div>
          {universities.length === 0 ? (
            <EmptyState icon={<Building2 size={40} />} title="No universities" />
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {universities.map((u) => (
                <Card key={u.id} className="p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display font-bold text-navy-900 dark:text-white">{u.name}</h3>
                      <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">{u.email_domains.map((d) => '@' + d).join(', ')}</p>
                    </div>
                    <Badge tone={u.is_active ? 'success' : 'neutral'}>{u.is_active ? 'Active' : 'Inactive'}</Badge>
                  </div>
                  {u.description && <p className="text-xs text-surface-500 dark:text-surface-400 mt-2">{u.description}</p>}
                  <button
                    onClick={async () => { await supabase.from('universities').update({ is_active: !u.is_active }).eq('id', u.id); await load(); }}
                    className="mt-3 text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                  >
                    {u.is_active ? 'Deactivate' : 'Activate'}
                  </button>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {reviewingOrganizer && (
        <OrganizerReviewModal
          organizer={reviewingOrganizer}
          onClose={() => setReviewingOrganizer(null)}
          onDecision={async (o, decision) => { setReviewingOrganizer(null); await decide(o, decision); }}
        />
      )}

      {deletingOrganizer && (
        <Modal open onClose={() => setDeletingOrganizer(null)} title="Delete organizer account">
          <div className="space-y-4">
            <Alert kind="warning">
              <span className="font-semibold">This cannot be undone.</span> {deletingOrganizer.society_name}&apos;s upcoming events will be cancelled and every ticket-holder refunded in full, then the account will be permanently removed.
            </Alert>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setDeletingOrganizer(null)}>Keep account</Button>
              <Button variant="danger" className="flex-1" onClick={async () => {
                setErr(null);
                const { data, error } = await supabase.rpc('admin_delete_organizer', { p_profile_id: deletingOrganizer.id });
                if (error || data?.error) { setErr('Could not delete the organizer. Try again.'); return; }
                setDeletingOrganizer(null); await load();
              }}><Trash2 size={15} /> Delete permanently</Button>
            </div>
          </div>
        </Modal>
      )}

      {reviewing && (
        <StudentReviewModal
          student={reviewing}
          onClose={() => setReviewing(null)}
          onDecision={setStudentStatus}
        />
      )}

      {suspending && (
        <SuspendModal
          student={suspending}
          onClose={() => setSuspending(null)}
          onDone={async () => { setSuspending(null); await load(); }}
        />
      )}

      {deleting && (
        <Modal open onClose={() => setDeleting(null)} title="Delete student account">
          <div className="space-y-4">
            <Alert kind="warning">
              <span className="font-semibold">This cannot be undone.</span> All of {deleting.full_name}&apos;s bookings will be cancelled with full refunds, and their account will be permanently removed.
            </Alert>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setDeleting(null)}>Keep account</Button>
              <Button variant="danger" className="flex-1" onClick={async () => {
                setErr(null);
                const { error } = await supabase.rpc('admin_delete_student', { p_profile_id: deleting.id });
                if (error) { setErr('Could not delete the account. Try again.'); return; }
                setDeleting(null); await load();
              }}><Trash2 size={15} /> Delete permanently</Button>
            </div>
          </div>
        </Modal>
      )}

      {tab === 'reports' && (
        <Card className="p-5">
          <h3 className="font-semibold text-navy-900 dark:text-white mb-3 flex items-center gap-2"><MessageSquare size={17} className="text-teal-500" />Student reports</h3>
          {reports.length === 0 ? (
            <p className="text-sm text-surface-500 dark:text-surface-400">No reports yet.</p>
          ) : (
            <ul className="space-y-3">
              {reports.map((r) => (
                <li key={r.id} className="rounded-xl bg-surface-100 dark:bg-navy-700 px-4 py-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge tone={r.kind === 'complaint' ? 'error' : 'info'}>{r.kind}</Badge>
                    <p className="text-xs text-surface-500 dark:text-surface-400">{r.profiles?.full_name ?? 'Student'} · {r.events?.name ?? 'Event'} · {formatDateTime(r.created_at)}</p>
                  </div>
                  <p className="text-sm text-navy-900 dark:text-white mt-1.5">{r.body}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {showUni && <AddUniversity open onClose={() => setShowUni(false)} onSaved={async () => { setShowUni(false); await load(); }} />}
    </div>
  );
}

function OrganizerReviewModal({ organizer, onClose, onDecision }: {
  organizer: Profile;
  onClose: () => void;
  onDecision: (p: Profile, decision: 'approved' | 'rejected') => void;
}) {
  const [docUrl, setDocUrl] = useState<string | null>(null);
  const isPdf = organizer.identity_document_path?.endsWith('.pdf');

  useEffect(() => {
    let active = true;
    (async () => {
      if (!organizer.identity_document_path || isPdf) return;
      const { data } = await supabase.storage.from('student-docs').createSignedUrl(organizer.identity_document_path, 300);
      if (active && data?.signedUrl) setDocUrl(data.signedUrl);
    })();
    return () => { active = false; };
  }, [organizer.identity_document_path, isPdf]);

  const docLabel = organizer.organizer_type === 'external_company' ? 'CNIC' : 'University ID card';

  return (
    <Modal open onClose={onClose} title="Review organizer">
      <div className="space-y-4">
        <div className="rounded-xl bg-surface-100 dark:bg-navy-700 p-4">
          <p className="font-semibold text-navy-900 dark:text-white">{organizer.society_name}</p>
          <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">Contact: {organizer.contact_person ?? '—'}</p>
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            <Badge tone={organizer.status === 'active' ? 'success' : organizer.status === 'pending' ? 'warning' : 'error'}>{organizer.status}</Badge>
            {organizer.organizer_type && (
              <Badge tone={organizer.organizer_type === 'university_society' ? 'info' : 'warning'}>
                {organizer.organizer_type === 'university_society' ? 'University society' : 'External company'}
              </Badge>
            )}
          </div>
        </div>

        <div>
          <p className="text-xs font-medium text-surface-500 dark:text-surface-400 mb-1.5 flex items-center gap-1"><FileText size={12} /> Proof of identity — {docLabel}</p>
          {docUrl ? (
            <img src={docUrl} alt={docLabel} className="w-full max-h-80 rounded-xl object-contain border border-surface-200 dark:border-navy-600 bg-white" />
          ) : isPdf ? (
            <a
              href="#"
              onClick={async (e) => {
                e.preventDefault();
                const { data } = await supabase.storage.from('student-docs').createSignedUrl(organizer.identity_document_path!, 300);
                if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
              }}
              className="w-full rounded-xl bg-surface-100 dark:bg-navy-700 grid place-items-center py-8 text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline"
            >
              Open PDF document
            </a>
          ) : (
            <div className="w-full rounded-xl bg-surface-100 dark:bg-navy-700 grid place-items-center py-8 text-xs text-surface-400">No identity document uploaded</div>
          )}
        </div>

        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => onDecision(organizer, 'rejected')}>Reject</Button>
          <Button className="flex-1" onClick={() => onDecision(organizer, 'approved')}>Approve</Button>
        </div>
        <p className="text-[11px] text-surface-400 text-center">Suspension and deletion are available from the Organizers tab once approved.</p>
      </div>
    </Modal>
  );
}

function StudentReviewModal({ student, onClose, onDecision }: {
  student: Profile;
  onClose: () => void;
  onDecision: (p: Profile, status: 'active' | 'rejected' | 'suspended', notes?: string) => void;
}) {
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [docUrl, setDocUrl] = useState<string | null>(null);
  const [docFailed, setDocFailed] = useState(false);
  const [reason, setReason] = useState('');
  const [hasTickets, setHasTickets] = useState<boolean | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const docIsPdf = student.student_document_path?.endsWith('.pdf');

  useEffect(() => {
    let active = true;
    (async () => {
      if (!student.id) return;
      const { count } = await supabase.from('bookings').select('id', { count: 'exact', head: true }).eq('student_id', student.id).in('status', ['confirmed', 'pending_payment']);
      if (active) setHasTickets((count ?? 0) > 0);
    })();
    return () => { active = false; };
  }, [student.id]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (student.avatar_path) {
        const { data } = await supabase.storage.from('student-docs').createSignedUrl(student.avatar_path, 300);
        if (active && data?.signedUrl) setPhotoUrl(data.signedUrl);
      }
      if (student.student_document_path && !docIsPdf) {
        const { data } = await supabase.storage.from('student-docs').createSignedUrl(student.student_document_path, 300);
        if (active && data?.signedUrl) setDocUrl(data.signedUrl);
      }
    })();
    return () => { active = false; };
  }, [student.avatar_path, student.student_document_path, docIsPdf]);

  function decide(status: 'active' | 'rejected') {
    setErr(null);
    if (status === 'rejected' && reason.trim().length < 5) {
      setErr('Write a short reason so the student knows what to fix, e.g. “ID card photo is not clear”.');
      return;
    }
    setBusy(true);
    onDecision(student, status, reason);
    setBusy(false);
    onClose();
  }

  return (
    <Modal open onClose={onClose} title="Review student verification">
      <div className="space-y-4">
        <div className="rounded-xl bg-surface-100 dark:bg-navy-700 p-4">
          <p className="font-semibold text-navy-900 dark:text-white">{student.full_name}</p>
          <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
            Student ID: <span className="font-mono">{student.student_id ?? '—'}</span>
            {student.identity_document_type && (
              <> · Document: <span className="font-semibold">{student.identity_document_type === 'cnic' ? 'CNIC' : 'Student ID card'}</span></>
            )}
          </p>
          <Badge tone={student.status === 'active' ? 'success' : student.status === 'pending' ? 'warning' : 'error'}>{student.status}</Badge>
          {student.gender && <Badge tone={student.gender === 'female' ? 'warning' : 'info'}>{student.gender === 'female' ? 'Female' : 'Male'}</Badge>}
          {student.pending_avatar_path && <Badge tone="warning">New photo awaiting approval</Badge>}
          {student.pending_student_document_path && <Badge tone="warning">New document awaiting approval</Badge>}
          {student.suspended_until && (
            <p className="text-xs text-red-500 mt-1 flex items-center gap-1"><AlertTriangle size={12} /> Suspended until {formatDateTime(student.suspended_until)}{student.suspension_reason ? ` — ${student.suspension_reason}` : ''}</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-xs font-medium text-surface-500 dark:text-surface-400 mb-1.5 flex items-center gap-1"><Camera size={12} /> Profile photo</p>
            {photoUrl ? (
              <img src={photoUrl} alt="Student profile" className="w-full aspect-square rounded-xl object-cover border border-surface-200 dark:border-navy-600" />
            ) : (
              <div className="w-full aspect-square rounded-xl bg-surface-100 dark:bg-navy-700 grid place-items-center text-xs text-surface-400">No photo uploaded</div>
            )}
          </div>
          <div>
            <p className="text-xs font-medium text-surface-500 dark:text-surface-400 mb-1.5 flex items-center gap-1"><FileText size={12} /> Identity document</p>
            {docUrl ? (
              <img src={docUrl} alt="Identity document" className="w-full aspect-square rounded-xl object-cover border border-surface-200 dark:border-navy-600" />
            ) : docIsPdf ? (
              <a
                href="#"
                onClick={async (e) => {
                  e.preventDefault();
                  const { data } = await supabase.storage.from('student-docs').createSignedUrl(student.student_document_path!, 300);
                  if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
                }}
                className="w-full aspect-square rounded-xl bg-surface-100 dark:bg-navy-700 grid place-items-center text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline"
              >
                Open PDF document
              </a>
            ) : docFailed ? (
              <div className="w-full aspect-square rounded-xl bg-surface-100 dark:bg-navy-700 grid place-items-center text-xs text-surface-400">Preview unavailable</div>
            ) : (
              <div className="w-full aspect-square rounded-xl bg-surface-100 dark:bg-navy-700 grid place-items-center text-xs text-surface-400">Loading preview…</div>
            )}
          </div>
        </div>

        <Input
          label="Rejection reason (required when rejecting)"
          value={reason}
          onChange={(v) => { setReason(v); setErr(null); }}
          placeholder="e.g. ID card photo is not clear — please re-upload"
          hint="The student sees this reason on their verification screen."
        />
        {hasTickets && reason.trim().length >= 5 && (
          <Alert kind="warning">
            This student holds booked tickets. Rejecting now gives them a <span className="font-semibold">48-hour grace period</span> (or until 72 hours before their earliest event, whichever is sooner) to upload correct documents. If they don't re-upload in time, their tickets are cancelled with a full refund. If they have no upcoming events, the rejection is immediate.
          </Alert>
        )}
        {hasTickets === false && reason.trim().length >= 5 && (
          <Alert kind="info">This student has no booked tickets, so the rejection takes effect immediately.</Alert>
        )}
        {err && <Alert kind="error">{err}</Alert>}
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => decide('rejected')} disabled={busy}>Reject with reason</Button>
          <Button className="flex-1" onClick={() => decide('active')} disabled={busy}>Approve</Button>
        </div>
      </div>
    </Modal>
  );
}

function SuspendModal({ student, onClose, onDone }: { student: Profile; onClose: () => void; onDone: () => void }) {
  const [hours, setHours] = useState('24');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function suspend() {
    setErr(null);
    const h = parseInt(hours, 10);
    if (!Number.isFinite(h) || h < 1) { setErr('Enter a duration of at least 1 hour.'); return; }
    if (!reason.trim()) { setErr('A reason is required — the student is notified of it.'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('suspend_student', { p_profile_id: student.id, p_hours: h, p_reason: reason.trim() });
    setBusy(false);
    if (error) { setErr('Could not suspend the account. Try again.'); return; }
    onDone();
  }

  return (
    <Modal open onClose={onClose} title={`Suspend ${student.full_name ?? 'student'}`}>
      <div className="space-y-4">
        <Input label="Duration (hours)" value={hours} onChange={setHours} required placeholder="e.g. 24" hint="The student cannot book tickets until it expires." />
        <Input label="Reason" value={reason} onChange={setReason} required placeholder="e.g. SOP violation at gate" hint="Shown to the student on their verification screen." />
        {err && <Alert kind="error">{err}</Alert>}
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
          <Button variant="danger" className="flex-1" loading={busy} disabled={busy} onClick={suspend}><Ban size={15} /> Suspend</Button>
        </div>
      </div>
    </Modal>
  );
}

function AddUniversity({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [domains, setDomains] = useState('');
  const [description, setDescription] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setErr(null);
    const list = domains.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
    if (!name.trim() || list.length === 0) { setErr('Name and at least one email domain are required.'); return; }
    setBusy(true);
    const { error } = await supabase.from('universities').insert({ name: name.trim(), email_domains: list, description: description || null });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    onSaved();
  }

  return (
    <Modal open={open} onClose={onClose} title="Add university">
      <div className="space-y-4">
        <Input label="University name" value={name} onChange={setName} required placeholder="e.g. NED University" />
        <Input label="Approved email domains" value={domains} onChange={setDomains} required placeholder="neduet.edu.pk, ned.edu.pk" hint="Comma-separated, without @" />
        <Input label="Description" value={description} onChange={setDescription} />
        {err && <Alert kind="error">{err}</Alert>}
        <Button className="w-full" loading={busy} disabled={busy} onClick={save}>Add university</Button>
      </div>
    </Modal>
  );
}
