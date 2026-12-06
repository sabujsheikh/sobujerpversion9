import React, { useState } from 'react';
import { Plus, Phone, X, AlertCircle, CheckCircle2 } from 'lucide-react';

interface RecruitmentTabProps {
  jobs: any[];
  candidates: any[];
  departments: any[];
  canViewSalary?: boolean;
  canManageHr?: boolean;
  onCreateJob: (data: any) => Promise<void>;
  onUpdateJob?: (id: string, data: any) => Promise<void>;
  onCreateCandidate: (data: any) => Promise<void>;
  onUpdateStage: (id: string, stage: string, notes: string) => Promise<void>;
  onHireCandidate: (id: string, employeeData: any) => Promise<void>;
}

const PIPELINE_STAGES: { id: string; label: string }[] = [
  { id: 'applied', label: 'Applied' },
  { id: 'screening', label: 'Screening' },
  { id: 'interview', label: 'Interview' },
  { id: 'offer', label: 'Offer' },
  { id: 'hired', label: 'Hired' },
  { id: 'rejected', label: 'Rejected' },
];

export const RecruitmentTab: React.FC<RecruitmentTabProps> = ({
  jobs,
  candidates,
  departments,
  canViewSalary = false,
  canManageHr = false,
  onCreateJob,
  onUpdateJob,
  onCreateCandidate,
  onUpdateStage,
  onHireCandidate,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'candidates' | 'jobs'>('candidates');
  const [selectedJobFilter, setSelectedJobFilter] = useState('');
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const [showJobModal, setShowJobModal] = useState(false);
  const [jobForm, setJobForm] = useState({
    title: '',
    department_id: departments[0]?.id || '',
    department_name: departments[0]?.name || 'Showroom & Retail Sales',
    openings: 1,
    employment_type: 'Full-time',
    experience_required: '',
    salary_range: '',
  });

  const [showCandModal, setShowCandModal] = useState(false);
  const [candForm, setCandForm] = useState({
    job_requisition_id: jobs[0]?.id || '',
    name: '',
    phone: '',
    email: '',
    notes: '',
  });

  const [hiringCand, setHiringCand] = useState<any | null>(null);
  const [hireForm, setHireForm] = useState({
    base_salary: 25000,
    designation: '',
    department_id: departments[0]?.id || '',
    department_name: departments[0]?.name || 'Showroom & Retail Sales',
    joined_date: new Date().toISOString().slice(0, 10),
  });

  const handleCreateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await onCreateJob(jobForm);
      setShowJobModal(false);
      setJobForm({ ...jobForm, title: '', experience_required: '', salary_range: '' });
      setNotice({ type: 'success', text: 'Job requisition created.' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Failed to create job requisition.' });
    }
  };

  const handleCreateCand = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const selectedJob = jobs.find(j => j.id === candForm.job_requisition_id);
      await onCreateCandidate({
        ...candForm,
        job_title: selectedJob?.title || 'Applicant',
      });
      setShowCandModal(false);
      setCandForm({ ...candForm, name: '', phone: '', email: '', notes: '' });
      setNotice({ type: 'success', text: 'Candidate added to pipeline.' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Failed to add candidate.' });
    }
  };

  const handleStageChange = async (candId: string, stage: string) => {
    setNotice(null);
    try {
      await onUpdateStage(candId, stage, `Stage updated to ${stage}`);
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Stage update failed.' });
    }
  };

  const handleHireSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hiringCand) return;
    setNotice(null);
    try {
      await onHireCandidate(hiringCand.id, {
        name: hiringCand.name,
        phone: hiringCand.phone,
        email: hiringCand.email,
        base_salary: Number(hireForm.base_salary),
        designation: hireForm.designation || hiringCand.job_title || 'Sales Executive',
        department_id: hireForm.department_id,
        department_name: hireForm.department_name,
        joined_date: hireForm.joined_date,
      });
      setHiringCand(null);
      setNotice({ type: 'success', text: `${hiringCand.name} enrolled into employee directory.` });
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Hiring failed.' });
    }
  };

  const filteredCandidates = candidates.filter(
    c => !selectedJobFilter || c.job_requisition_id === selectedJobFilter
  );

  return (
    <div className="space-y-4">
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubTab('candidates')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition flex items-center gap-1.5 ${
              activeSubTab === 'candidates'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
            }`}
          >
            <span>Applicant Pipeline</span>
            <span className="font-num text-[10px] px-1.5 py-0.2 rounded bg-black/10">{candidates.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('jobs')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition flex items-center gap-1.5 ${
              activeSubTab === 'jobs'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
            }`}
          >
            <span>Requisitions</span>
            <span className="font-num text-[10px] px-1.5 py-0.2 rounded bg-black/10">{jobs.length}</span>
          </button>
        </div>

        {canManageHr && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowJobModal(true)}
              className="px-3 py-1.5 bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text)] rounded-md text-xs font-medium"
            >
              + New Requisition
            </button>
            <button
              type="button"
              onClick={() => {
                setCandForm(f => ({ ...f, job_requisition_id: f.job_requisition_id || jobs[0]?.id || '' }));
                setShowCandModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" /> Add Candidate
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div
          className={`px-3.5 py-2 rounded-md border text-xs flex items-center gap-2 ${
            notice.type === 'error'
              ? 'border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]'
              : 'border-[var(--status-green)]/30 bg-[var(--status-green)]/10 text-[var(--status-green)]'
          }`}
        >
          {notice.type === 'error' ? <AlertCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          <span>{notice.text}</span>
        </div>
      )}

      {activeSubTab === 'candidates' ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 bg-[var(--card)] p-3 rounded-lg border border-[var(--border)] text-xs">
            <span className="text-[var(--text-muted)] font-medium">Requisition:</span>
            <select
              value={selectedJobFilter}
              onChange={e => setSelectedJobFilter(e.target.value)}
              className="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            >
              <option value="">All Requisitions</option>
              {jobs.map(j => (
                <option key={j.id} value={j.id}>
                  {j.title} ({j.department_name})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {PIPELINE_STAGES.map(stage => {
              const stageCands = filteredCandidates.filter(c => c.current_stage === stage.id);
              return (
                <div
                  key={stage.id}
                  className="bg-[var(--surface)] rounded-lg border border-[var(--border)] p-3 space-y-2.5 flex flex-col"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-[var(--border)]">
                    <span className="font-semibold text-xs text-[var(--text)]">{stage.label}</span>
                    <span className="text-[10px] font-num px-1.5 py-0.2 rounded bg-[var(--surface-sunken)] text-[var(--text-secondary)] font-semibold">
                      {stageCands.length}
                    </span>
                  </div>

                  <div className="space-y-2 flex-1 overflow-y-auto max-h-[540px]">
                    {stageCands.map(cand => (
                      <div
                        key={cand.id}
                        className="bg-[var(--card)] p-2.5 rounded border border-[var(--border)] space-y-1.5 text-xs"
                      >
                        <div className="font-semibold text-[var(--text)]">{cand.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{cand.job_title}</div>
                        <div className="text-[11px] text-[var(--text-secondary)] font-num flex items-center gap-1">
                          <Phone className="w-3 h-3 text-[var(--text-muted)]" />
                          <span>{cand.phone}</span>
                        </div>

                        {canManageHr && (
                          <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between gap-1.5">
                            <select
                              value={cand.current_stage}
                              onChange={e => handleStageChange(cand.id, e.target.value)}
                              className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] flex-1"
                            >
                              {PIPELINE_STAGES.map(s => (
                                <option key={s.id} value={s.id}>
                                  {s.label}
                                </option>
                              ))}
                            </select>

                            {cand.current_stage !== 'hired' && cand.current_stage !== 'rejected' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setHiringCand(cand);
                                  setHireForm({
                                    base_salary: 25000,
                                    designation: cand.job_title || 'Sales Executive',
                                    department_id: departments[0]?.id || '',
                                    department_name: departments[0]?.name || 'Showroom & Retail Sales',
                                    joined_date: new Date().toISOString().slice(0, 10),
                                  });
                                }}
                                className="text-[10px] px-2 py-0.5 bg-[var(--status-green)] text-white rounded font-semibold"
                              >
                                Hire
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="dense-table-container">
          <div className="dense-table-scroll overflow-x-auto">
            <table className="dense-table w-full min-w-[780px]">
            <thead>
              <tr>
                <th>ID</th>
                <th>Role Title</th>
                <th>Department</th>
                <th className="text-right">Openings</th>
                <th>Experience</th>
                {canViewSalary && <th>Salary Band</th>}
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map(job => (
                <tr key={job.id}>
                  <td className="font-num text-[var(--text-muted)]">{job.id}</td>
                  <td className="font-semibold text-[var(--text)]">{job.title}</td>
                  <td className="text-[var(--text-secondary)]">{job.department_name}</td>
                  <td className="text-right font-num font-semibold text-[var(--text)]">{job.openings}</td>
                  <td className="text-[var(--text-secondary)]">{job.experience_required || '--'}</td>
                  {canViewSalary && <td className="font-num text-[var(--text-secondary)]">{job.salary_range || '--'}</td>}
                  <td>
                    {canManageHr && onUpdateJob ? (
                      <select
                        value={job.status}
                        onChange={e => onUpdateJob(job.id, { status: e.target.value })}
                        className="text-[11px] px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] uppercase font-medium"
                      >
                        <option value="open">Open</option>
                        <option value="on_hold">On Hold</option>
                        <option value="closed">Closed</option>
                      </select>
                    ) : (
                      <span className="text-[11px] uppercase font-semibold">{job.status}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* New Job Modal */}
      {showJobModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Create Job Requisition</h3>
              <button type="button" onClick={() => setShowJobModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateJob} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={jobForm.title}
                  onChange={e => setJobForm({ ...jobForm, title: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Department</label>
                  <select
                    value={jobForm.department_id}
                    onChange={e => {
                      const d = departments.find(x => x.id === e.target.value);
                      setJobForm({
                        ...jobForm,
                        department_id: e.target.value,
                        department_name: d?.name || jobForm.department_name,
                      });
                    }}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  >
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Openings</label>
                  <input
                    type="number"
                    min={1}
                    value={jobForm.openings}
                    onChange={e => setJobForm({ ...jobForm, openings: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Experience Required</label>
                <input
                  type="text"
                  value={jobForm.experience_required}
                  onChange={e => setJobForm({ ...jobForm, experience_required: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              {canViewSalary && (
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Salary Range</label>
                  <input
                    type="text"
                    placeholder="৳20,000 - ৳28,000"
                    value={jobForm.salary_range}
                    onChange={e => setJobForm({ ...jobForm, salary_range: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowJobModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Publish
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Candidate Modal */}
      {showCandModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Add Applicant</h3>
              <button type="button" onClick={() => setShowCandModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateCand} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Requisition *</label>
                <select
                  value={candForm.job_requisition_id}
                  onChange={e => setCandForm({ ...candForm, job_requisition_id: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  {jobs.map(j => (
                    <option key={j.id} value={j.id}>
                      {j.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={candForm.name}
                  onChange={e => setCandForm({ ...candForm, name: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Phone *</label>
                <input
                  type="text"
                  required
                  value={candForm.phone}
                  onChange={e => setCandForm({ ...candForm, phone: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Email</label>
                <input
                  type="email"
                  value={candForm.email}
                  onChange={e => setCandForm({ ...candForm, email: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowCandModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Add Applicant
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Hire Candidate Modal */}
      {hiringCand && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Onboard · {hiringCand.name}</h3>
              <button type="button" onClick={() => setHiringCand(null)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleHireSubmit} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Designation *</label>
                <input
                  type="text"
                  required
                  value={hireForm.designation}
                  onChange={e => setHireForm({ ...hireForm, designation: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Department</label>
                <select
                  value={hireForm.department_id}
                  onChange={e => {
                    const d = departments.find(x => x.id === e.target.value);
                    setHireForm({
                      ...hireForm,
                      department_id: e.target.value,
                      department_name: d?.name || hireForm.department_name,
                    });
                  }}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  {departments.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              {canViewSalary && (
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Base Monthly Salary (৳) *</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={hireForm.base_salary}
                    onChange={e => setHireForm({ ...hireForm, base_salary: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              )}

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Joining Date</label>
                <input
                  type="date"
                  required
                  value={hireForm.joined_date}
                  onChange={e => setHireForm({ ...hireForm, joined_date: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setHiringCand(null)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--status-green)] text-white rounded font-semibold"
                >
                  Confirm Hire
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
