import React, { useState, useEffect } from 'react';
import {
  UserPlus,
  Check,
  X,
  Lock,
  Eye,
  EyeOff,
  RefreshCw,
  Copy,
  AlertCircle,
  CheckCircle2,
  UserCheck,
  UserX,
  Shield,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { UserRoleTier, Capability, RoleKey, PermissionOverrideMap } from '../../types';
import {
  ROLE_LABELS,
  ROLE_KEY_TO_TIER,
  ROLE_TEMPLATES,
  resolveUserRoleKey,
  hasEffectiveCapability,
} from '../../lib/permissions';

interface CapabilityMeta {
  key: Capability;
  label: string;
  desc: string;
}

const CAPABILITIES: CapabilityMeta[] = [
  { key: 'create_edit_orders', label: 'Create / Edit Orders', desc: 'Can enter Messenger orders and walk-in sales' },
  { key: 'cancel_orders', label: 'Cancel Orders', desc: 'Can cancel confirmed orders and release stock' },
  { key: 'pack_orders', label: 'Pack & Verify Orders', desc: 'Can scan-match barcodes and complete parcel packing' },
  { key: 'dispatch_orders', label: 'Dispatch Orders', desc: 'Can assign Steadfast tracking and dispatch parcels' },
  { key: 'create_edit_products', label: 'Manage Products', desc: 'Can create SKUs, edit retail prices, and manage bundles' },
  { key: 'receive_stock', label: 'Receive Shipments', desc: 'Can log incoming supplier stock and update landed cost' },
  { key: 'transfer_stock', label: 'Transfer Stock', desc: 'Can move inventory between Main Back-store and Shop Floor' },
  { key: 'adjust_stock', label: 'Adjust Stock / Testers', desc: 'Can log damage, shrinkage, VIP gifts and tester conversions' },
  { key: 'view_cost_margin', label: 'View Landed Cost & Margins', desc: 'Can see supplier purchase cost and gross profit' },
  { key: 'view_accounts', label: 'View Accounting Books', desc: 'Can inspect chart of accounts, bank balances and money buckets' },
  { key: 'view_sales_financial_ledger', label: 'View Sales & Payments Ledger', desc: 'Can access the order-centric financial Sales & Payments ledger in Accounting' },
  { key: 'manage_accounts', label: 'Manage Journal & Expenses', desc: 'Can post journal entries, expenses, salaries and reconciliations' },
  { key: 'view_hr_module', label: 'View HR Module', desc: 'Can access the HR directory, attendance, and leave portal' },
  { key: 'manage_hr', label: 'Manage HR & Employees', desc: 'Can create/edit employee profiles, shifts, and approve HR requests' },
  { key: 'manage_payroll', label: 'Manage Payroll & Salaries', desc: 'Can calculate, finalize, and disburse staff payroll' },
  { key: 'manage_users', label: 'Manage Users & Permissions', desc: 'Can add staff accounts, change roles and toggle permissions' },
  { key: 'system_settings', label: 'System Settings', desc: 'Can configure delivery charge presets and company profile' },
];

const ROLE_OPTIONS: { key: RoleKey; tier: UserRoleTier; label: string; ownerOnly?: boolean }[] = [
  { key: 'owner', tier: 1, label: 'Tier 1: Owner', ownerOnly: true },
  { key: 'manager', tier: 2, label: 'Tier 2: Manager', ownerOnly: true },
  { key: 'accountant', tier: 2, label: 'Tier 2: Accountant' },
  { key: 'sales', tier: 3, label: 'Tier 3: Showroom & Sales' },
  { key: 'inventory', tier: 3, label: 'Tier 3: Inventory & Warehouse' },
  { key: 'packing', tier: 4, label: 'Tier 4: Packing Team' },
];

function generateRandomPassword(length = 10): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%';
  const all = upper + lower + digits + symbols;
  const picks = [
    upper[Math.floor(Math.random() * upper.length)],
    lower[Math.floor(Math.random() * lower.length)],
    digits[Math.floor(Math.random() * digits.length)],
    symbols[Math.floor(Math.random() * symbols.length)],
  ];
  while (picks.length < length) {
    picks.push(all[Math.floor(Math.random() * all.length)]);
  }
  return picks.sort(() => Math.random() - 0.5).join('');
}

