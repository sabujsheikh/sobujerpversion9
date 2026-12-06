import React, { useState, useEffect } from 'react';
import { UserMinus, CheckSquare, Square, DollarSign, X, AlertCircle, CheckCircle2 } from 'lucide-react';

interface OffboardingTabProps {
  offboardings: any[];
  employees: any[];
  paymentAccounts: any[];
  canViewSalary?: boolean;
  canManageHr?: boolean;
  onInitiateExit: (data: any) => Promise<void>;
  onUpdateClearance: (id: string, itemIndex: number, cleared: boolean, notes: string) => Promise<void>;
  onCalculateFnF: (id: string) => Promise<any>;
  onDisburseFnF: (
    id: string,
    settlementData: {
      unpaid_salary: number;
      leave_encashment_days: number;
      leave_encashment_amount: number;
      loan_deductions: number;
      other_adjustments: number;
      payment_account_id: string;
    }
  ) => Promise<void>;
}

export const OffboardingTab: React.FC<OffboardingTabProps> = ({
  offboardings,
  employees,
  paymentAccounts,
  canViewSalary = false,
  canManageHr = false,
  onInitiateExit,
  onUpdateClearance,
  onCalculateFnF,
  onDisburseFnF,
}) => {
  const activeAccounts = paymentAccounts.filter(a => a.is_active !== false);
  const defaultAccountId = activeAccounts[0]?.id || paymentAccounts[0]?.id || 'pmt_cash_main';

  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [showExitModal, setShowExitModal] = useState(false);
  const [exitForm, setExitForm] = useState({
    employee_id: employees[0]?.id || '',
    exit_type: 'resignation',
    notice_date: new Date().toISOString().slice(0, 10),
    last_working_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    reason: '',
  });

  const [selectedExit, setSelectedExit] = useState<any | null>(null);
  const [fnfData, setFnfData] = useState<any | null>(null);
  const [otherAdjustments, setOtherAdjustments] = useState<number>(0);
  const [disburseAccount, setDisburseAccount] = useState(defaultAccountId);
  const [settling, setSettling] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultAccountId) setDisburseAccount(prev => prev || defaultAccountId);
  }, [defaultAccountId]);

  const handleInitiateExit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!exitForm.reason.trim()) {
      setModalError('Exit reason is required.');
      return;
    }
    try {
      await onInitiateExit({
        employee_id: exitForm.employee_id || employees[0]?.id,
        exit_type: exitForm.exit_type,
        notice_date: exitForm.notice_date,
        last_working_date: exitForm.last_working_date,
        reason: exitForm.reason.trim(),
      });
      setShowExitModal(false);
      setExitForm({ ...exitForm, reason: '' });
      setNotice({ type: 'success', text: 'Offboarding workflow initiated.' });
    } catch (err: any) {
      setModalError(err.message || 'Failed to initiate exit.');
    }
  };

  const handleToggleClearance = async (exitId: string, itemIndex: number, currentVal: boolean) => {
    setNotice(null);
    try {
      await onUpdateClearance(exitId, itemIndex, !currentVal, 'Verified by HR');
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message || 'Clearance update failed.' });
    }
  };

  const handleOpenFnF = async (exitRecord: any) => {
    setSelectedExit(exitRecord);
    setFnfData(null);
    setModalError(null);
    try {
      const data = await onCalculateFnF(exitRecord.id);
      setFnfData(data);
      setOtherAdjustments(Number(data?.other_adjustments || 0));
    } catch (err: any) {
      setModalError(err.message || 'Failed to calculate FnF settlement.');
    }
  };

  const handleSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExit || !fnfData) return;
    setModalError(null);
    setSettling(true);
    try {
      await onDisburseFnF(selectedExit.id, {
        unpaid_salary: Number(fnfData.unpaid_salary || 0),
        leave_encashment_days: Number(fnfData.leave_encashment_days || 0),
        leave_encashment_amount: Number(fnfData.leave_encashment_amount || 0),
        loan_deductions: Number(fnfData.loan_deductions || 0),
        other_adjustments: Number(otherAdjustments || 0),
        payment_account_id: disburseAccount,
      });
      setSelectedExit(null);
      setFnfData(null);
      setNotice({ type: 'success', text: 'Full & Final settlement posted to General Ledger.' });
    } catch (err: any) {
      setModalError(err.message || 'Settlement failed.');
    } finally {
      setSettling(false);
    }
  };

  const computedNet = fnfData
    ? Math.max(
        0,
        Number(fnfData.unpaid_salary || 0) +
          Number(fnfData.leave_encashment_amount || 0) +
          Number(otherAdjustments || 0) -
          Number(fnfData.loan_deductions || 0)
      )
    : 0;

  return (
    <div className="space-y-4">
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="font-semibold text-sm text-[var(--text)]">Offboarding &amp; Final Settlements</h3>
          <div className="text-xs text-[var(--text-muted)]">
            Clearance checklist tracking and General Ledger Full &amp; Final settlement
          </div>
        </div>

        {canManageHr && (
          <button
            type="button"
            onClick={() => {
              setExitForm(f => ({ ...f, employee_id: f.employee_id || employees[0]?.id || '' }));
              setModalError(null);
              setShowExitModal(true);
            }}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[var(--status-red)] text-white rounded-md text-xs font-semibold hover:opacity-90"
          >
            <UserMinus className="w-3.5 h-3.5" /> Initiate Exit
          </button>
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

      <div className="dense-table-container">
        <div className="dense-table-scroll overflow-x-auto">
          <table className="dense-table w-full min-w-[860px]">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Type</th>
              <th>Notice Date</th>
              <th>Last Working Day</th>
              <th>Clearance Checklist</th>
              <th>Status</th>
              <th className="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {offboardings.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-[var(--text-muted)]">
                  No offboarding records.
                </td>
              </tr>
            ) : (
              offboardings.map(item => {
                const items: any[] = Array.isArray(item.clearance_items) ? item.clearance_items : [];
                return (
                  <tr key={item.id}>
                    <td>
                      <div className="font-semibold text-[var(--text)]">{item.employee_name}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">{item.reason}</div>
                    </td>
                    <td className="uppercase font-medium text-[var(--text-secondary)]">
                      {String(item.exit_type || '').replace('_', ' ')}
                    </td>
                    <td className="font-num text-[var(--text-secondary)]">{item.notice_date}</td>
                    <td className="font-num font-semibold text-[var(--text)]">{item.last_working_date}</td>
                    <td>
                      <div className="space-y-1">
                        {items.map((ci, idx) => (
                          <button
                            key={idx}
                            type="button"
                            disabled={!canManageHr || item.status === 'settled'}
                            onClick={() => handleToggleClearance(item.id, idx, ci.cleared)}
                            className={`w-full text-left px-2 py-1 rounded text-[11px] flex items-center gap-1.5 border transition ${
                              ci.cleared
                                ? 'bg-[var(--status-green)]/10 text-[var(--status-green)] border-[var(--status-green)]/30'
                                : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
                            }`}
                          >
                            {ci.cleared ? (
                              <CheckSquare className="w-3 h-3 shrink-0" />
                            ) : (
                              <Square className="w-3 h-3 shrink-0" />
                            )}
                            <span className="truncate max-w-[260px]">{ci.item}</span>
                          </button>
                        ))}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          item.status === 'settled'
                            ? 'bg-[var(--status-green)]/15 text-[var(--status-green)]'
                            : 'bg-[var(--status-amber)]/15 text-[var(--status-amber)]'
                        }`}
                      >
                        {String(item.status || 'initiated').replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="text-right">
                      {canViewSalary ? (
                        <button
                          type="button"
                          onClick={() => handleOpenFnF(item)}
                          className="px-2.5 py-1 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded text-xs font-semibold"
                        >
                          {item.status === 'settled' ? 'View FnF' : 'Settle FnF'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-[var(--text-muted)]">Clearance Only</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        </div>
      </div>

      {/* FnF Settlement Modal */}
      {canViewSalary && selectedExit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-lg border border-[var(--border)] p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div>
                <h3 className="font-semibold text-sm text-[var(--text)]">
                  Full &amp; Final Settlement · {selectedExit.employee_name}
                </h3>
                <div className="text-[var(--text-muted)] font-num text-[11px]">
                  LWD {selectedExit.last_working_date} · {String(selectedExit.exit_type || '').replace('_', ' ')}
                </div>
              </div>
              <button type="button" onClick={() => setSelectedExit(null)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="p-2.5 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]">
                {modalError}
              </div>
            )}

            {fnfData ? (
              <form onSubmit={handleSettle} className="space-y-3.5">
                <div className="bg-[var(--surface)] p-3.5 rounded border border-[var(--border)] space-y-2">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Base Monthly Salary</span>
                    <span className="font-num font-semibold text-[var(--text)]">
                      ৳{Number(fnfData.base_salary || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">
                      Unpaid Worked Salary ({fnfData.unpaid_days} days @ ৳{fnfData.daily_rate}/d)
                    </span>
                    <span className="font-num font-semibold text-[var(--status-green)]">
                      +৳{Number(fnfData.unpaid_salary || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">
                      Leave Encashment ({fnfData.leave_encashment_days} days)
                    </span>
                    <span className="font-num font-semibold text-[var(--status-green)]">
                      +৳{Number(fnfData.leave_encashment_amount || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Outstanding Advance Recovery</span>
                    <span className="font-num font-semibold text-[var(--status-red)]">
                      -৳{Number(fnfData.loan_deductions || 0).toLocaleString()}
                    </span>
                  </div>
                  {selectedExit.status !== 'settled' ? (
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[var(--text-secondary)]">Other Adjustments (৳)</span>
                      <input
                        type="number"
                        value={otherAdjustments}
                        onChange={e => setOtherAdjustments(Number(e.target.value))}
                        className="w-28 px-2 py-1 text-right rounded border border-[var(--border)] bg-[var(--card)] text-[var(--text)] font-num"
                      />
                    </div>
                  ) : (
                    <div className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">Other Adjustments</span>
                      <span className="font-num text-[var(--text)]">
                        ৳{Number(selectedExit.settlement?.other_adjustments || 0).toLocaleString()}
                      </span>
                    </div>
                  )}

                  <div className="flex justify-between pt-2 border-t border-[var(--border)] text-sm font-semibold">
                    <span className="text-[var(--text)]">Net FnF Settlement</span>
                    <span className="font-num text-[var(--status-green)]">
                      ৳
                      {(selectedExit.status === 'settled'
                        ? Number(selectedExit.settlement?.net_settlement_amount || 0)
                        : computedNet
                      ).toLocaleString()}
                    </span>
                  </div>
                </div>

                {selectedExit.status !== 'settled' && (
                  <>
                    <div>
                      <label className="block text-[var(--text-secondary)] font-medium mb-1">
                        Disbursement Account *
                      </label>
                      <select
                        value={disburseAccount}
                        onChange={e => setDisburseAccount(e.target.value)}
                        className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                      >
                        {activeAccounts.map((acc: any) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.account_name} (৳{Number(acc.current_balance ?? 0).toLocaleString()})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setSelectedExit(null)}
                        className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={settling}
                        className="px-4 py-1.5 bg-[var(--status-green)] text-white rounded font-semibold flex items-center gap-1.5"
                      >
                        <DollarSign className="w-3.5 h-3.5" />
                        {settling ? 'Posting...' : 'Settle & Post GL'}
                      </button>
                    </div>
                  </>
                )}
              </form>
            ) : (
              <div className="py-8 text-center text-[var(--text-muted)]">Calculating settlement...</div>
            )}
          </div>
        </div>
      )}

      {/* Initiate Exit Modal */}
      {showExitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Initiate Employee Exit</h3>
              <button type="button" onClick={() => setShowExitModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleInitiateExit} className="p-5 space-y-3.5 text-xs">
              {modalError && (
                <div className="p-2 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]">
                  {modalError}
                </div>
              )}

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Employee *</label>
                <select
                  value={exitForm.employee_id}
                  onChange={e => setExitForm({ ...exitForm, employee_id: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  {employees.map(e => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.designation || 'Staff'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Exit Type</label>
                <select
                  value={exitForm.exit_type}
                  onChange={e => setExitForm({ ...exitForm, exit_type: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  <option value="resignation">Resignation</option>
                  <option value="termination">Termination</option>
                  <option value="contract_end">Contract End</option>
                  <option value="retirement">Retirement</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Notice Date</label>
                  <input
                    type="date"
                    required
                    value={exitForm.notice_date}
                    onChange={e => setExitForm({ ...exitForm, notice_date: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Last Working Date</label>
                  <input
                    type="date"
                    required
                    value={exitForm.last_working_date}
                    onChange={e => setExitForm({ ...exitForm, last_working_date: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Reason *</label>
                <textarea
                  required
                  rows={2}
                  value={exitForm.reason}
                  onChange={e => setExitForm({ ...exitForm, reason: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowExitModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--status-red)] text-white rounded font-semibold"
                >
                  Initiate Exit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
