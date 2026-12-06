import React, { useState } from 'react';
import { Plus, X, AlertCircle } from 'lucide-react';

interface AttendanceTabProps {
  attendanceRecords: any[];
  regularizations: any[];
  employees: any[];
  canManageHr?: boolean;
  onManualAttendance: (data: any) => Promise<void>;
  onRequestRegularization: (data: any) => Promise<void>;
  onReviewRegularization: (id: string, status: 'approved' | 'rejected', notes: string) => Promise<void>;
  onLoadDate: (date: string) => Promise<void>;
}

function calcWorkedHours(checkIn?: string, checkOut?: string): string {
  if (!checkIn || !checkOut) return '--';
  const [inH, inM] = checkIn.split(':').map(Number);
  const [outH, outM] = checkOut.split(':').map(Number);
  if ([inH, inM, outH, outM].some(Number.isNaN)) return '--';
  const mins = outH * 60 + outM - (inH * 60 + inM);
  if (mins <= 0) return '--';
  return `${(mins / 60).toFixed(1)} hrs`;
}

export const AttendanceTab: React.FC<AttendanceTabProps> = ({
  attendanceRecords,
  regularizations,
  employees,
  canManageHr = false,
  onManualAttendance,
  onRequestRegularization,
  onReviewRegularization,
  onLoadDate,
}) => {
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().slice(0, 10));
  const [empFilter, setEmpFilter] = useState('');
  const [activeSubTab, setActiveSubTab] = useState<'records' | 'regularizations'>('records');

  const [showManualModal, setShowManualModal] = useState(false);
  const [manualForm, setManualForm] = useState({
    employee_id: employees[0]?.id || '',
    date: new Date().toISOString().slice(0, 10),
    check_in: '10:00',
    check_out: '19:00',
    status: 'present',
    correction_reason: '',
  });
  const [manualError, setManualError] = useState<string | null>(null);

  const [showRegModal, setShowRegModal] = useState(false);
  const [regForm, setRegForm] = useState({
    employee_id: employees[0]?.id || '',
    date: new Date().toISOString().slice(0, 10),
    proposed_check_in: '10:00',
    proposed_check_out: '19:00',
    reason: '',
  });
  const [regError, setRegError] = useState<string | null>(null);

  const [reviewingReg, setReviewingReg] = useState<any | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);

  const handleDateChange = async (nextDate: string) => {
    setSelectedDate(nextDate);
    await onLoadDate(nextDate);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    if (manualForm.correction_reason.trim().length < 5) {
      setManualError('Correction reason must be at least 5 characters.');
      return;
    }
    try {
      await onManualAttendance({
        employee_id: manualForm.employee_id || employees[0]?.id,
        date: manualForm.date,
        check_in: manualForm.check_in,
        check_out: manualForm.check_out,
        status: manualForm.status,
        correction_reason: manualForm.correction_reason.trim(),
      });
      setShowManualModal(false);
      setManualForm({ ...manualForm, correction_reason: '' });
    } catch (err: any) {
      setManualError(err.message || 'Failed to record manual attendance.');
    }
  };

  const handleRegSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    if (!regForm.reason.trim()) {
      setRegError('Explanation is required.');
      return;
    }
    try {
      await onRequestRegularization({
        employee_id: regForm.employee_id || employees[0]?.id,
        date: regForm.date,
        proposed_check_in: regForm.proposed_check_in,
        proposed_check_out: regForm.proposed_check_out,
        reason: regForm.reason.trim(),
      });
      setShowRegModal(false);
      setRegForm({ ...regForm, reason: '' });
    } catch (err: any) {
      setRegError(err.message || 'Regularization submission failed.');
    }
  };

  const handleReviewDecision = async (status: 'approved' | 'rejected') => {
    if (!reviewingReg) return;
    setReviewError(null);
    try {
      await onReviewRegularization(reviewingReg.id, status, reviewNotes);
      setReviewingReg(null);
      setReviewNotes('');
    } catch (err: any) {
      setReviewError(err.message || 'Failed to review regularization request.');
    }
  };

  const filteredAttendance = attendanceRecords.filter(r => {
    const matchesDate = !selectedDate || r.date === selectedDate;
    const matchesEmp = !empFilter || r.employee_id === empFilter;
    return matchesDate && matchesEmp;
  });

  const pendingRegCount = regularizations.filter(r => r.status === 'pending').length;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubTab('records')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${
              activeSubTab === 'records'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
            }`}
          >
            Attendance Log
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('regularizations')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition flex items-center gap-1.5 ${
              activeSubTab === 'regularizations'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
            }`}
          >
            <span>Regularizations</span>
            {pendingRegCount > 0 && (
              <span className="font-num text-[10px] px-1.5 py-0.2 rounded bg-[var(--status-amber)] text-white font-semibold">
                {pendingRegCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setRegForm(f => ({ ...f, employee_id: f.employee_id || employees[0]?.id || '' }));
              setRegError(null);
              setShowRegModal(true);
            }}
            className="px-3 py-1.5 bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text)] rounded-md text-xs font-medium transition"
          >
            Request Regularization
          </button>
          {canManageHr && (
            <button
              type="button"
              onClick={() => {
                setManualForm(f => ({ ...f, employee_id: f.employee_id || employees[0]?.id || '' }));
                setManualError(null);
                setShowManualModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold transition"
            >
              <Plus className="w-3.5 h-3.5" /> Manual Entry
            </button>
          )}
        </div>
      </div>

      {activeSubTab === 'records' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 bg-[var(--card)] p-3 rounded-lg border border-[var(--border)] text-xs">
            <div className="flex items-center gap-2">
              <span className="text-[var(--text-muted)] font-medium">Date:</span>
              <input
                type="date"
                value={selectedDate}
                onChange={e => handleDateChange(e.target.value)}
                className="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[var(--text-muted)] font-medium">Employee:</span>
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
            </div>
            <button
              type="button"
              onClick={() => {
                setEmpFilter('');
                handleDateChange('');
              }}
              className="text-xs text-[var(--accent)] hover:underline ml-auto font-medium"
            >
              Show All Dates
            </button>
          </div>

          <div className="dense-table-container">
            <div className="dense-table-scroll overflow-x-auto">
              <table className="dense-table w-full min-w-[780px]">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Employee</th>
                  <th>Check In</th>
                  <th>Check Out</th>
                  <th>Duration</th>
                  <th>Status</th>
                  <th>Source / Remarks</th>
                </tr>
              </thead>
              <tbody>
                {filteredAttendance.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[var(--text-muted)]">
                      No attendance records found.
                    </td>
                  </tr>
                ) : (
                  filteredAttendance.map(att => (
                    <tr key={att.id}>
                      <td className="font-num font-medium text-[var(--text)]">{att.date}</td>
                      <td className="font-semibold text-[var(--text)]">{att.employee_name}</td>
                      <td className="font-num text-[var(--status-green)] font-medium">{att.check_in || '--:--'}</td>
                      <td className="font-num text-[var(--text-secondary)] font-medium">{att.check_out || '--:--'}</td>
                      <td className="font-num text-[var(--text)]">{calcWorkedHours(att.check_in, att.check_out)}</td>
                      <td>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            att.status === 'present'
                              ? 'bg-[var(--status-green)]/15 text-[var(--status-green)]'
                              : att.status === 'late'
                              ? 'bg-[var(--status-amber)]/15 text-[var(--status-amber)]'
                              : att.status === 'half_day'
                              ? 'bg-[var(--status-teal)]/15 text-[var(--status-teal)]'
                              : 'bg-[var(--status-red)]/15 text-[var(--status-red)]'
                          }`}
                        >
                          {String(att.status || '').replace('_', ' ')}
                        </span>
                      </td>
                      <td className="text-[var(--text-secondary)]">
                        {att.is_manual ? (
                          <span className="text-[var(--status-amber)]">
                            Manual · {att.correction_reason || att.notes || 'Corrected'}
                          </span>
                        ) : (
                          <span className="capitalize">
                            {att.punch_in_method || 'web'}
                            {att.notes ? ` · ${att.notes}` : ''}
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
      ) : (
        <div className="dense-table-container">
          <div className="dense-table-scroll overflow-x-auto">
            <table className="dense-table w-full min-w-[780px]">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Target Date</th>
                <th>Proposed Times</th>
                <th>Reason</th>
                <th>Status</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {regularizations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[var(--text-muted)]">
                    No regularization requests.
                  </td>
                </tr>
              ) : (
                regularizations.map(reg => (
                  <tr key={reg.id}>
                    <td className="font-semibold text-[var(--text)]">{reg.employee_name}</td>
                    <td className="font-num text-[var(--text-secondary)]">{reg.date}</td>
                    <td className="font-num text-[var(--text)]">
                      {reg.proposed_check_in || '--:--'} – {reg.proposed_check_out || '--:--'}
                    </td>
                    <td className="text-[var(--text-secondary)] max-w-xs truncate">{reg.reason}</td>
                    <td>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          reg.status === 'approved'
                            ? 'bg-[var(--status-green)]/15 text-[var(--status-green)]'
                            : reg.status === 'rejected'
                            ? 'bg-[var(--status-red)]/15 text-[var(--status-red)]'
                            : 'bg-[var(--status-amber)]/15 text-[var(--status-amber)]'
                        }`}
                      >
                        {reg.status}
                      </span>
                    </td>
                    <td className="text-right">
                      {reg.status === 'pending' && canManageHr ? (
                        <button
                          type="button"
                          onClick={() => {
                            setReviewError(null);
                            setReviewingReg(reg);
                          }}
                          className="px-2.5 py-1 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded text-xs font-semibold"
                        >
                          Review
                        </button>
                      ) : (
                        <span className="text-[11px] text-[var(--text-muted)] capitalize">{reg.status}</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* Manual Attendance Modal */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Manual Attendance Entry</h3>
              <button type="button" onClick={() => setShowManualModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleManualSubmit} className="p-5 space-y-3.5 text-xs">
              {manualError && (
                <div className="p-2.5 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)] flex items-center gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{manualError}</span>
                </div>
              )}

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Employee *</label>
                <select
                  value={manualForm.employee_id}
                  onChange={e => setManualForm({ ...manualForm, employee_id: e.target.value })}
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
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Date *</label>
                <input
                  type="date"
                  required
                  value={manualForm.date}
                  onChange={e => setManualForm({ ...manualForm, date: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Check In</label>
                  <input
                    type="time"
                    value={manualForm.check_in}
                    onChange={e => setManualForm({ ...manualForm, check_in: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Check Out</label>
                  <input
                    type="time"
                    value={manualForm.check_out}
                    onChange={e => setManualForm({ ...manualForm, check_out: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Status</label>
                <select
                  value={manualForm.status}
                  onChange={e => setManualForm({ ...manualForm, status: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="half_day">Half Day</option>
                  <option value="absent">Absent</option>
                  <option value="on_leave">On Leave</option>
                </select>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Correction Reason *</label>
                <textarea
                  required
                  rows={2}
                  placeholder="Min 5 characters (audit logged)"
                  value={manualForm.correction_reason}
                  onChange={e => setManualForm({ ...manualForm, correction_reason: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Save Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Request Regularization Modal */}
      {showRegModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Request Regularization</h3>
              <button type="button" onClick={() => setShowRegModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRegSubmit} className="p-5 space-y-3.5 text-xs">
              {regError && (
                <div className="p-2.5 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)] flex items-center gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{regError}</span>
                </div>
              )}

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Employee *</label>
                <select
                  value={regForm.employee_id}
                  onChange={e => setRegForm({ ...regForm, employee_id: e.target.value })}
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
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Date *</label>
                <input
                  type="date"
                  required
                  value={regForm.date}
                  onChange={e => setRegForm({ ...regForm, date: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Proposed Check In</label>
                  <input
                    type="time"
                    value={regForm.proposed_check_in}
                    onChange={e => setRegForm({ ...regForm, proposed_check_in: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Proposed Check Out</label>
                  <input
                    type="time"
                    value={regForm.proposed_check_out}
                    onChange={e => setRegForm({ ...regForm, proposed_check_out: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Reason *</label>
                <textarea
                  required
                  rows={2}
                  value={regForm.reason}
                  onChange={e => setRegForm({ ...regForm, reason: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowRegModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Submit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review Regularization Modal */}
      {reviewingReg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)] p-5 space-y-3.5 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-semibold text-sm text-[var(--text)]">Review Regularization</h3>
              <button type="button" onClick={() => setReviewingReg(null)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            {reviewError && (
              <div className="p-2 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]">
                {reviewError}
              </div>
            )}

            <div className="bg-[var(--surface)] p-3 rounded border border-[var(--border)] space-y-1">
              <div className="font-semibold text-[var(--text)]">{reviewingReg.employee_name}</div>
              <div className="text-[var(--text-secondary)] font-num">
                {reviewingReg.date} · {reviewingReg.proposed_check_in} – {reviewingReg.proposed_check_out}
              </div>
              <div className="text-[var(--text)] pt-1">{reviewingReg.reason}</div>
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
                onClick={() => handleReviewDecision('rejected')}
                className="px-3.5 py-1.5 bg-[var(--status-red)] text-white rounded font-semibold"
              >
                Reject
              </button>
              <button
                type="button"
                onClick={() => handleReviewDecision('approved')}
                className="px-3.5 py-1.5 bg-[var(--status-green)] text-white rounded font-semibold"
              >
                Approve
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
