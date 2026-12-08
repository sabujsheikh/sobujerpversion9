import React, { useState } from 'react';
import { Building2, Briefcase, MapPin, Clock, Calendar, Plus, X, Trash2, AlertCircle } from 'lucide-react';

interface OrganizationTabProps {
  departments: any[];
  designations: any[];
  branches: any[];
  shifts: any[];
  holidays: any[];
  canManageHr?: boolean;
  onCreateDepartment: (data: any) => Promise<void>;
  onCreateDesignation: (data: any) => Promise<void>;
  onCreateBranch: (data: any) => Promise<void>;
  onCreateShift: (data: any) => Promise<void>;
  onCreateHoliday: (data: any) => Promise<void>;
  onDeleteHoliday?: (id: string) => Promise<void>;
}

export const OrganizationTab: React.FC<OrganizationTabProps> = ({
  departments,
  designations,
  branches,
  shifts,
  holidays,
  canManageHr = false,
  onCreateDepartment,
  onCreateDesignation,
  onCreateBranch,
  onCreateShift,
  onCreateHoliday,
  onDeleteHoliday,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'departments' | 'designations' | 'branches' | 'shifts' | 'holidays'>(
    'departments'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmHolidayDeleteId, setConfirmHolidayDeleteId] = useState<string | null>(null);

  const [showDeptModal, setShowDeptModal] = useState(false);
  const [deptForm, setDeptForm] = useState({ name: '', code: '', description: '' });

  const [showDesigModal, setShowDesigModal] = useState(false);
  const [desigForm, setDesigForm] = useState({
    title: '',
    department_id: departments[0]?.id || '',
    department_name: departments[0]?.name || '',
    description: '',
  });

  const [showBranchModal, setShowBranchModal] = useState(false);
  const [branchForm, setBranchForm] = useState({
    name: '',
    code: '',
    address: '',
    phone: '',
    is_headquarters: false,
  });

  const [showShiftModal, setShowShiftModal] = useState(false);
  const [shiftForm, setShiftForm] = useState({
    name: '',
    start_time: '10:00',
    end_time: '19:00',
    late_grace_minutes: 15,
    half_day_threshold_minutes: 240,
  });

  const [showHolidayModal, setShowHolidayModal] = useState(false);
  const [holidayForm, setHolidayForm] = useState({
    name: '',
    date: new Date().toISOString().slice(0, 10),
    type: 'national',
    description: '',
  });

  const handleSaveDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await onCreateDepartment(deptForm);
      setShowDeptModal(false);
      setDeptForm({ name: '', code: '', description: '' });
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to create department.');
    }
  };

  const handleSaveDesig = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await onCreateDesignation(desigForm);
      setShowDesigModal(false);
      setDesigForm({
        title: '',
        department_id: departments[0]?.id || '',
        department_name: departments[0]?.name || '',
        description: '',
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to create designation.');
    }
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await onCreateBranch(branchForm);
      setShowBranchModal(false);
      setBranchForm({ name: '', code: '', address: '', phone: '', is_headquarters: false });
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to create branch.');
    }
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await onCreateShift(shiftForm);
      setShowShiftModal(false);
      setShiftForm({
        name: '',
        start_time: '10:00',
        end_time: '19:00',
        late_grace_minutes: 15,
        half_day_threshold_minutes: 240,
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to create shift.');
    }
  };

  const handleSaveHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await onCreateHoliday(holidayForm);
      setShowHolidayModal(false);
      setHolidayForm({ name: '', date: new Date().toISOString().slice(0, 10), type: 'national', description: '' });
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to add holiday.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'departments', label: 'Departments', icon: Building2 },
            { id: 'designations', label: 'Designations', icon: Briefcase },
            { id: 'branches', label: 'Branches', icon: MapPin },
            { id: 'shifts', label: 'Shifts', icon: Clock },
            { id: 'holidays', label: 'Holidays', icon: Calendar },
          ].map(tab => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id as any)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition flex items-center gap-1.5 ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {canManageHr && (
          <div>
            {activeSubTab === 'departments' && (
              <button
                type="button"
                onClick={() => setShowDeptModal(true)}
                className="px-3 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Department
              </button>
            )}
            {activeSubTab === 'designations' && (
              <button
                type="button"
                onClick={() => {
                  setDesigForm(f => ({
                    ...f,
                    department_id: f.department_id || departments[0]?.id || '',
                    department_name: f.department_name || departments[0]?.name || '',
                  }));
                  setShowDesigModal(true);
                }}
                className="px-3 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Designation
              </button>
            )}
            {activeSubTab === 'branches' && (
              <button
                type="button"
                onClick={() => setShowBranchModal(true)}
                className="px-3 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Branch
              </button>
            )}
            {activeSubTab === 'shifts' && (
              <button
                type="button"
                onClick={() => setShowShiftModal(true)}
                className="px-3 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Shift
              </button>
            )}
            {activeSubTab === 'holidays' && (
              <button
                type="button"
                onClick={() => setShowHolidayModal(true)}
                className="px-3 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Holiday
              </button>
            )}
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="px-3.5 py-2 rounded-md border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)] text-xs flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {activeSubTab === 'departments' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {departments.map(dept => (
            <div key={dept.id} className="bg-[var(--card)] p-4 rounded-lg border border-[var(--border)] space-y-1.5">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-[var(--text)] text-xs">{dept.name}</h4>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold font-num bg-[var(--surface-sunken)] text-[var(--text-secondary)] uppercase">
                  {dept.code}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)]">{dept.description || 'Department unit'}</p>
            </div>
          ))}
        </div>
      )}

      {activeSubTab === 'designations' && (
        <div className="dense-table-container">
          <div className="dense-table-scroll overflow-x-auto">
            <table className="dense-table w-full min-w-[680px]">
            <thead>
              <tr>
                <th>Title</th>
                <th>Department</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {designations.map(desig => (
                <tr key={desig.id}>
                  <td className="font-semibold text-[var(--text)]">{desig.title || desig.name}</td>
                  <td className="text-[var(--text-secondary)]">{desig.department_name || 'General'}</td>
                  <td className="text-[var(--text-muted)]">{desig.description || '--'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {activeSubTab === 'branches' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {branches.map(branch => (
            <div key={branch.id} className="bg-[var(--card)] p-4 rounded-lg border border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-[var(--text)] text-xs">{branch.name}</h4>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold font-num bg-[var(--surface-sunken)] text-[var(--text-secondary)] uppercase">
                  {branch.code}
                </span>
              </div>
              <div className="text-xs text-[var(--text-secondary)] flex items-start gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mt-0.5" />
                <span>{branch.address}</span>
              </div>
              <div className="pt-2 border-t border-[var(--border)] flex justify-between text-[11px] text-[var(--text-muted)]">
                <span>{branch.is_headquarters ? 'Headquarters' : 'Branch / Hub'}</span>
                {branch.phone && <span className="font-num">{branch.phone}</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {activeSubTab === 'shifts' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {shifts.map(shift => (
            <div key={shift.id} className="bg-[var(--card)] p-4 rounded-lg border border-[var(--border)] space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-[var(--text)] text-xs">{shift.name}</h4>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--status-green)]/15 text-[var(--status-green)] uppercase">
                  {shift.active !== false ? 'Active' : 'Inactive'}
                </span>
              </div>
              <div className="text-base font-semibold font-num text-[var(--text)] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>
                  {shift.start_time} – {shift.end_time}
                </span>
              </div>
              <div className="space-y-1 text-xs text-[var(--text-secondary)] border-t border-[var(--border)] pt-2">
                <div className="flex justify-between">
                  <span>Late Grace Period</span>
                  <span className="font-num font-medium text-[var(--text)]">{shift.late_grace_minutes} min</span>
                </div>
                <div className="flex justify-between">
                  <span>Half-Day Threshold</span>
                  <span className="font-num font-medium text-[var(--text)]">
                    {((shift.half_day_threshold_minutes || 240) / 60).toFixed(1)} hrs
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeSubTab === 'holidays' && (
        <div className="dense-table-container">
          <div className="dense-table-scroll overflow-x-auto">
            <table className="dense-table w-full min-w-[680px]">
            <thead>
              <tr>
                <th>Holiday</th>
                <th>Date</th>
                <th>Category</th>
                <th>Description</th>
                {canManageHr && onDeleteHoliday && <th className="text-right">Action</th>}
              </tr>
            </thead>
            <tbody>
              {holidays.map(h => (
                <tr key={h.id}>
                  <td className="font-semibold text-[var(--text)]">{h.name}</td>
                  <td className="font-num text-[var(--text-secondary)]">{h.date}</td>
                  <td>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase bg-[var(--surface-sunken)] text-[var(--text-secondary)]">
                      {h.type || 'company'}
                    </span>
                  </td>
                  <td className="text-[var(--text-muted)]">{h.description || '--'}</td>
                  {canManageHr && onDeleteHoliday && (
                    <td className="text-right">
                      {confirmHolidayDeleteId === h.id ? (
                        <span className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteHoliday(h.id);
                              setConfirmHolidayDeleteId(null);
                            }}
                            className="px-2 py-0.5 rounded bg-[var(--status-red)] text-white text-[11px] font-semibold"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmHolidayDeleteId(null)}
                            className="px-2 py-0.5 rounded border border-[var(--border)] text-[var(--text-secondary)] text-[11px]"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmHolidayDeleteId(h.id)}
                          className="p-1 text-[var(--text-muted)] hover:text-[var(--status-red)] rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* Add Dept Modal */}
      {showDeptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Add Department</h3>
              <button type="button" onClick={() => setShowDeptModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDept} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Name *</label>
                <input
                  type="text"
                  required
                  value={deptForm.name}
                  onChange={e => setDeptForm({ ...deptForm, name: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Code</label>
                <input
                  type="text"
                  value={deptForm.code}
                  onChange={e => setDeptForm({ ...deptForm, code: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Description</label>
                <input
                  type="text"
                  value={deptForm.description}
                  onChange={e => setDeptForm({ ...deptForm, description: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowDeptModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Designation Modal */}
      {showDesigModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Add Designation</h3>
              <button type="button" onClick={() => setShowDesigModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDesig} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={desigForm.title}
                  onChange={e => setDesigForm({ ...desigForm, title: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Department</label>
                <select
                  value={desigForm.department_id}
                  onChange={e => {
                    const d = departments.find(x => x.id === e.target.value);
                    setDesigForm({
                      ...desigForm,
                      department_id: e.target.value,
                      department_name: d?.name || '',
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
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Description</label>
                <input
                  type="text"
                  value={desigForm.description}
                  onChange={e => setDesigForm({ ...desigForm, description: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowDesigModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Branch Modal */}
      {showBranchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)] max-h-[92dvh] overflow-y-auto">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Add Branch</h3>
              <button type="button" onClick={() => setShowBranchModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveBranch} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Branch Name *</label>
                  <input
                    type="text"
                    required
                    value={branchForm.name}
                    onChange={e => setBranchForm({ ...branchForm, name: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Code</label>
                  <input
                    type="text"
                    value={branchForm.code}
                    onChange={e => setBranchForm({ ...branchForm, code: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Address *</label>
                <input
                  type="text"
                  required
                  value={branchForm.address}
                  onChange={e => setBranchForm({ ...branchForm, address: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Phone</label>
                <input
                  type="text"
                  value={branchForm.phone}
                  onChange={e => setBranchForm({ ...branchForm, phone: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>
              <label className="flex items-center gap-2 text-[var(--text)]">
                <input
                  type="checkbox"
                  checked={branchForm.is_headquarters}
                  onChange={e => setBranchForm({ ...branchForm, is_headquarters: e.target.checked })}
                />
                Headquarters
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowBranchModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Shift Modal */}
      {showShiftModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Add Shift</h3>
              <button type="button" onClick={() => setShowShiftModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveShift} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Shift Name *</label>
                <input
                  type="text"
                  required
                  value={shiftForm.name}
                  onChange={e => setShiftForm({ ...shiftForm, name: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Start Time</label>
                  <input
                    type="time"
                    required
                    value={shiftForm.start_time}
                    onChange={e => setShiftForm({ ...shiftForm, start_time: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">End Time</label>
                  <input
                    type="time"
                    required
                    value={shiftForm.end_time}
                    onChange={e => setShiftForm({ ...shiftForm, end_time: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Grace Period (Min)</label>
                  <input
                    type="number"
                    min={0}
                    value={shiftForm.late_grace_minutes}
                    onChange={e => setShiftForm({ ...shiftForm, late_grace_minutes: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Half-Day Min (Min)</label>
                  <input
                    type="number"
                    min={60}
                    step={30}
                    value={shiftForm.half_day_threshold_minutes}
                    onChange={e => setShiftForm({ ...shiftForm, half_day_threshold_minutes: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowShiftModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Holiday Modal */}
      {showHolidayModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Add Holiday</h3>
              <button type="button" onClick={() => setShowHolidayModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveHoliday} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Holiday Name *</label>
                <input
                  type="text"
                  required
                  value={holidayForm.name}
                  onChange={e => setHolidayForm({ ...holidayForm, name: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={holidayForm.date}
                    onChange={e => setHolidayForm({ ...holidayForm, date: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Type</label>
                  <select
                    value={holidayForm.type}
                    onChange={e => setHolidayForm({ ...holidayForm, type: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  >
                    <option value="national">National</option>
                    <option value="religious">Religious</option>
                    <option value="company">Company</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Description</label>
                <input
                  type="text"
                  value={holidayForm.description}
                  onChange={e => setHolidayForm({ ...holidayForm, description: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowHolidayModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
