import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import {
  Plus,
  Search,
  Filter,
  Settings,
  ArrowLeft,
  Calendar,
  Eye,
  RotateCcw,
  Tag,
  Clock,
  FolderTree,
  AlertTriangle,
  Receipt,
} from 'lucide-react';
import {
  ExpenseRecord,
  ExpenseCategoryDefinition,
  ExpenseTemplate,
  ExpenseBudget,
} from '../../types';
import { BudgetsTab } from './expenses/BudgetsTab';
import { TemplatesTab } from './expenses/TemplatesTab';
import { RecurringSchedulesTab, RecurringScheduleItem } from './expenses/RecurringSchedulesTab';
import { CategoriesTab } from './expenses/CategoriesTab';
import { RecordExpenseModal } from './expenses/RecordExpenseModal';
import { VoidExpenseModal } from './expenses/VoidExpenseModal';

export const ExpensesView: React.FC = () => {
  const { expenses, accounts, recordExpense, voidExpense, refreshAll } = useApp();
  const { can, sessionToken, currentUser } = useAuth();
  const canManage = can('manage_accounts');

  const safeExpenses = Array.isArray(expenses) ? expenses : [];

  // Manage Expenses screen toggle
  const [isManaging, setIsManaging] = useState(false);
  const [manageTab, setManageTab] = useState<'categories' | 'budgets' | 'recurring'>('categories');

  // Backend entities
  const [categories, setCategories] = useState<ExpenseCategoryDefinition[]>([]);
  const [templates, setTemplates] = useState<ExpenseTemplate[]>([]);
  const [budgets, setBudgets] = useState<ExpenseBudget[]>([]);
  const [schedules, setSchedules] = useState<RecurringScheduleItem[]>([]);

  // Search & Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'voided'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Modals
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);
  const [isVoidModalOpen, setIsVoidModalOpen] = useState(false);
  const [selectedExpenseToVoid, setSelectedExpenseToVoid] = useState<ExpenseRecord | null>(null);
  const [viewingExpense, setViewingExpense] = useState<ExpenseRecord | null>(null);

  const getAuthHeaders = useCallback(() => {
    const token = sessionToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('mirage_session_token') : null);
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
      headers['x-session-token'] = token;
    }
    if (currentUser?.id) {
      headers['x-authenticated-user-id'] = currentUser.id;
    }
    return headers;
  }, [sessionToken, currentUser]);

  const loadAuxiliaryData = useCallback(async () => {
    try {
      const headers = getAuthHeaders();
      const [catRes, tplRes, bgtRes, schRes] = await Promise.all([
        fetch('/api/accounting/expense-categories', { headers }).then((r) => (r.ok ? r.json() : [])),
        fetch('/api/accounting/expense-templates', { headers }).then((r) => (r.ok ? r.json() : [])),
        fetch('/api/accounting/expense-budgets', { headers }).then((r) => (r.ok ? r.json() : [])),
        fetch('/api/accounting/expense-schedules', { headers }).then((r) => (r.ok ? r.json() : [])),
      ]);
      if (Array.isArray(catRes)) setCategories(catRes);
      if (Array.isArray(tplRes)) setTemplates(tplRes);
      if (Array.isArray(bgtRes)) setBudgets(bgtRes);
      if (Array.isArray(schRes)) setSchedules(schRes);
    } catch (err) {
      console.error('Failed to load auxiliary expense metadata', err);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    loadAuxiliaryData();
  }, [loadAuxiliaryData]);

  // ==========================================
  // EXACTLY 3 KPI CARDS
  // ==========================================
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const todayStr = now.toISOString().slice(0, 10);

  const { thisMonthSpent, todaySpent, activeCount } = useMemo(() => {
    let monthSum = 0;
    let todaySum = 0;
    let active = 0;

    for (const exp of safeExpenses) {
      if (exp.status === 'voided') continue;
      const amt = Number(exp.amount) || 0;
      active += 1;

      const d = new Date(exp.date);
      if (d.getFullYear() === currentYear && d.getMonth() === currentMonth) {
        monthSum += amt;
      }
      if ((exp.date || '').slice(0, 10) === todayStr) {
        todaySum += amt;
      }
    }

    return {
      thisMonthSpent: monthSum,
      todaySpent: todaySum,
      activeCount: active,
    };
  }, [safeExpenses, currentMonth, currentYear, todayStr]);

  // Filtered expenses list
  const filteredExpenses = useMemo(() => {
    return safeExpenses.filter((e) => {
      if (statusFilter === 'active' && e.status === 'voided') return false;
      if (statusFilter === 'voided' && e.status !== 'voided') return false;
      if (categoryFilter !== 'all' && e.category_id !== categoryFilter && e.category !== categoryFilter) {
        return false;
      }
      if (startDate && e.date.slice(0, 10) < startDate) return false;
      if (endDate && e.date.slice(0, 10) > endDate) return false;

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchNum = (e.expense_number || '').toLowerCase().includes(q);
        const matchDesc = (e.description || '').toLowerCase().includes(q);
        const matchRef = (e.receipt_reference || '').toLowerCase().includes(q);
        const matchVendor = (e.vendor_recipient || '').toLowerCase().includes(q);
        if (!matchNum && !matchDesc && !matchRef && !matchVendor) return false;
      }

      return true;
    });
  }, [safeExpenses, statusFilter, categoryFilter, startDate, endDate, searchTerm]);

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Page Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {isManaging && (
            <button
              type="button"
              onClick={() => setIsManaging(false)}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
              title="Back to Vouchers"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <h1 className="text-lg font-bold tracking-tight text-[var(--text)]">
            {isManaging ? 'Manage Expenses' : 'Expenses'}
          </h1>
        </div>

        {/* Top-Right Action Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsManaging(!isManaging)}
            className={`p-2 border border-[var(--border)] rounded-lg text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors ${
              isManaging ? 'bg-[var(--surface-sunken)]' : ''
            }`}
            title={isManaging ? 'View Expenses List' : 'Manage Categories, Budgets & Recurring Bills'}
          >
            <Settings className="w-4 h-4" />
          </button>

          {!isManaging && (
            <button
              type="button"
              onClick={() => setIsRecordModalOpen(true)}
              className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Expense</span>
            </button>
          )}
        </div>
      </div>

      {/* ========================================================= */}
      {/* 1. PRIMARY VIEW: 3 KPI CARDS + RECENT VOUCHERS */}
      {/* ========================================================= */}
      {!isManaging ? (
        <div className="space-y-4 md:space-y-6">
          {/* Exactly 3 KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 md:p-5 shadow-xs">
              <span className="text-xs font-medium text-[var(--text-muted)]">This Month</span>
              <div className="text-2xl md:text-3xl font-bold text-[var(--text)] mt-1 font-mono">
                ৳{thisMonthSpent.toLocaleString()}
              </div>
            </div>

            <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 md:p-5 shadow-xs">
              <span className="text-xs font-medium text-[var(--text-muted)]">Today</span>
              <div className="text-2xl md:text-3xl font-bold text-[var(--text)] mt-1 font-mono">
                ৳{todaySpent.toLocaleString()}
              </div>
            </div>

            <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 md:p-5 shadow-xs col-span-2 sm:col-span-1">
              <span className="text-xs font-medium text-[var(--text-muted)]">Active Vouchers</span>
              <div className="text-2xl md:text-3xl font-bold text-[var(--text)] mt-1 font-mono">
                {activeCount.toLocaleString()}
              </div>
            </div>
          </div>

          {/* Search Bar + Collapsible Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                placeholder="Search voucher #, description, vendor..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-hidden"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)]"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              className="px-3 py-1.5 border border-[var(--border)] text-xs font-semibold rounded-lg text-[var(--text)] hover:bg-[var(--surface-hover)] flex items-center gap-1.5 cursor-pointer"
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Filters</span>
            </button>
          </div>

          {/* Collapsible Inline Filters */}
          {showFilters && (
            <div className="p-3 bg-[var(--card)] border border-[var(--border)] rounded-xl flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[var(--text-muted)]">Status:</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                  className="px-2 py-1 bg-[var(--surface-sunken)] border border-[var(--border)] rounded text-xs text-[var(--text)]"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="voided">Voided</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[var(--text-muted)]">Dates:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="px-2 py-1 bg-[var(--surface-sunken)] border border-[var(--border)] rounded text-xs text-[var(--text)] font-mono"
                />
                <span className="text-[var(--text-muted)]">—</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="px-2 py-1 bg-[var(--surface-sunken)] border border-[var(--border)] rounded text-xs text-[var(--text)] font-mono"
                />
              </div>

              {(statusFilter !== 'all' || startDate || endDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setStartDate('');
                    setEndDate('');
                  }}
                  className="text-xs text-[var(--accent)] hover:underline ml-auto"
                >
                  Reset Filters
                </button>
              )}
            </div>
          )}

          {/* Vouchers Table */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] bg-[var(--surface-sunken)]">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Voucher #</th>
                    <th className="py-2.5 px-4">Category</th>
                    <th className="py-2.5 px-4">Description</th>
                    <th className="py-2.5 px-4 text-right">Amount (৳)</th>
                    <th className="py-2.5 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-sm text-[var(--text-muted)]">
                        No expenses recorded yet.
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.map((exp, idx) => (
                      <tr
                        key={exp.id || idx}
                        className={`h-11 transition-colors hover:bg-[var(--surface-hover)] ${
                          idx % 2 === 1 ? 'bg-[var(--surface-sunken)]' : ''
                        }`}
                      >
                        <td className="py-2 px-4 font-mono text-xs text-[var(--text)]">
                          {(exp.date || '').slice(0, 10)}
                        </td>
                        <td className="py-2 px-4 font-mono text-xs font-bold text-[var(--text)]">
                          {exp.expense_number}
                        </td>
                        <td className="py-2 px-4 text-xs text-[var(--text-muted)]">
                          {exp.category_name || exp.category}
                        </td>
                        <td className="py-2 px-4 text-xs text-[var(--text)] truncate max-w-[200px]">
                          {exp.description}
                        </td>
                        <td className="py-2 px-4 font-mono text-right text-xs font-semibold">
                          <span className={exp.status === 'voided' ? 'line-through text-[var(--text-muted)]' : 'text-[var(--red)]'}>
                            ৳{Number(exp.amount || 0).toLocaleString()}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewingExpense(exp)}
                              className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] rounded cursor-pointer"
                              title="View Voucher"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {exp.status !== 'voided' && canManage && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedExpenseToVoid(exp);
                                  setIsVoidModalOpen(true);
                                }}
                                className="p-1 text-[var(--text-muted)] hover:text-[var(--red)] rounded cursor-pointer"
                                title="Void Expense"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Fixed Full-Width Button */}
          <div className="sm:hidden fixed bottom-0 left-0 right-0 p-3 bg-[var(--card)] border-t border-[var(--border)] z-40">
            <button
              type="button"
              onClick={() => setIsRecordModalOpen(true)}
              className="w-full py-3 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-sm font-bold rounded-xl shadow-lg cursor-pointer flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Record Expense</span>
            </button>
          </div>
        </div>
      ) : (
        /* ========================================================= */
        /* 2. MANAGE EXPENSES VIEW (Categories / Budgets / Recurring) */
        /* ========================================================= */
        <div className="space-y-4 md:space-y-6">
          <div className="inline-flex p-1 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-xl w-full sm:w-auto overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => setManageTab('categories')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex-1 sm:flex-initial ${
                manageTab === 'categories'
                  ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              Categories
            </button>
            <button
              type="button"
              onClick={() => setManageTab('budgets')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex-1 sm:flex-initial ${
                manageTab === 'budgets'
                  ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              Budgets
            </button>
            <button
              type="button"
              onClick={() => setManageTab('recurring')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex-1 sm:flex-initial ${
                manageTab === 'recurring'
                  ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              Recurring Bills
            </button>
          </div>

          {manageTab === 'categories' && (
            <CategoriesTab
              categories={categories}
              accounts={accounts}
              canManage={canManage}
              onRefresh={loadAuxiliaryData}
            />
          )}

          {manageTab === 'budgets' && (
            <BudgetsTab
              budgets={budgets}
              categories={categories}
              canManage={canManage}
              onRefresh={loadAuxiliaryData}
            />
          )}

          {manageTab === 'recurring' && (
            <RecurringSchedulesTab
              schedules={schedules}
              canManage={canManage}
              onPaySchedule={(template) => {
                setIsManaging(false);
                setIsRecordModalOpen(true);
              }}
            />
          )}
        </div>
      )}

      {/* Record Expense Modal */}
      <RecordExpenseModal
        isOpen={isRecordModalOpen}
        onClose={() => setIsRecordModalOpen(false)}
        categories={categories}
        accounts={accounts}
        budgets={budgets}
        templates={templates}
        onSuccess={() => {
          refreshAll();
          loadAuxiliaryData();
        }}
        recordExpense={recordExpense}
      />

      {/* Void Expense Modal */}
      {selectedExpenseToVoid && (
        <VoidExpenseModal
          isOpen={isVoidModalOpen}
          onClose={() => {
            setIsVoidModalOpen(false);
            setSelectedExpenseToVoid(null);
          }}
          expense={selectedExpenseToVoid}
          onConfirmVoid={async (id, reason) => {
            await voidExpense(id, reason);
            refreshAll();
            loadAuxiliaryData();
          }}
        />
      )}

      {/* View Expense Details Modal */}
      {viewingExpense && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <h2 className="text-sm font-bold text-[var(--text)]">
                Voucher {viewingExpense.expense_number}
              </h2>
              <button
                type="button"
                onClick={() => setViewingExpense(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg leading-none cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-[var(--border)]">
                <span className="text-[var(--text-muted)]">Amount:</span>
                <span className="font-bold text-[var(--text)] font-mono">
                  ৳{Number(viewingExpense.amount).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-[var(--border)]">
                <span className="text-[var(--text-muted)]">Category:</span>
                <span className="text-[var(--text)]">{viewingExpense.category_name || viewingExpense.category}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[var(--border)]">
                <span className="text-[var(--text-muted)]">Date:</span>
                <span className="font-mono text-[var(--text)]">{(viewingExpense.date || '').slice(0, 10)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[var(--border)]">
                <span className="text-[var(--text-muted)]">Recorded By:</span>
                <span className="text-[var(--text)]">{viewingExpense.created_by_name || 'System'}</span>
              </div>
              {viewingExpense.vendor_recipient && (
                <div className="flex justify-between py-1 border-b border-[var(--border)]">
                  <span className="text-[var(--text-muted)]">Vendor:</span>
                  <span className="text-[var(--text)]">{viewingExpense.vendor_recipient}</span>
                </div>
              )}
              {viewingExpense.receipt_reference && (
                <div className="flex justify-between py-1 border-b border-[var(--border)]">
                  <span className="text-[var(--text-muted)]">Receipt Ref:</span>
                  <span className="font-mono text-[var(--text)]">{viewingExpense.receipt_reference}</span>
                </div>
              )}
              <div className="pt-1">
                <span className="text-[var(--text-muted)] block mb-0.5">Description:</span>
                <span className="text-[var(--text)]">{viewingExpense.description}</span>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setViewingExpense(null)}
                className="px-4 py-1.5 border border-[var(--border)] rounded-lg text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
