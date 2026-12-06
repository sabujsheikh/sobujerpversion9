import React, { useState } from 'react';
import {
  Search,
  Plus,
  FileText,
  Eye,
  Edit2,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';

interface EmployeesTabProps {
  employees: any[];
  departments: any[];
  designations: any[];
  branches: any[];
  shifts: any[];
  canViewSalary?: boolean;
  canManageHr?: boolean;
  onCreateEmployee: (data: any) => Promise<void>;
  onUpdateEmployee: (id: string, data: any) => Promise<void>;
  onAddDocument: (id: string, doc: any) => Promise<any>;
  onRemoveDocument: (id: string, docId: string) => Promise<void>;
}

export const EmployeesTab: React.FC<EmployeesTabProps> = ({
  employees,
  departments,
  designations,
  branches,
  shifts,
  canViewSalary = false,
  canManageHr = false,
  onCreateEmployee,
  onUpdateEmployee,
  onAddDocument,
  onRemoveDocument,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [showAddModal, setShowAddModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState<any | null>(null);
  const [viewingEmp, setViewingEmp] = useState<any | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    designation_id: '',
    designation: '',
    department_id: '',
    department_name: '',
    branch_id: '',
    branch_name: '',
    shift_id: '',
    shift_name: '',
    employment_type: 'full_time',
    employment_status: 'active',
    joined_date: new Date().toISOString().slice(0, 10),
    base_salary: 25000,
    disbursement_method: 'bank',
    bank_account_no: '',
    bank_name: '',
    bkash_number: '',
    nid_passport: '',
    dob: '',
    gender: 'male',
    address: '',
    emergency_name: '',
    emergency_phone: '',
    emergency_relation: '',
  });

  // Document form inside profile modal
  const [newDocType, setNewDocType] = useState('nid_passport');
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocExpiry, setNewDocExpiry] = useState('');
  const [docError, setDocError] = useState<string | null>(null);
  const [confirmDocDeleteId, setConfirmDocDeleteId] = useState<string | null>(null);

  const openAddModal = () => {
    const defDept = departments[0];
    const defDesig = designations[0];
    const defBranch = branches[0];
    const defShift = shifts[0];
    setFormData({
      name: '',
      phone: '',
      email: '',
      designation_id: defDesig?.id || '',
      designation: defDesig?.title || 'Sales Executive',
      department_id: defDept?.id || '',
      department_name: defDept?.name || 'Showroom & Retail Sales',
      branch_id: defBranch?.id || '',
      branch_name: defBranch?.name || 'Banani Main Flagship',
      shift_id: defShift?.id || '',
      shift_name: defShift?.name || 'Showroom Retail Shift',
      employment_type: 'full_time',
      employment_status: 'active',
      joined_date: new Date().toISOString().slice(0, 10),
      base_salary: 25000,
      disbursement_method: 'bank',
      bank_account_no: '',
      bank_name: '',
      bkash_number: '',
      nid_passport: '',
      dob: '',
      gender: 'male',
      address: '',
      emergency_name: '',
      emergency_phone: '',
      emergency_relation: '',
    });
    setEditingEmp(null);
    setFormError(null);
    setShowAddModal(true);
  };

  const openEditModal = (emp: any) => {
    setEditingEmp(emp);
    setFormData({
      name: emp.name || '',
      phone: emp.phone || '',
      email: emp.email || '',
      designation_id: emp.designation_id || '',
      designation: emp.designation || '',
      department_id: emp.department_id || '',
      department_name: emp.department_name || '',
      branch_id: emp.branch_id || '',
      branch_name: emp.branch_name || '',
      shift_id: emp.shift_id || '',
      shift_name: emp.shift_name || '',
      employment_type: emp.employment_type || 'full_time',
      employment_status: emp.employment_status || (emp.active ? 'active' : 'terminated'),
      joined_date: emp.joined_date || '',
      base_salary: Number(emp.base_salary || 0),
      disbursement_method: emp.disbursement_method || 'bank',
      bank_account_no: emp.bank_account_no || '',
      bank_name: emp.bank_name || '',
      bkash_number: emp.bkash_number || '',
      nid_passport: emp.nid_passport || '',
      dob: emp.dob || '',
      gender: emp.gender || 'male',
      address: emp.address || '',
      emergency_name: emp.emergency_contact?.name || '',
      emergency_phone: emp.emergency_contact?.phone || '',
      emergency_relation: emp.emergency_contact?.relation || '',
    });
    setFormError(null);
    setShowAddModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const payload = {
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        email: formData.email.trim() || undefined,
        designation_id: formData.designation_id || undefined,
        designation: formData.designation,
        department_id: formData.department_id || undefined,
        department_name: formData.department_name,
        branch_id: formData.branch_id || undefined,
        branch_name: formData.branch_name,
        shift_id: formData.shift_id || undefined,
        shift_name: formData.shift_name,
        employment_type: formData.employment_type,
        employment_status: formData.employment_status,
        active: !['resigned', 'terminated'].includes(formData.employment_status),
        joined_date: formData.joined_date,
        base_salary: Number(formData.base_salary || 0),
        disbursement_method: formData.disbursement_method,
        bank_account_no: formData.bank_account_no || undefined,
        bank_name: formData.bank_name || undefined,
        bkash_number: formData.bkash_number || undefined,
        nid_passport: formData.nid_passport || undefined,
        dob: formData.dob || undefined,
        gender: formData.gender,
        address: formData.address || undefined,
        emergency_contact:
          formData.emergency_name || formData.emergency_phone
            ? {
                name: formData.emergency_name,
                relation: formData.emergency_relation,
                phone: formData.emergency_phone,
              }
            : undefined,
      };
      if (editingEmp) {
        await onUpdateEmployee(editingEmp.id, payload);
      } else {
        await onCreateEmployee(payload);
      }
      setShowAddModal(false);
    } catch (err: any) {
      setFormError(err.message || 'Failed to save employee record.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadDoc = async (empId: string) => {
    if (!newDocTitle.trim()) {
      setDocError('Enter a document title.');
      return;
    }
    setDocError(null);
    try {
      const safeSlug = newDocTitle.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const created = await onAddDocument(empId, {
        title: newDocTitle.trim(),
        doc_type: newDocType,
        file_name: `${safeSlug}.pdf`,
        file_url: `/docs/${safeSlug}.pdf`,
        expiry_date: newDocExpiry || undefined,
      });
      setNewDocTitle('');
      setNewDocExpiry('');
      if (viewingEmp) {
        const nextDocs = [...(viewingEmp.documents || [])];
        if (created && typeof created === 'object' && 'id' in (created as any)) {
          nextDocs.push(created);
        }
        setViewingEmp({ ...viewingEmp, documents: nextDocs });
      }
    } catch (err: any) {
      setDocError(err.message || 'Document upload failed.');
    }
  };

  const handleRemoveDoc = async (empId: string, docId: string) => {
    try {
      await onRemoveDocument(empId, docId);
      setConfirmDocDeleteId(null);
      if (viewingEmp) {
        setViewingEmp({
          ...viewingEmp,
          documents: (viewingEmp.documents || []).filter((d: any) => d.id !== docId),
        });
      }
    } catch (err: any) {
      setDocError(err.message || 'Failed to delete document.');
    }
  };

  const filteredEmployees = employees.filter(e => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      !q ||
      e.name?.toLowerCase().includes(q) ||
      e.employee_id_code?.toLowerCase().includes(q) ||
      e.phone?.includes(searchTerm) ||
      e.email?.toLowerCase().includes(q) ||
      e.designation?.toLowerCase().includes(q);
    const matchesDept = !deptFilter || e.department_id === deptFilter || e.department_name === deptFilter;
    const empStatus = e.employment_status || (e.active ? 'active' : 'terminated');
    const matchesStatus = !statusFilter || empStatus === statusFilter;
    return matchesSearch && matchesDept && matchesStatus;
  });

  const activeViewingEmp = viewingEmp ? employees.find(e => e.id === viewingEmp.id) || viewingEmp : null;

  return (
    <div className="space-y-4">
      {/* Filter & Action Toolbar */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search name, code, phone, role..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <select
            value={deptFilter}
            onChange={e => setDeptFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
          >
            <option value="">All Departments</option>
            {departments.map((d: any) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="on_leave">On Leave</option>
            <option value="suspended">Suspended</option>
            <option value="resigned">Resigned</option>
            <option value="terminated">Terminated</option>
          </select>
        </div>

        {canManageHr && (
          <button
            type="button"
            onClick={openAddModal}
            className="flex items-center justify-center gap-1.5 px-3.5 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold transition"
          >
            <Plus className="w-3.5 h-3.5" /> Add Employee
          </button>
        )}
      </div>

      {/* Directory Table */}
      <div className="dense-table-container">
        <div className="dense-table-scroll overflow-x-auto">
          <table className="dense-table w-full min-w-[860px]">
          <thead>
            <tr>
              <th>Code</th>
              <th>Employee</th>
              <th>Designation / Department</th>
              <th>Branch</th>
              <th>Phone</th>
              {canViewSalary && <th className="text-right">Base Salary</th>}
              {canViewSalary && <th>Payout</th>}
              <th>Status</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredEmployees.length === 0 ? (
              <tr>
                <td colSpan={canViewSalary ? 9 : 7} className="py-10 text-center text-[var(--text-muted)]">
                  No employees match current filters.
                </td>
              </tr>
            ) : (
              filteredEmployees.map(emp => {
                const status = emp.employment_status || (emp.active ? 'active' : 'terminated');
                return (
                  <tr key={emp.id}>
                    <td className="font-num font-semibold text-[var(--text-secondary)]">
                      {emp.employee_id_code || emp.id}
                    </td>
                    <td>
                      <div className="font-semibold text-[var(--text)]">{emp.name}</div>
                      {emp.email && <div className="text-[11px] text-[var(--text-muted)]">{emp.email}</div>}
                    </td>
                    <td>
                      <div className="text-[var(--text)]">{emp.designation || 'Staff'}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">{emp.department_name || 'General'}</div>
                    </td>
                    <td className="text-[var(--text-secondary)]">{emp.branch_name || 'Main Flagship'}</td>
                    <td className="font-num text-[var(--text-secondary)]">{emp.phone || '--'}</td>
                    {canViewSalary && (
                      <td className="text-right font-num font-semibold text-[var(--text)]">
                        ৳{Number(emp.base_salary || 0).toLocaleString()}
                      </td>
                    )}
                    {canViewSalary && (
                      <td className="capitalize text-[var(--text-secondary)]">
                        {emp.disbursement_method || 'bank'}
                      </td>
                    )}
                    <td>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          status === 'active'
                            ? 'bg-[var(--status-green)]/15 text-[var(--status-green)]'
                            : status === 'on_leave'
                            ? 'bg-[var(--status-teal)]/15 text-[var(--status-teal)]'
                            : status === 'suspended'
                            ? 'bg-[var(--status-amber)]/15 text-[var(--status-amber)]'
                            : 'bg-[var(--status-red)]/15 text-[var(--status-red)]'
                        }`}
                      >
                        {status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="text-right space-x-1">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDocDeleteId(null);
                          setDocError(null);
                          setViewingEmp(emp);
                        }}
                        title="View Profile & Documents"
                        className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] rounded"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {canManageHr && (
                        <button
                          type="button"
                          onClick={() => openEditModal(emp)}
                          title="Edit Employee"
                          className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--surface-hover)] rounded"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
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

      {/* Add / Edit Employee Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between sticky top-0 bg-[var(--card)]">
              <h3 className="font-semibold text-sm text-[var(--text)]">
                {editingEmp ? `Edit Employee · ${editingEmp.name}` : 'New Employee Registration'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
              {formError && (
                <div className="p-2.5 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)] flex items-center gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  />
                </div>

                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Phone Number *</label>
                  <input
                    type="text"
                    required
                    value={formData.phone}
                    onChange={e => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>

                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Email Address</label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={e => setFormData({ ...formData, email: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  />
                </div>

                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">NID / Passport No.</label>
                  <input
                    type="text"
                    value={formData.nid_passport}
                    onChange={e => setFormData({ ...formData, nid_passport: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>

                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Department</label>
                  <select
                    value={formData.department_id}
                    onChange={e => {
                      const d = departments.find((x: any) => x.id === e.target.value);
                      setFormData({
                        ...formData,
                        department_id: e.target.value,
                        department_name: d?.name || formData.department_name,
                      });
                    }}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  >
                    <option value="">Select department</option>
                    {departments.map((d: any) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Designation</label>
                  <select
                    value={formData.designation_id}
                    onChange={e => {
                      const d = designations.find((x: any) => x.id === e.target.value);
                      setFormData({
                        ...formData,
                        designation_id: e.target.value,
                        designation: d?.title || formData.designation,
                      });
                    }}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  >
                    <option value="">Select designation</option>
                    {designations.map((d: any) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Branch</label>
                  <select
                    value={formData.branch_id}
                    onChange={e => {
                      const b = branches.find((x: any) => x.id === e.target.value);
                      setFormData({
                        ...formData,
                        branch_id: e.target.value,
                        branch_name: b?.name || formData.branch_name,
                      });
                    }}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  >
                    <option value="">Select branch</option>
                    {branches.map((b: any) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Shift</label>
                  <select
                    value={formData.shift_id}
                    onChange={e => {
                      const s = shifts.find((x: any) => x.id === e.target.value);
                      setFormData({
                        ...formData,
                        shift_id: e.target.value,
                        shift_name: s?.name || formData.shift_name,
                      });
                    }}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  >
                    <option value="">Select shift</option>
                    {shifts.map((s: any) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.start_time}–{s.end_time})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Employment Type</label>
                  <select
                    value={formData.employment_type}
                    onChange={e => setFormData({ ...formData, employment_type: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  >
                    <option value="full_time">Full-Time</option>
                    <option value="part_time">Part-Time</option>
                    <option value="contractual">Contractual</option>
                    <option value="probation">Probation</option>
                    <option value="intern">Intern</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Employment Status</label>
                  <select
                    value={formData.employment_status}
                    onChange={e => setFormData({ ...formData, employment_status: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  >
                    <option value="active">Active</option>
                    <option value="on_leave">On Leave</option>
                    <option value="suspended">Suspended</option>
                    <option value="resigned">Resigned</option>
                    <option value="terminated">Terminated</option>
                  </select>
                </div>

                {canViewSalary && (
                  <>
                    <div>
                      <label className="block text-[var(--text-secondary)] font-medium mb-1">Base Monthly Salary (৳)</label>
                      <input
                        type="number"
                        min={0}
                        value={formData.base_salary}
                        onChange={e => setFormData({ ...formData, base_salary: Number(e.target.value) })}
                        className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                      />
                    </div>

                    <div>
                      <label className="block text-[var(--text-secondary)] font-medium mb-1">Disbursement Method</label>
                      <select
                        value={formData.disbursement_method}
                        onChange={e => setFormData({ ...formData, disbursement_method: e.target.value })}
                        className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                      >
                        <option value="bank">Bank Transfer</option>
                        <option value="bkash">bKash MFS</option>
                        <option value="cash">Cash</option>
                      </select>
                    </div>

                    {formData.disbursement_method === 'bank' && (
                      <>
                        <div>
                          <label className="block text-[var(--text-secondary)] font-medium mb-1">Bank Name</label>
                          <input
                            type="text"
                            value={formData.bank_name}
                            onChange={e => setFormData({ ...formData, bank_name: e.target.value })}
                            className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                          />
                        </div>
                        <div>
                          <label className="block text-[var(--text-secondary)] font-medium mb-1">Bank Account No.</label>
                          <input
                            type="text"
                            value={formData.bank_account_no}
                            onChange={e => setFormData({ ...formData, bank_account_no: e.target.value })}
                            className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                          />
                        </div>
                      </>
                    )}

                    {formData.disbursement_method === 'bkash' && (
                      <div>
                        <label className="block text-[var(--text-secondary)] font-medium mb-1">bKash Account Number</label>
                        <input
                          type="text"
                          value={formData.bkash_number}
                          onChange={e => setFormData({ ...formData, bkash_number: e.target.value })}
                          className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                        />
                      </div>
                    )}
                  </>
                )}

                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Joining Date</label>
                  <input
                    type="date"
                    value={formData.joined_date}
                    onChange={e => setFormData({ ...formData, joined_date: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>

                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Date of Birth</label>
                  <input
                    type="date"
                    value={formData.dob}
                    onChange={e => setFormData({ ...formData, dob: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>

              {/* Emergency Contact */}
              <div className="border-t border-[var(--border)] pt-3">
                <div className="font-semibold text-[var(--text)] mb-2">Emergency Contact</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    placeholder="Contact Name"
                    value={formData.emergency_name}
                    onChange={e => setFormData({ ...formData, emergency_name: e.target.value })}
                    className="px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  />
                  <input
                    type="text"
                    placeholder="Relation"
                    value={formData.emergency_relation}
                    onChange={e => setFormData({ ...formData, emergency_relation: e.target.value })}
                    className="px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  />
                  <input
                    type="text"
                    placeholder="Phone"
                    value={formData.emergency_phone}
                    onChange={e => setFormData({ ...formData, emergency_phone: e.target.value })}
                    className="px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3.5 py-1.5 border border-[var(--border)] rounded-md font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded-md font-semibold"
                >
                  {saving ? 'Saving...' : editingEmp ? 'Save Changes' : 'Register Employee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Employee Profile & Documents Modal */}
      {activeViewingEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between sticky top-0 bg-[var(--card)]">
              <div>
                <h3 className="font-semibold text-sm text-[var(--text)]">
                  {activeViewingEmp.name}{' '}
                  <span className="font-num text-xs text-[var(--text-muted)]">
                    ({activeViewingEmp.employee_id_code || activeViewingEmp.id})
                  </span>
                </h3>
                <div className="text-xs text-[var(--text-muted)]">
                  {activeViewingEmp.designation} · {activeViewingEmp.department_name || 'General'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingEmp(null)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Summary Strip */}
              <div className={`grid ${canViewSalary ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'} gap-3 p-3.5 rounded-md bg-[var(--surface)] border border-[var(--border)]`}>
                {canViewSalary && (
                  <div>
                    <span className="text-[var(--text-muted)] block text-[10px] uppercase">Base Salary</span>
                    <span className="font-semibold font-num text-[var(--text)] text-sm">
                      ৳{Number(activeViewingEmp.base_salary || 0).toLocaleString()}
                    </span>
                  </div>
                )}
                {canViewSalary && (
                  <div>
                    <span className="text-[var(--text-muted)] block text-[10px] uppercase">Payout Method</span>
                    <span className="font-semibold text-[var(--text)] capitalize">
                      {activeViewingEmp.disbursement_method || 'bank'}
                    </span>
                  </div>
                )}
                <div>
                  <span className="text-[var(--text-muted)] block text-[10px] uppercase">Branch</span>
                  <span className="font-semibold text-[var(--text)]">{activeViewingEmp.branch_name || 'Main Flagship'}</span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block text-[10px] uppercase">Joined</span>
                  <span className="font-semibold font-num text-[var(--text)]">{activeViewingEmp.joined_date || '--'}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="border border-[var(--border)] rounded-md p-3.5 space-y-1.5">
                  <h4 className="font-semibold text-[var(--text)] border-b border-[var(--border)] pb-1.5 mb-2">
                    Contact &amp; Identification
                  </h4>
                  <div>
                    <span className="text-[var(--text-muted)]">Phone:</span>{' '}
                    <span className="font-num text-[var(--text)]">{activeViewingEmp.phone || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">Email:</span>{' '}
                    <span className="text-[var(--text)]">{activeViewingEmp.email || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">NID / Passport:</span>{' '}
                    <span className="font-num text-[var(--text)]">{activeViewingEmp.nid_passport || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">Date of Birth:</span>{' '}
                    <span className="font-num text-[var(--text)]">{activeViewingEmp.dob || 'N/A'}</span>
                  </div>
                </div>

                <div className="border border-[var(--border)] rounded-md p-3.5 space-y-1.5">
                  <h4 className="font-semibold text-[var(--text)] border-b border-[var(--border)] pb-1.5 mb-2">
                    Emergency Contact
                  </h4>
                  <div>
                    <span className="text-[var(--text-muted)]">Name:</span>{' '}
                    <span className="text-[var(--text)]">{activeViewingEmp.emergency_contact?.name || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">Relationship:</span>{' '}
                    <span className="text-[var(--text)]">{activeViewingEmp.emergency_contact?.relation || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">Phone:</span>{' '}
                    <span className="font-num text-[var(--text)]">{activeViewingEmp.emergency_contact?.phone || 'N/A'}</span>
                  </div>
                </div>
              </div>

              {/* Document Repository */}
              <div className="border border-[var(--border)] rounded-md p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
                    <FileText className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    <span>Personnel Documents</span>
                  </div>
                  <span className="text-[var(--text-muted)] font-num text-[11px]">
                    {activeViewingEmp.documents?.length || 0} files
                  </span>
                </div>

                {docError && (
                  <div className="p-2 rounded border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]">
                    {docError}
                  </div>
                )}

                {canManageHr && (
                  <div className="p-2.5 bg-[var(--surface)] rounded border border-[var(--border)] flex flex-wrap gap-2 items-center">
                    <select
                      value={newDocType}
                      onChange={e => setNewDocType(e.target.value)}
                      className="px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--card)] text-[var(--text)]"
                    >
                      <option value="nid_passport">NID / Passport</option>
                      <option value="contract">Employment Contract</option>
                      <option value="certificate">Certificate</option>
                      <option value="experience">Experience Letter</option>
                      <option value="other">Other</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Document title"
                      value={newDocTitle}
                      onChange={e => setNewDocTitle(e.target.value)}
                      className="px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--card)] text-[var(--text)] flex-1 min-w-[160px]"
                    />
                    <input
                      type="date"
                      value={newDocExpiry}
                      onChange={e => setNewDocExpiry(e.target.value)}
                      className="px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--card)] text-[var(--text)] font-num"
                    />
                    <button
                      type="button"
                      onClick={() => handleUploadDoc(activeViewingEmp.id)}
                      className="px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded font-semibold flex items-center gap-1"
                    >
                      <Upload className="w-3.5 h-3.5" /> Attach
                    </button>
                  </div>
                )}

                <div className="divide-y divide-[var(--border)]">
                  {!activeViewingEmp.documents || activeViewingEmp.documents.length === 0 ? (
                    <div className="py-4 text-center text-[var(--text-muted)]">No documents attached.</div>
                  ) : (
                    activeViewingEmp.documents.map((doc: any) => (
                      <div key={doc.id} className="py-2 flex items-center justify-between gap-3">
                        <div>
                          <div className="font-medium text-[var(--text)] flex items-center gap-2">
                            <span>{doc.title || doc.file_name}</span>
                            <span className="px-1.5 py-0.5 rounded bg-[var(--surface-sunken)] text-[var(--text-secondary)] text-[10px] uppercase">
                              {doc.doc_type}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] font-num">
                            {doc.file_name} · Uploaded {doc.uploaded_at}
                            {doc.expiry_date ? ` · Expires ${doc.expiry_date}` : ''}
                          </div>
                        </div>
                        {canManageHr && (
                          confirmDocDeleteId === doc.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleRemoveDoc(activeViewingEmp.id, doc.id)}
                                className="px-2 py-0.5 rounded bg-[var(--status-red)] text-white text-[11px] font-semibold"
                              >
                                Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDocDeleteId(null)}
                                className="px-2 py-0.5 rounded border border-[var(--border)] text-[var(--text-secondary)] text-[11px]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDocDeleteId(doc.id)}
                              className="p-1 text-[var(--text-muted)] hover:text-[var(--status-red)] rounded"
                              title="Remove Document"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
