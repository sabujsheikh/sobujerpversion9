import React, { useState, useEffect, useCallback } from 'react';
import {
  DollarSign,
  FileText,
  Printer,
  Sliders,
  Plus,
  X,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';

interface PayrollAdvancesTabProps {
  employees: any[];
  salaryAdvances: any[];
  paymentAccounts: any[];
  onCalculatePayroll: (month: string) => Promise<any>;
  onOverridePayrollLine: (data: any) => Promise<void>;
  onFinalizePayroll: (month: string, paymentAccountId: string, notes?: string) => Promise<void>;
  onRequestAdvance: (data: any) => Promise<void>;
  onDisburseAdvance: (advanceId: string, paymentAccountId: string, paymentDate: string) => Promise<void>;
}

export const PayrollAdvancesTab: React.FC<PayrollAdvancesTabProps> = ({
  employees,
  salaryAdvances,
  paymentAccounts,
  onCalculatePayroll,
  onOverridePayrollLine,
  onFinalizePayroll,
  onRequestAdvance,
  onDisburseAdvance,
}) => {
  const activeAccounts = paymentAccounts.filter(a => a.is_active !== false);
  const defaultAccountId = activeAccounts[0]?.id || paymentAccounts[0]?.id || 'pmt_cash_main';

  const [activeSubTab, setActiveSubTab] = useState<'payroll' | 'advances'>('payroll');
  const [selectedMonth, setSelectedMonth] = useState(new Date().toISOString().slice(0, 7));
  const [payrollRun, setPayrollRun] = useState<any | null>(null);
  const [payrollLines, setPayrollLines] = useState<any[]>([]);
  const [loadingPayroll, setLoadingPayroll] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const [viewingPayslip, setViewingPayslip] = useState<any | null>(null);
  const [editingLine, setEditingLine] = useState<any | null>(null);
  const [overrideForm, setOverrideForm] = useState({
    bonus_commission: 0,
    extra_deductions: 0,
    override_reason: '',
  });
  const [overrideError, setOverrideError] = useState<string | null>(null);

  const [showFinalizeModal, setShowFinalizeModal] = useState(false);
  const [disbursementAccount, setDisbursementAccount] = useState(defaultAccountId);
  const [finalizeNotes, setFinalizeNotes] = useState('');
  const [finalizeError, setFinalizeError] = useState<string | null>(null);
  const [finalizing, setFinalizing] = useState(false);

  const [showAdvanceModal, setShowAdvanceModal] = useState(false);
  const [advanceForm, setAdvanceForm] = useState({
    employee_id: employees[0]?.id || '',
    amount: 5000,
    monthly_installment: 2500,
    reason: '',
  });
  const [advanceError, setAdvanceError] = useState<string | null>(null);

  const [disbursingAdv, setDisbursingAdv] = useState<any | null>(null);
  const [disburseAccount, setDisburseAccount] = useState(defaultAccountId);
  const [disburseDate, setDisburseDate] = useState(new Date().toISOString().slice(0, 10));
  const [disburseError, setDisburseError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultAccountId) {
      setDisbursementAccount(prev => prev || defaultAccountId);
      setDisburseAccount(prev => prev || defaultAccountId);
    }
  }, [defaultAccountId]);

  const loadPayroll = useCallback(async () => {
    try {
      setLoadingPayroll(true);
      setFeedback(null);
      const res = await onCalculatePayroll(selectedMonth);
      if (Array.isArray(res)) {
        setPayrollRun(null);
        setPayrollLines(res);
      } else {
        setPayrollRun(res);
        setPayrollLines(Array.isArray(res?.slips) ? res.slips : []);
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Failed to calculate payroll.' });
    } finally {
      setLoadingPayroll(false);
    }
  }, [onCalculatePayroll, selectedMonth]);

  useEffect(() => {
    loadPayroll();
  }, [loadPayroll]);

  const handleOpenOverride = (line: any) => {
    setEditingLine(line);
    setOverrideError(null);
    setOverrideForm({
      bonus_commission: Number(line.bonus_commission || 0),
      extra_deductions: Number(line.deductions || 0),
      override_reason: line.override_reason || '',
    });
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    setOverrideError(null);
    if (!overrideForm.override_reason.trim()) {
      setOverrideError('Override reason is required.');
      return;
    }
    try {
      await onOverridePayrollLine({
        payroll_month: selectedMonth,
        employee_id: editingLine.employee_id,
        bonus_commission: Number(overrideForm.bonus_commission || 0),
        extra_deductions: Number(overrideForm.extra_deductions || 0),
        override_reason: overrideForm.override_reason.trim(),
      });
      setEditingLine(null);
      await loadPayroll();
      setFeedback({ type: 'success', text: `Updated payslip adjustment for ${editingLine.employee_name}.` });
    } catch (err: any) {
      setOverrideError(err.message || 'Override failed.');
    }
  };

  const handleFinalizeBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setFinalizeError(null);
    setFinalizing(true);
    try {
      await onFinalizePayroll(selectedMonth, disbursementAccount, finalizeNotes);
      setShowFinalizeModal(false);
      await loadPayroll();
      setFeedback({ type: 'success', text: `Payroll for ${selectedMonth} finalized and posted to General Ledger.` });
    } catch (err: any) {
      setFinalizeError(err.message || 'Payroll finalization failed.');
    } finally {
      setFinalizing(false);
    }
  };

  const handleRequestAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdvanceError(null);
    if (!advanceForm.reason.trim()) {
      setAdvanceError('Reason is required.');
      return;
    }
    const amt = Number(advanceForm.amount);
    const inst = Math.max(1, Number(advanceForm.monthly_installment));
    const months = Math.max(1, Math.ceil(amt / inst));
    try {
      await onRequestAdvance({
        employee_id: advanceForm.employee_id || employees[0]?.id,
        amount: amt,
        monthly_installment: inst,
        repayment_months: months,
        reason: advanceForm.reason.trim(),
      });
      setShowAdvanceModal(false);
      setAdvanceForm({ ...advanceForm, reason: '' });
      setFeedback({ type: 'success', text: 'Salary advance request recorded.' });
    } catch (err: any) {
      setAdvanceError(err.message || 'Failed to submit advance request.');
    }
  };

  const handleDisburseAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disbursingAdv) return;
    setDisburseError(null);
    try {
      await onDisburseAdvance(disbursingAdv.id, disburseAccount, disburseDate);
      setDisbursingAdv(null);
      await loadPayroll();
      setFeedback({ type: 'success', text: 'Salary advance disbursed and posted to General Ledger.' });
    } catch (err: any) {
      setDisburseError(err.message || 'Disbursement failed.');
    }
  };

  const isRunFinalized = payrollRun?.status === 'finalized';
  const totalGross =
    payrollRun?.total_gross_salary ??
    payrollLines.reduce((acc, l) => acc + Number(l.gross_salary ?? l.base_salary ?? 0), 0);
  const totalDeductions =
    payrollRun?.total_deductions ??
    payrollLines.reduce(
      (acc, l) =>
        acc +
        Number(l.deductions || 0) +
        Number(l.tax_deduction || 0) +
        Number(l.pf_deduction || 0) +
        Number(l.advance_deduction || 0) +
        Number(l.absence_deduction || 0),
      0
    );
  const totalNet =
    payrollRun?.total_net_payable ?? payrollLines.reduce((acc, l) => acc + Number(l.net_payable || 0), 0);

  const openAdvanceCount = salaryAdvances.filter(a => a.status === 'requested' || a.status === 'approved').length;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubTab('payroll')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${
              activeSubTab === 'payroll'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
            }`}
          >
            Monthly Payroll Run
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('advances')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition flex items-center gap-1.5 ${
              activeSubTab === 'advances'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
            }`}
          >
            <span>Salary Advances</span>
            {openAdvanceCount > 0 && (
              <span className="font-num text-[10px] px-1.5 py-0.2 rounded bg-[var(--status-amber)] text-white font-semibold">
                {openAdvanceCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSubTab === 'payroll' ? (
            <>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[var(--text-muted)] font-medium">Period:</span>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={e => setSelectedMonth(e.target.value)}
                  className="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>
              <button
                type="button"
                onClick={loadPayroll}
                title="Recalculate"
                className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text)] border border-[var(--border)] bg-[var(--surface)] rounded hover:bg-[var(--surface-hover)]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingPayroll ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setFinalizeError(null);
                  setShowFinalizeModal(true);
                }}
                disabled={payrollLines.length === 0 || isRunFinalized}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition ${
                  isRunFinalized || payrollLines.length === 0
                    ? 'bg-[var(--surface-sunken)] text-[var(--text-muted)] border border-[var(--border)] cursor-not-allowed'
                    : 'bg-[var(--status-green)] text-white hover:opacity-90'
                }`}
              >
                <DollarSign className="w-3.5 h-3.5" />
                {isRunFinalized ? 'Posted to GL' : 'Finalize & Post'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAdvanceForm(f => ({ ...f, employee_id: f.employee_id || employees[0]?.id || '' }));
                setAdvanceError(null);
                setShowAdvanceModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" /> Request Advance
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3.5 py-2 rounded-md border text-xs flex items-center gap-2 ${
            feedback.type === 'error'
              ? 'border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]'
              : 'border-[var(--status-green)]/30 bg-[var(--status-green)]/10 text-[var(--status-green)]'
          }`}
        >
          {feedback.type === 'error' ? <AlertCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {activeSubTab === 'payroll' ? (
        <div className="space-y-4">
          {/* Totals Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="bg-[var(--card)] p-4 rounded-lg border border-[var(--border)]">
              <span className="text-[11px] text-[var(--text-muted)] font-medium uppercase">Gross Payroll</span>
              <div className="text-lg font-semibold font-num text-[var(--text)] mt-1">
                ৳{Number(totalGross).toLocaleString()}
              </div>
            </div>
            <div className="bg-[var(--card)] p-4 rounded-lg border border-[var(--border)]">
              <span className="text-[11px] text-[var(--text-muted)] font-medium uppercase">Total Deductions</span>
              <div className="text-lg font-semibold font-num text-[var(--status-red)] mt-1">
                ৳{Number(totalDeductions).toLocaleString()}
              </div>
            </div>
            <div className="bg-[var(--card)] p-4 rounded-lg border border-[var(--border)]">
              <span className="text-[11px] text-[var(--text-muted)] font-medium uppercase">Net Payable</span>
              <div className="text-lg font-semibold font-num text-[var(--status-green)] mt-1">
                ৳{Number(totalNet).toLocaleString()}
              </div>
            </div>
            <div className="bg-[var(--card)] p-4 rounded-lg border border-[var(--border)]">
              <span className="text-[11px] text-[var(--text-muted)] font-medium uppercase">Batch Status</span>
              <div className="text-sm font-semibold text-[var(--text)] mt-1.5 uppercase">
                {payrollRun?.status || 'Draft'} ·{' '}
                <span className="font-num text-[var(--text-muted)]">{payrollLines.length} staff</span>
              </div>
            </div>
          </div>

          {/* Payroll Table */}
          <div className="dense-table-container">
            <div className="dense-table-scroll overflow-x-auto">
              <table className="dense-table w-full min-w-[900px]">
              <thead>
                <tr>
                  <th>Payslip #</th>
                  <th>Employee</th>
                  <th className="text-right">Base + Allow.</th>
                  <th className="text-right">Days (Pres / Work)</th>
                  <th className="text-right">Bonus</th>
                  <th className="text-right">Adv. / Tax / Abs.</th>
                  <th className="text-right">Net Payable</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loadingPayroll ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-[var(--text-muted)]">
                      Calculating payroll...
                    </td>
                  </tr>
                ) : payrollLines.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-[var(--text-muted)]">
                      No payroll records for {selectedMonth}.
                    </td>
                  </tr>
                ) : (
                  payrollLines.map(line => {
                    const lineDed =
                      Number(line.deductions || 0) +
                      Number(line.tax_deduction || 0) +
                      Number(line.pf_deduction || 0) +
                      Number(line.advance_deduction || 0) +
                      Number(line.absence_deduction || 0);
                    return (
                      <tr key={line.id || line.employee_id}>
                        <td className="font-num text-[var(--text-secondary)]">{line.payslip_number || '--'}</td>
                        <td>
                          <div className="font-semibold text-[var(--text)]">{line.employee_name}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">{line.designation}</div>
                        </td>
                        <td className="text-right font-num text-[var(--text)]">
                          ৳{Number(line.gross_salary ?? line.base_salary ?? 0).toLocaleString()}
                        </td>
                        <td className="text-right font-num text-[var(--text-secondary)]">
                          <span className="font-semibold text-[var(--text)]">{line.present_days ?? 0}</span> /{' '}
                          {line.working_days ?? 26}
                          {Number(line.unpaid_leave_days || 0) > 0 && (
                            <span className="block text-[10px] text-[var(--status-red)]">
                              -{line.unpaid_leave_days}d unpaid
                            </span>
                          )}
                        </td>
                        <td className="text-right font-num text-[var(--status-green)]">
                          ৳{Number(line.bonus_commission || 0).toLocaleString()}
                        </td>
                        <td className="text-right font-num text-[var(--status-red)]">
                          ৳{lineDed.toLocaleString()}
                        </td>
                        <td className="text-right font-num font-semibold text-[var(--text)]">
                          ৳{Number(line.net_payable || 0).toLocaleString()}
                        </td>
                        <td>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                              line.status === 'paid'
                                ? 'bg-[var(--status-green)]/15 text-[var(--status-green)]'
                                : 'bg-[var(--status-amber)]/15 text-[var(--status-amber)]'
                            }`}
                          >
                            {line.status || 'pending'}
                          </span>
                        </td>
                        <td className="text-right space-x-1">
                          {line.status !== 'paid' && !isRunFinalized && (
                            <button
                              type="button"
                              onClick={() => handleOpenOverride(line)}
                              title="Adjust Line"
                              className="p-1 text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] rounded"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setViewingPayslip(line)}
                            title="View Payslip"
                            className="p-1 text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--surface-hover)] rounded"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="dense-table-container">
          <div className="dense-table-scroll overflow-x-auto">
            <table className="dense-table w-full min-w-[880px]">
            <thead>
              <tr>
                <th>Advance #</th>
                <th>Employee</th>
                <th>Requested</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Installment</th>
                <th className="text-right">Remaining</th>
                <th>Reason</th>
                <th>Status</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {salaryAdvances.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-[var(--text-muted)]">
                    No salary advance records.
                  </td>
                </tr>
              ) : (
                salaryAdvances.map(adv => (
                  <tr key={adv.id}>
                    <td className="font-num text-[var(--text-secondary)]">{adv.advance_number}</td>
                    <td className="font-semibold text-[var(--text)]">{adv.employee_name}</td>
                    <td className="font-num text-[var(--text-secondary)]">
                      {String(adv.created_at || '').slice(0, 10)}
                    </td>
                    <td className="text-right font-num font-semibold text-[var(--text)]">
                      ৳{Number(adv.amount || 0).toLocaleString()}
                    </td>
                    <td className="text-right font-num text-[var(--text-secondary)]">
                      ৳{Number(adv.monthly_installment || 0).toLocaleString()}/mo
                    </td>
                    <td className="text-right font-num font-semibold text-[var(--status-amber)]">
                      ৳{Number(adv.remaining_balance ?? 0).toLocaleString()}
                    </td>
                    <td className="text-[var(--text-secondary)] max-w-xs truncate">{adv.reason}</td>
                    <td>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          adv.status === 'closed'
                            ? 'bg-[var(--status-green)]/15 text-[var(--status-green)]'
                            : adv.status === 'disbursed'
                            ? 'bg-[var(--status-teal)]/15 text-[var(--status-teal)]'
                            : 'bg-[var(--status-amber)]/15 text-[var(--status-amber)]'
                        }`}
                      >
                        {String(adv.status || '').replace('_', ' ')}
                      </span>
                    </td>
                    <td className="text-right">
                      {(adv.status === 'requested' || adv.status === 'approved') && (
                        <button
                          type="button"
                          onClick={() => {
                            setDisburseError(null);
                            setDisbursingAdv(adv);
                          }}
                          className="px-2.5 py-1 bg-[var(--status-green)] text-white rounded text-xs font-semibold"
                        >
                          Disburse
                        </button>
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

      {/* Payslip Modal */}
      {viewingPayslip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-lg border border-[var(--border)] p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div>
                <h3 className="font-semibold text-sm text-[var(--text)]">
                  Payslip · {viewingPayslip.employee_name}
                </h3>
                <div className="text-[var(--text-muted)] font-num text-[11px]">
                  {viewingPayslip.payslip_number} · Period {viewingPayslip.payroll_month || selectedMonth}
                </div>
              </div>
              <button type="button" onClick={() => setViewingPayslip(null)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="printable-document bg-white text-black p-4 rounded border border-gray-200 space-y-2 text-xs">
              <div className="font-bold text-sm border-b border-gray-200 pb-1.5 flex justify-between">
                <span>MIRAGE PERFUME — PAYSLIP</span>
                <span className="font-num">{viewingPayslip.payroll_month || selectedMonth}</span>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[11px] pb-2 border-b border-gray-200">
                <div>Employee: {viewingPayslip.employee_name}</div>
                <div className="text-right">Ref: {viewingPayslip.payslip_number}</div>
                <div>Designation: {viewingPayslip.designation}</div>
                <div className="text-right font-num">
                  Attendance: {viewingPayslip.present_days ?? 0}/{viewingPayslip.working_days ?? 26}d
                </div>
              </div>

              <div className="flex justify-between">
                <span>Base Salary</span>
                <span className="font-num font-semibold">৳{Number(viewingPayslip.base_salary || 0).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>House Rent / Medical / Conveyance</span>
                <span className="font-num">
                  +৳
                  {(
                    Number(viewingPayslip.house_rent || 0) +
                    Number(viewingPayslip.medical_allowance || 0) +
                    Number(viewingPayslip.conveyance || 0)
                  ).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Bonus / Commission</span>
                <span className="font-num">+৳{Number(viewingPayslip.bonus_commission || 0).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Tax &amp; Provident Fund</span>
                <span className="font-num">
                  -৳
                  {(
                    Number(viewingPayslip.tax_deduction || 0) + Number(viewingPayslip.pf_deduction || 0)
                  ).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Advance Recovery</span>
                <span className="font-num">-৳{Number(viewingPayslip.advance_deduction || 0).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Absence / Extra Deductions</span>
                <span className="font-num">
                  -৳
                  {(
                    Number(viewingPayslip.absence_deduction || 0) + Number(viewingPayslip.deductions || 0)
                  ).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-gray-300 font-bold text-sm">
                <span>Net Payable</span>
                <span className="font-num">৳{Number(viewingPayslip.net_payable || 0).toLocaleString()}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
              >
                <Printer className="w-3.5 h-3.5" /> Print Payslip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Override Line Modal */}
      {editingLine && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Adjust Line · {editingLine.employee_name}</h3>
              <button type="button" onClick={() => setEditingLine(null)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveOverride} className="p-5 space-y-3.5 text-xs">
              {overrideError && (
                <div className="p-2 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]">
                  {overrideError}
                </div>
              )}

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Bonus / Commission (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={overrideForm.bonus_commission}
                  onChange={e => setOverrideForm({ ...overrideForm, bonus_commission: Number(e.target.value) })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Extra Deductions (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={overrideForm.extra_deductions}
                  onChange={e => setOverrideForm({ ...overrideForm, extra_deductions: Number(e.target.value) })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Override Reason *</label>
                <textarea
                  required
                  rows={2}
                  value={overrideForm.override_reason}
                  onChange={e => setOverrideForm({ ...overrideForm, override_reason: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setEditingLine(null)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Save Adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Finalize Batch Modal */}
      {showFinalizeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">
                Finalize Payroll · <span className="font-num">{selectedMonth}</span>
              </h3>
              <button type="button" onClick={() => setShowFinalizeModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleFinalizeBatch} className="p-5 space-y-3.5 text-xs">
              {finalizeError && (
                <div className="p-2 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]">
                  {finalizeError}
                </div>
              )}

              <div className="p-3 rounded bg-[var(--surface)] border border-[var(--border)] flex justify-between">
                <span className="text-[var(--text-secondary)]">Net GL Disbursement:</span>
                <span className="font-num font-semibold text-[var(--text)]">৳{Number(totalNet).toLocaleString()}</span>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Disbursement Account *</label>
                <select
                  value={disbursementAccount}
                  onChange={e => setDisbursementAccount(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  {activeAccounts.map((acc: any) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.account_name} (৳{Number(acc.current_balance ?? 0).toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Remarks</label>
                <input
                  type="text"
                  placeholder={`Payroll ${selectedMonth}`}
                  value={finalizeNotes}
                  onChange={e => setFinalizeNotes(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowFinalizeModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={finalizing}
                  className="px-4 py-1.5 bg-[var(--status-green)] text-white rounded font-semibold"
                >
                  {finalizing ? 'Posting...' : 'Confirm & Post GL'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Request Advance Modal */}
      {showAdvanceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Request Salary Advance</h3>
              <button type="button" onClick={() => setShowAdvanceModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRequestAdvance} className="p-5 space-y-3.5 text-xs">
              {advanceError && (
                <div className="p-2 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]">
                  {advanceError}
                </div>
              )}

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Employee *</label>
                <select
                  value={advanceForm.employee_id}
                  onChange={e => setAdvanceForm({ ...advanceForm, employee_id: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  {employees.map(e => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Amount (৳) *</label>
                  <input
                    type="number"
                    min={500}
                    required
                    value={advanceForm.amount}
                    onChange={e => setAdvanceForm({ ...advanceForm, amount: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Monthly Installment (৳) *</label>
                  <input
                    type="number"
                    min={500}
                    required
                    value={advanceForm.monthly_installment}
                    onChange={e => setAdvanceForm({ ...advanceForm, monthly_installment: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Reason *</label>
                <textarea
                  required
                  rows={2}
                  value={advanceForm.reason}
                  onChange={e => setAdvanceForm({ ...advanceForm, reason: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowAdvanceModal(false)}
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

      {/* Disburse Advance Modal */}
      {disbursingAdv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">
                Disburse Advance · {disbursingAdv.employee_name}
              </h3>
              <button type="button" onClick={() => setDisbursingAdv(null)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleDisburseAdvance} className="p-5 space-y-3.5 text-xs">
              {disburseError && (
                <div className="p-2 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]">
                  {disburseError}
                </div>
              )}

              <div className="p-3 rounded bg-[var(--surface)] border border-[var(--border)] space-y-1">
                <div className="font-semibold font-num text-[var(--text)]">
                  Amount: ৳{Number(disbursingAdv.amount || 0).toLocaleString()}
                </div>
                <div className="text-[11px] font-num text-[var(--text-secondary)]">
                  Installment: ৳{Number(disbursingAdv.monthly_installment || 0).toLocaleString()}/month
                </div>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Payment Account *</label>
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

              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Disbursement Date</label>
                <input
                  type="date"
                  value={disburseDate}
                  onChange={e => setDisburseDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setDisbursingAdv(null)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--status-green)] text-white rounded font-semibold"
                >
                  Disburse
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
