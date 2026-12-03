import React, { useState, useEffect } from 'react';
import { Sliders, Save, CheckCircle2, AlertCircle } from 'lucide-react';

interface HRSettingsTabProps {
  settings: any;
  onUpdateSettings: (data: any) => Promise<void>;
}

const WEEKDAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

export const HRSettingsTab: React.FC<HRSettingsTabProps> = ({ settings, onUpdateSettings }) => {
  const [formData, setFormData] = useState({
    employee_id_prefix: settings.employee_id_prefix || 'EMP-',
    working_days_per_month: settings.working_days_per_month ?? 26,
    default_working_hours_per_day: settings.default_working_hours_per_day ?? 9,
    weekend_days: Array.isArray(settings.weekend_days) ? settings.weekend_days : ['Friday'],
    currency: settings.currency || '৳',
    probation_months: settings.probation_months ?? 6,
    notice_period_days: settings.notice_period_days ?? 30,
  });

  useEffect(() => {
    setFormData({
      employee_id_prefix: settings.employee_id_prefix || 'EMP-',
      working_days_per_month: settings.working_days_per_month ?? 26,
      default_working_hours_per_day: settings.default_working_hours_per_day ?? 9,
      weekend_days: Array.isArray(settings.weekend_days) ? settings.weekend_days : ['Friday'],
      currency: settings.currency || '৳',
      probation_months: settings.probation_months ?? 6,
      notice_period_days: settings.notice_period_days ?? 30,
    });
  }, [settings]);

  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const toggleWeekendDay = (day: string) => {
    setFormData(prev => ({
      ...prev,
      weekend_days: prev.weekend_days.includes(day)
        ? prev.weekend_days.filter(d => d !== day)
        : [...prev.weekend_days, day],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    try {
      await onUpdateSettings(formData);
      setStatus({ type: 'success', text: 'HR policy configuration saved.' });
    } catch (err: any) {
      setStatus({ type: 'error', text: err.message || 'Failed to save HR settings.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-4">
      <div className="bg-[var(--card)] px-5 py-3.5 rounded-lg border border-[var(--border)] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[var(--text-secondary)]" />
          <h3 className="font-semibold text-sm text-[var(--text)]">HR &amp; Payroll Policy Parameters</h3>
        </div>
        {status && (
          <span
            className={`flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded border ${
              status.type === 'success'
                ? 'border-[var(--status-green)]/30 bg-[var(--status-green)]/10 text-[var(--status-green)]'
                : 'border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]'
            }`}
          >
            {status.type === 'success' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
            {status.text}
          </span>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div className="bg-[var(--card)] p-5 rounded-lg border border-[var(--border)] space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[var(--text-secondary)] font-medium mb-1">Employee ID Prefix</label>
              <input
                type="text"
                required
                value={formData.employee_id_prefix}
                onChange={e => setFormData({ ...formData, employee_id_prefix: e.target.value })}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
              />
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] font-medium mb-1">Payroll Working Days / Month</label>
              <input
                type="number"
                min={20}
                max={31}
                value={formData.working_days_per_month}
                onChange={e => setFormData({ ...formData, working_days_per_month: Number(e.target.value) })}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
              />
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] font-medium mb-1">Standard Daily Work Hours</label>
              <input
                type="number"
                min={4}
                max={14}
                value={formData.default_working_hours_per_day}
                onChange={e => setFormData({ ...formData, default_working_hours_per_day: Number(e.target.value) })}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
              />
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] font-medium mb-1">Probation Period (Months)</label>
              <input
                type="number"
                min={1}
                max={12}
                value={formData.probation_months}
                onChange={e => setFormData({ ...formData, probation_months: Number(e.target.value) })}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
              />
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] font-medium mb-1">Notice Period (Days)</label>
              <input
                type="number"
                min={0}
                max={180}
                value={formData.notice_period_days}
                onChange={e => setFormData({ ...formData, notice_period_days: Number(e.target.value) })}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
              />
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] font-medium mb-1">Currency Symbol</label>
              <input
                type="text"
                value={formData.currency}
                onChange={e => setFormData({ ...formData, currency: e.target.value })}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--border)]">
            <label className="block text-[var(--text-secondary)] font-medium mb-2">Weekly Off Days</label>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map(day => {
                const active = formData.weekend_days.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleWeekendDay(day)}
                    className={`px-3 py-1 rounded text-xs font-medium border transition ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                        : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1.5 px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold transition"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Policies'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
