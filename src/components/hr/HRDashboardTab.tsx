import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  CheckCircle2,
  Clock,
  Calendar,
  AlertCircle,
  DollarSign,
  ArrowRight,
  Briefcase,
  ShieldAlert,
  LogIn,
  LogOut,
  CalendarDays,
} from 'lucide-react';

interface HRDashboardTabProps {
  stats: any;
  employees: any[];
  linkedEmployee?: any;
  attendanceToday: any[];
  pendingLeaves: any[];
  pendingAdvances: any[];
  pendingRegularizations: any[];
  canViewSalary?: boolean;
  onNavigateTab: (tab: string) => void;
  onClockPunch: (type: 'in' | 'out', notes?: string, empId?: string) => Promise<void>;
}

export const HRDashboardTab: React.FC<HRDashboardTabProps> = ({
  stats,
  employees,
  linkedEmployee,
  attendanceToday,
  pendingLeaves,
  pendingAdvances,
  pendingRegularizations,
  canViewSalary = false,
  onNavigateTab,
  onClockPunch,
}) => {
  const [punching, setPunching] = useState(false);
  const [punchNotes, setPunchNotes] = useState('');
  const [punchMessage, setPunchMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [currentTime, setCurrentTime] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const userTodayRecord = linkedEmployee
    ? attendanceToday.find(a => a.employee_id === linkedEmployee.id)
    : null;
  const isPunchedIn = Boolean(userTodayRecord?.check_in && !userTodayRecord?.check_out);

  const handlePunch = async (type: 'in' | 'out') => {
    try {
      setPunching(true);
      setPunchMessage(null);
      await onClockPunch(type, punchNotes, linkedEmployee?.id);
      setPunchNotes('');
      setPunchMessage({
        type: 'success',
        text: type === 'in' ? 'Clock-in recorded.' : 'Clock-out recorded.',
      });
    } catch (err: any) {
      setPunchMessage({ type: 'error', text: err.message || 'Punch failed' });
    } finally {
      setPunching(false);
    }
  };

  // Real expiring documents / probation / contracts within next 30 days
  const expiringAlerts = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const limitDate = new Date();
    limitDate.setDate(limitDate.getDate() + 30);
    const limitStr = limitDate.toISOString().slice(0, 10);

    const items: { employee_id: string; employee_name: string; label: string; date: string }[] = [];
    employees.forEach(emp => {
      emp.documents?.forEach((doc: any) => {
        if (doc.expiry_date && doc.expiry_date >= todayStr && doc.expiry_date <= limitStr) {
          items.push({
            employee_id: emp.id,
            employee_name: emp.name,
            label: doc.title || doc.doc_type,
            date: doc.expiry_date,
          });
        }
      });
      if (emp.probation_end_date && emp.probation_end_date >= todayStr && emp.probation_end_date <= limitStr) {
        items.push({
          employee_id: emp.id,
          employee_name: emp.name,
          label: 'Probation End',
          date: emp.probation_end_date,
        });
      }
      if (emp.contract_end_date && emp.contract_end_date >= todayStr && emp.contract_end_date <= limitStr) {
        items.push({
          employee_id: emp.id,
          employee_name: emp.name,
          label: 'Contract Renewal',
          date: emp.contract_end_date,
        });
      }
    });
    return items.sort((a, b) => a.date.localeCompare(b.date));
  }, [employees]);

  // Real upcoming birthdays in current / next 30 days
  const upcomingBirthdays = useMemo(() => {
    const today = new Date();
    const curYear = today.getFullYear();
    const list: { name: string; designation: string; dob: string; daysUntil: number }[] = [];
    employees.forEach(emp => {
      if (!emp.dob) return;
      const parts = String(emp.dob).split('-');
      if (parts.length < 3) return;
      const m = Number(parts[1]) - 1;
      const d = Number(parts[2]);
      let nextBday = new Date(curYear, m, d);
      const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      if (nextBday < startToday) {
        nextBday = new Date(curYear + 1, m, d);
      }
      const daysUntil = Math.round((nextBday.getTime() - startToday.getTime()) / 86400000);
      if (daysUntil >= 0 && daysUntil <= 30) {
        list.push({
          name: emp.name,
          designation: emp.designation || 'Staff',
          dob: emp.dob,
          daysUntil,
        });
      }
    });
    return list.sort((a, b) => a.daysUntil - b.daysUntil);
  }, [employees]);

  const activeCount = stats?.active_employees ?? employees.length;
  const attendanceRate = activeCount
    ? Math.round(((stats?.present_today || 0) / activeCount) * 100)
    : 0;

  const totalPending =
    pendingLeaves.length +
    (canViewSalary ? pendingAdvances.length : 0) +
    pendingRegularizations.length;

  return (
    <div className="space-y-4">
      {/* Formal Attendance Terminal Bar */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Time & Attendance Clock
            </div>
            <div className="text-xl font-semibold text-[var(--text)] font-num mt-0.5 flex items-baseline gap-2.5">
              <span>{currentTime}</span>
              <span className="text-xs font-normal text-[var(--text-secondary)]">
                {new Date().toLocaleDateString('en-GB', {
                  weekday: 'short',
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
            </div>
          </div>

          {linkedEmployee && (
            <div className="pl-4 border-l border-[var(--border)] text-xs">
              <div className="font-semibold text-[var(--text)]">{linkedEmployee.name}</div>
              <div className="text-[var(--text-muted)]">
                {linkedEmployee.designation || 'Staff'}
                {userTodayRecord?.check_in && (
                  <span className="font-num ml-2 text-[var(--text-secondary)]">
                    · In {userTodayRecord.check_in}
                    {userTodayRecord.check_out ? ` · Out ${userTodayRecord.check_out}` : ''}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="Shift note (optional)"
            value={punchNotes}
            onChange={e => setPunchNotes(e.target.value)}
            className="text-xs bg-[var(--surface)] text-[var(--text)] px-3 py-1.5 rounded-md border border-[var(--border)] focus:outline-none focus:border-[var(--accent)] w-48"
          />
          <button
            type="button"
            onClick={() => handlePunch('in')}
            disabled={punching || isPunchedIn || !linkedEmployee}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition ${
              isPunchedIn || !linkedEmployee
                ? 'bg-[var(--surface-sunken)] text-[var(--text-muted)] border border-[var(--border)] cursor-not-allowed'
                : 'bg-[var(--status-green)] text-white hover:opacity-90'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" />
            {isPunchedIn ? 'Clocked In' : 'Clock In'}
          </button>
          <button
            type="button"
            onClick={() => handlePunch('out')}
            disabled={punching || !isPunchedIn || !linkedEmployee}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition ${
              !isPunchedIn || !linkedEmployee
                ? 'bg-[var(--surface-sunken)] text-[var(--text-muted)] border border-[var(--border)] cursor-not-allowed'
                : 'bg-[var(--status-red)] text-white hover:opacity-90'
            }`}
          >
            <LogOut className="w-3.5 h-3.5" />
            Clock Out
          </button>
        </div>
      </div>

      {punchMessage && (
        <div
          className={`px-3.5 py-2 rounded-md border text-xs flex items-center gap-2 ${
            punchMessage.type === 'error'
              ? 'border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]'
              : 'border-[var(--status-green)]/30 bg-[var(--status-green)]/10 text-[var(--status-green)]'
          }`}
        >
          {punchMessage.type === 'error' ? <AlertCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          <span>{punchMessage.text}</span>
        </div>
      )}

      {/* Key Metrics Strip */}
      <div className={`grid grid-cols-2 md:grid-cols-3 ${canViewSalary ? 'lg:grid-cols-6' : 'lg:grid-cols-5'} gap-3`}>
        <button
          type="button"
          onClick={() => onNavigateTab('employees')}
          className="text-left bg-[var(--card)] px-4 py-3 rounded-lg border border-[var(--border)] hover:border-[var(--accent)] transition"
        >
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[11px] font-medium uppercase tracking-wider">Headcount</span>
            <Users className="w-3.5 h-3.5" />
          </div>
          <div className="text-xl font-semibold text-[var(--text)] font-num mt-1">{stats?.total_employees || 0}</div>
          <div className="text-[11px] text-[var(--text-muted)] font-num mt-0.5">{activeCount} active</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('attendance')}
          className="text-left bg-[var(--card)] px-4 py-3 rounded-lg border border-[var(--border)] hover:border-[var(--accent)] transition"
        >
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[11px] font-medium uppercase tracking-wider">Present Today</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-green)]" />
          </div>
          <div className="text-xl font-semibold text-[var(--status-green)] font-num mt-1">{stats?.present_today || 0}</div>
          <div className="text-[11px] text-[var(--text-muted)] font-num mt-0.5">{attendanceRate}% attendance</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('attendance')}
          className="text-left bg-[var(--card)] px-4 py-3 rounded-lg border border-[var(--border)] hover:border-[var(--accent)] transition"
        >
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[11px] font-medium uppercase tracking-wider">Late Arrivals</span>
            <Clock className="w-3.5 h-3.5 text-[var(--status-amber)]" />
          </div>
          <div className="text-xl font-semibold text-[var(--status-amber)] font-num mt-1">{stats?.late_today || 0}</div>
          <div className="text-[11px] text-[var(--text-muted)] font-num mt-0.5">
            {pendingRegularizations.length} regularizations
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('leaves')}
          className="text-left bg-[var(--card)] px-4 py-3 rounded-lg border border-[var(--border)] hover:border-[var(--accent)] transition"
        >
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[11px] font-medium uppercase tracking-wider">On Leave</span>
            <Calendar className="w-3.5 h-3.5 text-[var(--status-teal)]" />
          </div>
          <div className="text-xl font-semibold text-[var(--text)] font-num mt-1">{stats?.on_leave_today || 0}</div>
          <div className="text-[11px] text-[var(--text-muted)] font-num mt-0.5">
            {pendingLeaves.length} pending review
          </div>
        </button>

        {canViewSalary && (
          <button
            type="button"
            onClick={() => onNavigateTab('payroll')}
            className="text-left bg-[var(--card)] px-4 py-3 rounded-lg border border-[var(--border)] hover:border-[var(--accent)] transition"
          >
            <div className="flex items-center justify-between text-[var(--text-muted)]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Open Advances</span>
              <DollarSign className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
            </div>
            <div className="text-xl font-semibold text-[var(--text)] font-num mt-1">{pendingAdvances.length}</div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Awaiting disbursement</div>
          </button>
        )}

        <button
          type="button"
          onClick={() => onNavigateTab('recruitment')}
          className="text-left bg-[var(--card)] px-4 py-3 rounded-lg border border-[var(--border)] hover:border-[var(--accent)] transition"
        >
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[11px] font-medium uppercase tracking-wider">Requisitions</span>
            <Briefcase className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
          </div>
          <div className="text-xl font-semibold text-[var(--text)] font-num mt-1">{stats?.open_positions || 0}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Open positions</div>
        </button>
      </div>

      {/* Main Split: Action Queue + Daily Roll Call */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Pending Action Queue */}
        <div className="bg-[var(--card)] rounded-lg border border-[var(--border)] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface)] flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text)]">Pending Approvals</span>
            <span className="text-[11px] font-num font-semibold px-2 py-0.5 rounded bg-[var(--surface-sunken)] text-[var(--text-secondary)]">
              {totalPending} Open
            </span>
          </div>

          <div className="divide-y divide-[var(--border)] overflow-y-auto max-h-96">
            {totalPending === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">No pending approvals.</div>
            ) : (
              <>
                {pendingLeaves.map((l: any) => (
                  <div key={l.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--text)] truncate">{l.employee_name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-sunken)] text-[var(--text-secondary)] font-medium">
                          {l.leave_type_name || l.leave_type_id}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] font-num mt-0.5 truncate">
                        {l.start_date} – {l.end_date} ({l.total_days ?? l.days ?? 1}d) · {l.reason || 'No remarks'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('leaves')}
                      className="text-xs px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text)] font-medium flex items-center gap-1 shrink-0"
                    >
                      Review <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                ))}

                {canViewSalary &&
                  pendingAdvances.map((adv: any) => (
                    <div key={adv.id} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-[var(--text)] truncate">{adv.employee_name}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--status-amber)]/15 text-[var(--status-amber)] font-semibold font-num">
                            Advance ৳{Number(adv.amount || 0).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] font-num mt-0.5 truncate">
                          {String(adv.created_at || '').slice(0, 10)} · {adv.reason || 'Salary advance'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('payroll')}
                        className="text-xs px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text)] font-medium flex items-center gap-1 shrink-0"
                      >
                        Process <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  ))}

                {pendingRegularizations.map((reg: any) => (
                  <div key={reg.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--text)] truncate">{reg.employee_name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-sunken)] text-[var(--text-secondary)] font-medium font-num">
                          Regularization · {reg.date}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] font-num mt-0.5 truncate">
                        {reg.proposed_check_in || '--:--'} – {reg.proposed_check_out || '--:--'} · {reg.reason}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('attendance')}
                      className="text-xs px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text)] font-medium flex items-center gap-1 shrink-0"
                    >
                      Verify <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>

        {/* Today's Roll Call */}
        <div className="bg-[var(--card)] rounded-lg border border-[var(--border)] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface)] flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text)]">Today&apos;s Roll Call</span>
            <button
              type="button"
              onClick={() => onNavigateTab('attendance')}
              className="text-xs text-[var(--accent)] hover:underline font-medium flex items-center gap-1"
            >
              Attendance Log <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="overflow-y-auto max-h-96 divide-y divide-[var(--border)]">
            {attendanceToday.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">No punches recorded today.</div>
            ) : (
              attendanceToday.map((att: any) => (
                <div key={att.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[var(--text)]">{att.employee_name}</div>
                    <div className="text-[11px] text-[var(--text-muted)] font-num">
                      In {att.check_in || '--:--'}
                      {att.check_out ? ` · Out ${att.check_out}` : ' · Active'}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded uppercase ${
                      att.status === 'present'
                        ? 'bg-[var(--status-green)]/15 text-[var(--status-green)]'
                        : att.status === 'late'
                        ? 'bg-[var(--status-amber)]/15 text-[var(--status-amber)]'
                        : att.status === 'half_day'
                        ? 'bg-[var(--status-teal)]/15 text-[var(--status-teal)]'
                        : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {String(att.status || '').replace('_', ' ')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Compliance & Milestones */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[var(--card)] rounded-lg border border-[var(--border)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface)] flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text)] flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-[var(--status-amber)]" />
              Document &amp; Contract Expiries (30 Days)
            </span>
            <span className="text-[11px] font-num text-[var(--text-muted)]">{expiringAlerts.length}</span>
          </div>
          <div className="p-4">
            {expiringAlerts.length > 0 ? (
              <div className="space-y-2">
                {expiringAlerts.map((item, idx) => (
                  <div
                    key={`${item.employee_id}-${idx}`}
                    className="px-3 py-2 rounded-md bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[var(--text)]">{item.employee_name}</span>
                      <span className="text-[var(--text-muted)] ml-1.5">· {item.label}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-num text-[var(--status-amber)] font-medium">{item.date}</span>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('employees')}
                        className="px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--surface-hover)] text-[11px]"
                      >
                        Directory
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">No document or contract expiries within 30 days.</div>
            )}
          </div>
        </div>

        <div className="bg-[var(--card)] rounded-lg border border-[var(--border)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface)] flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text)] flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              Upcoming Birthdays (30 Days)
            </span>
            <span className="text-[11px] font-num text-[var(--text-muted)]">{upcomingBirthdays.length}</span>
          </div>
          <div className="p-4">
            {upcomingBirthdays.length > 0 ? (
              <div className="space-y-2">
                {upcomingBirthdays.map((b, idx) => (
                  <div
                    key={`${b.name}-${idx}`}
                    className="px-3 py-2 rounded-md bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[var(--text)]">{b.name}</span>
                      <span className="text-[var(--text-muted)] ml-1.5">· {b.designation}</span>
                    </div>
                    <span className="font-num text-[var(--text-secondary)]">
                      {b.daysUntil === 0 ? 'Today' : `${b.dob.slice(5)} (${b.daysUntil}d)`}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">No employee birthdays in the next 30 days.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
