import React, { useState } from 'react';
import { Plus, Sliders, X, AlertCircle } from 'lucide-react';

interface LeaveManagementTabProps {
  leaveTypes: any[];
  leaveRequests: any[];
  employees: any[];
  canManageHr?: boolean;
  onApplyLeave: (data: any) => Promise<void>;
  onReviewLeave: (
    id: string,
    action: 'manager_approve' | 'manager_reject' | 'hr_approve' | 'hr_reject',
    notes: string
  ) => Promise<void>;
  onAdjustBalance: (data: any) => Promise<void>;
  onCreateLeaveType?: (data: any) => Promise<void>;
}

function calcDaySpan(start: string, end: string): number {
  if (!start || !end) return 1;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
  return Math.round((e - s) / 86400000) + 1;
}

export const LeaveManagementTab: React.FC<LeaveManagementTabProps> = ({
  leaveTypes,
  leaveRequests,
  employees,
  canManageHr = false,
  onApplyLeave,
  onReviewLeave,
  onAdjustBalance,
  onCreateLeaveType,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'requests' | 'balances' | 'types'>('requests');
  const [statusFilter, setStatusFilter] = useState('');
  const [empFilter, setEmpFilter] = useState('');

  const [showApplyModal, setShowApplyModal] = useState(false);
  const [applyForm, setApplyForm] = useState({
    employee_id: employees[0]?.id || '',
    leave_type_id: leaveTypes[0]?.id || 'lt_casual',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date().toISOString().slice(0, 10),
    reason: '',
  });
  const [applyError, setApplyError] = useState<string | null>(null);

  const [reviewingReq, setReviewingReq] = useState<any | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);

  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjustForm, setAdjustForm] = useState({
    employee_id: employees[0]?.id || '',
    leave_type_id: leaveTypes[0]?.id || 'lt_casual',
    adjustment_days: 1,
    reason: '',
  });
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [policyForm, setPolicyForm] = useState({
    name: '',
    code: '',
    days_allowed_per_year: 10,
    is_paid: true,
    accrual_frequency: 'yearly',
    can_carry_forward: false,
    max_carry_forward_days: 0,
  });
  const [policyError, setPolicyError] = useState<string | null>(null);

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setApplyError(null);
    if (!applyForm.reason.trim()) {
      setApplyError('Reason is required.');
      return;
    }
    if (calcDaySpan(applyForm.start_date, applyForm.end_date) <= 0) {
      setApplyError('End date cannot be earlier than start date.');
      return;
    }
    try {
      await onApplyLeave({
        employee_id: applyForm.employee_id || employees[0]?.id,
        leave_type_id: applyForm.leave_type_id || leaveTypes[0]?.id,
        start_date: applyForm.start_date,
        end_date: applyForm.end_date,
        reason: applyForm.reason.trim(),
      });
      setShowApplyModal(false);
      setApplyForm({ ...applyForm, reason: '' });
    } catch (err: any) {
      setApplyError(err.message || 'Leave application failed.');
    }
  };

  const handleReviewAction = async (
    action: 'manager_approve' | 'manager_reject' | 'hr_approve' | 'hr_reject'
  ) => {
    if (!reviewingReq) return;
    setReviewError(null);
    try {
      await onReviewLeave(reviewingReq.id, action, reviewNotes);
      setReviewingReq(null);
      setReviewNotes('');
    } catch (err: any) {
      setReviewError(err.message || 'Leave review action failed.');
    }
  };

  const handleAdjustBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdjustError(null);
    if (!adjustForm.reason.trim()) {
      setAdjustError('Audit reason is required.');
      return;
    }
    try {
      await onAdjustBalance({
        employee_id: adjustForm.employee_id || employees[0]?.id,
        leave_type_id: adjustForm.leave_type_id || leaveTypes[0]?.id,
        adjustment_days: Number(adjustForm.adjustment_days),
        reason: adjustForm.reason.trim(),
      });
      setShowAdjustModal(false);
      setAdjustForm({ ...adjustForm, reason: '' });
    } catch (err: any) {
      setAdjustError(err.message || 'Adjustment failed.');
    }
  };

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateLeaveType) return;
    setPolicyError(null);
    try {
      await onCreateLeaveType(policyForm);
      setShowPolicyModal(false);
      setPolicyForm({
        name: '',
        code: '',
        days_allowed_per_year: 10,
        is_paid: true,
        accrual_frequency: 'yearly',
        can_carry_forward: false,
        max_carry_forward_days: 0,
      });
    } catch (err: any) {
      setPolicyError(err.message || 'Failed to create leave policy.');
    }
  };

  const filteredRequests = leaveRequests.filter(req => {
    const matchesStatus = !statusFilter || req.status === statusFilter;
    const matchesEmp = !empFilter || req.employee_id === empFilter;
    return matchesStatus && matchesEmp;
  });

  const pendingCount = leaveRequests.filter(r => String(r.status || '').includes('pending')).length;
  const computedDays = calcDaySpan(applyForm.start_date, applyForm.end_date);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubTab('requests')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition flex items-center gap-1.5 ${
              activeSubTab === 'requests'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
            }`}
          >
            <span>Leave Applications</span>
            {pendingCount > 0 && (
              <span className="font-num text-[10px] px-1.5 py-0.2 rounded bg-[var(--status-amber)] text-white font-semibold">
                {pendingCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('balances')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${
              activeSubTab === 'balances'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
            }`}
          >
            Employee Quotas
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('types')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${
              activeSubTab === 'types'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
            }`}
          >
            Entitlement Policies
          </button>
        </div>

        <div className="flex items-center gap-2">
          {canManageHr && (
            <>
              {activeSubTab === 'types' && onCreateLeaveType && (
                <button
                  type="button"
                  onClick={() => {
                    setPolicyError(null);
                    setShowPolicyModal(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text)] rounded-md text-xs font-medium"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Leave Type
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setAdjustForm(f => ({
                    ...f,
                    employee_id: f.employee_id || employees[0]?.id || '',
                    leave_type_id: f.leave_type_id || leaveTypes[0]?.id || '',
                  }));
                  setAdjustError(null);
                  setShowAdjustModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text)] rounded-md text-xs font-medium"
              >
                <Sliders className="w-3.5 h-3.5" /> Adjust Quota
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setApplyForm(f => ({
                ...f,
                employee_id: f.employee_id || employees[0]?.id || '',
                leave_type_id: f.leave_type_id || leaveTypes[0]?.id || '',
              }));
              setApplyError(null);
              setShowApplyModal(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" /> Apply Leave
          </button>
        </div>
      </div>

      {activeSubTab === 'requests' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 bg-[var(--card)] p-3 rounded-lg border border-[var(--border)] text-xs">
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            >
              <option value="">All Statuses</option>
              <option value="pending_manager">Pending Manager</option>
              <option value="pending_hr">Pending HR</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="cancelled">Cancelled</option>
            </select>

            <select
              value={empFilter}
              onChange={e => setEmpFilter(e.target.value)}
              className="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            >
              <option value="">All Employees</option>
              {employees.map(e => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>

            {(statusFilter || empFilter) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('');
                  setEmpFilter('');
                }}
                className="text-xs text-[var(--accent)] hover:underline ml-auto font-medium"
              >
                Reset
              </button>
            )}
          </div>

          <div className="dense-table-container">
            <div className="dense-table-scroll overflow-x-auto">
              <table className="dense-table w-full min-w-[780px]">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Leave Type</th>
                  <th>Date Range</th>
                  <th className="text-right">Days</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRequests.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[var(--text-muted)]">
                      No leave requests match selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredRequests.map(req => (
                    <tr key={req.id}>
                      <td className="font-semibold text-[var(--text)]">{req.employee_name}</td>
                      <td className="text-[var(--text-secondary)]">{req.leave_type_name || req.leave_type_id}</td>
                      <td className="font-num text-[var(--text-secondary)]">
                        {req.start_date} – {req.end_date}
                      </td>
                      <td className="text-right font-num font-semibold text-[var(--text)]">
                        {req.total_days ?? req.days ?? 1}
                      </td>
                      <td className="text-[var(--text-secondary)] max-w-xs truncate">{req.reason}</td>
                      <td>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            req.status === 'approved'
                              ? 'bg-[var(--status-green)]/15 text-[var(--status-green)]'
                              : req.status === 'rejected' || req.status === 'cancelled'
                              ? 'bg-[var(--status-red)]/15 text-[var(--status-red)]'
                              : 'bg-[var(--status-amber)]/15 text-[var(--status-amber)]'
                          }`}
                        >
                          {String(req.status || '').replace('_', ' ')}
                        </span>
                      </td>
                      <td className="text-right">
                        {String(req.status || '').includes('pending') && canManageHr ? (
                          <button
                            type="button"
                            onClick={() => {
                              setReviewError(null);
                              setReviewingReq(req);
                            }}
                            className="px-2.5 py-1 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded text-xs font-semibold"
                          >
                            Review
                          </button>
                        ) : (
                          <span className="text-[11px] text-[var(--text-muted)] capitalize">
                            {String(req.status || '').replace('_', ' ')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'balances' && (
        <div className="dense-table-container">
          <div className="dense-table-scroll overflow-x-auto">
            <table className="dense-table w-full min-w-[780px]">
            <thead>
              <tr>
                <th>Employee</th>
                {leaveTypes.map(lt => (
                  <th key={lt.id} className="text-right">
                    {lt.name} (Rem / Max)
                  </th>
                ))}
                {canManageHr && <th className="text-right">Action</th>}
              </tr>
            </thead>
            <tbody>
              {employees.map(emp => (
                <tr key={emp.id}>
                  <td>
                    <div className="font-semibold text-[var(--text)]">{emp.name}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">{emp.designation || 'Staff'}</div>
                  </td>
                  {leaveTypes.map(lt => {
                    const remaining = emp.leave_balances?.[lt.id] ?? 0;
                    const max = lt.days_allowed_per_year ?? 0;
                    return (
                      <td key={lt.id} className="text-right font-num text-[var(--text)]">
                        <span className="font-semibold">{remaining}</span>
                        <span className="text-[var(--text-muted)]"> / {max}d</span>
                      </td>
                    );
                  })}
                  {canManageHr && (
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setAdjustForm({
                            employee_id: emp.id,
                            leave_type_id: leaveTypes[0]?.id || 'lt_casual',
                            adjustment_days: 1,
                            reason: '',
                          });
                          setAdjustError(null);
                          setShowAdjustModal(true);
                        }}
                        className="text-xs text-[var(--accent)] hover:underline font-medium"
                      >
                        Adjust
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {activeSubTab === 'types' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {leaveTypes.map(lt => (
            <div key={lt.id} className="bg-[var(--card)] p-4 rounded-lg border border-[var(--border)] space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-[var(--text)] text-xs">{lt.name}</h4>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold font-num bg-[var(--surface-sunken)] text-[var(--text-secondary)]">
                  {lt.code}
                </span>
              </div>
              <div className="text-xl font-semibold text-[var(--text)] font-num">
                {lt.days_allowed_per_year}{' '}
                <span className="text-xs text-[var(--text-muted)] font-normal">days / year</span>
              </div>
              <div className="space-y-1 text-xs text-[var(--text-secondary)] border-t border-[var(--border)] pt-2">
                <div className="flex justify-between">
                  <span>Compensation:</span>
                  <span className="font-medium text-[var(--text)]">{lt.is_paid ? 'Paid' : 'Unpaid'}</span>
                </div>
                <div className="flex justify-between">
                  <span>Accrual:</span>
                  <span className="font-medium text-[var(--text)] capitalize">{lt.accrual_frequency || 'yearly'}</span>
                </div>
                <div className="flex justify-between">
                  <span>Carry Forward:</span>
                  <span className="font-medium text-[var(--text)] font-num">
                    {lt.can_carry_forward ? `Up to ${lt.max_carry_forward_days || 0}d` : 'No'}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Apply Leave Modal */}
      {showApplyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Apply for Leave</h3>
              <button type="button" onClick={() => setShowApplyModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleApply} className="p-5 space-y-3.5 text-xs">
              {applyError && (
                <div className="p-2.5 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)] flex items-center gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{applyError}</span>
                </div>
              )}

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Employee *</label>
                <select
                  value={applyForm.employee_id}
                  onChange={e => setApplyForm({ ...applyForm, employee_id: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  {employees.map(e => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Leave Type *</label>
                <select
                  value={applyForm.leave_type_id}
                  onChange={e => setApplyForm({ ...applyForm, leave_type_id: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  {leaveTypes.map(lt => (
                    <option key={lt.id} value={lt.id}>
                      {lt.name} ({lt.days_allowed_per_year}d/yr)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Start Date *</label>
                  <input
                    type="date"
                    required
                    value={applyForm.start_date}
                    onChange={e => setApplyForm({ ...applyForm, start_date: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">End Date *</label>
                  <input
                    type="date"
                    required
                    value={applyForm.end_date}
                    onChange={e => setApplyForm({ ...applyForm, end_date: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>

              <div className="px-3 py-2 rounded bg-[var(--surface)] border border-[var(--border)] flex justify-between">
                <span className="text-[var(--text-muted)]">Calculated Duration:</span>
                <span className="font-num font-semibold text-[var(--text)]">
                  {computedDays > 0 ? `${computedDays} day(s)` : 'Invalid range'}
                </span>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Reason *</label>
                <textarea
                  required
                  rows={2}
                  value={applyForm.reason}
                  onChange={e => setApplyForm({ ...applyForm, reason: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowApplyModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Submit Application
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review Leave Modal */}
      {reviewingReq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)] p-5 space-y-3.5 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-semibold text-sm text-[var(--text)]">Review Leave Request</h3>
              <button type="button" onClick={() => setReviewingReq(null)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            {reviewError && (
              <div className="p-2 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]">
                {reviewError}
              </div>
            )}

            <div className="bg-[var(--surface)] p-3 rounded border border-[var(--border)] space-y-1">
              <div className="font-semibold text-[var(--text)]">{reviewingReq.employee_name}</div>
              <div className="text-[var(--text-secondary)]">
                {reviewingReq.leave_type_name || reviewingReq.leave_type_id}
              </div>
              <div className="text-[var(--text-secondary)] font-num">
                {reviewingReq.start_date} – {reviewingReq.end_date} ({reviewingReq.total_days ?? reviewingReq.days ?? 1}d)
              </div>
              <div className="text-[var(--text)] pt-1">{reviewingReq.reason}</div>
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] font-medium mb-1">Review Notes</label>
              <textarea
                rows={2}
                value={reviewNotes}
                onChange={e => setReviewNotes(e.target.value)}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() =>
                  handleReviewAction(reviewingReq.status === 'pending_hr' ? 'hr_reject' : 'manager_reject')
                }
                className="px-3.5 py-1.5 bg-[var(--status-red)] text-white rounded font-semibold"
              >
                Reject
              </button>
              <button
                type="button"
                onClick={() =>
                  handleReviewAction(reviewingReq.status === 'pending_hr' ? 'hr_approve' : 'manager_approve')
                }
                className="px-3.5 py-1.5 bg-[var(--status-green)] text-white rounded font-semibold"
              >
                {reviewingReq.status === 'pending_hr' ? 'Final HR Approve' : 'Approve'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Adjust Balance Modal */}
      {showAdjustModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Adjust Leave Balance</h3>
              <button type="button" onClick={() => setShowAdjustModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAdjustBalance} className="p-5 space-y-3.5 text-xs">
              {adjustError && (
                <div className="p-2 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]">
                  {adjustError}
                </div>
              )}

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Employee *</label>
                <select
                  value={adjustForm.employee_id}
                  onChange={e => setAdjustForm({ ...adjustForm, employee_id: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  {employees.map(e => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Leave Type *</label>
                <select
                  value={adjustForm.leave_type_id}
                  onChange={e => setAdjustForm({ ...adjustForm, leave_type_id: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  {leaveTypes.map(lt => (
                    <option key={lt.id} value={lt.id}>
                      {lt.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">
                  Adjustment Days (+ credit / - debit)
                </label>
                <input
                  type="number"
                  step={0.5}
                  value={adjustForm.adjustment_days}
                  onChange={e => setAdjustForm({ ...adjustForm, adjustment_days: Number(e.target.value) })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Audit Reason *</label>
                <textarea
                  required
                  rows={2}
                  value={adjustForm.reason}
                  onChange={e => setAdjustForm({ ...adjustForm, reason: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowAdjustModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Apply Adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Leave Policy Modal */}
      {showPolicyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Create Leave Policy</h3>
              <button type="button" onClick={() => setShowPolicyModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreatePolicy} className="p-5 space-y-3.5 text-xs">
              {policyError && (
                <div className="p-2 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]">
                  {policyError}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Policy Name *</label>
                  <input
                    type="text"
                    required
                    value={policyForm.name}
                    onChange={e => setPolicyForm({ ...policyForm, name: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Code *</label>
                  <input
                    type="text"
                    required
                    value={policyForm.code}
                    onChange={e => setPolicyForm({ ...policyForm, code: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Days / Year *</label>
                  <input
                    type="number"
                    min={0}
                    value={policyForm.days_allowed_per_year}
                    onChange={e => setPolicyForm({ ...policyForm, days_allowed_per_year: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Accrual</label>
                  <select
                    value={policyForm.accrual_frequency}
                    onChange={e => setPolicyForm({ ...policyForm, accrual_frequency: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  >
                    <option value="yearly">Yearly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={policyForm.is_paid}
                    onChange={e => setPolicyForm({ ...policyForm, is_paid: e.target.checked })}
                  />
                  Paid Leave
                </label>
                <label className="flex items-center gap-2 text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={policyForm.can_carry_forward}
                    onChange={e => setPolicyForm({ ...policyForm, can_carry_forward: e.target.checked })}
                  />
                  Carry Forward
                </label>
              </div>
              {policyForm.can_carry_forward && (
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Max Carry Forward Days</label>
                  <input
                    type="number"
                    min={0}
                    value={policyForm.max_carry_forward_days}
                    onChange={e => setPolicyForm({ ...policyForm, max_carry_forward_days: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowPolicyModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Save Policy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
