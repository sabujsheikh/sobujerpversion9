/**
 * Client API for HR Management Module
 * Same-origin requests are automatically Bearer-authenticated by fetchAuth.
 */

async function extractError(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed.error === 'string') return parsed.error;
    if (parsed && typeof parsed.message === 'string') return parsed.message;
  } catch {
    // Plain text fallback
  }
  return text || `Request failed (${res.status})`;
}

async function apiJson<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    throw new Error(await extractError(res));
  }
  return res.json();
}

export const hrApi = {
  // Dashboard & Settings
  async getDashboard() {
    return apiJson('/api/hr/dashboard');
  },

  async getSettings() {
    return apiJson('/api/hr/settings');
  },

  async updateSettings(settings: Record<string, any>) {
    return apiJson('/api/hr/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
  },

  // Organization
  async getDepartments() {
    return apiJson('/api/hr/departments');
  },

  async createDepartment(data: Record<string, any>) {
    return apiJson('/api/hr/departments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async updateDepartment(id: string, data: Record<string, any>) {
    return apiJson(`/api/hr/departments/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async getDesignations() {
    return apiJson('/api/hr/designations');
  },

  async createDesignation(data: Record<string, any>) {
    return apiJson('/api/hr/designations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async getBranches() {
    return apiJson('/api/hr/branches');
  },

  async createBranch(data: Record<string, any>) {
    return apiJson('/api/hr/branches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async getShifts() {
    return apiJson('/api/hr/shifts');
  },

  async createShift(data: Record<string, any>) {
    return apiJson('/api/hr/shifts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async getHolidays() {
    return apiJson('/api/hr/holidays');
  },

  async createHoliday(data: Record<string, any>) {
    return apiJson('/api/hr/holidays', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async deleteHoliday(id: string) {
    return apiJson(`/api/hr/holidays/${id}`, {
      method: 'DELETE',
    });
  },

  // Employees
  async getEmployees(params?: Record<string, string>) {
    const q = params ? `?${new URLSearchParams(params).toString()}` : '';
    const data = await apiJson(`/api/hr/employees${q}`);
    return Array.isArray(data) ? data : data.items || [];
  },

  async getEmployeeById(id: string) {
    return apiJson(`/api/hr/employees/${id}`);
  },

  async createEmployee(data: Record<string, any>) {
    return apiJson('/api/hr/employees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async updateEmployee(id: string, data: Record<string, any>) {
    return apiJson(`/api/hr/employees/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async addEmployeeDocument(id: string, doc: Record<string, any>) {
    return apiJson(`/api/hr/employees/${id}/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(doc),
    });
  },

  async removeEmployeeDocument(id: string, docId: string) {
    return apiJson(`/api/hr/employees/${id}/documents/${docId}`, {
      method: 'DELETE',
    });
  },

  // Attendance
  async getAttendance(params?: Record<string, string>) {
    const q = params ? `?${new URLSearchParams(params).toString()}` : '';
    return apiJson(`/api/hr/attendance${q}`);
  },

  async getAttendanceLogs(date?: string) {
    return this.getAttendance(date ? { date } : undefined);
  },

  async punchAttendance(data: {
    employee_id: string;
    punch_type: 'in' | 'out';
    method: 'web' | 'mobile' | 'biometric';
    notes?: string;
  }) {
    return apiJson('/api/hr/attendance/punch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async manualAttendance(data: {
    employee_id: string;
    date: string;
    check_in?: string;
    check_out?: string;
    status: string;
    correction_reason: string;
  }) {
    return apiJson('/api/hr/attendance/manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async getRegularizations(params?: Record<string, string>) {
    const q = params ? `?${new URLSearchParams(params).toString()}` : '';
    return apiJson(`/api/hr/attendance/regularizations${q}`);
  },

  async requestRegularization(data: {
    employee_id: string;
    date: string;
    proposed_check_in: string;
    proposed_check_out: string;
    reason: string;
  }) {
    return apiJson('/api/hr/attendance/regularizations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async reviewRegularization(id: string, status: 'approved' | 'rejected', review_notes?: string) {
    return apiJson(`/api/hr/attendance/regularizations/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, review_notes: review_notes || '' }),
    });
  },

  // Leave Management
  async getLeaveTypes() {
    return apiJson('/api/hr/leaves/types');
  },

  async createLeaveType(data: Record<string, any>) {
    return apiJson('/api/hr/leaves/types', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async getLeaveRequests(params?: Record<string, string>) {
    const q = params ? `?${new URLSearchParams(params).toString()}` : '';
    return apiJson(`/api/hr/leaves/requests${q}`);
  },

  async applyLeave(data: {
    employee_id: string;
    leave_type_id: string;
    start_date: string;
    end_date: string;
    reason: string;
  }) {
    return apiJson('/api/hr/leaves/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async reviewLeave(
    id: string,
    action: 'manager_approve' | 'manager_reject' | 'hr_approve' | 'hr_reject',
    notes?: string
  ) {
    return apiJson(`/api/hr/leaves/requests/${id}/review`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, notes: notes || '' }),
    });
  },

  async adjustLeaveBalance(data: {
    employee_id: string;
    leave_type_id: string;
    adjustment_days: number;
    reason: string;
  }) {
    return apiJson('/api/hr/leaves/adjust-balance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  // Salary Advances
  async getSalaryAdvances(employeeId?: string) {
    const q = employeeId ? `?employee_id=${encodeURIComponent(employeeId)}` : '';
    return apiJson(`/api/hr/advances${q}`);
  },

  async requestSalaryAdvance(data: {
    employee_id: string;
    amount: number;
    monthly_installment: number;
    repayment_months: number;
    reason: string;
  }) {
    return apiJson('/api/hr/advances/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async disburseSalaryAdvance(id: string, paymentAccountId: string, paymentDate: string) {
    return apiJson(`/api/hr/advances/${id}/disburse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_account_id: paymentAccountId, payment_date: paymentDate }),
    });
  },

  // Automated Payroll
  async calculateMonthlyPayroll(month: string) {
    return apiJson(`/api/hr/payroll/calculate?month=${encodeURIComponent(month)}`);
  },

  async overridePayrollLine(data: {
    payroll_month: string;
    employee_id: string;
    bonus_commission: number;
    extra_deductions: number;
    override_reason: string;
  }) {
    return apiJson('/api/hr/payroll/override', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async finalizePayrollRun(month: string, paymentAccountId: string, notes?: string) {
    return apiJson('/api/hr/payroll/finalize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month, payment_account_id: paymentAccountId, notes }),
    });
  },

  // Recruitment
  async getJobRequisitions() {
    return apiJson('/api/hr/recruitment/jobs');
  },

  async createJobRequisition(data: Record<string, any>) {
    return apiJson('/api/hr/recruitment/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async updateJobRequisition(id: string, data: Record<string, any>) {
    return apiJson(`/api/hr/recruitment/jobs/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async getCandidates(jobId?: string) {
    const q = jobId ? `?job_id=${encodeURIComponent(jobId)}` : '';
    return apiJson(`/api/hr/recruitment/candidates${q}`);
  },

  async createCandidate(data: Record<string, any>) {
    return apiJson('/api/hr/recruitment/candidates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async updateCandidateStage(id: string, stage: string, notes?: string) {
    return apiJson(`/api/hr/recruitment/candidates/${id}/stage`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage, notes: notes || '' }),
    });
  },

  async hireCandidate(id: string, employeeData: Record<string, any>) {
    return apiJson(`/api/hr/recruitment/candidates/${id}/hire`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(employeeData),
    });
  },

  // Performance
  async getGoals(employeeId?: string) {
    const q = employeeId ? `?employee_id=${encodeURIComponent(employeeId)}` : '';
    return apiJson(`/api/hr/performance/goals${q}`);
  },

  async createGoal(data: Record<string, any>) {
    return apiJson('/api/hr/performance/goals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async updateGoal(id: string, data: Record<string, any>) {
    return apiJson(`/api/hr/performance/goals/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async getPerformanceReviews(employeeId?: string) {
    const q = employeeId ? `?employee_id=${encodeURIComponent(employeeId)}` : '';
    return apiJson(`/api/hr/performance/reviews${q}`);
  },

  async createPerformanceReview(data: Record<string, any>) {
    return apiJson('/api/hr/performance/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  // Offboarding
  async getExits() {
    return apiJson('/api/hr/exits');
  },

  async initiateExit(data: {
    employee_id: string;
    exit_type: string;
    notice_date: string;
    last_working_date: string;
    reason: string;
  }) {
    return apiJson('/api/hr/exits/initiate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async updateExitClearance(id: string, itemIndex: number, cleared: boolean, notes?: string) {
    return apiJson(`/api/hr/exits/${id}/clearance`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_index: itemIndex, cleared, notes: notes || '' }),
    });
  },

  async calculateFnF(id: string) {
    return apiJson(`/api/hr/exits/${id}/calculate-fnf`);
  },

  async settleExit(
    id: string,
    settlementData: {
      unpaid_salary: number;
      leave_encashment_days: number;
      leave_encashment_amount: number;
      loan_deductions: number;
      other_adjustments: number;
      payment_account_id: string;
    }
  ) {
    return apiJson(`/api/hr/exits/${id}/settle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settlementData),
    });
  },

  async getNotifications(userId: string) {
    const res = await fetch(`/api/hr/notifications?user_id=${encodeURIComponent(userId)}`);
    if (!res.ok) return [];
    return res.json();
  },
};