export const UsersView: React.FC = () => {
  const {
    allUsers,
    currentUser,
    can,
    setRoleTier,
    toggleCapability,
    toggleUserActive,
    createUser,
  } = useAuth();

  const [selectedUser, setSelectedUser] = useState<string>(allUsers[0]?.id || '');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  // Add New User modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [newRoleKey, setNewRoleKey] = useState<RoleKey>('sales');
  const [newActive, setNewActive] = useState(true);
  const [newOverrides, setNewOverrides] = useState<PermissionOverrideMap>({});
  const [showPermsInModal, setShowPermsInModal] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (!selectedUser && allUsers[0]?.id) {
      setSelectedUser(allUsers[0].id);
    }
  }, [allUsers, selectedUser]);

  if (!can('manage_users')) {
    return (
      <div className="max-w-lg mx-auto mt-12 p-6 bg-[var(--card)] border border-[var(--border)] rounded-xl text-center space-y-2">
        <Lock className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
        <h2 className="text-base font-bold text-[var(--text)]">Access Restricted</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Manage Users permission is required to view or modify user roles and capabilities.
        </p>
      </div>
    );
  }

  const actorIsOwner = Boolean(
    currentUser && (resolveUserRoleKey(currentUser) === 'owner' || currentUser.tier === 1)
  );
  const activeUser = allUsers.find(u => u.id === selectedUser) || allUsers[0];
  const activeUserRoleKey = activeUser ? resolveUserRoleKey(activeUser) : 'packing';
  const activeIsOwner = activeUserRoleKey === 'owner' || activeUser?.tier === 1;
  const isViewingSelf = Boolean(currentUser && activeUser && currentUser.id === activeUser.id);
  const lockProtectedOwner = Boolean(activeIsOwner && !actorIsOwner);

  const showToastFeedback = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback(prev => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const resetAddModal = () => {
    setNewName('');
    setNewEmail('');
    setNewPhone('');
    setNewPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setCopiedPassword(false);
    setNewRoleKey('sales');
    setNewActive(true);
    setNewOverrides({});
    setShowPermsInModal(false);
    setModalError(null);
  };

  const openAddModal = () => {
    resetAddModal();
    setShowAddModal(true);
  };

  const handleGeneratePassword = () => {
    const generated = generateRandomPassword(10);
    setNewPassword(generated);
    setConfirmPassword(generated);
    setShowPassword(true);
    setCopiedPassword(false);
  };

  const handleCopyPassword = async () => {
    if (!newPassword) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      setCopiedPassword(true);
      setTimeout(() => setCopiedPassword(false), 2000);
    } catch {
      // Clipboard API may be blocked in some contexts
    }
  };

  const getNewUserEffectiveCap = (cap: Capability): boolean => {
    if (newRoleKey === 'owner') return true;
    const override = newOverrides[cap];
    if (override === 'allow') return true;
    if (override === 'deny') return false;
    return ROLE_TEMPLATES[newRoleKey]?.includes(cap) ?? false;
  };

  const handleToggleNewUserCap = (cap: Capability) => {
    if (newRoleKey === 'owner') return;
    const currentVal = getNewUserEffectiveCap(cap);
    const nextVal = !currentVal;
    const defaultVal = ROLE_TEMPLATES[newRoleKey]?.includes(cap) ?? false;
    setNewOverrides(prev => {
      const next = { ...prev };
      if (nextVal === defaultVal) {
        delete next[cap];
      } else {
        next[cap] = nextVal ? 'allow' : 'deny';
      }
      return next;
    });
  };

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const cleanName = newName.trim();
    const cleanEmail = newEmail.trim().toLowerCase();
    const cleanPhone = newPhone.trim();
    const cleanPassword = newPassword.trim();
    const cleanConfirm = confirmPassword.trim();

    if (!cleanName) {
      setModalError('Full name is required.');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setModalError('Please enter a valid email address.');
      return;
    }
    if (allUsers.some(u => u.email.trim().toLowerCase() === cleanEmail)) {
      setModalError('An account with this email address already exists.');
      return;
    }
    if (cleanPhone && cleanPhone.replace(/[^0-9]/g, '').length < 10) {
      setModalError('Please enter a valid phone number (at least 10 digits) or leave it blank.');
      return;
    }
    if (!cleanPassword || cleanPassword.length < 6) {
      setModalError('Password must be at least 6 characters long.');
      return;
    }
    if (cleanPassword !== cleanConfirm) {
      setModalError('Password and Confirm Password do not match.');
      return;
    }

    setIsCreating(true);
    try {
      const targetTier = ROLE_KEY_TO_TIER[newRoleKey];
      const result = await createUser({
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        password: cleanPassword,
        role_key: newRoleKey,
        tier: targetTier,
        role: ROLE_LABELS[newRoleKey],
        active: newActive,
        permission_overrides: Object.keys(newOverrides).length > 0 ? newOverrides : undefined,
      });

      if (!result.success) {
        setModalError(result.error || 'Failed to create user.');
        return;
      }

      if (result.user?.id) {
        setSelectedUser(result.user.id);
      }
      setShowAddModal(false);
      resetAddModal();
      showToastFeedback('success', `User "${cleanName}" (${cleanEmail}) created successfully.`);
    } finally {
      setIsCreating(false);
    }
  };

  const handleRoleChange = async (roleKey: RoleKey) => {
    if (!activeUser) return;
    setIsUpdating(true);
    const res = await setRoleTier(activeUser.id, ROLE_KEY_TO_TIER[roleKey], roleKey);
    setIsUpdating(false);
    if (!res.success) {
      showToastFeedback('error', res.error || 'Could not update role.');
    } else {
      showToastFeedback('success', `Updated ${activeUser.name}'s role to ${ROLE_LABELS[roleKey]}.`);
    }
  };

  const handleCapabilityToggle = async (capKey: Capability) => {
    if (!activeUser) return;
    setIsUpdating(true);
    const res = await toggleCapability(activeUser.id, capKey);
    setIsUpdating(false);
    if (!res.success) {
      showToastFeedback('error', res.error || 'Could not update permission.');
    }
  };

  const handleToggleActive = async () => {
    if (!activeUser) return;
    setIsUpdating(true);
    const nextActive = !activeUser.active;
    const res = await toggleUserActive(activeUser.id, nextActive);
    setIsUpdating(false);
    if (!res.success) {
      showToastFeedback('error', res.error || 'Could not update account status.');
    } else {
      showToastFeedback(
        'success',
        `${activeUser.name} is now ${nextActive ? 'active' : 'inactive'}.`
      );
    }
  };

  return (
    <div className="erp-page-workspace space-y-6">
      {/* Header */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[var(--accent)]">
            4-Tier User Roles &amp; Granular Permissions (Section 20)
          </h2>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="erp-btn-primary px-4 py-2 text-xs font-bold shadow-xs"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add New User</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-0.5 hover:opacity-75 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: User List */}
        <div className="lg:col-span-4 space-y-2">
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-4 shadow-xs">
            <h3 className="text-xs font-bold text-[var(--text)] uppercase tracking-wider mb-3">
              Staff Directory ({allUsers.length})
            </h3>
            <div className="space-y-1.5">
              {allUsers.map(u => {
                const isSelected = selectedUser === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setSelectedUser(u.id)}
                    className={`w-full p-3 rounded-lg border text-left cursor-pointer transition-all flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-[var(--accent)]/10 border-[var(--accent)] text-[var(--accent)]'
                        : 'bg-[var(--surface-sunken)] border-[var(--border)] hover:bg-[var(--surface-hover)] text-[var(--text)]'
                    } ${u.active === false ? 'opacity-65' : ''}`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-xs flex items-center gap-1.5 truncate">
                        <span className="truncate">{u.name}</span>
                        {u.active === false && (
                          <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-rose-500/15 text-rose-600 shrink-0">
                            Inactive
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">{u.email}</div>
                    </div>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[var(--card)] border border-[var(--border)] shrink-0 text-right">
                      Tier {u.tier}: {u.role}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Role & Capability Toggle Matrix */}
        <div className="lg:col-span-8 space-y-4">
          {activeUser && (
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-[var(--accent)]">
                      Permissions for {activeUser.name}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        activeUser.active
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {activeUser.active ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] flex items-center gap-2 mt-0.5">
                    <span>{activeUser.email}</span>
                    {activeUser.phone && (
                      <>
                        <span>&#8226;</span>
                        <span>{activeUser.phone}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Role Tier Selector + Active Status Control */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="user-role-select"
                      className="text-xs font-bold text-[var(--text-secondary)] whitespace-nowrap"
                    >
                      Role Tier:
                    </label>
                    <select
                      id="user-role-select"
                      value={activeUserRoleKey}
                      onChange={e => handleRoleChange(e.target.value as RoleKey)}
                      disabled={isUpdating || isViewingSelf || lockProtectedOwner}
                      className="erp-select min-h-[34px] py-1.5 px-2.5 text-xs font-bold text-[var(--accent)] leading-snug disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {ROLE_OPTIONS.map(opt => (
                        <option
                          key={opt.key}
                          value={opt.key}
                          disabled={opt.ownerOnly && !actorIsOwner}
                        >
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {!isViewingSelf && !lockProtectedOwner && (
                    <button
                      type="button"
                      onClick={handleToggleActive}
                      disabled={isUpdating}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50 ${
                        activeUser.active
                          ? 'border-rose-300 text-rose-700 bg-rose-50 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-300'
                          : 'border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                      }`}
                    >
                      {activeUser.active ? (
                        <>
                          <UserX className="w-3.5 h-3.5" />
                          <span>Deactivate</span>
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Activate</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {(isViewingSelf || activeIsOwner) && (
                <div className="px-3 py-2 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-[11px] text-[var(--text-secondary)] flex items-center gap-2">
                  <Shield className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  <span>
                    {isViewingSelf
                      ? 'Self-modification lock: You cannot modify your own role or permission overrides.'
                      : 'Tier 1 Owner accounts have unrestricted access across all ERP modules.'}
                  </span>
                </div>
              )}

              {/* Granular Capabilities List */}
              <div className="divide-y divide-[var(--border)]">
                {CAPABILITIES.map(cap => {
                  const hasCap = hasEffectiveCapability(activeUser, cap.key);
                  const disabled = isUpdating || activeIsOwner || isViewingSelf;

                  return (
                    <div key={cap.key} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text)]">{cap.label}</div>
                        <div className="text-[11px] text-[var(--text-secondary)]">{cap.desc}</div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleCapabilityToggle(cap.key)}
                        disabled={disabled}
                        className={`px-3 py-1 rounded text-xs font-bold transition-colors flex items-center gap-1.5 shrink-0 ${
                          hasCap
                            ? 'bg-[var(--status-green)] text-white'
                            : 'bg-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--status-red)]/20 hover:text-[var(--status-red)]'
                        } ${disabled ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        {hasCap ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                        <span>{hasCap ? 'Allowed' : 'Denied'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add New User Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={e => {
            if (e.target === e.currentTarget && !isCreating) {
              setShowAddModal(false);
            }
          }}
        >
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[var(--accent)]/10 text-[var(--accent)] flex items-center justify-center">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[var(--text)]">Add New Staff / User Account</h3>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Configure credentials, role tier, and module access permissions
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isCreating && setShowAddModal(false)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleCreateUserSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
              {modalError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-300 text-xs font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              {/* Identity Section */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    Full Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={e => setNewName(e.target.value)}
                    placeholder="e.g., Nadia Islam"
                    className="erp-input w-full py-2 px-3"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    Email Address (Login ID) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={e => setNewEmail(e.target.value)}
                    placeholder="e.g., nadia@mirageperfume.com"
                    className="erp-input w-full py-2 px-3"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={e => setNewPhone(e.target.value)}
                    placeholder="e.g., 01711000000"
                    className="erp-input w-full py-2 px-3"
                  />
                </div>
              </div>

              {/* Password Section */}
              <div className="p-3.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-[var(--text)]">Login Password</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      Minimum 6 characters. Staff can change this later from My Profile.
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleGeneratePassword}
                      className="erp-btn-secondary py-1 px-2.5 text-[11px]"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Generate</span>
                    </button>
                    {newPassword && (
                      <button
                        type="button"
                        onClick={handleCopyPassword}
                        className="erp-btn-secondary py-1 px-2.5 text-[11px]"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedPassword ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                      Password <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={e => setNewPassword(e.target.value)}
                        placeholder="Min. 6 characters"
                        className="erp-input w-full py-2 pl-3 pr-9"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(prev => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                      Confirm Password <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="erp-input w-full py-2 px-3"
                    />
                  </div>
                </div>
              </div>

              {/* Role & Status Section */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    Role &amp; Access Tier <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={newRoleKey}
                    onChange={e => {
                      setNewRoleKey(e.target.value as RoleKey);
                      setNewOverrides({});
                    }}
                    className="erp-select w-full py-2 px-3 font-semibold"
                  >
                    {ROLE_OPTIONS.map(opt => (
                      <option
                        key={opt.key}
                        value={opt.key}
                        disabled={opt.ownerOnly && !actorIsOwner}
                      >
                        {opt.label}
                        {opt.ownerOnly && !actorIsOwner ? ' (Owner Only)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    Account Status
                  </label>
                  <div className="flex items-center gap-2 h-[34px]">
                    <button
                      type="button"
                      onClick={() => setNewActive(true)}
                      className={`flex-1 py-1.5 px-3 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                        newActive
                          ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Active
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewActive(false)}
                      className={`flex-1 py-1.5 px-3 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                        !newActive
                          ? 'bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-300'
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Inactive
                    </button>
                  </div>
                </div>
              </div>

              {/* Optional Initial Permission Overrides */}
              <div className="border border-[var(--border)] rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowPermsInModal(prev => !prev)}
                  className="w-full px-3.5 py-2.5 bg-[var(--surface-sunken)] flex items-center justify-between text-xs font-semibold text-[var(--text)] cursor-pointer hover:bg-[var(--surface-hover)] transition-colors"
                >
                  <span>
                    Customize Initial Permissions ({ROLE_LABELS[newRoleKey]} defaults
                    {Object.keys(newOverrides).length > 0
                      ? ` • ${Object.keys(newOverrides).length} customized`
                      : ''}
                    )
                  </span>
                  <span className="text-[11px] text-[var(--accent)] font-bold">
                    {showPermsInModal ? 'Hide' : 'Configure'}
                  </span>
                </button>

                {showPermsInModal && (
                  <div className="max-h-56 overflow-y-auto divide-y divide-[var(--border)] px-3.5 bg-[var(--card)]">
                    {CAPABILITIES.map(cap => {
                      const allowed = getNewUserEffectiveCap(cap.key);
                      const actorHasCap = actorIsOwner || can(cap.key);
                      const disabled = newRoleKey === 'owner' || (!actorHasCap && !allowed);
                      return (
                        <div key={cap.key} className="py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--text)]">{cap.label}</div>
                            <div className="text-[10px] text-[var(--text-secondary)] truncate">{cap.desc}</div>
                          </div>
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => handleToggleNewUserCap(cap.key)}
                            className={`px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 shrink-0 ${
                              allowed
                                ? 'bg-[var(--status-green)] text-white'
                                : 'bg-[var(--border)] text-[var(--text-secondary)]'
                            } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                          >
                            {allowed ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                            <span>{allowed ? 'Allowed' : 'Denied'}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="pt-2 border-t border-[var(--border)] flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isCreating}
                  onClick={() => setShowAddModal(false)}
                  className="erp-btn-secondary py-2 px-4"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="erp-btn-primary py-2 px-4 disabled:opacity-60"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{isCreating ? 'Creating User...' : 'Create User Account'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
