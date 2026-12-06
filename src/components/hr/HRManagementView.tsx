import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Clock,
  Calendar,
  DollarSign,
  Briefcase,
  TrendingUp,
  UserMinus,
  Building2,
  Sliders,
  LayoutDashboard,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../lib/fetchAuth';
import { hrApi } from './hrApi';
import { HRDashboardTab } from './HRDashboardTab';
import { EmployeesTab } from './EmployeesTab';
import { AttendanceTab } from './AttendanceTab';
import { LeaveManagementTab } from './LeaveManagementTab';
import { PayrollAdvancesTab } from './PayrollAdvancesTab';
import { RecruitmentTab } from './RecruitmentTab';
import { PerformanceTab } from './PerformanceTab';
import { OffboardingTab } from './OffboardingTab';
import { OrganizationTab } from './OrganizationTab';
import { HRSettingsTab } from './HRSettingsTab';

interface HRManagementViewProps {
  currentUser?: any;
}

type HRTabId =
  | 'dashboard'
  | 'employees'
  | 'attendance'
  | 'leaves'
  | 'payroll'
  | 'recruitment'
  | 'performance'
  | 'offboarding'
  | 'organization'
  | 'settings';

export const HRManagementView: React.FC<HRManagementViewProps> = ({ currentUser }) => {
  const { can, isAuthenticated, sessionToken } = useAuth();
  const canViewSalary = can('view_salary_data') || can('manage_payroll') || can('manage_hr');
  const canManagePayroll = can('view_salary_data') || can('manage_payroll');
  const canManageHr = can('manage_hr');
  const canViewFullHr = can('view_hr_module') || can('manage_hr');
  const canViewAccounts = can('view_accounts') || can('manage_payroll');

  const [activeTab, setActiveTab] = useState<HRTabId>('dashboard');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [dashboardSummary, setDashboardSummary] = useState<any>(null);
  const [employees, setEmployees] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [designations, setDesignations] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [shifts, setShifts] = useState<any[]>([]);
  const [holidays, setHolidays] = useState<any[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<any[]>([]);
  const [regularizationRequests, setRegularizationRequests] = useState<any[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<any[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<any[]>([]);
  const [salaryAdvances, setSalaryAdvances] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [goals, setGoals] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [offboardings, setOffboardings] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>({});
  const [paymentAccounts, setPaymentAccounts] = useState<any[]>([]);

  const loadData = useCallback(async () => {
    if (!isAuthenticated || !sessionToken) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setLoadError(null);
      const isUnauthorizedErr = (err: any) => {
        const msg = String(err?.message || '');
        return msg.includes('Authentication required') || msg.includes('Session invalid') || err?.status === 401;
      };
      const safeHrCall = <T,>(promise: Promise<T>, fallback: T): Promise<T> =>
        promise.catch(err => {
          if (isUnauthorizedErr(err)) throw err;
          return fallback;
        });

      const todayStr = new Date().toISOString().slice(0, 10);

      const [
        summary,
        emps,
        depts,
        desigs,
        brs,
        shs,
        hols,
        attLogs,
        regReqs,
        lTypes,
        lReqs,
        advs,
        jbList,
        candList,
        gList,
        rList,
        offList,
        sett,
        accountsRes,
      ] = await Promise.all([
        canViewFullHr ? safeHrCall(hrApi.getDashboard(), null) : Promise.resolve(null),
        hrApi.getEmployees(),
        safeHrCall(hrApi.getDepartments(), []),
        safeHrCall(hrApi.getDesignations(), []),
        safeHrCall(hrApi.getBranches(), []),
        safeHrCall(hrApi.getShifts(), []),
        safeHrCall(hrApi.getHolidays(), []),
        safeHrCall(hrApi.getAttendanceLogs(todayStr), []),
        safeHrCall(hrApi.getRegularizations(), []),
        safeHrCall(hrApi.getLeaveTypes(), []),
        safeHrCall(hrApi.getLeaveRequests(), []),
        canViewSalary ? safeHrCall(hrApi.getSalaryAdvances(), []) : Promise.resolve([]),
        canViewFullHr ? safeHrCall(hrApi.getJobRequisitions(), []) : Promise.resolve([]),
        canViewFullHr ? safeHrCall(hrApi.getCandidates(), []) : Promise.resolve([]),
        safeHrCall(hrApi.getGoals(), []),
        safeHrCall(hrApi.getPerformanceReviews(), []),
        canViewFullHr ? safeHrCall(hrApi.getExits(), []) : Promise.resolve([]),
        canViewFullHr ? safeHrCall(hrApi.getSettings(), {}) : Promise.resolve({}),
        canViewSalary && canViewAccounts
          ? apiFetch('/api/accounting/payment-accounts')
              .then(res => (res.ok ? res.json() : []))
              .catch(() => [])
          : Promise.resolve([]),
      ]);

      setDashboardSummary(summary);
      setEmployees(Array.isArray(emps) ? emps : emps?.items || []);
      setDepartments(Array.isArray(depts) ? depts : []);
      setDesignations(Array.isArray(desigs) ? desigs : []);
      setBranches(Array.isArray(brs) ? brs : []);
      setShifts(Array.isArray(shs) ? shs : []);
      setHolidays(Array.isArray(hols) ? hols : []);
      setAttendanceLogs(Array.isArray(attLogs) ? attLogs : []);
      setRegularizationRequests(Array.isArray(regReqs) ? regReqs : []);
      setLeaveTypes(Array.isArray(lTypes) ? lTypes : []);
      setLeaveRequests(Array.isArray(lReqs) ? lReqs : []);
      setSalaryAdvances(Array.isArray(advs) ? advs : []);
      setJobs(Array.isArray(jbList) ? jbList : []);
      setCandidates(Array.isArray(candList) ? candList : []);
      setGoals(Array.isArray(gList) ? gList : []);
      setReviews(Array.isArray(rList) ? rList : []);
      setOffboardings(Array.isArray(offList) ? offList : []);
      setSettings(sett || {});
      setPaymentAccounts(Array.isArray(accountsRes) ? accountsRes : accountsRes?.accounts || []);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('Authentication required') || msg.includes('Session invalid')) {
        return;
      }
      setLoadError(msg || 'Failed to synchronize HR data.');
    } finally {
      setLoading(false);
    }
  }, [canViewSalary, canViewFullHr, canViewAccounts, isAuthenticated, sessionToken]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (activeTab === 'payroll' && !canManagePayroll) {
      setActiveTab('dashboard');
    }
  }, [activeTab, canManagePayroll]);

  const linkedEmployee =
    employees.find(
      e =>
        (currentUser?.id && e.user_id === currentUser.id) ||
        (currentUser?.email && e.email?.toLowerCase() === currentUser.email.toLowerCase()) ||
        (currentUser?.name && e.name?.toLowerCase() === currentUser.name.toLowerCase())
    ) || employees[0];

  const refreshSummary = async () => {
    if (canViewFullHr) {
      const sum = await hrApi.getDashboard().catch(() => null);
      if (sum) setDashboardSummary(sum);
    }
  };

  // Handlers
  const handlePunch = async (type: 'in' | 'out', notes?: string, targetEmployeeId?: string) => {
    const empId = targetEmployeeId || linkedEmployee?.id;
    if (!empId) {
      throw new Error('No employee profile linked to this account.');
    }
    await hrApi.punchAttendance({
      employee_id: empId,
      punch_type: type,
      method: 'web',
      notes,
    });
    const refreshed = await hrApi.getAttendanceLogs(new Date().toISOString().slice(0, 10));
    setAttendanceLogs(Array.isArray(refreshed) ? refreshed : []);
    await refreshSummary();
  };

  const handleCreateEmployee = async (data: any) => {
    await hrApi.createEmployee(data);
    setEmployees(await hrApi.getEmployees());
    await refreshSummary();
  };

  const handleUpdateEmployee = async (id: string, data: any) => {
    await hrApi.updateEmployee(id, data);
    setEmployees(await hrApi.getEmployees());
    await refreshSummary();
  };

  const handleUploadDoc = async (empId: string, doc: any) => {
    await hrApi.addEmployeeDocument(empId, doc);
    setEmployees(await hrApi.getEmployees());
    await refreshSummary();
  };

  const handleRemoveDoc = async (empId: string, docId: string) => {
    await hrApi.removeEmployeeDocument(empId, docId);
    setEmployees(await hrApi.getEmployees());
    await refreshSummary();
  };

  const handleManualAttendance = async (data: any) => {
    await hrApi.manualAttendance(data);
    setAttendanceLogs(await hrApi.getAttendance());
    await refreshSummary();
  };

  const handleRequestRegularization = async (data: any) => {
    await hrApi.requestRegularization(data);
    setRegularizationRequests(await hrApi.getRegularizations());
    await refreshSummary();
  };

  const handleReviewRegularization = async (id: string, status: 'approved' | 'rejected', notes: string) => {
    await hrApi.reviewRegularization(id, status, notes);
    const [regs, atts] = await Promise.all([hrApi.getRegularizations(), hrApi.getAttendance()]);
    setRegularizationRequests(regs);
    setAttendanceLogs(atts);
    await refreshSummary();
  };

  const handleApplyLeave = async (data: any) => {
    await hrApi.applyLeave(data);
    setLeaveRequests(await hrApi.getLeaveRequests());
    await refreshSummary();
  };

  const handleReviewLeave = async (
    id: string,
    action: 'manager_approve' | 'manager_reject' | 'hr_approve' | 'hr_reject',
    notes: string
  ) => {
    await hrApi.reviewLeave(id, action, notes);
    const [reqs, emps] = await Promise.all([hrApi.getLeaveRequests(), hrApi.getEmployees()]);
    setLeaveRequests(reqs);
    setEmployees(emps);
    await refreshSummary();
  };

  const handleAdjustLeaveBalance = async (data: any) => {
    await hrApi.adjustLeaveBalance(data);
    setEmployees(await hrApi.getEmployees());
  };

  const handleCreateLeaveType = async (data: any) => {
    await hrApi.createLeaveType(data);
    setLeaveTypes(await hrApi.getLeaveTypes());
  };

  const handleCalculatePayroll = async (month: string) => {
    return await hrApi.calculateMonthlyPayroll(month);
  };

  const handleOverridePayroll = async (data: any) => {
    await hrApi.overridePayrollLine(data);
  };

  const handleFinalizePayroll = async (month: string, paymentAccountId: string, notes?: string) => {
    await hrApi.finalizePayrollRun(month, paymentAccountId, notes);
    const [emps, advs] = await Promise.all([
      hrApi.getEmployees(),
      canViewSalary ? hrApi.getSalaryAdvances() : Promise.resolve([]),
    ]);
    setEmployees(emps);
    setSalaryAdvances(advs);
    await refreshSummary();
  };

  const handleRequestAdvance = async (data: any) => {
    await hrApi.requestSalaryAdvance(data);
    setSalaryAdvances(await hrApi.getSalaryAdvances());
    await refreshSummary();
  };

  const handleDisburseAdvance = async (advanceId: string, paymentAccountId: string, paymentDate: string) => {
    await hrApi.disburseSalaryAdvance(advanceId, paymentAccountId, paymentDate);
    const [advs, emps] = await Promise.all([hrApi.getSalaryAdvances(), hrApi.getEmployees()]);
    setSalaryAdvances(advs);
    setEmployees(emps);
    await refreshSummary();
  };

  const handleCreateJob = async (data: any) => {
    await hrApi.createJobRequisition(data);
    setJobs(await hrApi.getJobRequisitions());
    await refreshSummary();
  };

  const handleUpdateJob = async (id: string, data: any) => {
    await hrApi.updateJobRequisition(id, data);
    setJobs(await hrApi.getJobRequisitions());
    await refreshSummary();
  };

  const handleCreateCandidate = async (data: any) => {
    await hrApi.createCandidate(data);
    setCandidates(await hrApi.getCandidates());
  };

  const handleUpdateCandidateStage = async (id: string, stage: string, notes: string) => {
    await hrApi.updateCandidateStage(id, stage, notes);
    setCandidates(await hrApi.getCandidates());
  };

  const handleHireCandidate = async (id: string, empData: any) => {
    await hrApi.hireCandidate(id, empData);
    const [candList, emps] = await Promise.all([hrApi.getCandidates(), hrApi.getEmployees()]);
    setCandidates(candList);
    setEmployees(emps);
    await refreshSummary();
  };

  const handleCreateGoal = async (data: any) => {
    await hrApi.createGoal(data);
    setGoals(await hrApi.getGoals());
  };

  const handleUpdateGoal = async (id: string, data: any) => {
    await hrApi.updateGoal(id, data);
    setGoals(await hrApi.getGoals());
  };

  const handleCreateReview = async (data: any) => {
    await hrApi.createPerformanceReview(data);
    setReviews(await hrApi.getPerformanceReviews());
  };

  const handleInitiateExit = async (data: any) => {
    await hrApi.initiateExit(data);
    setOffboardings(await hrApi.getExits());
    await refreshSummary();
  };

  const handleUpdateClearance = async (id: string, itemIndex: number, cleared: boolean, notes: string) => {
    await hrApi.updateExitClearance(id, itemIndex, cleared, notes);
    setOffboardings(await hrApi.getExits());
  };

  const handleCalculateFnF = async (id: string) => {
    return await hrApi.calculateFnF(id);
  };

  const handleDisburseFnF = async (id: string, settlementData: any) => {
    await hrApi.settleExit(id, settlementData);
    const [offList, emps] = await Promise.all([hrApi.getExits(), hrApi.getEmployees()]);
    setOffboardings(offList);
    setEmployees(emps);
    await refreshSummary();
  };

  const handleCreateDept = async (data: any) => {
    await hrApi.createDepartment(data);
    setDepartments(await hrApi.getDepartments());
  };

  const handleCreateDesig = async (data: any) => {
    await hrApi.createDesignation(data);
    setDesignations(await hrApi.getDesignations());
  };

  const handleCreateBranch = async (data: any) => {
    await hrApi.createBranch(data);
    setBranches(await hrApi.getBranches());
  };

  const handleCreateShift = async (data: any) => {
    await hrApi.createShift(data);
    setShifts(await hrApi.getShifts());
  };

  const handleCreateHoliday = async (data: any) => {
    await hrApi.createHoliday(data);
    setHolidays(await hrApi.getHolidays());
  };

  const handleDeleteHoliday = async (id: string) => {
    await hrApi.deleteHoliday(id);
    setHolidays(await hrApi.getHolidays());
  };

  const handleUpdateSettings = async (data: any) => {
    await hrApi.updateSettings(data);
    setSettings(await hrApi.getSettings());
  };

  const pendingLeaveCount = leaveRequests.filter(r => String(r.status || '').includes('pending')).length;

  const navTabs: { id: HRTabId; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'employees', label: 'Directory', icon: Users, badge: employees.length },
    { id: 'attendance', label: 'Attendance', icon: Clock },
    { id: 'leaves', label: 'Leave Ledger', icon: Calendar, badge: pendingLeaveCount },
    ...(canManagePayroll ? [{ id: 'payroll' as HRTabId, label: 'Payroll & Advances', icon: DollarSign }] : []),
    ...(canViewFullHr ? [{ id: 'recruitment' as HRTabId, label: 'Recruitment', icon: Briefcase }] : []),
    { id: 'performance', label: 'Performance', icon: TrendingUp },
    ...(canViewFullHr ? [{ id: 'offboarding' as HRTabId, label: 'Offboarding', icon: UserMinus }] : []),
    { id: 'organization', label: 'Organization', icon: Building2 },
    ...(canViewFullHr ? [{ id: 'settings' as HRTabId, label: 'Policies', icon: Sliders }] : []),
  ];

  const computedStats = dashboardSummary || {
    total_employees: employees.length,
    active_employees: employees.filter(e => e.employment_status === 'active' || e.active).length,
    present_today: attendanceLogs.filter(a => ['present', 'late', 'half_day'].includes(a.status)).length,
    late_today: attendanceLogs.filter(a => a.status === 'late').length,
    on_leave_today: attendanceLogs.filter(a => a.status === 'on_leave').length,
    open_positions: jobs.filter(j => j.status === 'open').length,
    pending_exits_count: offboardings.filter(x => x.status !== 'settled').length,
  };

  return (
    <div className="erp-page-workspace space-y-4">
      {/* Header Bar */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-md bg-[var(--accent)] text-[var(--accent-contrast)] flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-[var(--text)] leading-tight">Human Resources</h1>
            <div className="text-xs text-[var(--text-muted)] font-num">
              {employees.filter(e => e.employment_status === 'active' || e.active).length} active personnel · {departments.length} departments
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text)] text-xs font-medium flex items-center gap-1.5 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {loadError && (
        <div className="px-4 py-2.5 rounded-md border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)] text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Navigation Strip */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-1.5 flex items-center gap-1 overflow-x-auto scrollbar-none">
        {navTabs.map(tab => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition whitespace-nowrap ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
              {Boolean(tab.badge) && (
                <span
                  className={`font-num text-[10px] px-1.5 py-0.2 rounded font-semibold ${
                    active
                      ? 'bg-[var(--accent-contrast)]/15 text-[var(--accent-contrast)]'
                      : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Panel */}
      {loading ? (
        <div className="py-16 text-center bg-[var(--card)] rounded-lg border border-[var(--border)] text-[var(--text-muted)]">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" />
          <span className="text-xs">Loading HR records...</span>
        </div>
      ) : (
        <div>
          {activeTab === 'dashboard' && (
            <HRDashboardTab
              stats={computedStats}
              employees={employees}
              linkedEmployee={linkedEmployee}
              attendanceToday={attendanceLogs}
              pendingLeaves={leaveRequests.filter(r => String(r.status || '').includes('pending'))}
              pendingAdvances={
                canViewSalary ? salaryAdvances.filter(a => a.status === 'requested' || a.status === 'approved') : []
              }
              pendingRegularizations={regularizationRequests.filter(r => r.status === 'pending')}
              canViewSalary={canViewSalary}
              onNavigateTab={(t: string) => setActiveTab(t as HRTabId)}
              onClockPunch={async (type, notes, empId) => {
                await handlePunch(type, notes, empId);
              }}
            />
          )}

          {activeTab === 'employees' && (
            <EmployeesTab
              employees={employees}
              departments={departments}
              designations={designations}
              branches={branches}
              shifts={shifts}
              canViewSalary={canViewSalary}
              canManageHr={canManageHr}
              onCreateEmployee={handleCreateEmployee}
              onUpdateEmployee={handleUpdateEmployee}
              onAddDocument={handleUploadDoc}
              onRemoveDocument={handleRemoveDoc}
            />
          )}

          {activeTab === 'attendance' && (
            <AttendanceTab
              attendanceRecords={attendanceLogs}
              regularizations={regularizationRequests}
              employees={employees}
              canManageHr={canManageHr}
              onManualAttendance={handleManualAttendance}
              onRequestRegularization={handleRequestRegularization}
              onReviewRegularization={handleReviewRegularization}
              onLoadDate={async (date: string) => {
                const logs = await hrApi.getAttendance(date ? { date } : undefined);
                setAttendanceLogs(Array.isArray(logs) ? logs : []);
              }}
            />
          )}

          {activeTab === 'leaves' && (
            <LeaveManagementTab
              leaveTypes={leaveTypes}
              leaveRequests={leaveRequests}
              employees={employees}
              canManageHr={canManageHr}
              onApplyLeave={handleApplyLeave}
              onReviewLeave={handleReviewLeave}
              onAdjustBalance={handleAdjustLeaveBalance}
              onCreateLeaveType={handleCreateLeaveType}
            />
          )}

          {activeTab === 'payroll' && canManagePayroll && (
            <PayrollAdvancesTab
              employees={employees}
              salaryAdvances={salaryAdvances}
              paymentAccounts={paymentAccounts}
              onCalculatePayroll={handleCalculatePayroll}
              onOverridePayrollLine={handleOverridePayroll}
              onFinalizePayroll={handleFinalizePayroll}
              onRequestAdvance={handleRequestAdvance}
              onDisburseAdvance={handleDisburseAdvance}
            />
          )}

          {activeTab === 'recruitment' && canViewFullHr && (
            <RecruitmentTab
              jobs={jobs}
              candidates={candidates}
              departments={departments}
              canViewSalary={canViewSalary}
              canManageHr={canManageHr}
              onCreateJob={handleCreateJob}
              onUpdateJob={handleUpdateJob}
              onCreateCandidate={handleCreateCandidate}
              onUpdateStage={handleUpdateCandidateStage}
              onHireCandidate={handleHireCandidate}
            />
          )}

          {activeTab === 'performance' && (
            <PerformanceTab
              goals={goals}
              reviews={reviews}
              employees={employees}
              canManageHr={canManageHr}
              onCreateGoal={handleCreateGoal}
              onUpdateGoal={handleUpdateGoal}
              onCreateReview={handleCreateReview}
            />
          )}

          {activeTab === 'offboarding' && canViewFullHr && (
            <OffboardingTab
              offboardings={offboardings}
              employees={employees}
              paymentAccounts={paymentAccounts}
              canViewSalary={canViewSalary}
              canManageHr={canManageHr}
              onInitiateExit={handleInitiateExit}
              onUpdateClearance={handleUpdateClearance}
              onCalculateFnF={handleCalculateFnF}
              onDisburseFnF={handleDisburseFnF}
            />
          )}

          {activeTab === 'organization' && (
            <OrganizationTab
              departments={departments}
              designations={designations}
              branches={branches}
              shifts={shifts}
              holidays={holidays}
              canManageHr={canManageHr}
              onCreateDepartment={handleCreateDept}
              onCreateDesignation={handleCreateDesig}
              onCreateBranch={handleCreateBranch}
              onCreateShift={handleCreateShift}
              onCreateHoliday={handleCreateHoliday}
              onDeleteHoliday={handleDeleteHoliday}
            />
          )}

          {activeTab === 'settings' && canViewFullHr && (
            <HRSettingsTab settings={settings} onUpdateSettings={handleUpdateSettings} />
          )}
        </div>
      )}
    </div>
  );
};
