import React, { useState } from 'react';
import { Target, Award, Plus, Star, X, AlertCircle } from 'lucide-react';

interface PerformanceTabProps {
  goals: any[];
  reviews: any[];
  employees: any[];
  canManageHr?: boolean;
  onCreateGoal: (data: any) => Promise<void>;
  onUpdateGoal: (id: string, data: any) => Promise<void>;
  onCreateReview: (data: any) => Promise<void>;
}

export const PerformanceTab: React.FC<PerformanceTabProps> = ({
  goals,
  reviews,
  employees,
  canManageHr = false,
  onCreateGoal,
  onUpdateGoal,
  onCreateReview,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'goals' | 'reviews'>('goals');
  const [empFilter, setEmpFilter] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [showGoalModal, setShowGoalModal] = useState(false);
  const [goalForm, setGoalForm] = useState({
    employee_id: employees[0]?.id || '',
    title: '',
    description: '',
    target_date: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
  });

  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewForm, setReviewForm] = useState({
    employee_id: employees[0]?.id || '',
    cycle: `${new Date().getFullYear()}-Q${Math.floor(new Date().getMonth() / 3) + 1}`,
    rating: 4.0,
    strengths: '',
    areas_for_improvement: '',
    feedback: '',
  });

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await onCreateGoal({
        employee_id: goalForm.employee_id || employees[0]?.id,
        title: goalForm.title,
        description: goalForm.description,
        target_date: goalForm.target_date,
        status: 'in_progress',
        progress_percentage: 0,
      });
      setShowGoalModal(false);
      setGoalForm({ ...goalForm, title: '', description: '' });
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to assign goal.');
    }
  };

  const handleUpdateProgress = async (goal: any, progressVal: number) => {
    setErrorMsg(null);
    try {
      const nextStatus = progressVal >= 100 ? 'completed' : progressVal > 0 ? 'in_progress' : 'not_started';
      await onUpdateGoal(goal.id, { progress_percentage: progressVal, status: nextStatus });
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update progress.');
    }
  };

  const handleCreateReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await onCreateReview({
        employee_id: reviewForm.employee_id || employees[0]?.id,
        cycle: reviewForm.cycle,
        rating: Number(reviewForm.rating),
        strengths: reviewForm.strengths,
        areas_for_improvement: reviewForm.areas_for_improvement,
        feedback: reviewForm.feedback,
      });
      setShowReviewModal(false);
      setReviewForm({ ...reviewForm, strengths: '', areas_for_improvement: '', feedback: '' });
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to record appraisal.');
    }
  };

  const filteredGoals = goals.filter(g => !empFilter || g.employee_id === empFilter);
  const filteredReviews = reviews.filter(r => !empFilter || r.employee_id === empFilter);

  return (
    <div className="space-y-4">
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubTab('goals')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition flex items-center gap-1.5 ${
              activeSubTab === 'goals'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
            }`}
          >
            <Target className="w-3.5 h-3.5" />
            <span>KPIs &amp; Goals</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('reviews')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition flex items-center gap-1.5 ${
              activeSubTab === 'reviews'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)]'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            <span>Appraisal Reviews</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={empFilter}
            onChange={e => setEmpFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          >
            <option value="">All Employees</option>
            {employees.map(e => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>

          {canManageHr && (
            activeSubTab === 'goals' ? (
              <button
                type="button"
                onClick={() => {
                  setGoalForm(f => ({ ...f, employee_id: f.employee_id || employees[0]?.id || '' }));
                  setShowGoalModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Assign Goal
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setReviewForm(f => ({ ...f, employee_id: f.employee_id || employees[0]?.id || '' }));
                  setShowReviewModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] rounded-md text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Add Review
              </button>
            )
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="px-3.5 py-2 rounded-md border border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)] text-xs flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {activeSubTab === 'goals' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredGoals.length === 0 ? (
            <div className="col-span-full py-12 text-center text-xs text-[var(--text-muted)] bg-[var(--card)] rounded-lg border border-[var(--border)]">
              No KPI goals recorded.
            </div>
          ) : (
            filteredGoals.map(goal => {
              const pct = Number(goal.progress_percentage ?? goal.progress ?? 0);
              return (
                <div key={goal.id} className="bg-[var(--card)] p-4 rounded-lg border border-[var(--border)] space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-[var(--text)] text-xs">{goal.title}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase shrink-0 ${
                        goal.status === 'completed'
                          ? 'bg-[var(--status-green)]/15 text-[var(--status-green)]'
                          : 'bg-[var(--status-amber)]/15 text-[var(--status-amber)]'
                      }`}
                    >
                      {String(goal.status || 'in_progress').replace('_', ' ')}
                    </span>
                  </div>

                  <div className="text-xs text-[var(--text-secondary)]">
                    <span className="font-medium text-[var(--text)]">{goal.employee_name}</span> · Target{' '}
                    <span className="font-num">{goal.target_date}</span>
                  </div>

                  {goal.description && (
                    <div className="text-xs text-[var(--text-muted)] bg-[var(--surface)] p-2.5 rounded border border-[var(--border)]">
                      {goal.description}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-[var(--text-muted)]">Progress</span>
                      <span className="font-num font-semibold text-[var(--text)]">{pct}%</span>
                    </div>
                    <div className="w-full bg-[var(--surface-sunken)] h-1.5 rounded-full overflow-hidden">
                      <div
                        className="bg-[var(--accent)] h-full rounded-full transition-all"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                    {canManageHr && (
                      <div className="pt-1 flex items-center justify-between">
                        <span className="text-[11px] text-[var(--text-muted)]">Adjust:</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={pct}
                          onChange={e => handleUpdateProgress(goal, Number(e.target.value))}
                          className="w-28 cursor-pointer accent-[var(--accent)]"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredReviews.length === 0 ? (
            <div className="col-span-full py-12 text-center text-xs text-[var(--text-muted)] bg-[var(--card)] rounded-lg border border-[var(--border)]">
              No appraisal reviews recorded.
            </div>
          ) : (
            filteredReviews.map(rev => (
              <div key={rev.id} className="bg-[var(--card)] p-4 rounded-lg border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
                  <div>
                    <h4 className="font-semibold text-[var(--text)] text-xs">{rev.employee_name}</h4>
                    <span className="text-[11px] text-[var(--text-muted)] font-num">
                      Cycle {rev.cycle} · Reviewer: {rev.reviewer_name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--surface)] border border-[var(--border)] font-num text-xs font-semibold text-[var(--text)]">
                    <Star className="w-3.5 h-3.5 text-[var(--status-amber)]" />
                    <span>{Number(rev.rating || 0).toFixed(1)} / 5.0</span>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <span className="font-medium text-[var(--text-secondary)] block mb-0.5">Strengths</span>
                    <p className="text-[var(--text)] bg-[var(--surface)] p-2 rounded border border-[var(--border)]">
                      {rev.strengths || '--'}
                    </p>
                  </div>
                  <div>
                    <span className="font-medium text-[var(--text-secondary)] block mb-0.5">Areas for Improvement</span>
                    <p className="text-[var(--text)] bg-[var(--surface)] p-2 rounded border border-[var(--border)]">
                      {rev.areas_for_improvement || '--'}
                    </p>
                  </div>
                  {rev.feedback && (
                    <div>
                      <span className="font-medium text-[var(--text-secondary)] block mb-0.5">Feedback</span>
                      <p className="text-[var(--text-muted)]">{rev.feedback}</p>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Assign Goal Modal */}
      {showGoalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Assign KPI Goal</h3>
              <button type="button" onClick={() => setShowGoalModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateGoal} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Employee *</label>
                <select
                  value={goalForm.employee_id}
                  onChange={e => setGoalForm({ ...goalForm, employee_id: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  {employees.map(e => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Goal Title *</label>
                <input
                  type="text"
                  required
                  value={goalForm.title}
                  onChange={e => setGoalForm({ ...goalForm, title: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Target Metric / Description</label>
                <textarea
                  rows={2}
                  value={goalForm.description}
                  onChange={e => setGoalForm({ ...goalForm, description: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Target Date</label>
                <input
                  type="date"
                  value={goalForm.target_date}
                  onChange={e => setGoalForm({ ...goalForm, target_date: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowGoalModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Assign Goal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review Modal */}
      {showReviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-[var(--card)] rounded-lg shadow-xl w-full max-w-md border border-[var(--border)]">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-semibold text-sm text-[var(--text)]">Record Performance Appraisal</h3>
              <button type="button" onClick={() => setShowReviewModal(false)} className="p-1 text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateReview} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Employee *</label>
                <select
                  value={reviewForm.employee_id}
                  onChange={e => setReviewForm({ ...reviewForm, employee_id: e.target.value })}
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
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Cycle</label>
                  <input
                    type="text"
                    value={reviewForm.cycle}
                    onChange={e => setReviewForm({ ...reviewForm, cycle: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] font-medium mb-1">Rating (1–5)</label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    step={0.1}
                    value={reviewForm.rating}
                    onChange={e => setReviewForm({ ...reviewForm, rating: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-num"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Strengths *</label>
                <textarea
                  required
                  rows={2}
                  value={reviewForm.strengths}
                  onChange={e => setReviewForm({ ...reviewForm, strengths: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Areas for Improvement</label>
                <textarea
                  rows={2}
                  value={reviewForm.areas_for_improvement}
                  onChange={e => setReviewForm({ ...reviewForm, areas_for_improvement: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] font-medium mb-1">Summary Feedback</label>
                <textarea
                  rows={2}
                  value={reviewForm.feedback}
                  onChange={e => setReviewForm({ ...reviewForm, feedback: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowReviewModal(false)}
                  className="px-3 py-1.5 border border-[var(--border)] rounded font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] rounded font-semibold"
                >
                  Save Appraisal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
