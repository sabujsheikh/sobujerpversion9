import React, { useState, useEffect } from 'react';
import { Modal } from '../../common/Modal';
import { apiFetch, parseJsonResponse } from '../../../lib/fetchAuth';
import { getBdPhoneValidationError, normalizeBdPhone } from '../../../lib/phone';
import type { Customer } from '../../../types';

interface QuickCustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (customer: Customer) => void;
}

export const QuickCustomerModal: React.FC<QuickCustomerModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [customerType, setCustomerType] = useState<'retail' | 'wholesale'>('retail');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setPhone('');
      setCustomerType('retail');
      setAddress('');
      setCity('');
      setErrorMsg('');
      setSubmitting(false);
    }
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg('Customer name is required');
      return;
    }
    const phoneErr = getBdPhoneValidationError(phone);
    if (phoneErr) {
      setErrorMsg(phoneErr);
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await apiFetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          phone: normalizeBdPhone(phone),
          customer_type: customerType,
          address: address.trim() || undefined,
          city: city.trim() || undefined,
        }),
      });
      const created = await parseJsonResponse<Customer>(res);
      onSuccess(created);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to create customer');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="New Customer"
      subtitle="Add a customer to receive payments or record advances"
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs">
            {errorMsg}
          </div>
        )}

        <div>
          <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
            Customer Name *
          </label>
          <input
            type="text"
            required
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Afrin Momo"
            className="erp-input w-full"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
              Mobile Number *
            </label>
            <input
              type="text"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01XXXXXXXXX"
              className="erp-input w-full font-num"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
              Customer Type
            </label>
            <select
              value={customerType}
              onChange={(e) => setCustomerType(e.target.value as 'retail' | 'wholesale')}
              className="erp-select w-full"
            >
              <option value="retail">Retail</option>
              <option value="wholesale">Wholesale</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
              Address
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="House, Road, Area"
              className="erp-input w-full"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
              City / Area
            </label>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Dhaka"
              className="erp-input w-full"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
          <button type="button" onClick={onClose} className="erp-btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="erp-btn-primary">
            {submitting ? 'Saving...' : 'Save Customer'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
