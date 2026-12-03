import React, { useState, useRef, useEffect, useMemo } from 'react';
import { User, Phone, MapPin, CheckCircle2, Search, X } from 'lucide-react';
import { Customer } from '../../types';
import { useApp } from '../../context/AppContext';
import {
  getBdPhoneValidationError,
  isValidBdPhone,
  normalizeBdPhone,
} from '../../lib/phone';

export interface CustomerLookupInputProps {
  customerName: string;
  onCustomerNameChange: (name: string) => void;
  customerPhone: string;
  onCustomerPhoneChange: (phone: string) => void;
  deliveryAddress?: string;
  onDeliveryAddressChange?: (address: string) => void;
  showAddress?: boolean;
  nameRequired?: boolean;
  phoneRequired?: boolean;
  addressRequired?: boolean;
  errors?: {
    customerName?: string;
    customerPhone?: string;
    deliveryAddress?: string;
  };
  layout?: 'grid' | 'pos' | 'stacked';
  onCustomerSelected?: (customer: Customer) => void;
}

export const CustomerLookupInput: React.FC<CustomerLookupInputProps> = ({
  customerName,
  onCustomerNameChange,
  customerPhone,
  onCustomerPhoneChange,
  deliveryAddress = '',
  onDeliveryAddressChange,
  showAddress = true,
  nameRequired = false,
  phoneRequired = false,
  addressRequired = false,
  errors,
  layout = 'grid',
  onCustomerSelected,
}) => {
  const { customers, orders = [] } = useApp();
  const [activeField, setActiveField] = useState<'name' | 'phone' | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [matchedCustomer, setMatchedCustomer] = useState<Customer | null>(null);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const eligibleCustomers = useMemo(
    () => customers.filter((c) => !c.is_anonymous && c.id !== 'cust_walkin_anon'),
    [customers]
  );

  const getLastOrderDate = (cust: Customer): string | null => {
    let raw = cust.last_order_date || '';
    if (!raw && Array.isArray(orders) && orders.length > 0) {
      const custPhoneClean = normalizeBdPhone(cust.phone || '');
      const matching = orders
        .filter(
          (o) =>
            o.status !== 'cancelled' &&
            (o.customer_id === cust.id ||
              (custPhoneClean.length > 0 &&
                normalizeBdPhone(o.customer_phone || '') === custPhoneClean))
        )
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      if (matching[0]?.created_at) {
        raw = matching[0].created_at;
      }
    }
    if (!raw) return null;
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return raw.slice(0, 10);
    return parsed.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  // Close suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setActiveField(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const localBdPhone = useMemo(
    () => normalizeBdPhone(customerPhone),
    [customerPhone]
  );

  const isCompleteBdPhone = useMemo(
    () => isValidBdPhone(customerPhone),
    [customerPhone]
  );

  const inlinePhoneError = useMemo(() => {
    if (errors?.customerPhone) return errors.customerPhone;
    if (!phoneTouched) return null;
    if (!customerPhone.trim()) return null;
    return getBdPhoneValidationError(customerPhone, { required: phoneRequired });
  }, [errors?.customerPhone, phoneTouched, customerPhone, phoneRequired]);

  useEffect(() => {
    if (!customerPhone.trim() || isCompleteBdPhone) {
      setPhoneTouched(false);
    }
  }, [customerPhone, isCompleteBdPhone]);

  // Check if current phone already matches an existing customer exactly
  useEffect(() => {
    if (isCompleteBdPhone) {
      const exact = eligibleCustomers.find(c => {
        const cLocal = normalizeBdPhone(c.phone || '');
        return cLocal && cLocal === localBdPhone;
      });
      setMatchedCustomer(exact || null);
    } else {
      setMatchedCustomer(null);
    }
  }, [isCompleteBdPhone, localBdPhone, eligibleCustomers]);

  const phoneMatches = useMemo(() => {
    if (!isCompleteBdPhone) return [];
    return eligibleCustomers
      .filter(c => {
        const cLocal = normalizeBdPhone(c.phone || '');
        return Boolean(cLocal) && cLocal === localBdPhone;
      })
      .slice(0, 6);
  }, [eligibleCustomers, isCompleteBdPhone, localBdPhone]);

  const nameMatches = useMemo(() => {
    const cleanName = customerName.trim().toLowerCase();
    if (cleanName.length < 2) return [];

    return eligibleCustomers
      .map(c => {
        const cName = (c.name || '').toLowerCase();
        let score = 0;
        if (cName === cleanName) score += 50;
        else if (cName.startsWith(cleanName)) score += 40;
        else if (cName.includes(cleanName)) score += 30;
        return { customer: c, score };
      })
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map(item => item.customer);
  }, [eligibleCustomers, customerName]);

  const matches = useMemo(() => {
    if (activeField === 'phone') return phoneMatches;
    if (activeField === 'name') return nameMatches;
    return [];
  }, [activeField, phoneMatches, nameMatches]);

  const handleSelectCustomer = (cust: Customer) => {
    setMatchedCustomer(cust);
    onCustomerNameChange(cust.name || '');
    onCustomerPhoneChange(cust.phone || '');
    if (onDeliveryAddressChange) {
      const addr = cust.addresses && cust.addresses[0]?.address_text ? cust.addresses[0].address_text : '';
      if (addr) onDeliveryAddressChange(addr);
    }
    if (onCustomerSelected) {
      onCustomerSelected(cust);
    }
    setIsOpen(false);
    setActiveField(null);
  };

  const handleClearMatched = () => {
    setMatchedCustomer(null);
    onCustomerNameChange('');
    onCustomerPhoneChange('');
    if (onDeliveryAddressChange) onDeliveryAddressChange('');
  };

  const showDropdown = isOpen && (activeField === 'name' || activeField === 'phone');

  return (
    <div ref={containerRef} className="relative space-y-2">
      {/* Recognized Customer Badge / Indicator */}
      {matchedCustomer && !matchedCustomer.is_anonymous && matchedCustomer.id !== 'cust_walkin_anon' && (
        layout === 'pos' ? (() => {
          const lastDate = getLastOrderDate(matchedCustomer);
          const orderCount = matchedCustomer.order_count || 0;
          return (
            <div
              data-testid="pos-returning-customer-chip"
              className="flex items-center justify-between px-2.5 py-1.5 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[11px] animate-fadeIn"
            >
              <div className="flex items-center gap-1.5 min-w-0 truncate text-[var(--text)]">
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-green)] shrink-0" />
                <span className="truncate font-medium">
                  Returning customer: {orderCount} orders{lastDate ? `, last purchase ${lastDate}` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={handleClearMatched}
                className="text-[10px] text-[var(--text-secondary)] hover:text-[var(--status-red)] hover:underline ml-2 shrink-0 cursor-pointer"
              >
                Clear
              </button>
            </div>
          );
        })() : (
          <div className="flex items-center justify-between px-2.5 py-1.5 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[11px] animate-fadeIn">
            <div className="flex items-center gap-2 overflow-hidden">
              <span className="flex items-center gap-1 font-semibold text-[var(--accent-secondary)] shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-green)]" />
                Recognized Customer:
              </span>
              <span className="font-medium text-[var(--text)] truncate">{matchedCustomer.name}</span>
              <span className="text-[var(--text-secondary)] font-mono text-[10px] shrink-0">({matchedCustomer.phone})</span>
              <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] shrink-0">
                {matchedCustomer.order_count || 0} orders · ৳{(matchedCustomer.total_spent || 0).toLocaleString()}
              </span>
            </div>
            <button
              type="button"
              onClick={handleClearMatched}
              className="text-[10px] text-[var(--text-secondary)] hover:text-[var(--status-red)] hover:underline ml-2 shrink-0 cursor-pointer"
            >
              Clear / Change
            </button>
          </div>
        )
      )}

      {/* Inputs Layout */}
      {layout === 'pos' ? (
        <div className="grid grid-cols-2 gap-2 text-[12px]">
          <div className="relative">
            <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-0.5">
              Customer Name {nameRequired && <span className="text-[var(--status-red)]">*</span>}
            </label>
            <div className="relative">
              <input
                type="text"
                value={customerName}
                onChange={e => {
                  onCustomerNameChange(e.target.value);
                  setIsOpen(true);
                  setActiveField('name');
                }}
                onFocus={() => {
                  setIsOpen(true);
                  setActiveField('name');
                }}
                placeholder="e.g. Arif Islam"
                className={`w-full h-[36px] px-2.5 py-0 bg-[var(--surface-sunken)] border rounded-xl text-[12px] text-[var(--text)] ${
                  errors?.customerName ? 'border-[var(--status-red)]' : 'border-[var(--border)]'
                }`}
              />
            </div>
            {errors?.customerName && <p className="text-[10px] text-[var(--status-red)] mt-0.5">{errors.customerName}</p>}
          </div>

          <div className="relative">
            <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-0.5">
              Phone Number {phoneRequired && <span className="text-[var(--status-red)]">*</span>}
            </label>
            <div className="relative">
              <input
                type="text"
                value={customerPhone}
                onChange={e => {
                  onCustomerPhoneChange(e.target.value);
                  setIsOpen(true);
                  setActiveField('phone');
                }}
                onFocus={() => {
                  setIsOpen(true);
                  setActiveField('phone');
                }}
                onBlur={() => {
                  setPhoneTouched(true);
                  if (isValidBdPhone(customerPhone)) {
                    const norm = normalizeBdPhone(customerPhone);
                    if (norm && norm !== customerPhone) {
                      onCustomerPhoneChange(norm);
                    }
                  }
                }}
                placeholder="01XXXXXXXXX"
                className={`w-full h-[36px] px-2.5 py-0 bg-[var(--surface-sunken)] border rounded-xl text-[12px] text-[var(--text)] font-mono tabular-nums ${
                  inlinePhoneError ? 'border-[var(--status-red)]' : 'border-[var(--border)]'
                }`}
              />
            </div>
            {inlinePhoneError && <p className="text-[10px] text-[var(--status-red)] mt-0.5">{inlinePhoneError}</p>}
            {isCompleteBdPhone && customerPhone.trim() !== localBdPhone && (
              <p className="text-[10px] text-[var(--status-green)] mt-0.5 font-mono">
                11-digit BD format: {localBdPhone}
              </p>
            )}
            {isCompleteBdPhone && phoneMatches.length === 0 && (
              <p className="text-xs text-[var(--text-muted)] mt-1">No existing customer match</p>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-[11px]">
          <div className="sm:col-span-6 relative">
            <label className="block text-[10px] font-medium text-[var(--text-secondary)] mb-0.5">
              Customer Name {nameRequired && <span className="text-[var(--status-red)]">*</span>}
            </label>
            <input
              type="text"
              value={customerName}
              onChange={e => {
                onCustomerNameChange(e.target.value);
                setIsOpen(true);
                setActiveField('name');
              }}
              onFocus={() => {
                setIsOpen(true);
                setActiveField('name');
              }}
              placeholder="e.g. Arif Islam"
              className={`w-full h-[36px] px-2.5 py-0 bg-[var(--surface-sunken)] border rounded-lg text-[12px] text-[var(--text)] ${
                errors?.customerName ? 'border-[var(--status-red)]' : 'border-[var(--border)]'
              }`}
            />
            {errors?.customerName && <p className="text-[10px] text-[var(--status-red)] mt-0.5">{errors.customerName}</p>}
          </div>

          <div className="sm:col-span-6 relative">
            <label className="block text-[10px] font-medium text-[var(--text-secondary)] mb-0.5">
              Mobile Number {phoneRequired && <span className="text-[var(--status-red)]">*</span>}
            </label>
            <input
              type="text"
              value={customerPhone}
              onChange={e => {
                onCustomerPhoneChange(e.target.value);
                setIsOpen(true);
                setActiveField('phone');
              }}
              onFocus={() => {
                setIsOpen(true);
                setActiveField('phone');
              }}
              onBlur={() => {
                setPhoneTouched(true);
                if (isValidBdPhone(customerPhone)) {
                  const norm = normalizeBdPhone(customerPhone);
                  if (norm && norm !== customerPhone) {
                    onCustomerPhoneChange(norm);
                  }
                }
              }}
              placeholder="01XXXXXXXXX"
              className={`w-full h-[36px] px-2.5 py-0 bg-[var(--surface-sunken)] border rounded-lg text-[12px] text-[var(--text)] font-mono tabular-nums ${
                inlinePhoneError ? 'border-[var(--status-red)]' : 'border-[var(--border)]'
              }`}
            />
            {inlinePhoneError && <p className="text-[10px] text-[var(--status-red)] mt-0.5">{inlinePhoneError}</p>}
            {isCompleteBdPhone && customerPhone.trim() !== localBdPhone && (
              <p className="text-[10px] text-[var(--status-green)] mt-0.5 font-mono">
                11-digit BD format: {localBdPhone}
              </p>
            )}
            {isCompleteBdPhone && phoneMatches.length === 0 && (
              <p className="text-xs text-[var(--text-muted)] mt-1">No existing customer match</p>
            )}
          </div>

          {showAddress && onDeliveryAddressChange && (
            <div className="sm:col-span-12">
              <label className="block text-[10px] font-medium text-[var(--text-secondary)] mb-0.5">
                Delivery Address {addressRequired && <span className="text-[var(--status-red)]">*</span>}
              </label>
              <input
                type="text"
                value={deliveryAddress}
                onChange={e => onDeliveryAddressChange(e.target.value)}
                placeholder="House, Road, Area, Dhaka / District"
                className={`w-full h-[36px] px-2.5 py-0 bg-[var(--surface-sunken)] border rounded-lg text-[12px] text-[var(--text)] ${
                  errors?.deliveryAddress ? 'border-[var(--status-red)]' : 'border-[var(--border)]'
                }`}
              />
              {errors?.deliveryAddress && <p className="text-[10px] text-[var(--status-red)] mt-0.5">{errors.deliveryAddress}</p>}
            </div>
          )}
        </div>
      )}

      {/* Floating Suggestions Dropdown */}
      {showDropdown && matches.length > 0 && (
        <div className="absolute z-50 left-0 right-0 mt-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xl overflow-hidden max-h-64 overflow-y-auto animate-in fade-in duration-150">
          <div className="px-3 py-1.5 bg-[var(--surface-sunken)] border-b border-[var(--border)] flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
            <span className="font-semibold flex items-center gap-1">
              <Search className="w-3 h-3 text-[var(--accent-secondary)]" />
              Existing Customer Master ({matches.length} found)
            </span>
            <span className="text-[9px]">Tap to auto-fill</span>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {matches.map(cust => {
              const lastDate = getLastOrderDate(cust);
              const orderCount = cust.order_count || 0;
              return (
                <button
                  key={cust.id}
                  type="button"
                  onClick={() => handleSelectCustomer(cust)}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--surface-sunken)] transition-colors flex items-center justify-between group cursor-pointer"
                >
                  <div className="min-w-0 pr-2">
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="font-semibold text-[12px] text-[var(--text)] group-hover:text-[var(--accent-secondary)]">
                        {cust.name}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                        {cust.phone || 'No phone'}
                      </span>
                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-[var(--surface-sunken)] text-[var(--text)] border border-[var(--border)]">
                        {orderCount} orders
                      </span>
                      {lastDate && (
                        <span className="text-[10px] text-[var(--text-secondary)]">
                          Last: {lastDate}
                        </span>
                      )}
                    </div>
                    {cust.addresses && cust.addresses[0]?.address_text && (
                      <p className="text-[11px] text-[var(--text-secondary)] truncate flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3 shrink-0 opacity-70" />
                        <span className="truncate">{cust.addresses[0].address_text}</span>
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="text-[11px] font-semibold font-mono text-[var(--text)]">
                      ৳{(cust.total_spent || 0).toLocaleString()}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* No-match card removed per phone lookup rule */}
    </div>
  );
};
