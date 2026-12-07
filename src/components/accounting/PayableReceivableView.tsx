import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../lib/fetchAuth';
import { Supplier, CourierBooking, Order, Account } from '../../types';
import { COURIER_PROVIDER_LABELS, computeOrderPaymentSummary } from '../../lib/orderFinancials';
import {
  Landmark,
  ArrowUpRight,
  ArrowDownLeft,
  Truck,
  Building2,
  RefreshCw,
  Users,
  Wallet,
} from 'lucide-react';

export const PayableReceivableView: React.FC = () => {
  const { sessionToken } = useAuth();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [courierBookings, setCourierBookings] = useState<CourierBooking[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'payables' | 'courier_ar' | 'customer_ar' | 'advances'>('courier_ar');

  const fetchData = async () => {
    setLoading(true);
    try {
      const token = sessionToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('mirage_session_token') : null);
      const headers: Record<string, string> = token
        ? { Authorization: `Bearer ${token}`, 'x-session-token': token }
        : {};
      const [suppRes, recRes, ordersRes, accRes] = await Promise.all([
        apiFetch('/api/suppliers', { headers }),
        apiFetch('/api/accounting/reconciliation', { headers }),
        apiFetch('/api/orders', { headers }),
        apiFetch('/api/accounting/accounts', { headers }),
      ]);

      if (suppRes.ok) {
        const suppData = await suppRes.json();
        setSuppliers(Array.isArray(suppData) ? suppData : []);
      }
      if (recRes.ok) {
        const recData = await recRes.json();
        if (recData && Array.isArray(recData.bookings)) setCourierBookings(recData.bookings);
      }
      if (ordersRes.ok) {
        const ordData = await ordersRes.json();
        setOrders(Array.isArray(ordData) ? ordData : []);
      }
      if (accRes.ok) {
        const accData = await accRes.json();
        setAccounts(Array.isArray(accData) ? accData : []);
      }
    } catch (err) {
      console.error('Error fetching AP/AR data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [sessionToken]);

  const coaBalances = useMemo(() => {
    const findBal = (id: string, code: string) => {
      const acc = accounts.find((a) => a.id === id || a.code === code);
      return Number(acc?.balance || 0);
    };
    return {
      courierAr: findBal('acc_courier_rec', '1100'),
      customerAr: findBal('acc_cust_rec', '1110'),
      customerAdvances: findBal('acc_cust_adv', '2020'),
      supplierAp: findBal('acc_ap', '2010'),
    };
  }, [accounts]);

  // Supplier Payables (2010)
  const payablesList = useMemo(() => {
    return (suppliers || [])
      .map((s) => ({
        id: s.id,
        supplier_name: s.name,
        contact_person: s.contact_person,
        phone: s.phone,
        balance_due: s.balance_payable || 0,
        country: s.country,
        currency: s.currency,
        active: s.active,
      }))
      .filter((p) => p.balance_due > 0);
  }, [suppliers]);

  // Courier COD Receivables (1100 - Multi-Courier)
  const courierReceivablesList = useMemo(() => {
    return (courierBookings || [])
      .filter((b) => b && b.payout_status !== 'reconciled' && (b.status === 'delivered' || b.status === 'in_transit' || b.status === 'booked'))
      .map((b) => {
        const providerId = b.courier_provider || 'steadfast';
        const providerLabel = COURIER_PROVIDER_LABELS[providerId] || providerId;
        const codAmount = b.cod_amount || 0;
        const fee = b.actual_charge ?? b.estimated_charge ?? b.delivery_charge ?? 70;
        const netReceivable = Math.max(0, codAmount - fee);
        return {
          id: b.id,
          provider: providerLabel,
          entity: `${providerLabel} (${b.consignment_no || b.id})`,
          order_id: b.order_id,
          invoice_number: b.invoice_number,
          recipient: b.customer_name,
          amount: codAmount,
          courier_charge: fee,
          charge_confirmed: b.actual_charge != null,
          net_receivable: netReceivable,
          booked_at: b.booked_at,
          status: b.status,
        };
      });
  }, [courierBookings]);

  // Customer Receivables (1110 - Delivered/Invoiced Direct Due)
  const customerReceivablesList = useMemo(() => {
    return (orders || [])
      .filter((o) => o.status === 'delivered')
      .map((o) => {
        const summary = computeOrderPaymentSummary(o);
        return {
          id: o.id,
          invoice_number: o.invoice_number,
          customer_name: o.customer_name,
          customer_phone: o.customer_phone,
          fulfillment_method: o.fulfillment_method,
          total: Number(o.total || 0),
          received: summary.received,
          due: summary.dueAmount,
          delivered_at: o.delivered_at || o.delivery_date || o.updated_at,
        };
      })
      .filter((r) => r.due > 0.01 && r.fulfillment_method !== 'steadfast');
  }, [orders]);

  // Customer Advances Liability (2020 - Pre-delivery prepayments)
  const customerAdvancesList = useMemo(() => {
    return (orders || [])
      .filter((o) => o.status === 'confirmed' || o.status === 'packed' || o.status === 'dispatched')
      .map((o) => {
        const summary = computeOrderPaymentSummary(o);
        return {
          id: o.id,
          invoice_number: o.invoice_number,
          customer_name: o.customer_name,
          customer_phone: o.customer_phone,
          status: o.status,
          total: Number(o.total || 0),
          advance_paid: summary.received,
          created_at: o.created_at,
        };
      })
      .filter((a) => a.advance_paid > 0.01);
  }, [orders]);

  const totalSupplierPayables = useMemo(() => {
    const subLedger = payablesList.reduce((acc, p) => acc + p.balance_due, 0);
    return Math.max(subLedger, coaBalances.supplierAp);
  }, [payablesList, coaBalances.supplierAp]);

  const totalCourierAr = useMemo(() => {
    const subLedger = courierReceivablesList.reduce((acc, r) => acc + r.net_receivable, 0);
    return coaBalances.courierAr > 0 ? coaBalances.courierAr : subLedger;
  }, [courierReceivablesList, coaBalances.courierAr]);

  const totalCustomerAr = useMemo(() => {
    const subLedger = customerReceivablesList.reduce((acc, r) => acc + r.due, 0);
    return coaBalances.customerAr > 0 ? coaBalances.customerAr : subLedger;
  }, [customerReceivablesList, coaBalances.customerAr]);

  const totalCustomerAdvances = useMemo(() => {
    const subLedger = customerAdvancesList.reduce((acc, a) => acc + a.advance_paid, 0);
    return coaBalances.customerAdvances > 0 ? coaBalances.customerAdvances : subLedger;
  }, [customerAdvancesList, coaBalances.customerAdvances]);

  const netWorkingBalance = totalCourierAr + totalCustomerAr - totalSupplierPayables - totalCustomerAdvances;

  return (
    <div className="erp-page-workspace space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-[var(--text)]">Payables, Receivables &amp; Advances</h1>
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-500 border border-blue-500/20">
              COA Synchronized
            </span>
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Track multi-courier COD receivables [1100], customer credit dues [1110], pre-delivery customer advances [2020], and supplier payables [2010].
          </p>
        </div>

        <button
          onClick={fetchData}
          className="p-2 self-start sm:self-auto border border-[var(--border)] rounded-lg hover:bg-[var(--accent)]/10 text-[var(--text-muted)] hover:text-[var(--text)] transition-all cursor-pointer"
          title="Refresh AP/AR ledger"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-[var(--card-bg)] p-4 rounded-xl border border-[var(--border)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-1">
            <span className="font-semibold uppercase tracking-wider">Courier COD AR [1100]</span>
            <span className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-500">
              <Truck className="w-4 h-4" />
            </span>
          </div>
          <div className="text-xl font-bold text-emerald-500 tabular-nums">৳{totalCourierAr.toLocaleString()}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {courierReceivablesList.length} unsettled courier shipments
          </div>
        </div>

        <div className="bg-[var(--card-bg)] p-4 rounded-xl border border-[var(--border)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-1">
            <span className="font-semibold uppercase tracking-wider">Customer AR [1110]</span>
            <span className="p-1.5 rounded-lg bg-teal-500/10 text-teal-500">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="text-xl font-bold text-teal-500 tabular-nums">৳{totalCustomerAr.toLocaleString()}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {customerReceivablesList.length} delivered direct dues
          </div>
        </div>

        <div className="bg-[var(--card-bg)] p-4 rounded-xl border border-[var(--border)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-1">
            <span className="font-semibold uppercase tracking-wider">Cust. Advances [2020]</span>
            <span className="p-1.5 rounded-lg bg-amber-500/10 text-amber-500">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <div className="text-xl font-bold text-amber-500 tabular-nums">৳{totalCustomerAdvances.toLocaleString()}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {customerAdvancesList.length} pre-delivery deposits
          </div>
        </div>

        <div className="bg-[var(--card-bg)] p-4 rounded-xl border border-[var(--border)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-1">
            <span className="font-semibold uppercase tracking-wider">Supplier AP [2010]</span>
            <span className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500">
              <ArrowUpRight className="w-4 h-4" />
            </span>
          </div>
          <div className="text-xl font-bold text-rose-500 tabular-nums">৳{totalSupplierPayables.toLocaleString()}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {payablesList.length} supplier balances due
          </div>
        </div>

        <div className="bg-[var(--card-bg)] p-4 rounded-xl border border-[var(--border)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-1">
            <span className="font-semibold uppercase tracking-wider">Net AR − AP/Adv</span>
            <span className="p-1.5 rounded-lg bg-purple-500/10 text-purple-500">
              <Landmark className="w-4 h-4" />
            </span>
          </div>
          <div className={`text-xl font-bold tabular-nums ${netWorkingBalance >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
            {netWorkingBalance >= 0 ? '+' : ''}৳{netWorkingBalance.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            Ledger AR minus AP &amp; advances
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-[var(--border)] overflow-x-auto">
        <button
          onClick={() => setActiveTab('courier_ar')}
          className={`pb-3 px-4 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'courier_ar'
              ? 'border-[var(--accent)] text-[var(--accent)]'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          Courier COD AR [1100] ({courierReceivablesList.length})
        </button>

        <button
          onClick={() => setActiveTab('customer_ar')}
          className={`pb-3 px-4 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'customer_ar'
              ? 'border-[var(--accent)] text-[var(--accent)]'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          Customer Receivable [1110] ({customerReceivablesList.length})
        </button>

        <button
          onClick={() => setActiveTab('advances')}
          className={`pb-3 px-4 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'advances'
              ? 'border-[var(--accent)] text-[var(--accent)]'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          Customer Advances [2020] ({customerAdvancesList.length})
        </button>

        <button
          onClick={() => setActiveTab('payables')}
          className={`pb-3 px-4 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'payables'
              ? 'border-[var(--accent)] text-[var(--accent)]'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          Supplier Payables [2010] ({payablesList.length})
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'payables' && (
        <div className="bg-[var(--card-bg)] rounded-xl border border-[var(--border)] overflow-hidden">
          <div className="p-4 border-b border-[var(--border)] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">Supplier Invoices Due (AP 2010)</h3>
              <p className="text-xs text-[var(--text-muted)]">Balances due to international fragrance importers and local suppliers</p>
            </div>
            <div className="text-xs text-[var(--text-muted)] tabular-nums">
              GL Balance: <strong className="text-[var(--text)]">৳{coaBalances.supplierAp.toLocaleString()}</strong>
            </div>
          </div>

          <div className="dense-table-scroll overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs text-[var(--text)]">
              <thead className="bg-[var(--bg)] border-b border-[var(--border)] text-[var(--text-muted)] font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4">Origin</th>
                  <th className="py-3 px-4">Currency</th>
                  <th className="py-3 px-4 text-right">Outstanding Due</th>
                  <th className="py-3 px-4 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {payablesList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">
                      All supplier accounts are fully settled. No outstanding payables.
                    </td>
                  </tr>
                ) : (
                  payablesList.map((p) => (
                    <tr key={p.id} className="hover:bg-[var(--accent)]/5 transition-colors">
                      <td className="py-3 px-4 font-medium text-[var(--text)]">
                        <div className="flex items-center gap-2">
                          <Building2 className="w-3.5 h-3.5 text-rose-400" />
                          {p.supplier_name}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[var(--text-muted)]">
                        <div>{p.contact_person}</div>
                        <div className="text-[10px] tabular-nums">{p.phone}</div>
                      </td>
                      <td className="py-3 px-4 text-[var(--text-muted)]">{p.country}</td>
                      <td className="py-3 px-4 uppercase text-[var(--text-muted)]">{p.currency}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold text-rose-500">
                        ৳{p.balance_due.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                          Payment Due
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'courier_ar' && (
        <div className="bg-[var(--card-bg)] rounded-xl border border-[var(--border)] overflow-hidden">
          <div className="p-4 border-b border-[var(--border)] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">Multi-Courier COD Receivables (AR 1100)</h3>
              <p className="text-xs text-[var(--text-muted)]">Parcels booked or delivered across Steadfast, Pathao, and CarryBee awaiting settlement payout</p>
            </div>
            <div className="text-xs text-[var(--text-muted)] tabular-nums">
              GL Balance: <strong className="text-[var(--text)]">৳{coaBalances.courierAr.toLocaleString()}</strong>
            </div>
          </div>

          <div className="dense-table-scroll overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-xs text-[var(--text)]">
              <thead className="bg-[var(--bg)] border-b border-[var(--border)] text-[var(--text-muted)] font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Courier / Consignment</th>
                  <th className="py-3 px-4">Invoice</th>
                  <th className="py-3 px-4">Recipient</th>
                  <th className="py-3 px-4 text-right">COD Expected</th>
                  <th className="py-3 px-4 text-right">Courier Fee</th>
                  <th className="py-3 px-4 text-right">Net Receivable</th>
                  <th className="py-3 px-4 text-center">Parcel Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {courierReceivablesList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[var(--text-muted)]">
                      No pending courier receivables awaiting payout.
                    </td>
                  </tr>
                ) : (
                  courierReceivablesList.map((r) => (
                    <tr key={r.id} className="hover:bg-[var(--accent)]/5 transition-colors">
                      <td className="py-3 px-4 font-medium text-[var(--accent)] tabular-nums">
                        <div className="flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{r.entity}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 tabular-nums text-[var(--text-muted)]">
                        {r.invoice_number || r.order_id}
                      </td>
                      <td className="py-3 px-4 text-[var(--text)] font-medium">
                        {r.recipient}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-[var(--text-muted)]">
                        ৳{r.amount.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-[var(--text-muted)]">
                        ৳{r.courier_charge.toLocaleString()}
                        {!r.charge_confirmed && <span className="ml-1 text-[10px] text-amber-500">(Est)</span>}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold text-emerald-500">
                        ৳{r.net_receivable.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          r.status === 'delivered'
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                        }`}>
                          {r.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'customer_ar' && (
        <div className="bg-[var(--card-bg)] rounded-xl border border-[var(--border)] overflow-hidden">
          <div className="p-4 border-b border-[var(--border)] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">Customer Receivable (AR 1110)</h3>
              <p className="text-xs text-[var(--text-muted)]">Delivered walk-in, in-house, or self-pickup orders with unpaid credit balances</p>
            </div>
            <div className="text-xs text-[var(--text-muted)] tabular-nums">
              GL Balance: <strong className="text-[var(--text)]">৳{coaBalances.customerAr.toLocaleString()}</strong>
            </div>
          </div>

          <div className="dense-table-scroll overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs text-[var(--text)]">
              <thead className="bg-[var(--bg)] border-b border-[var(--border)] text-[var(--text-muted)] font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Invoice #</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Fulfillment</th>
                  <th className="py-3 px-4 text-right">Order Total</th>
                  <th className="py-3 px-4 text-right">Collected</th>
                  <th className="py-3 px-4 text-right">Balance Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {customerReceivablesList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">
                      No unpaid delivered customer credit balances.
                    </td>
                  </tr>
                ) : (
                  customerReceivablesList.map((c) => (
                    <tr key={c.id} className="hover:bg-[var(--accent)]/5 transition-colors">
                      <td className="py-3 px-4 font-bold tabular-nums text-[var(--text)]">{c.invoice_number}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[var(--text)]">{c.customer_name}</div>
                        <div className="text-[10px] text-[var(--text-muted)] tabular-nums">{c.customer_phone}</div>
                      </td>
                      <td className="py-3 px-4 capitalize text-[var(--text-muted)]">{c.fulfillment_method.replace(/_/g, ' ')}</td>
                      <td className="py-3 px-4 text-right tabular-nums">৳{c.total.toLocaleString()}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-emerald-500">৳{c.received.toLocaleString()}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold text-teal-500">৳{c.due.toLocaleString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'advances' && (
        <div className="bg-[var(--card-bg)] rounded-xl border border-[var(--border)] overflow-hidden">
          <div className="p-4 border-b border-[var(--border)] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">Customer Advances Liability (2020)</h3>
              <p className="text-xs text-[var(--text-muted)]">Pre-delivery customer payments held as deferred liability until delivery recognition</p>
            </div>
            <div className="text-xs text-[var(--text-muted)] tabular-nums">
              GL Balance: <strong className="text-[var(--text)]">৳{coaBalances.customerAdvances.toLocaleString()}</strong>
            </div>
          </div>

          <div className="dense-table-scroll overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs text-[var(--text)]">
              <thead className="bg-[var(--bg)] border-b border-[var(--border)] text-[var(--text-muted)] font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Invoice #</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Order Status</th>
                  <th className="py-3 px-4 text-right">Order Total</th>
                  <th className="py-3 px-4 text-right">Advance Held</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {customerAdvancesList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">
                      No active pre-delivery customer advances.
                    </td>
                  </tr>
                ) : (
                  customerAdvancesList.map((a) => (
                    <tr key={a.id} className="hover:bg-[var(--accent)]/5 transition-colors">
                      <td className="py-3 px-4 font-bold tabular-nums text-[var(--text)]">{a.invoice_number}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[var(--text)]">{a.customer_name}</div>
                        <div className="text-[10px] text-[var(--text-muted)] tabular-nums">{a.customer_phone}</div>
                      </td>
                      <td className="py-3 px-4 capitalize text-[var(--text-muted)]">{a.status}</td>
                      <td className="py-3 px-4 text-right tabular-nums">৳{a.total.toLocaleString()}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold text-amber-500">৳{a.advance_paid.toLocaleString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
